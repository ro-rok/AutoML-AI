import axios from 'axios';
import type { Cell, CleanOp, SchemaColumn, TrainingJob, TrainingResult, TransformOp } from '../data/types';

export const BASE_URL: string =
  import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL || 'http://localhost:8000';

const http = axios.create({ baseURL: BASE_URL, timeout: 60_000 });

export type ErrorKind = 'expired' | 'offline' | 'busy' | 'rejected' | 'server';
/** Every failed request becomes one of these, with a sentence that can be shown as it is. */
export class ApiError extends Error {
  kind: ErrorKind;
  status?: number;
  constructor(kind: ErrorKind, message: string, status?: number) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

async function detailOf(data: unknown): Promise<string> {
  try {
    const body = data instanceof Blob ? JSON.parse(await data.text()) : data;
    const detail =
      (body as { detail?: unknown; message?: unknown })?.detail ?? (body as { message?: unknown })?.message;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail))
      return detail
        .map((d) => d?.msg)
        .filter(Boolean)
        .join('. ');
    if (detail && typeof detail === 'object') return String((detail as { message?: string }).message ?? '');
  } catch {
    /* not JSON: fall through to the general message */
  }
  return '';
}

export function describeFailure(status: number | undefined, detail: string): ApiError {
  if (status === undefined)
    return new ApiError('offline', 'The server did not answer. It may be waking up, or you may be offline.');
  if (status === 404 && /session|invalid/i.test(detail))
    return new ApiError('expired', 'The server no longer has this session.', status);
  if (status === 413) return new ApiError('rejected', 'This file is too large. The limit is 100 MB.', status);
  if (status === 415) return new ApiError('rejected', 'This file type is not supported. Use CSV or XLSX.', status);
  if (status === 429)
    return new ApiError('busy', 'Too many requests in a short time. Wait a minute, then try again.', status);
  if (status === 408 || status === 504)
    return new ApiError('busy', 'The server took too long and stopped. Try again, or use a smaller table.', status);
  if (/unexpected keyword argument 'method'/.test(detail))
    return new ApiError(
      'server',
      'The server can no longer copy values from neighbouring rows. Choose another method.',
      status,
    );
  if (status >= 500)
    return new ApiError(
      'server',
      detail ? `The server could not finish: ${detail}` : 'The server could not finish this request.',
      status,
    );
  return new ApiError('rejected', detail || 'The server did not accept this request.', status);
}

http.interceptors.response.use(undefined, async (error: unknown) => {
  if (axios.isCancel(error)) throw error;
  if (!axios.isAxiosError(error)) throw new ApiError('server', 'Something went wrong. Try again.');
  if (error.code === 'ECONNABORTED') throw new ApiError('busy', 'The server took too long to answer. Try again.');
  throw describeFailure(error.response?.status, await detailOf(error.response?.data));
});

export const toApiError = (e: unknown) =>
  e instanceof ApiError ? e : new ApiError('server', 'Something went wrong. Try again.');

export interface UploadResponse {
  session_id: string;
  filename: string;
  file_size: number;
  row_count: number;
  column_count: number;
  schema: SchemaColumn[];
  suggested_target: string | null;
}
export interface SessionState {
  expires_at: string;
  dataset?: {
    filename: string;
    row_count: number;
    column_count: number;
    schema?: SchemaColumn[];
    target_column?: string | null;
  };
}
export interface EdaSummary {
  numerical_summary: Record<
    string,
    Record<'mean' | 'median' | 'std' | 'min' | 'max' | 'q25' | 'q75' | 'skewness', number | null>
  >;
  categorical_summary: Record<string, { unique_count: number; top_values: { value: Cell; count: number }[] }>;
  missing_values: Record<string, { count: number }>;
  correlations: (number | null)[][];
  correlation_columns: string[];
}
interface Applied {
  new_row_count: number;
  new_column_count: number;
  transformed_preview?: Record<string, Cell>[];
}
export interface ServerPreview {
  preview: { before: Record<string, Cell>[]; after: Record<string, Cell>[] };
  new_row_count: number;
  new_column_count: number;
}
export interface ExportSections {
  datasetSummary: boolean;
  edaCharts: boolean;
  cleaningSummary: boolean;
  transformSummary: boolean;
  modelEvaluation: boolean;
  featureImportance: boolean;
}

