// One store for the open dataset. What must survive a reload is saved in localStorage; the rows are rebuilt from the file
// kept in IndexedDB. The server stays the source of truth: its row and column counts are checked after every applied step.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ApiError, api, toApiError, type EdaSummary } from '../api/client';
import { forgetFile, keepFile, keptFile } from '../data/browserFile';
import type { StepId } from '../data/catalog';
import { readFrame } from '../data/csv';
import { describe, runOps } from '../data/frame';
import type {
  Cell,
  CleanOp,
  ColumnInfo,
  ColumnType,
  Frame,
  Op,
  SchemaColumn,
  TrainingJob,
  TrainingResult,
  TransformOp,
} from '../data/types';

/** Above this many values the table stays on the server and the browser works from its summary. */
const MAX_SERVER_CELLS = 600_000;

export type SessionStatus = 'none' | 'restoring' | 'active' | 'expired' | 'unreachable';
export interface UploadState {
  status: 'idle' | 'sending' | 'reading' | 'failed';
  file: string;
  progress: number;
  error: string;
}
export interface TrainState {
  status: 'idle' | 'starting' | 'running' | 'done' | 'failed';
  job: TrainingJob | null;
  error: string;
}

interface Saved {
  sessionId: string | null;
  fileName: string;
  expiresAt: string | null;
  schema: SchemaColumn[];
  sourceRows: number;
  target: string | null;
  suggested: string | null;
  /** Applied on the server, in order. */
  ops: Op[];
  /** Chosen here, not applied yet. */
  plan: Op[];
  rows: number;
  columns: ColumnInfo[];
  /** True once the server holds a copy of the table from before the first change, which is what undo starts from. */
  hasBase: boolean;
  models: string[];
  testSize: number;
  seed: number;
  jobId: string | null;
  asked: string[];
  results: TrainingResult[];
  resultsFor: string;
  exported: boolean;
  visited: StepId[];
}
interface Live {
  frame: Frame | null;
  rowsState: 'none' | 'loading' | 'ready' | 'server';
  summary: EdaSummary | null;
  status: SessionStatus;
  statusError: string;
  upload: UploadState;
  busy: '' | 'apply' | 'undo' | 'target' | 'rebuild';
  notice: { tone: 'ok' | 'bad'; text: string } | null;
  train: TrainState;
}
interface Actions {
  openFile(file: File): Promise<boolean>;
  cancelUpload(): void;
  restore(): Promise<void>;
  rebuild(): Promise<void>;
  setTarget(column: string): Promise<void>;
  addToPlan(op: Op): void;
  removeFromPlan(op: Op): void;
  clearPlan(): void;
  applyPlan(): Promise<void>;
  undo(keep: Op[]): Promise<void>;
  loadSummary(): Promise<void>;
  setTraining(patch: Partial<Pick<Saved, 'models' | 'testSize' | 'seed'>>): void;
  startTraining(): Promise<void>;
  watchTraining(): Promise<void>;
  extend(): Promise<void>;
  startOver(): Promise<void>;
  visit(step: StepId): void;
  markExported(): void;
  say(notice: Live['notice']): void;
}
export type Workspace = Saved & Live & Actions;

const EMPTY: Saved = {
  sessionId: null,
  fileName: '',
  expiresAt: null,
  schema: [],
  sourceRows: 0,
  target: null,
  suggested: null,
  ops: [],
  plan: [],
  rows: 0,
  columns: [],
  hasBase: false,
  models: ['logistic', 'random_forest', 'xgboost'],
  testSize: 0.2,
  seed: 42,
  jobId: null,
  asked: [],
  results: [],
  resultsFor: '',
  exported: false,
  visited: [],
};
const IDLE_UPLOAD: UploadState = { status: 'idle', file: '', progress: 0, error: '' };
const IDLE_TRAIN: TrainState = { status: 'idle', job: null, error: '' };

const fromSchema = (schema: SchemaColumn[]): ColumnInfo[] =>
  schema.map((s) => ({ name: s.column, type: s.inferred_type, missing: s.null_count, unique: null }));

const guessType = (values: Cell[]): ColumnType => {
  const v = values.find((x) => x !== null && x !== undefined);
  return typeof v === 'number' ? 'numerical' : typeof v === 'boolean' ? 'boolean' : 'categorical';
};

