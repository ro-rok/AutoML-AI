// Pure table operations, run on the rows held in this browser. They mirror what the server does with pandas,
// so a method's effect can be shown at once. The server stays the source of truth: its row count is compared after every step.
import { isMissing } from './format';
import type { Cell, CleanOp, ColumnInfo, ColumnType, Frame, Op, Row, TransformOp } from './types';

export const present = (f: Frame, c: string): Exclude<Cell, null>[] => {
  const out: Exclude<Cell, null>[] = [];
  for (const r of f.rows) if (!isMissing(r.v[c])) out.push(r.v[c] as Exclude<Cell, null>);
  return out;
};
export const numbers = (f: Frame, c: string) => present(f, c).filter((v): v is number => typeof v === 'number');

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const variance = (xs: number[], ddof = 0) => {
  const m = mean(xs);
  return xs.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, xs.length - ddof);
};
const quantile = (sorted: number[], q: number) => {
  const p = (sorted.length - 1) * q;
  const lo = Math.floor(p);
  return sorted[lo] + ((sorted[lo + 1] ?? sorted[lo]) - sorted[lo]) * (p - lo);
};
const compare = (a: Cell, b: Cell) =>
  typeof a === 'number' && typeof b === 'number' ? a - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
const range = (xs: number[]): [number, number] => {
  let lo = Infinity;
  let hi = -Infinity;
  for (const x of xs) {
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  }
  return [lo, hi];
};
export function skewness(xs: number[]) {
  const n = xs.length;
  const m = mean(xs);
  const m2 = variance(xs);
  if (!m2 || n < 3) return 0;
  return (Math.sqrt(n * (n - 1)) / (n - 2)) * (xs.reduce((a, x) => a + (x - m) ** 3, 0) / n / m2 ** 1.5);
}
function tally(xs: Cell[]) {
  const m = new Map<Cell, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return m;
}
/** Most common value. Ties go to the smallest, as pandas does. */
function modeOf(counts: Map<Cell, number>): Cell {
  let best: Cell = null;
  let n = 0;
  for (const [v, k] of counts) if (k > n || (k === n && compare(v, best) < 0)) [best, n] = [v, k];
  return best;
}

const infoCache = new WeakMap<Frame, ColumnInfo[]>();
export function describe(f: Frame): ColumnInfo[] {
  const hit = infoCache.get(f);
  if (hit) return hit;
  const out = f.columns.map((name): ColumnInfo => {
    const values = present(f, name);
    const counts = tally(values);
    const type = f.types[name];
    const base = { name, type, missing: f.rows.length - values.length, unique: counts.size, mode: modeOf(counts) };
    const xs =
      type === 'numerical' ? values.filter((v): v is number => typeof v === 'number').sort((a, b) => a - b) : [];
    const top = counts.size <= 20 || type !== 'numerical' ? [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10) : [];
    const info: ColumnInfo = { ...base, counts: top.map(([v, n]) => [String(v), n]) };
    if (!xs.length) return info;
    return {
      ...info,
      mean: mean(xs),
      median: quantile(xs, 0.5),
      std: Math.sqrt(variance(xs, 1)),
      min: xs[0],
      max: xs[xs.length - 1],
      q25: quantile(xs, 0.25),
      q75: quantile(xs, 0.75),
      skew: skewness(xs),
    };
  });
  infoCache.set(f, out);
  return out;
}

export interface Bin {
  from: number;
  to: number;
  count: number;
  filled: number;
}
export function histogram(f: Frame, c: string, bins = 16, domain?: [number, number]): Bin[] {
  const xs = numbers(f, c);
  if (!xs.length) return [];
  const [lo, hi] = domain ?? range(xs);
  const w = (hi - lo) / bins || 1;
  const out = Array.from({ length: bins }, (_, i) => ({ from: lo + i * w, to: lo + (i + 1) * w, count: 0, filled: 0 }));
  for (const r of f.rows) {
    const v = r.v[c];
    if (typeof v !== 'number') continue;
    const b = out[Math.max(0, Math.min(bins - 1, Math.floor((v - lo) / w)))];
    b.count++;
    if (f.filled[c]?.has(r.i)) b.filled++;
  }
  return out;
}
export const domainOf = (frames: Frame[], c: string): [number, number] => range(frames.flatMap((f) => numbers(f, c)));

