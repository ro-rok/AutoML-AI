// Charts are plain SVG and HTML. Colours come from the tokens: --mark for values, --imputed for filled ones, --void for missing.
import { memo, useMemo, type CSSProperties } from 'react';
import { correlation, describe, domainOf, histogram } from '../data/frame';
import { int, isMissing, num } from '../data/format';
import type { ColumnInfo, Frame } from '../data/types';
import type { EdaSummary } from '../api/client';

const vars = (v: Record<string, string | number>) => v as CSSProperties;

/** Filled values are a separate stacked segment, so an estimate never passes as a reading. */
export const Histogram = memo(function Histogram(p: {
  frame: Frame;
  column: string;
  before?: Frame | null;
  w?: number;
  h?: number;
  bins?: number;
  axis?: boolean;
}) {
  const { frame, column, w = 320, h = 120, bins = 16, axis = true } = p;
  const before = p.before?.columns.includes(column) ? p.before : null;
  const { now, was, lo, hi, top } = useMemo(() => {
    const dom = domainOf(before ? [frame, before] : [frame], column);
    const now = histogram(frame, column, bins, dom);
    const was = before ? histogram(before, column, bins, dom) : null;
    return {
      now,
      was,
      lo: dom[0],
      hi: dom[1],
      top: Math.max(1, ...now.map((b) => b.count), ...(was ?? []).map((b) => b.count)),
    };
  }, [frame, before, column, bins]);
  if (!now.length) return <p className="hint">No values to draw.</p>;
  const bw = w / bins;
  const y = (n: number) => (n / top) * (h - 6);
  const filled = now.reduce((n, b) => n + b.filled, 0);
  const total = now.reduce((n, b) => n + b.count, 0);
  return (
    <figure className="hist">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Distribution of ${column}: ${int(total)} values from ${num(lo)} to ${num(hi)}${filled ? `, ${int(filled)} of them filled in` : ''}.`}
      >
        {now.map((b, i) => {
          const a = y(b.count - b.filled);
          const q = y(b.filled);
          return (
            <g key={i}>
              <title>{`${num(b.from)} to ${num(b.to)}: ${int(b.count)} rows${b.filled ? `, ${int(b.filled)} filled` : ''}${was ? `, ${int(was[i].count)} before` : ''}`}</title>
              <rect x={i * bw + 1} y={h - a} width={bw - 2} height={a} fill="var(--mark)" />
              {q > 0 && <rect x={i * bw + 1} y={h - a - q} width={bw - 2} height={q} fill="var(--imputed)" />}
              {was && (
                <path d={`M${i * bw + 1} ${h - y(was[i].count)}h${bw - 2}`} stroke="var(--before)" strokeWidth="2" />
              )}
            </g>
          );
        })}
        <path d={`M0 ${h - 0.5}H${w}`} stroke="var(--grid)" />
      </svg>
      {axis && (
        <figcaption>
          <span>{num(lo)}</span>
          <span>{num(hi)}</span>
        </figcaption>
      )}
    </figure>
  );
});

export function CategoryBars({ info, limit = 8 }: { info: ColumnInfo; limit?: number }) {
  const shown = (info.counts ?? []).slice(0, limit);
  const max = Math.max(1, info.missing, ...shown.map(([, n]) => n));
  const rest = (info.unique ?? 0) - shown.length;
  return (
    <>
      <ul className="bars">
        {shown.map(([label, n]) => (
          <li key={label}>
            <span className="bars-l" title={label}>
              {label}
            </span>
            <span className="bars-t" aria-hidden="true">
              <i style={{ width: `${(n / max) * 100}%` }} />
            </span>
            <span className="bars-v">{int(n)}</span>
          </li>
        ))}
        {info.missing > 0 && (
          <li className="is-void">
            <span className="bars-l">∅ missing</span>
            <span className="bars-t" aria-hidden="true">
              <i style={{ width: `${(info.missing / max) * 100}%` }} />
            </span>
            <span className="bars-v">{int(info.missing)}</span>
          </li>
        )}
      </ul>
      {rest > 0 && (
        <p className="hint">
          And {int(rest)} more {rest === 1 ? 'value' : 'values'}.
        </p>
      )}
    </>
  );
}

/** Shares of each value as one bar, for a table cell. */
export function SplitBar({ info }: { info: ColumnInfo }) {
  const counts = info.counts ?? [];
  return (
    <span
      className="split"
      role="img"
      aria-label={
        [...counts.map(([k, n]) => `${k}: ${int(n)}`), ...(info.missing ? [`missing: ${int(info.missing)}`] : [])].join(
          ', ',
        ) || 'Not available'
      }
    >
      {counts.slice(0, 5).map(([k, n], i) => (
        <i key={k} style={{ flex: n, opacity: 1 - i * 0.18 }} />
      ))}
      {info.missing > 0 && <i className="v" style={{ flex: info.missing }} />}
    </span>
  );
}

const MAX_CELLS_PER_COLUMN = 400;
/** One block per column, one square per row. Holes are missing, diamonds are filled. Long tables are sampled evenly. */
export const Lattice = memo(function Lattice(p: {
  frame: Frame;
  columns?: string[];
  size?: number;
  gap?: number;
  perRow?: number;
  rowsBefore?: number;
  hidden?: boolean;
}) {
  const { frame, size = 72, gap = 10, hidden } = p;
  const all = p.columns ?? frame.columns;
  const columns = all.slice(0, 24);
  const step = Math.max(1, Math.ceil(frame.rows.length / MAX_CELLS_PER_COLUMN));
  const { groups, W, H } = useMemo(() => {
    const rows = step === 1 ? frame.rows : frame.rows.filter((_, i) => i % step === 0);
    const slots = p.rowsBefore && step === 1 ? p.rowsBefore : rows.length;
    const side = Math.ceil(Math.sqrt(Math.max(1, slots)));
    const u = size / side;
    const q = u * 0.78;
    const per = Math.min(p.perRow ?? 12, columns.length);
    const groups = columns.map((c, k) => {
      const ox = (k % per) * (size + gap);
      const oy = Math.floor(k / per) * (size + gap);
      const d = { on: '', off: '', gone: '', filled: '' };
      rows.forEach((r, j) => {
        const i = p.rowsBefore && step === 1 ? r.i : j;
        const x = +(ox + (i % side) * u).toFixed(2);
        const y = +(oy + Math.floor(i / side) * u).toFixed(2);
        const v = r.v[c];
        if (frame.filled[c]?.has(r.i)) {
          const m = +(q * 0.6).toFixed(2);
          d.filled += `M${(x + q / 2).toFixed(2)} ${(y - q * 0.1).toFixed(2)}l${m} ${m}l-${m} ${m}l-${m} -${m}z`;
        } else
          d[isMissing(v) ? 'gone' : v === false || v === 0 ? 'off' : 'on'] +=
            `M${x} ${y}h${q.toFixed(2)}v${q.toFixed(2)}h-${q.toFixed(2)}z`;
      });
      return { c, d, colour: `var(--col-${(frame.columns.indexOf(c) % 6) + 1})`, line: u * 0.14 };
    });
    return { groups, W: per * (size + gap) - gap, H: Math.ceil(columns.length / per) * (size + gap) - gap };
    // columns is derived from frame and p.columns
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, columns.join('\n'), size, gap, step, p.rowsBefore, p.perRow]);
  const missing = describe(frame)
    .filter((c) => columns.includes(c.name))
    .reduce((n, c) => n + c.missing, 0);
  const label = `${columns.length === all.length ? '' : 'First '}${columns.length} columns by ${int(frame.rows.length)} rows. ${int(missing)} missing values.${step > 1 ? ` Each square stands for about ${step} rows.` : ''}`;
  return (
    <svg
      className="lattice"
      viewBox={`-1 -1 ${W + 2} ${H + 2}`}
      {...(hidden ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
    >
      {groups.map(({ c, d, colour, line }) => (
        <g key={c}>
          <path d={d.on} fill={colour} />
          <path d={d.off} fill={colour} opacity=".38" />
          <path d={d.gone} fill="none" stroke="var(--void)" strokeWidth={line} />
          <path d={d.filled} fill="var(--imputed)" />
        </g>
      ))}
    </svg>
  );
});

export function Legend({ filled, missing, before }: { filled?: boolean; missing?: boolean; before?: boolean }) {
  return (
    <p className="legend">
      <span className="k-on">Observed</span>
      {filled && <span className="k-im">Filled in</span>}
      {missing && <span className="k-vo">Missing</span>}
      {before && <span className="k-be">Before</span>}
    </p>
  );
}

/** Where the gaps sit in a column, in file order. */
export const GapStrip = memo(function GapStrip({ frame, column }: { frame: Frame; column: string }) {
  const d = useMemo(() => {
    const seen = new Set<number>();
    frame.rows.forEach((r, i) => isMissing(r.v[column]) && seen.add(Math.round((i / frame.rows.length) * 480) / 2));
    return [...seen].map((x) => `M${x} 0v14`).join('');
  }, [frame, column]);
  return (
    <svg className="gaps" viewBox="0 0 240 14" preserveAspectRatio="none" aria-hidden="true">
      <rect width="240" height="14" fill="var(--mark)" opacity=".28" />
      <path d={d} stroke="var(--void)" strokeWidth="1" />
    </svg>
  );
});

export function CorrelationTable({ frame, summary }: { frame: Frame | null; summary: EdaSummary | null }) {
  const { columns, values, more } = useMemo(() => {
    const all = frame
      ? frame.columns.filter((c) => frame.types[c] === 'numerical')
      : (summary?.correlation_columns ?? []);
    const columns = all.slice(0, 20);
    const values = columns.map((a, i) =>
      columns.map((b, j) => (a === b ? 1 : frame ? correlation(frame, a, b) : (summary?.correlations[i]?.[j] ?? null))),
    );
    return { columns, values, more: all.length - columns.length };
  }, [frame, summary]);
  if (columns.length < 2) return <p className="blockbox">Correlation needs at least two number columns.</p>;
  return (
    <>
      <div
        className="table-wrap"
        tabIndex={0}
        role="region"
        aria-label="Correlation between number columns, scrollable"
      >
        <table className="corr">
          <caption className="vh">Correlation between number columns</caption>
          <thead>
            <tr>
              <td />
              {columns.map((c) => (
                <th scope="col" key={c}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {columns.map((a, i) => (
              <tr key={a}>
                <th scope="row">{a}</th>
                {values[i].map((v, j) => (
                  <td
                    key={columns[j]}
                    className={v !== null && v < 0 ? 'neg' : 'pos'}
                    style={vars({ '--k': v === null ? 0 : Math.min(1, Math.abs(v)).toFixed(2) })}
                  >
                    {v === null ? '—' : v.toFixed(2)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        Calculated from rows where both values are present. Near 1 or −1 means the columns move together. It does not
        show cause.
        {more > 0 && ` Showing the first 20 number columns of ${int(more + 20)}.`}
      </p>
    </>
  );
}

export function Confusion({ matrix, caption }: { matrix: number[][]; caption: string }) {
  const max = Math.max(1, ...matrix.flat());
  const two = matrix.length === 2;
  const words = [
    ['correct', 'false alarm'],
    ['missed', 'correct'],
  ];
  return (
    <div
      className="table-wrap is-plain"
      tabIndex={0}
      role="region"
      aria-label={`${caption}: right and wrong predictions`}
    >
      <table className="conf">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <td />
            {matrix.map((_, j) => (
              <th scope="col" key={j}>
                Predicted {j}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {matrix.map((row, i) => (
            <tr key={i}>
              <th scope="row">Actual {i}</th>
              {row.map((n, j) => (
                <td key={j} className={i === j ? 'ok' : 'bad'} style={vars({ '--k': (n / max).toFixed(2) })}>
                  <b>{int(n)}</b>
                  <small>{two ? words[i][j] : i === j ? 'correct' : 'wrong'}</small>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
