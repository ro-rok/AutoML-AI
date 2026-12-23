import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, toApiError } from '../api/client';
import { strategiesFor, strategyLabel, suggestStrategy } from '../data/catalog';
import { int, num, plural, TYPE_LABEL } from '../data/format';
import { describe, runClean } from '../data/frame';
import type { CleanOp, CleanStrategy, ColumnInfo, Frame } from '../data/types';
import { missingTotal, withGaps } from '../state/selectors';
import { useWorkspace } from '../state/workspace';
import { announce } from '../ui/announce';
import { GapStrip, Histogram, Lattice, Legend } from '../ui/charts';
import { DataTable } from '../ui/DataTable';
import { Icon } from '../ui/Icon';
import { useEditable } from './hooks';
import { AppliedSteps, AskAbout, Button, ColumnBlock, Go, Head, NeedData, RowsNote } from './parts';

/** The value a method would write, or what it does when there is no single value. */
function fillValue(op: CleanOp, frame: Frame | null, c: ColumnInfo): string {
  if (op.strategy === 'drop_rows')
    return frame ? `${int(frame.rows.length - c.missing)} rows left` : `${int(c.missing)} rows go`;
  if (op.strategy === 'forward_fill' || op.strategy === 'backward_fill') return 'Varies';
  if (op.strategy === 'fill_constant')
    return op.fill_value === undefined || op.fill_value === '' ? '' : num(op.fill_value);
  const v = op.strategy === 'fill_mean' ? c.mean : op.strategy === 'fill_median' ? c.median : c.mode;
  return v === undefined || v === null ? '' : num(v);
}

/** Copying from a neighbouring row does not work on every version of the server, so it is tried there before it can be planned. */
function useServerCheck(op: CleanOp | null): string {
  const sessionId = useWorkspace((s) => s.sessionId);
  const key = op?.strategy === 'forward_fill' || op?.strategy === 'backward_fill' ? JSON.stringify(op) : '';
  const [answer, setAnswer] = useState({ key: '', text: '' });
  useEffect(() => {
    if (!key || !sessionId) return;
    const ctl = new AbortController();
    api
      .tryClean(sessionId, JSON.parse(key), ctl.signal)
      .then(() => setAnswer({ key, text: '' }))
      .catch((e) => {
        if (ctl.signal.aborted) return;
        const err = toApiError(e);
        setAnswer({
          key,
          text: err.kind === 'server' ? 'The server cannot do this one right now. Choose another method.' : err.message,
        });
      });
    return () => ctl.abort();
  }, [key, sessionId]);
  return !key ? '' : answer.key === key ? answer.text : CHECKING;
}
const CHECKING = 'Checking that the server can do this…';