/** Pearson correlation on the rows where both values are present. */
export function correlation(f: Frame, a: string, b: string): number | null {
  const x: number[] = [];
  const y: number[] = [];
  for (const r of f.rows) {
    const p = r.v[a];
    const q = r.v[b];
    if (typeof p === 'number' && typeof q === 'number') {
      x.push(p);
      y.push(q);
    }
  }
  if (x.length < 3) return null;
  const mx = mean(x);
  const my = mean(y);
  let n = 0;
  let dx = 0;
  let dy = 0;
  x.forEach((v, i) => {
    n += (v - mx) * (y[i] - my);
    dx += (v - mx) ** 2;
    dy += (y[i] - my) ** 2;
  });
  return dx && dy ? n / Math.sqrt(dx * dy) : null;
}

export interface Totals {
  rows: number;
  columns: number;
  missing: number;
  filled: number;
}
export const totals = (f: Frame): Totals => ({
  rows: f.rows.length,
  columns: f.columns.length,
  missing: describe(f).reduce((n, c) => n + c.missing, 0),
  filled: Object.values(f.filled).reduce((n, s) => n + s.size, 0),
});

export type OpResult =
  | { ok: true; frame: Frame; value: Cell; affected: number; notes: string[] }
  | { ok: false; error: string; needsClean?: boolean };
const fail = (error: string, needsClean = false): OpResult => ({ ok: false, error, needsClean });

export function runClean(op: CleanOp, f: Frame): OpResult {
  const c = op.column;
  if (!f.columns.includes(c)) return fail(`${c} is no longer in the table.`);
  const numeric = f.types[c] === 'numerical';
  if (op.strategy === 'fill_constant') {
    if (op.fill_value === undefined || String(op.fill_value).trim() === '')
      return fail('Enter the value to fill with.');
    if (numeric && !Number.isFinite(Number(op.fill_value)))
      return fail(`${c} holds numbers, so the value must be a number.`);
  }
  const gaps = new Set(f.rows.filter((r) => isMissing(r.v[c])).map((r) => r.i));
  let rows: Row[];
  let value: Cell = null;
  if (op.strategy === 'drop_rows') rows = f.rows.filter((r) => !gaps.has(r.i));
  else if (op.strategy === 'forward_fill' || op.strategy === 'backward_fill') {
    const back = op.strategy === 'backward_fill';
    let last: Cell = null;
    const order = back ? [...f.rows].reverse() : f.rows;
    rows = order.map((r) => {
      if (!gaps.has(r.i)) {
        last = r.v[c];
        return r;
      }
      return { i: r.i, v: { ...r.v, [c]: last } };
    });
    if (back) rows.reverse();
  } else {
    const info = describe(f).find((x) => x.name === c)!;
    if (op.strategy === 'fill_mean') value = info.mean ?? null;
    else if (op.strategy === 'fill_median') value = info.median ?? null;
    else if (op.strategy === 'fill_mode') value = info.mode ?? null;
    else value = numeric ? Number(op.fill_value) : String(op.fill_value);
    rows = f.rows.map((r) => (gaps.has(r.i) ? { i: r.i, v: { ...r.v, [c]: value } } : r));
  }
  const filled = { ...f.filled };
  if (op.strategy !== 'drop_rows') {
    const done = rows.filter((r) => gaps.has(r.i) && !isMissing(r.v[c])).map((r) => r.i);
    filled[c] = new Set([...(filled[c] ?? []), ...done]);
  }
  return { ok: true, frame: { ...f, rows, filled }, value, affected: gaps.size, notes: [] };
}

/** Methods this file can reproduce. The rest are previewed by the server alone. */
export const canCompute = (op: Op) =>
  op.kind === 'clean' || (op.type !== 'class_balancing' && !['boxcox', 'yeojohnson'].includes(op.method));