/** Turns rows sent by the server into a table, keeping row numbers and filled marks where the rows still line up. */
function frameFromServer(data: Record<string, Cell>[], before: Frame | null): Frame {
  const columns = Object.keys(data[0] ?? {});
  const same = before?.rows.length === data.length ? before : null;
  return {
    columns,
    types: Object.fromEntries(columns.map((c) => [c, guessType(data.slice(0, 50).map((r) => r[c]))])),
    rows: data.map((v, i) => ({ i: same ? same.rows[i].i : i, v })),
    filled: same ? Object.fromEntries(Object.entries(same.filled).filter(([c]) => columns.includes(c))) : {},
  };
}

/** Consecutive steps of one kind go to the server in one request, and the order never changes. */
function inGroups(ops: Op[]): Op[][] {
  const out: Op[][] = [];
  for (const op of ops) {
    const last = out[out.length - 1];
    if (last && last[0].kind === op.kind) last.push(op);
    else out.push([op]);
  }
  return out;
}
export const resultsKey = (s: Pick<Saved, 'ops' | 'target'>) => JSON.stringify([s.target, s.ops]);
/** Cleaning runs before transforms, whatever order they were planned in. */
const planOrder = (plan: Op[]) => [
  ...plan.filter((o) => o.kind === 'clean'),
  ...plan.filter((o) => o.kind === 'transform'),
];
export const samePlace = (a: Op, b: Op) =>
  a.kind === 'clean' ? b.kind === 'clean' && a.column === b.column : JSON.stringify(a) === JSON.stringify(b);