const bare = {
  clean: ({ column, strategy, fill_value }: CleanOp) => ({ column, strategy, fill_value: fill_value ?? null }),
  transform: ({ type, method, columns }: TransformOp) => ({ type, method, columns }),
};
const data = <T>(p: Promise<{ data: T }>) => p.then((r) => r.data);
const forSession = (session_id: string) => ({ params: { session_id } });

export const api = {
  ping: (signal?: AbortSignal) => data(http.get('/ping', { timeout: 20_000, signal })),
  upload(file: File, onProgress: (percent: number) => void, signal: AbortSignal) {
    const body = new FormData();
    body.append('file', file);
    return data<UploadResponse>(
      http.post('/upload/file', body, {
        timeout: 300_000,
        signal,
        onUploadProgress: (e) => e.total && onProgress(Math.round((e.loaded / e.total) * 100)),
      }),
    );
  },
  state: (id: string) => data<SessionState>(http.get('/session/state', { ...forSession(id), timeout: 30_000 })),
  setTarget: (id: string, target_column: string) =>
    data(http.put('/session/target', { target_column }, forSession(id))),
  extend: (id: string) => data<{ expires_at: string }>(http.post('/session/extend', { days: 7 }, forSession(id))),
  clear: (id: string) => data(http.post('/session/clear', null, forSession(id))),
  summary: (id: string) => data<EdaSummary>(http.get('/eda/summary', forSession(id))),
  rows: (session_id: string) =>
    data<{ session_data: { data: Record<string, Cell>[] } }>(http.post('/pipeline/data', { session_id })).then(
      (r) => r.session_data.data,
    ),
  clean: (session_id: string, ops: CleanOp[]) =>
    data<Applied>(
      http.post('/clean/apply', { session_id, operations: ops.map(bare.clean), idempotency_key: crypto.randomUUID() }),
    ),
  /** Asks the server to try a fill without keeping it. */
  tryClean: (session_id: string, op: CleanOp, signal?: AbortSignal) =>
    data(http.post('/clean/preview', { session_id, operations: [bare.clean(op)] }, { signal })),
  resetClean: (id: string) => data(http.post('/clean/reset', null, forSession(id))),
  transform: (session_id: string, ops: TransformOp[]) =>
    data<Applied>(
      http.post('/transform/apply', {
        session_id,
        operations: ops.map(bare.transform),
        idempotency_key: crypto.randomUUID(),
      }),
    ),
  previewTransform: (session_id: string, op: TransformOp, signal?: AbortSignal) =>
    data<ServerPreview>(http.post('/transform/preview', { session_id, operations: [bare.transform(op)] }, { signal })),
  train: (
    id: string,
    models: { id: string; name: string; type: string; enabled: boolean }[],
    test_size: number,
    random_state: number,
  ) =>
    data<{ job_id: string }>(
      http.post('/train', { models, test_size, random_state, hyperparameter_tuning: false }, forSession(id)),
    ),
  job: (jobId: string) => data<TrainingJob>(http.get(`/train/jobs/${encodeURIComponent(jobId)}`)),
  results: (id: string) =>
    data<{ results: TrainingResult[] }>(http.get('/train/results', forSession(id))).then((r) => r.results),
  exportFile: (kind: 'pdf' | 'notebook', session_id: string, include_sections: ExportSections) =>
    data<Blob>(
      http.post(
        `/export/${kind}`,
        { session_id, config: { include_sections } },
        { responseType: 'blob', timeout: 120_000 },
      ),
    ),
};

/** Streams a reply. The server separates tokens with "\n\ndata: ", and a token may itself contain line breaks. */
export async function streamReply(
  session_id: string,
  prompt: string,
  currentStep: string,
  onText: (text: string) => void,
  signal: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}/groq/suggest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id, prompt, context: { currentStep } }),
      signal,
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw describeFailure(undefined, '');
  }
  if (!res.ok || !res.body) throw describeFailure(res.status, await detailOf(await res.json().catch(() => null)));
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let raw = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (value) raw += value;
    const parts = raw.replace(/^data: /, '').split('\n\ndata: ');
    const ended = parts[parts.length - 1].trimEnd() === '[DONE]';
    if (ended) parts.pop();
    const failed = parts.find((p) => p.startsWith('Error: '));
    if (failed) throw new ApiError('server', 'The assistant stopped with an error on the server.');
    onText(
      parts
        .join('')
        .replace(/\n\n?(d(a(t(a:?)?)?)?)?$/, '')
        .trimEnd(),
    );
    if (ended) return;
    if (done) throw new ApiError('offline', 'The reply was cut off before it finished.');
  }
}
