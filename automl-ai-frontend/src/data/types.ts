export type Cell = string | number | boolean | null;
export type ColumnType = 'numerical' | 'categorical' | 'boolean' | 'datetime' | 'unknown';

/** `i` is the row number in the uploaded file, so a row keeps its identity after others are dropped. */
export interface Row {
  i: number;
  v: Record<string, Cell>;
}

/** A table held in the browser. `filled` lists the rows whose value in a column was filled in, not observed. */
export interface Frame {
  columns: string[];
  types: Record<string, ColumnType>;
  rows: Row[];
  filled: Record<string, Set<number>>;
}

/** One entry of the `schema` array the server returns after an upload. */
export interface SchemaColumn {
  column: string;
  dtype: string;
  inferred_type: ColumnType;
  null_count: number;
  sample_values: Cell[];
}

/** What a screen needs to know about a column, whether it came from the browser's rows or from the server. */
export interface ColumnInfo {
  name: string;
  type: ColumnType;
  missing: number;
  unique: number | null;
  mode?: Cell;
  counts?: [string, number][];
  mean?: number;
  median?: number;
  std?: number;
  min?: number;
  max?: number;
  q25?: number;
  q75?: number;
  skew?: number;
}

export type CleanStrategy =
  'drop_rows' | 'fill_mean' | 'fill_median' | 'fill_mode' | 'fill_constant' | 'forward_fill' | 'backward_fill';
export type TransformType = 'skew_correction' | 'encoding' | 'scaling' | 'class_balancing';

export interface CleanOp {
  kind: 'clean';
  column: string;
  strategy: CleanStrategy;
  fill_value?: string | number;
}
export interface TransformOp {
  kind: 'transform';
  type: TransformType;
  method: string;
  columns: string[];
}
export type Op = CleanOp | TransformOp;

export interface TrainingResult {
  model_id: string;
  model_name: string;
  model_type: string;
  metrics: Record<string, number>;
  confusion_matrix: number[][] | null;
  training_time: number;
  trained_at: string;
}
export interface TrainingJob {
  job_id: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  progress: number;
  current_model: string | null;
  current_iteration: number;
  total_iterations: number;
  results?: TrainingResult[];
  error?: { message: string; suggested_action: string } | null;
}