function Method({
  column,
  draft,
  setDraft,
}: {
  column: ColumnInfo;
  draft: CleanOp | null;
  setDraft: (op: CleanOp | null) => void;
}) {
  const { frame, plan, addToPlan, removeFromPlan } = useWorkspace();
  const editable = useEditable();
  const planned = plan.find((o): o is CleanOp => o.kind === 'clean' && o.column === column.name) ?? null;
  const current = draft ?? planned;
  const result = useMemo(() => (current && frame ? runClean(current, frame) : null), [current, frame]);
  const numeric = column.type === 'numerical';
  const suggested = suggestStrategy(column);
  const constant = current?.strategy === 'fill_constant';
  const emptyConstant = constant && String(current.fill_value ?? '').trim() === '';
  const badNumber = constant && !emptyConstant && numeric && !Number.isFinite(Number(current.fill_value));
  const problem = badNumber
    ? `${column.name} holds numbers, so this must be a number.`
    : result && !result.ok && !emptyConstant
      ? result.error
      : '';
  const check = useServerCheck(draft);
  const choose = (strategy: CleanStrategy) =>
    setDraft({
      kind: 'clean',
      column: column.name,
      strategy,
      ...(strategy === 'fill_constant' ? { fill_value: '' } : {}),
    });
  const add = () => {
    const op = constant && numeric ? { ...current, fill_value: Number(current.fill_value) } : current!;
    addToPlan(op);
    setDraft(null);
    announce('Added to the plan. Not applied yet.');
  };
  const after = result?.ok ? describe(result.frame).find((c) => c.name === column.name) : null;
  return (
    <section className="insp method" aria-label={`Method for ${column.name}`}>
      <div className="insp-h">
        <h2>
          Fill <span className="mono">{column.name}</span>
        </h2>
        <span>
          {plural(column.missing, 'gap')}, {TYPE_LABEL[column.type]}
        </span>
      </div>
      <fieldset disabled={!editable}>
        <legend className="vh">What to do with missing {column.name} values</legend>
        {strategiesFor(column.type).map((m) => (
          <label key={m.key} className={`opt ${current?.strategy === m.key ? 'is-on' : ''}`}>
            <input
              type="radio"
              name="strategy"
              value={m.key}
              checked={current?.strategy === m.key}
              onChange={() => choose(m.key)}
            />
            <span>
              {m.short}
              {m.key === suggested && <em> suggested</em>}
            </span>
            <b>
              {m.key === 'fill_constant'
                ? ''
                : fillValue({ kind: 'clean', column: column.name, strategy: m.key }, frame, column)}
            </b>
          </label>
        ))}
      </fieldset>
      {constant && (
        <label className="fld">
          <span>Value to fill with</span>
          <input
            type="text"
            inputMode={numeric ? 'decimal' : 'text'}
            value={String(current.fill_value ?? '')}
            aria-invalid={!!problem || undefined}
            aria-describedby="constant-help"
            onChange={(e) => setDraft({ ...current, fill_value: e.target.value })}
          />
          <small id="constant-help" className={problem ? 'warn' : ''}>
            {problem || 'Used for every gap in this column.'}
          </small>
        </label>
      )}
      {check && (
        <p className={`hint ${check === CHECKING ? '' : 'warn'}`} role="status">
          {check}
        </p>
      )}
      {!current && <p className="hint">Choose a method to see its effect. Nothing changes until you apply the plan.</p>}
      {current && result?.ok && frame && after && (
        <div className="effect">
          <h3>{draft ? 'If you apply this' : 'In the plan'}</h3>
          <div className="eff2">
            <ColumnBlock
              frame={result.frame}
              column={column.name}
              rowsBefore={current.strategy === 'drop_rows' ? frame.rows.length : undefined}
            />
            <dl className="kv">
              <div>
                <dt>{current.strategy === 'drop_rows' ? 'Rows removed' : 'Values filled'}</dt>
                <dd className="warn">{int(column.missing - after.missing)}</dd>
              </div>
              <div>
                <dt>Rows after</dt>
                <dd>{int(result.frame.rows.length)}</dd>
              </div>
              <div>
                <dt>Still missing</dt>
                <dd>{int(after.missing)}</dd>
              </div>
            </dl>
          </div>
          {numeric && (
            <>
              <Histogram frame={result.frame} before={frame} column={column.name} w={320} h={76} axis={false} />
              <Legend filled={current.strategy !== 'drop_rows'} before />
            </>
          )}
        </div>
      )}
      {draft ? (
        <div className="row">
          <Button primary off={emptyConstant || !!problem || !!check} onClick={add}>
            {planned ? 'Update plan' : 'Add to plan'}
          </Button>
          <Button onClick={() => setDraft(null)}>Cancel</Button>
        </div>
      ) : (
        <div className="row">
          {planned && (
            <Button small onClick={() => removeFromPlan(planned)}>
              Remove from plan
            </Button>
          )}
          <AskAbout column={column.name} />
        </div>
      )}
    </section>
  );
}

