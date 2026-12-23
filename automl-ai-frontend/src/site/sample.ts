// The homepage draws a real table: 400 synthetic rows, taken through the same steps the app offers.
import { runOps } from '../data/frame';
import type { Cell, ColumnType, Frame, Op } from '../data/types';
import raw from './sample.json';

const TYPES: Record<string, ColumnType> = {
  age: 'numerical',
  income: 'numerical',
  score: 'numerical',
  city: 'categorical',
  segment: 'categorical',
  target: 'numerical',
};
const source: Frame = {
  columns: raw.columns,
  types: TYPES,
  filled: {},
  rows: (raw.rows as Cell[][]).map((r, i) => ({ i, v: Object.fromEntries(raw.columns.map((c, k) => [c, r[k]])) })),
};
const CLEAN: Op[] = [
  { kind: 'clean', column: 'age', strategy: 'fill_mean' },
  { kind: 'clean', column: 'income', strategy: 'fill_mean' },
  { kind: 'clean', column: 'city', strategy: 'fill_mode' },
  { kind: 'clean', column: 'segment', strategy: 'fill_mode' },
];
const SHAPE: Op[] = [
  { kind: 'transform', type: 'encoding', method: 'onehot', columns: ['city', 'segment'] },
  { kind: 'transform', type: 'scaling', method: 'standard', columns: ['age', 'income', 'score'] },
];
const after = (ops: Op[], f: Frame) => {
  const r = runOps(ops, f);
  if (!r.ok) throw new Error(r.error);
  return r.frame;
};
const clean = after(CLEAN, source);
/** The file, the file with its gaps filled, and the encoded and scaled table. */
export const FRAMES: Frame[] = [source, clean, after(SHAPE, clean)];
export const BASE = source.columns;
export const EXAMPLE = { row: 7, column: 'income' };
