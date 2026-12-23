import { type ReactNode, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { describeOp } from '../data/catalog';
import { int, num, TYPE_LABEL } from '../data/format';
import type { ColumnInfo, Frame } from '../data/types';
import { useAssistant } from '../state/assistant';
import { useWorkspace } from '../state/workspace';
import { CategoryBars, Histogram, Lattice } from '../ui/charts';
import { Icon } from '../ui/Icon';
import { focusComposer, useEditable } from './hooks';

/** Page title. It takes focus when the page changes, so keyboard and screen reader users start at the top. */
export function Head({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const { key } = useLocation();
  const arrived = useRef(key === 'default');
  useEffect(() => {
    document.title = `${title} · AutomatedML AI`;
  }, [title]);
  useEffect(() => {
    if (!arrived.current) ref.current?.focus({ preventScroll: true });
    arrived.current = true;
  }, []);
  return (
    <header className="ph">
      <div>
        <h1 tabIndex={-1} ref={ref}>
          {title}
        </h1>
        {children && <p>{children}</p>}
      </div>
      {action && <div className="ph-a">{action}</div>}
    </header>
  );
}

export const Go = ({
  to,
  children,
  primary,
  small,
}: {
  to: string;
  children: ReactNode;
  primary?: boolean;
  small?: boolean;
}) => (
  <Link className={`btn ${primary ? 'is-primary' : ''} ${small ? 'is-sm' : ''}`} to={to}>
    {children}
  </Link>
);

/** A control that explains itself instead of disappearing: it stays focusable while it is off. */
export function Button(p: {
  onClick: () => void;
  children: ReactNode;
  primary?: boolean;
  quiet?: boolean;
  small?: boolean;
  off?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      className={`btn ${p.primary ? 'is-primary' : ''} ${p.quiet ? 'is-quiet' : ''} ${p.small ? 'is-sm' : ''}`}
      aria-disabled={p.off || undefined}
      aria-label={p.label}
      onClick={() => !p.off && p.onClick()}
    >
      {p.children}
    </button>
  );
}

export function NeedData({ title }: { title: string }) {
  return (
    <>
      <Head title={title} />
      <section className="blockbox">
        <h2>Open a dataset first</h2>
        <p>Upload a CSV or XLSX file, or try one of the samples.</p>
        <div className="row">
          <Go to="/upload" primary>
            Go to Upload
          </Go>
        </div>
      </section>
    </>
  );
}

export function RowsNote() {
  const { rowsState, fileName } = useWorkspace();
  if (rowsState === 'loading')
    return (
      <p className="blockbox" role="status">
        Reading the rows…
      </p>
    );
  return (
    <p className="blockbox">
      The rows are not shown here.{' '}
      {fileName.toLowerCase().endsWith('.xlsx')
        ? 'Excel files with missing values are read on the server only.'
        : 'This table is too large to draw in the browser.'}{' '}
      Column details and every step still work.
    </p>
  );
}

export function AskAbout({ column }: { column: string }) {
  const { attach, setOpen } = useAssistant();
  return (
    <button
      type="button"
      className="btn is-sm is-quiet"
      onClick={() => (attach(column), setOpen(true), focusComposer())}
    >
      <Icon name="chat" /> Ask about {column}
    </button>
  );
}

/** One column drawn as a block, in the colour it has everywhere else. */
export const ColumnBlock = ({ frame, column, rowsBefore }: { frame: Frame; column: string; rowsBefore?: number }) => (
  <div className="cry">
    <Lattice frame={frame} columns={[column]} size={120} rowsBefore={rowsBefore} />
  </div>
);

export function ColumnPanel({
  info,
  frame,
  rows,
  target,
}: {
  info: ColumnInfo;
  frame: Frame | null;
  rows: number;
  target: string | null;
}) {
  const filled = frame?.filled[info.name]?.size ?? 0;
  const facts: [string, string][] =
    info.mean !== undefined
      ? [
          ['Mean', num(info.mean)],
          ['Median', num(info.median)],
          ['Std deviation', num(info.std)],
          ['Range', `${num(info.min)} to ${num(info.max)}`],
          ['Middle half', `${num(info.q25)} to ${num(info.q75)}`],
          ['Skew', num(info.skew)],
        ]
      : [
          ...(info.mode !== undefined ? ([['Most common', String(info.mode)]] as [string, string][]) : []),
          ...(info.unique !== null ? ([['Distinct values', int(info.unique)]] as [string, string][]) : []),
        ];
  const numeric = info.type === 'numerical';
  return (
    <section className="insp" aria-label={`Column ${info.name}`}>
      <div className="insp-h">
        <h2 className="mono">{info.name}</h2>
        <span>
          {TYPE_LABEL[info.type]}
          {info.name === target ? ', target' : ''}
        </span>
      </div>
      {frame && numeric ? (
        <div className="insp-c">
          <ColumnBlock frame={frame} column={info.name} />
          <div>
            <Histogram frame={frame} column={info.name} w={200} h={104} />
          </div>
        </div>
      ) : info.counts?.length ? (
        <CategoryBars info={info} />
      ) : null}
      <dl className="kv">
        <div>
          <dt>Missing</dt>
          <dd className={info.missing ? 'warn' : ''}>
            {info.missing
              ? `${int(info.missing)} of ${int(rows)} (${((info.missing / rows) * 100).toFixed(1)}%)`
              : 'None'}
          </dd>
        </div>
        {filled > 0 && (
          <div>
            <dt>Filled in</dt>
            <dd className="warn">{int(filled)}</dd>
          </div>
        )}
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {numeric && Math.abs(info.skew ?? 0) > 1 && (
        <p className="hint">The values are skewed, so the median describes a typical row better than the mean.</p>
      )}
      <div className="row">
        {info.missing > 0 && (
          <Go to={`/clean?col=${encodeURIComponent(info.name)}`} small>
            Clean this column
          </Go>
        )}
        <AskAbout column={info.name} />
      </div>
    </section>
  );
}

/** The steps already applied on the server, with a way back. */
export function AppliedSteps() {
  const { ops, undo, busy } = useWorkspace();
  const editable = useEditable();
  if (!ops.length) return null;
  return (
    <section className="insp" aria-label="Applied steps">
      <div className="insp-h">
        <h2>Applied steps</h2>
        <span>{ops.length}</span>
      </div>
      <ol className="applied">
        {ops.map((op, i) => (
          <li key={i}>{describeOp(op)}</li>
        ))}
      </ol>
      <div className="row">
        <Button small off={!editable} onClick={() => void undo(ops.slice(0, -1))}>
          <Icon name="undo" /> {busy === 'undo' ? 'Undoing…' : 'Undo last'}
        </Button>
        {ops.length > 1 && (
          <Button small quiet off={!editable} onClick={() => void undo([])}>
            Undo all
          </Button>
        )}
      </div>
    </section>
  );
}
