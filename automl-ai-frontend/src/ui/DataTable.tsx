import { useMemo, useState, type ReactNode } from 'react';
import { cell, int, isMissing, TYPE_LABEL } from '../data/format';
import { describe } from '../data/frame';
import type { Frame, Row } from '../data/types';
import { Icon } from './Icon';

export type RowFilter = 'all' | 'gaps' | 'filled' | 'changed';
interface Props {
  frame: Frame;
  /** Shows the old value beside each new one, and the rows that would be removed. */
  before?: Frame | null;
  columns?: string[];
  filter?: RowFilter;
  column?: string | null;
  target?: string | null;
  size?: number;
  label: string;
  title?: ReactNode;
  onColumn?: (column: string) => void;
}
type Line = Row & { gone?: boolean };
const MAX_COLUMNS = 40;

export function DataTable({
  frame,
  before = null,
  columns: wanted,
  filter = 'all',
  column = null,
  target,
  size = 12,
  label,
  title,
  onColumn,
}: Props) {
  const all = wanted ?? frame.columns;
  const columns = all.slice(0, MAX_COLUMNS);
  const was = useMemo(() => before && new Map(before.rows.map((r) => [r.i, r.v])), [before]);
  const lines = useMemo<Line[]>(() => {
    const scope = column && frame.columns.includes(column) ? [column] : frame.columns;
    if (filter === 'gaps') return frame.rows.filter((r) => scope.some((c) => isMissing(r.v[c])));
    if (filter === 'filled') return frame.rows.filter((r) => scope.some((c) => frame.filled[c]?.has(r.i)));
    if (filter !== 'changed' || !before || !was) return frame.rows;
    const kept = new Set(frame.rows.map((r) => r.i));
    const gone: Line[] = before.rows.filter((r) => !kept.has(r.i)).map((r) => ({ ...r, gone: true }));
    const changed = frame.rows.filter((r) => scope.some((c) => was.get(r.i)?.[c] !== r.v[c]));
    return [...gone, ...changed].sort((a, b) => a.i - b.i);
  }, [frame, before, was, filter, column]);

  // A new list starts at its first page.
  const [at, setAt] = useState({ lines, page: 0 });
  const pages = Math.max(1, Math.ceil(lines.length / size));
  const page = at.lines === lines ? Math.min(at.page, pages - 1) : 0;
  const go = (n: number) => n >= 0 && n < pages && setAt({ lines, page: n });
  const view = lines.slice(page * size, (page + 1) * size);
  const missing = useMemo(() => new Map(describe(frame).map((c) => [c.name, c.missing])), [frame]);

  return (
    <>
      <div className="tbar">
        {title ?? <span />}
        <nav className="pager" aria-label={`Pages: ${label}`}>
          <button type="button" onClick={() => go(page - 1)} aria-disabled={page === 0} aria-label="Previous rows">
            <Icon name="left" />
          </button>
          <span>
            {lines.length
              ? `${int(page * size + 1)}–${int(Math.min(lines.length, (page + 1) * size))} of ${int(lines.length)}`
              : '0 rows'}
          </span>
          <button type="button" onClick={() => go(page + 1)} aria-disabled={page >= pages - 1} aria-label="Next rows">
            <Icon name="right" />
          </button>
        </nav>
      </div>
      <div className="table-wrap" tabIndex={0} role="region" aria-label={`${label}, scrollable`}>
        <table className="data">
          <caption className="vh">{label}. Rows are numbered from 0.</caption>
          <thead>
            <tr>
              <th scope="col" className="rn">
                Row
              </th>
              {columns.map((c) => {
                const inside = (
                  <>
                    <span>{c}</span>
                    <small>
                      {c === target ? 'target' : TYPE_LABEL[frame.types[c]]}
                      {!!missing.get(c) && (
                        <>
                          {' '}
                          · <b>{int(missing.get(c)!)} missing</b>
                        </>
                      )}
                    </small>
                  </>
                );
                return (
                  <th
                    scope="col"
                    key={c}
                    className={`${frame.types[c] === 'numerical' ? 'n' : ''} ${c === column ? 'is-col' : ''}`}
                  >
                    {onColumn ? (
                      <button type="button" className="colhead" aria-pressed={c === column} onClick={() => onColumn(c)}>
                        {inside}
                      </button>
                    ) : (
                      <div className="colhead">{inside}</div>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {view.map((r) =>
              r.gone ? (
                <tr key={r.i} className="is-dropped">
                  <th scope="row" className="rn">
                    {r.i}
                  </th>
                  <td colSpan={columns.length}>
                    Removed.{' '}
                    {columns
                      .slice(0, 8)
                      .filter((c) => c in r.v)
                      .map((c) => `${c}: ${cell(r.v[c])}`)
                      .join(' · ')}
                  </td>
                </tr>
              ) : (
                <tr key={r.i}>
                  <th scope="row" className="rn">
                    {r.i}
                  </th>
                  {columns.map((c) => (
                    <Value key={c} frame={frame} row={r} column={c} on={c === column} old={was?.get(r.i)} />
                  ))}
                </tr>
              ),
            )}
            {!view.length && (
              <tr>
                <td className="none" colSpan={columns.length + 1}>
                  No rows to show.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {all.length > columns.length && (
        <p className="hint">
          Showing {MAX_COLUMNS} of {int(all.length)} columns.
        </p>
      )}
    </>
  );
}

function Value({
  frame,
  row,
  column: c,
  on,
  old,
}: {
  frame: Frame;
  row: Row;
  column: string;
  on: boolean;
  old?: Row['v'];
}) {
  const v = row.v[c];
  const filled = frame.filled[c]?.has(row.i);
  const changed = old && c in old && old[c] !== v;
  const cls = [
    frame.types[c] === 'numerical' && 'n',
    isMissing(v) && 'is-missing',
    filled && 'is-imputed',
    on && 'is-col',
  ]
    .filter(Boolean)
    .join(' ');
  if (!changed)
    return (
      <td className={cls}>
        {cell(v)}
        {filled && <span className="vh"> (filled)</span>}
      </td>
    );
  return (
    <td className={cls}>
      <del>
        <span className="vh">was </span>
        {cell(old[c])}
      </del>{' '}
      <ins>
        <span className="vh">now </span>
        {cell(v)}
      </ins>
    </td>
  );
}
