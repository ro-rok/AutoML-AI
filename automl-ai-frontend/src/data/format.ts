import type { Cell } from './types';

export const isMissing = (v: Cell | undefined): v is null | undefined =>
  v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v));

export const int = (n: number) => Number(n).toLocaleString('en-US');
export const plural = (n: number, one: string, many = `${one}s`) => `${int(n)} ${n === 1 ? one : many}`;

/** Numbers for people. A missing value is always spelled out, never shown as 0 or left blank. */
export function num(v: Cell | undefined, digits = 2): string {
  if (isMissing(v)) return '∅ missing';
  if (typeof v !== 'number') return String(v);
  if (Number.isInteger(v)) return Math.abs(v) >= 1e4 ? int(v) : String(v);
  const abs = Math.abs(v);
  if (abs >= 1e4) return v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  if (abs > 0 && abs < 0.005) return abs < 1e-9 ? '0.00' : v.toPrecision(2);
  return v.toFixed(digits);
}
export const cell = (v: Cell | undefined) => (typeof v === 'boolean' ? (v ? 'true' : 'false') : num(v));
export const bytes = (n: number) =>
  n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

export const TYPE_LABEL: Record<string, string> = {
  numerical: 'number',
  categorical: 'text',
  boolean: 'true/false',
  datetime: 'date',
  unknown: 'unknown',
};
