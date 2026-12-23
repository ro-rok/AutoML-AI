import { STEPS, type StepId } from '../data/catalog';
import { plural } from '../data/format';
import { canCompute, describe, runOp } from '../data/frame';
import type { ColumnInfo, Frame, Op } from '../data/types';
import { resultsKey, type Workspace } from './workspace';

export const missingTotal = (columns: ColumnInfo[]) => columns.reduce((n, c) => n + c.missing, 0);
export const withGaps = (columns: ColumnInfo[]) => columns.filter((c) => c.missing > 0);

export interface Projection {
  /** The table with these operations applied, or null when the browser cannot work it out. */
  frame: Frame | null;
  columns: ColumnInfo[];
  rows: number | null;
  error: string;
  needsClean: boolean;
}
const cache = new WeakMap<object, Projection>();
/** What the table would look like with the plan applied. Nothing is sent to the server. */
export function project(s: Pick<Workspace, 'plan' | 'frame' | 'columns' | 'rows'>): Projection {
  const hit = cache.get(s.plan);
  if (hit && s.plan.length && (hit as Projection & { from?: unknown }).from === (s.frame ?? s.columns)) return hit;
  const out: Projection & { from?: unknown } = {
    frame: s.frame,
    columns: s.columns,
    rows: s.rows,
    error: '',
    needsClean: false,
    from: s.frame ?? s.columns,
  };
  for (const op of [...s.plan.filter((o) => o.kind === 'clean'), ...s.plan.filter((o) => o.kind === 'transform')]) {
    if (out.frame && canCompute(op)) {
      const r = runOp(op, out.frame);
      if (!r.ok) {
        Object.assign(out, { error: r.error, needsClean: !!r.needsClean });
        break;
      }
      Object.assign(out, { frame: r.frame, columns: describe(r.frame), rows: r.frame.rows.length });
    } else Object.assign(out, { frame: null, ...estimate(op, out.columns, out.rows) });
  }
  cache.set(s.plan, out);
  return out;
}
/** Without rows, only the certain effects are carried forward. A count that is not known is null, never a guess. */
function estimate(op: Op, columns: ColumnInfo[], rows: number | null): { columns: ColumnInfo[]; rows: number | null } {
  if (op.kind === 'clean')
    return {
      columns: columns.map((c) => (c.name === op.column ? { ...c, missing: 0 } : c)),
      rows: op.strategy === 'drop_rows' ? null : rows,
    };
  if (op.type === 'class_balancing') return { columns, rows: null };
  if (op.type !== 'encoding') return { columns, rows };
  return {
    columns:
      op.method === 'onehot'
        ? columns.filter((c) => !op.columns.includes(c.name))
        : columns.map((c) => (op.columns.includes(c.name) ? { ...c, type: 'numerical' } : c)),
    rows,
  };
}

export type StepStatus = 'done' | 'ready' | 'blocked';
export interface StepState {
  status: StepStatus;
  note: string;
  reason: string;
  fix: StepId;
}
export const isStale = (s: Workspace) => s.results.length > 0 && s.resultsFor !== resultsKey(s);

/** What stops training, in the order it should be fixed. */
export function trainingBlocks(s: Workspace) {
  const missing = missingTotal(s.columns);
  const text = s.columns.filter((c) => c.type !== 'numerical' && c.type !== 'boolean').map((c) => c.name);
  const target = s.columns.find((c) => c.name === s.target);
  return { missing, text, target, targetOk: !!target && (target.unique === null || target.unique === 2) };
}

export function stepState(s: Workspace, id: StepId): StepState {
  const open = !!s.sessionId && s.status !== 'none';
  const missing = missingTotal(s.columns);
  const planned = s.plan.filter((o) => o.kind === (id === 'clean' ? 'clean' : 'transform')).length;
  const applied = (kind: Op['kind']) => s.ops.some((o) => o.kind === kind);
  const make = (status: StepStatus, note: string, reason = '', fix: StepId = 'upload'): StepState => ({
    status,
    note,
    reason,
    fix,
  });
  if (id === 'upload') return open ? make('done', 'Done') : make('ready', '');
  if (!open) return make('blocked', '', 'Open a dataset first.', 'upload');
  if (id === 'eda') return s.visited.includes('eda') ? make('done', 'Done') : make('ready', '');
  if (id === 'clean')
    return planned
      ? make('ready', `${planned} planned`)
      : missing
        ? make('ready', `${missing.toLocaleString('en-US')} left`)
        : make('done', applied('clean') ? 'Done' : 'No gaps');
  if (id === 'transform')
    return planned
      ? make('ready', `${planned} planned`)
      : applied('transform')
        ? make('done', 'Done')
        : make('ready', '');
  if (id === 'train') {
    if (s.train.status === 'running' || s.train.status === 'starting') return make('ready', 'Running');
    if (s.results.length) return isStale(s) ? make('ready', 'Out of date') : make('done', 'Done');
    if (missing) return make('blocked', '', `${plural(missing, 'value')} still missing.`, 'clean');
    const { text } = trainingBlocks(s);
    if (text.length) return make('blocked', '', `${plural(text.length, 'column')} still text.`, 'transform');
    return make('ready', '');
  }
  if (id === 'results')
    return s.results.length
      ? isStale(s)
        ? make('ready', 'Out of date')
        : make('done', 'Ready')
      : make('blocked', '', 'Train at least one model first.', 'train');
  return s.exported ? make('done', 'Done') : make('ready', '');
}
export const nextStep = (s: Workspace) =>
  STEPS.find((x) => stepState(s, x.id).status !== 'done') ?? STEPS[STEPS.length - 1];
