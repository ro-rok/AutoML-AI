// Reads a CSV in the browser so rows, gaps and distributions can be drawn without asking the server for them.
// The result is only used if it matches the server's own reading of the file: same rows, same columns, same gaps.
import type { Cell, Frame, Row, SchemaColumn } from './types';

const MAX_BYTES = 30 * 1024 * 1024;
const MAX_CELLS = 1_200_000;
/** The strings pandas reads as missing by default. */
const NA = new Set([
  '',
  '#N/A',
  '#N/A N/A',
  '#NA',
  '-1.#IND',
  '-1.#QNAN',
  '-NaN',
  '-nan',
  '1.#IND',
  '1.#QNAN',
  '<NA>',
  'N/A',
  'NA',
  'NULL',
  'NaN',
  'None',
  'n/a',
  'nan',
  'null',
]);

export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const endRow = () => {
    row.push(field);
    if (row.length > 1 || field !== '') out.push(row);
    row = [];
    field = '';
  };
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else field += ch;
  }
  if (field !== '' || row.length) endRow();
  return out;
}

export async function readFrame(
  file: Blob,
  name: string,
  schema: SchemaColumn[],
  rowCount: number,
): Promise<Frame | null> {
  if (!name.toLowerCase().endsWith('.csv') || file.size > MAX_BYTES || rowCount * schema.length > MAX_CELLS)
    return null;
  const lines = parseCsv(await file.text());
  lines.shift();
  if (lines.length !== rowCount) return null;
  const columns = schema.map((s) => s.column);
  const missing = columns.map(() => 0);
  const rows: Row[] = [];
  for (let i = 0; i < lines.length; i++) {
    const v: Record<string, Cell> = {};
    if (lines[i].length > columns.length) return null;
    for (let k = 0; k < columns.length; k++) {
      const raw = lines[i][k] ?? '';
      if (NA.has(raw)) {
        missing[k]++;
        v[columns[k]] = null;
      } else if (schema[k].inferred_type === 'numerical') {
        const n = Number(raw);
        if (Number.isNaN(n)) return null;
        v[columns[k]] = n;
      } else v[columns[k]] = schema[k].inferred_type === 'boolean' ? raw.toLowerCase() === 'true' : raw;
    }
    rows.push({ i, v });
  }
  if (schema.some((s, k) => s.null_count !== missing[k])) return null;
  return { columns, types: Object.fromEntries(schema.map((s) => [s.column, s.inferred_type])), rows, filled: {} };
}