let uploading: AbortController | null = null;
let watching = '';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const useWorkspace = create<Workspace>()(
  persist(
    (set, get) => {
      /** A lost session is a state of the whole app, not an error on one button. */
      const fail = (e: unknown): ApiError => {
        const err = toApiError(e);
        if (err.kind === 'expired') set({ status: 'expired', statusError: err.message });
        return err;
      };

      const frameFrom = (frame: Frame) =>
        set({ frame, rowsState: 'ready', columns: describe(frame), rows: frame.rows.length });

      /** Runs one group on the server, then brings the browser's copy to the same point. */
      const applyGroup = async (group: Op[], replayed: Op[]) => {
        const id = get().sessionId!;
        const isClean = group[0].kind === 'clean';
        if (!isClean && !get().hasBase) {
          await api.clean(id, []);
          set({ hasBase: true });
        }
        const res = isClean ? await api.clean(id, group as CleanOp[]) : await api.transform(id, group as TransformOp[]);
        const before = get().frame;
        const local = before && runOps(group, before);
        set({ ops: [...replayed, ...group], hasBase: true, rows: res.new_row_count, summary: null });
        if (
          local?.ok &&
          local.frame.rows.length === res.new_row_count &&
          local.frame.columns.length === res.new_column_count
        ) {
          frameFrom(local.frame);
          return;
        }
        await rowsFromServer(res.new_row_count * res.new_column_count, before, group, res.transformed_preview);
      };

      /** The browser could not repeat a step, so ask for the finished rows, or fall back to names and types. */
      const rowsFromServer = async (
        cells: number,
        before: Frame | null,
        group: Op[],
        preview?: Record<string, Cell>[],
      ) => {
        const cleaned = new Set(group.flatMap((o) => (o.kind === 'clean' ? [o.column] : [])));
        const columns: ColumnInfo[] = preview?.length
          ? Object.keys(preview[0]).map((name) => ({
              name,
              type: guessType(preview.map((r) => r[name])),
              missing: 0,
              unique: null,
            }))
          : get().columns.map((c) => (cleaned.has(c.name) ? { ...c, missing: 0 } : c));
        set({ frame: null, rowsState: 'server', columns });
        if (cells > MAX_SERVER_CELLS || columns.some((c) => c.missing)) return;
        set({ rowsState: 'loading' });
        try {
          const data = await api.rows(get().sessionId!);
          if (data.length) frameFrom(frameFromServer(data, before));
          else set({ rowsState: 'server' });
        } catch {
          set({ rowsState: 'server' });
        }
      };

      /** Rebuilds the rows in this browser after an upload or a reload. */
      const loadRows = async (file: File | null) => {
        const { schema, sourceRows, ops, fileName } = get();
        set({ rowsState: 'loading' });
        const source = file && (await readFrame(file, fileName, schema, sourceRows).catch(() => null));
        const now = source && runOps(ops, source);
        if (now?.ok && now.frame.rows.length === get().rows) return frameFrom(now.frame);
        set({ rowsState: 'server', frame: null });
        const { columns, rows } = get();
        if (columns.length * rows <= MAX_SERVER_CELLS && !columns.some((c) => c.missing))
          await rowsFromServer(columns.length * rows, null, []);
        if (!get().frame) await get().loadSummary();
      };

      const replay = async (ops: Op[]) => {
        const done: Op[] = [];
        for (const group of inGroups(ops)) {
          await applyGroup(group, [...done]);
          done.push(...group);
        }
      };

      return {
        ...EMPTY,
        frame: null,
        rowsState: 'none',
        summary: null,
        status: 'none',
        statusError: '',
        upload: IDLE_UPLOAD,
        busy: '',
        notice: null,
        train: IDLE_TRAIN,

        async openFile(file) {
          uploading?.abort();
          const ctl = (uploading = new AbortController());
          let sentAt = 0;
          set({ upload: { status: 'sending', file: file.name, progress: 0, error: '' }, notice: null });
          try {
            const res = await api.upload(
              file,
              (progress) => {
                if (progress >= 100) sentAt ||= Date.now();
                if (uploading === ctl)
                  set({
                    upload: { status: progress < 100 ? 'sending' : 'reading', file: file.name, progress, error: '' },
                  });
              },
              ctl.signal,
            );
            watching = '';
            const { models, testSize, seed } = get();
            set({
              ...EMPTY,
              models,
              testSize,
              seed,
              sessionId: res.session_id,
              fileName: res.filename,
              expiresAt: new Date(Date.now() + 7 * 864e5).toISOString(),
              schema: res.schema,
              sourceRows: res.row_count,
              rows: res.row_count,
              columns: fromSchema(res.schema),
              target: res.suggested_target,
              suggested: res.suggested_target,
              visited: ['upload'],
              frame: null,
              summary: null,
              status: 'active',
              statusError: '',
              upload: IDLE_UPLOAD,
              train: IDLE_TRAIN,
            });
            void keepFile(res.filename, file);
            await loadRows(file);
            return true;
          } catch (e) {
            if (ctl.signal.aborted) {
              if (uploading === ctl) set({ upload: IDLE_UPLOAD });
              return false;
            }
            // The server gives up on work after about 30 seconds, and the browser only sees the connection close.
            const tooSlow = toApiError(e).kind === 'offline' && sentAt > 0 && Date.now() - sentAt > 25_000;
            set({
              upload: {
                status: 'failed',
                file: file.name,
                progress: get().upload.progress,
                error: tooSlow
                  ? 'The server took too long to read this file. Try one with fewer rows.'
                  : toApiError(e).message,
              },
            });
            return false;
          } finally {
            if (uploading === ctl) uploading = null;
          }
        },
        cancelUpload() {
          uploading?.abort();
          set({ upload: IDLE_UPLOAD });
        },

        async restore() {
          const { sessionId } = get();
          if (!sessionId || get().status === 'restoring' || get().status === 'active') return;
          set({ status: 'restoring', statusError: '' });
          try {
            const s = await api.state(sessionId);
            if (get().sessionId !== sessionId) return;
            const known = get().schema.length > 0;
            const schema = known ? get().schema : (s.dataset?.schema ?? []);
            set({
              status: 'active',
              expiresAt: s.expires_at,
              ...(known
                ? {}
                : {
                    schema,
                    fileName: s.dataset?.filename ?? get().fileName,
                    sourceRows: s.dataset?.row_count ?? 0,
                    rows: s.dataset?.row_count ?? 0,
                    columns: fromSchema(schema),
                    target: s.dataset?.target_column ?? get().target,
                    suggested: s.dataset?.target_column ?? null,
                  }),
            });
            await loadRows(await keptFile(get().fileName));
            if (get().jobId) void get().watchTraining();
          } catch (e) {
            if (get().sessionId !== sessionId) return;
            const err = fail(e);
            if (err.kind !== 'expired') set({ status: 'unreachable', statusError: err.message });
            const file = await keptFile(get().fileName);
            if (file && !get().frame) {
              const source = await readFrame(file, get().fileName, get().schema, get().sourceRows).catch(() => null);
              const now = source && runOps(get().ops, source);
              if (now?.ok) frameFrom(now.frame);
            }
          }
        },

        /** The session is gone but the file is still here: upload it again and repeat the applied steps. */
        async rebuild() {
          const { fileName, ops, plan, target } = get();
          const file = await keptFile(fileName);
          if (!file) {
            set({
              notice: {
                tone: 'bad',
                text: 'This browser no longer has a copy of the file. Upload it again to continue.',
              },
            });
            return;
          }
          set({ busy: 'rebuild', notice: null });
          try {
            if (!(await get().openFile(file))) return;
            if (target && target !== get().target) await get().setTarget(target);
            await replay(ops);
            set({
              plan,
              notice: {
                tone: 'ok',
                text: `Your session is back${ops.length ? ', with every applied step repeated' : ''}.`,
              },
            });
          } catch (e) {
            set({ notice: { tone: 'bad', text: fail(e).message } });
          } finally {
            set({ busy: '' });
          }
        },

        async setTarget(column) {
          const before = get().target;
          if (column === before) return;
          set({ target: column, busy: 'target', notice: null });
          try {
            await api.setTarget(get().sessionId!, column);
          } catch (e) {
            set({ target: before, notice: { tone: 'bad', text: `The target was not changed. ${fail(e).message}` } });
          } finally {
            set({ busy: '' });
          }
        },

        addToPlan: (op) => set((s) => ({ plan: [...s.plan.filter((o) => !samePlace(op, o)), op], notice: null })),
        removeFromPlan: (op) => set((s) => ({ plan: s.plan.filter((o) => !samePlace(op, o)) })),
        clearPlan: () => set({ plan: [] }),

        async applyPlan() {
          if (get().busy) return;
          set({ busy: 'apply', notice: null });
          const queue = planOrder(get().plan);
          let done = 0;
          try {
            for (const group of inGroups(queue)) {
              await applyGroup(group, get().ops);
              done += group.length;
              set((s) => ({ plan: s.plan.filter((o) => !group.some((g) => samePlace(g, o))) }));
            }
            set({ notice: { tone: 'ok', text: `${done === 1 ? '1 change' : `${done} changes`} applied.` } });
          } catch (e) {
            const kept = done
              ? `${done === 1 ? '1 change was' : `${done} changes were`} applied before this. `
              : 'Nothing was changed. ';
            set({ notice: { tone: 'bad', text: `${kept}${fail(e).message}` } });
          } finally {
            set({ busy: '' });
          }
        },

        /** Goes back to the table as it was uploaded, then repeats the steps to keep. The server's own per-step reset
         *  leaves the copy used for training behind, so applying (even nothing) afterwards is what keeps the two in step. */
        async undo(keep) {
          if (get().busy) return;
          set({ busy: 'undo', notice: null });
          const id = get().sessionId!;
          try {
            await api.resetClean(id);
            await api.clean(id, []);
            const { schema, sourceRows, fileName } = get();
            set({ ops: [], rows: sourceRows, columns: fromSchema(schema), frame: null, summary: null });
            const file = await keptFile(fileName);
            const source = file && (await readFrame(file, fileName, schema, sourceRows).catch(() => null));
            if (source) frameFrom(source);
            await replay(keep);
            if (!get().frame) await loadRows(null);
            set({
              notice: {
                tone: 'ok',
                text: keep.length
                  ? 'Undone. The earlier steps are unchanged.'
                  : 'All steps undone. This is the table you uploaded.',
              },
            });
          } catch (e) {
            set({ notice: { tone: 'bad', text: `Undo did not finish. ${fail(e).message}` } });
          } finally {
            set({ busy: '' });
          }
        },

        async loadSummary() {
          const { sessionId, ops, summary } = get();
          if (!sessionId || summary || ops.length) return; // the server caches this for five minutes, so it is only right before any change
          try {
            const r = await api.summary(sessionId);
            if (get().sessionId !== sessionId || get().ops.length) return;
            set((s) => ({
              summary: r,
              columns: s.columns.map((c) => {
                const n = r.numerical_summary[c.name];
                const k = r.categorical_summary[c.name];
                const missing = r.missing_values[c.name]?.count ?? 0;
                const v = (x: number | null | undefined) => x ?? undefined;
                if (n)
                  return {
                    ...c,
                    missing,
                    mean: v(n.mean),
                    median: v(n.median),
                    std: v(n.std),
                    min: v(n.min),
                    max: v(n.max),
                    q25: v(n.q25),
                    q75: v(n.q75),
                    skew: v(n.skewness),
                  };
                if (k)
                  return {
                    ...c,
                    missing,
                    unique: k.unique_count,
                    mode: k.top_values[0]?.value,
                    counts: k.top_values.map((t) => [String(t.value), t.count]),
                  };
                return { ...c, missing };
              }),
            }));
          } catch (e) {
            fail(e);
          }
        },

        setTraining: (patch) => set(patch),
        async startTraining() {
          const { sessionId, models, testSize, seed, target } = get();
          if (!sessionId || !target) return;
          set({ train: { status: 'starting', job: null, error: '' } });
          try {
            await api.setTarget(sessionId, target);
            const { job_id } = await api.train(
              sessionId,
              models.map((m) => ({ id: m, name: m, type: m, enabled: true })),
              testSize,
              seed,
            );
            set({
              jobId: job_id,
              asked: models,
              resultsFor: resultsKey(get()),
              results: [],
              train: { status: 'running', job: null, error: '' },
            });
            await get().watchTraining();
          } catch (e) {
            set({ train: { status: 'failed', job: null, error: fail(e).message } });
          }
        },
        async watchTraining() {
          const { jobId, sessionId } = get();
          if (!jobId || !sessionId || watching === jobId) return;
          watching = jobId;
          const current = () => watching === jobId && get().sessionId === sessionId;
          let misses = 0;
          set((s) => ({ train: { ...s.train, status: 'running' } }));
          while (current()) {
            try {
              const job = await api.job(jobId);
              if (!current()) return;
              misses = 0;
              if (job.status === 'completed') {
                set({ jobId: null, results: job.results ?? [], train: { status: 'done', job, error: '' } });
                break;
              }
              if (job.status === 'failed') {
                set({
                  jobId: null,
                  train: { status: 'failed', job, error: job.error?.message ?? 'Training stopped on the server.' },
                });
                break;
              }
              set({ train: { status: 'running', job, error: '' } });
            } catch (e) {
              const err = toApiError(e);
              if (err.status === 404) {
                const results = await api.results(sessionId).catch(() => []);
                if (!current()) return;
                set({
                  jobId: null,
                  results,
                  train: results.length
                    ? { status: 'done', job: null, error: '' }
                    : { status: 'failed', job: null, error: 'The server restarted and lost this run. Start it again.' },
                });
                break;
              }
              if (++misses >= 5) {
                set({
                  train: {
                    status: 'failed',
                    job: null,
                    error: `${err.message} The run may still be going on the server.`,
                  },
                });
                break;
              }
            }
            await wait(1600);
          }
          if (watching === jobId) watching = '';
        },

        async extend() {
          try {
            const { expires_at } = await api.extend(get().sessionId!);
            set({ expiresAt: expires_at, notice: { tone: 'ok', text: 'Session extended by 7 days.' } });
          } catch (e) {
            set({ notice: { tone: 'bad', text: fail(e).message } });
          }
        },
        async startOver() {
          const { sessionId, status } = get();
          uploading?.abort();
          watching = '';
          set({
            ...EMPTY,
            frame: null,
            rowsState: 'none',
            summary: null,
            status: 'none',
            statusError: '',
            upload: IDLE_UPLOAD,
            busy: '',
            notice: null,
            train: IDLE_TRAIN,
          });
          await forgetFile();
          if (sessionId && status === 'active') await api.clear(sessionId).catch(() => undefined);
        },
        visit: (step) => {
          if (!get().visited.includes(step)) set((s) => ({ visited: [...s.visited, step] }));
        },
        markExported: () => set({ exported: true }),
        say: (notice) => set({ notice }),
      };
    },
    {
      name: 'automl-workspace',
      version: 1,
      partialize: (s): Saved =>
        Object.fromEntries(Object.keys(EMPTY).map((k) => [k, s[k as keyof Saved]])) as unknown as Saved,
    },
  ),
);

/** People who had a session open before this version keep it. */
(function adoptOldSession() {
  try {
    const old = localStorage.getItem('automl-session-storage');
    if (!old) return;
    const { sessionId, fileName, targetColumn } = JSON.parse(old)?.state ?? {};
    if (sessionId && !useWorkspace.getState().sessionId)
      useWorkspace.setState({ sessionId, fileName: fileName ?? '', target: targetColumn ?? null });
    localStorage.removeItem('automl-session-storage');
  } catch {
    /* storage blocked or not readable: start clean */
  }
})();