export function CleanPage() {
  const ws = useWorkspace();
  const editable = useEditable();
  const [params, setParams] = useSearchParams();
  const [draft, setDraft] = useState<CleanOp | null>(null);
  const { frame, plan } = ws;
  const gaps = withGaps(ws.columns);
  const column = gaps.find((c) => c.name === params.get('col')) ?? gaps[0];
  const mine = draft && draft.column === column?.name ? draft : null;
  const planFor = (name: string) => plan.find((o): o is CleanOp => o.kind === 'clean' && o.column === name);
  const current = mine ?? (column && planFor(column.name)) ?? null;
  const after = useMemo(() => {
    const r = current && frame ? runClean(current, frame) : null;
    return r?.ok ? r.frame : null;
  }, [current, frame]);
  if (!ws.sessionId) return <NeedData title="Clean missing values" />;

  if (!column) {
    const filled = frame ? Object.values(frame.filled).reduce((n, s) => n + s.size, 0) : 0;
    const cleaned = ws.ops.some((o) => o.kind === 'clean');
    return (
      <>
        <Head
          title="Clean missing values"
          action={
            <Go to="/transform" primary>
              Continue to Transform
            </Go>
          }
        >
          The table has no missing values.
        </Head>
        <div className="work">
          <div className="work-m">
            {frame ? (
              <>
                <section className="donebox is-one">
                  <Lattice frame={frame} size={92} gap={12} perRow={8} />
                  <Legend filled={filled > 0} />
                </section>
                {filled > 0 && (
                  <DataTable
                    frame={frame}
                    filter="filled"
                    columns={[...frame.columns].sort(
                      (a, b) => Number(!!frame.filled[b]?.size) - Number(!!frame.filled[a]?.size),
                    )}
                    target={ws.target}
                    size={8}
                    label="Rows with a filled value"
                    title={<h2>Rows with a filled value</h2>}
                  />
                )}
              </>
            ) : (
              <RowsNote />
            )}
          </div>
          <div className="work-s">
            <section className="insp">
              <h2>
                {cleaned
                  ? filled
                    ? `${plural(filled, 'value')} filled in`
                    : 'Every gap is handled'
                  : 'This file arrived complete'}
              </h2>
              <p className="hint">
                {cleaned
                  ? 'Filled values stay marked in every table and chart, so you can tell them from observed ones.'
                  : 'There is nothing to clean. Continue with Transform.'}
              </p>
            </section>
            <AppliedSteps />
          </div>
        </div>
      </>
    );
  }

  const unplanned = gaps.filter((g) => !planFor(g.name));
  const planAll = () => {
    unplanned.forEach((g) => ws.addToPlan({ kind: 'clean', column: g.name, strategy: suggestStrategy(g) }));
    setDraft(null);
    announce(`${plural(unplanned.length, 'change')} planned. Not applied yet.`);
  };
  return (
    <>
      <Head
        title="Clean missing values"
        action={
          unplanned.length > 0 && (
            <Button off={!editable} onClick={planAll}>
              Plan the suggested fills
            </Button>
          )
        }
      >
        {plural(missingTotal(ws.columns), 'value')} missing in {plural(gaps.length, 'column')}. Plan a method for each,
        then apply the plan once.
      </Head>
      <div className="work is-clean">
        <div className="work-m">
          <table className="plain pick">
            <thead>
              <tr>
                <th scope="col">Column</th>
                <th scope="col" className="n">
                  Missing
                </th>
                <th scope="col" className="hide-s">
                  Where
                </th>
                <th scope="col">Plan</th>
                <th>
                  <span className="vh">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {gaps.map((g) => {
                const op = planFor(g.name);
                return (
                  <tr key={g.name} className={g === column ? 'is-sel' : ''}>
                    <th scope="row">
                      <button
                        type="button"
                        className="lk"
                        aria-pressed={g === column}
                        onClick={() => setParams({ col: g.name }, { replace: true })}
                      >
                        {g.name}
                      </button>
                    </th>
                    <td className="n warn">{int(g.missing)}</td>
                    <td className="hide-s">
                      <span className="gapw">{frame && <GapStrip frame={frame} column={g.name} />}</span>
                    </td>
                    <td>
                      {op ? (
                        <>
                          {strategyLabel(op.strategy)}{' '}
                          <span className="muted mono">
                            {op.strategy === 'drop_rows' ? '' : fillValue(op, frame, g)}
                          </span>
                        </>
                      ) : (
                        <span className="muted">Not planned</span>
                      )}
                    </td>
                    <td className="act">
                      {op && (
                        <button
                          type="button"
                          className="iconb"
                          aria-label={`Remove ${g.name} from the plan`}
                          onClick={() => ws.removeFromPlan(op)}
                        >
                          <Icon name="x" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {frame ? (
            <DataTable
              key={after ? 'after' : 'now'}
              frame={after ?? frame}
              before={after ? frame : null}
              filter={after ? 'changed' : 'gaps'}
              column={column.name}
              columns={[column.name, ...frame.columns.filter((c) => c !== column.name)]}
              target={ws.target}
              size={10}
              label={`Rows with a gap in ${column.name}`}
              title={
                <h2>
                  {!after
                    ? `Rows with a gap in ${column.name}`
                    : current?.strategy === 'drop_rows'
                      ? 'Rows that would be removed'
                      : 'Before and after'}
                </h2>
              }
            />
          ) : (
            <RowsNote />
          )}
        </div>
        <div className="work-s">
          <Method key={column.name} column={column} draft={mine} setDraft={setDraft} />
          <AppliedSteps />
        </div>
      </div>
    </>
  );
}