export function runTransform(op: TransformOp, f: Frame): OpResult {
  if (!canCompute(op)) return fail('This method is worked out by the server.');
  const cols = op.columns.filter((c) => f.columns.includes(c));
  if (!cols.length) return fail('Choose at least one column.');
  const gaps = describe(f).filter((c) => cols.includes(c.name) && c.missing);
  if (gaps.length && !(op.type === 'encoding' && op.method !== 'ordinal'))
    return fail(
      `${gaps.map((g) => g.name).join(', ')} still ${gaps.length === 1 ? 'has' : 'have'} missing values. Clean them first.`,
      true,
    );
  if (gaps.length)
    return fail(
      `${gaps.map((g) => g.name).join(', ')} still has missing values, and encoding would treat a gap as a value. Clean it first.`,
      true,
    );
  let columns = [...f.columns];
  const types: Record<string, ColumnType> = { ...f.types };
  const filled = { ...f.filled };
  const notes: string[] = [];
  const maps: Record<string, (v: Cell) => Cell> = {};
  const hot: Record<string, string[]> = {};
  for (const c of cols) {
    if (op.type === 'encoding') {
      const levels = [...tally(present(f, c)).keys()].sort(compare);
      if (op.method === 'onehot') {
        hot[c] = levels.slice(1).map(String);
        notes.push(`${c}: “${levels[0]}” becomes the baseline, so it has no column of its own.`);
      } else if (op.method === 'binary') {
        const yes = present(f, c).filter((v) => v === 'yes').length;
        maps[c] = (v) => (v === 'yes' ? 1 : 0);
        notes.push(
          yes ? `${c}: “yes” becomes 1, everything else 0.` : `${c} has no value “yes”, so every row would become 0.`,
        );
        types[c] = 'numerical';
      } else {
        const index = new Map(levels.map((v, i) => [v, i]));
        maps[c] = (v) => index.get(v) ?? null;
        const shown = levels
          .slice(0, 6)
          .map((v, i) => `${v} = ${i}`)
          .join(', ');
        notes.push(`${c}: ${shown}${levels.length > 6 ? `, and ${levels.length - 6} more` : ''}.`);
        types[c] = 'numerical';
      }
      continue;
    }
    const info = describe(f).find((x) => x.name === c)!;
    const { mean: m = 0, median: md = 0, min = 0, max = 0, q25 = 0, q75 = 0 } = info;
    const xs = numbers(f, c);
    const sd = Math.sqrt(variance(xs)) || 1;
    const top = Math.max(Math.abs(min), Math.abs(max)) || 1;
    const by: Record<string, (v: number) => number> = {
      log: (v) => Math.log1p(Math.max(0, v)),
      sqrt: (v) => Math.sqrt(Math.max(0, v)),
      standard: (v) => (v - m) / sd,
      minmax: (v) => (v - min) / (max - min || 1),
      robust: (v) => (v - md) / (q75 - q25 || 1),
      maxabs: (v) => v / top,
    };
    const fn = by[op.method];
    maps[c] = (v) => (typeof v === 'number' ? fn(v) : v);
    if (op.type === 'skew_correction')
      notes.push(`${c}: skew goes from ${skewness(xs).toFixed(2)} to ${skewness(xs.map(fn)).toFixed(2)}.`);
  }
  const hotCols = Object.keys(hot);
  const rows = f.rows.map((r) => {
    const v = { ...r.v };
    for (const c in maps) v[c] = maps[c](v[c]);
    for (const c of hotCols) {
      for (const level of hot[c]) v[`${c}_${level}`] = String(r.v[c]) === level;
      delete v[c];
    }
    return { i: r.i, v };
  });
  for (const c of hotCols) {
    const names = hot[c].map((l) => `${c}_${l}`);
    columns = [...columns.filter((x) => x !== c), ...names];
    delete types[c];
    for (const n of names) {
      types[n] = 'boolean';
      if (filled[c]) filled[n] = filled[c];
    }
    delete filled[c];
  }
  return { ok: true, frame: { columns, types, rows, filled }, value: null, affected: rows.length, notes };
}

export const runOp = (op: Op, f: Frame) => (op.kind === 'clean' ? runClean(op, f) : runTransform(op, f));
/** Applies operations in order. Stops at the first one that cannot be worked out here. */
export function runOps(ops: Op[], f: Frame): OpResult {
  let out: OpResult = { ok: true, frame: f, value: null, affected: 0, notes: [] };
  for (const op of ops) {
    out = runOp(op, out.ok ? out.frame : f);
    if (!out.ok) return out;
  }
  return out;
}
