import { useEffect, useMemo, useState } from 'react';
import { api, toApiError, type ServerPreview } from '../api/client';
import { describeOp, groupOf, TRANSFORM_GROUPS } from '../data/catalog';
import { cell, int, plural } from '../data/format';
import { canCompute, runTransform } from '../data/frame';
import type { ColumnInfo, TransformOp, TransformType } from '../data/types';
import { missingTotal, project } from '../state/selectors';
import { useWorkspace } from '../state/workspace';
import { announce } from '../ui/announce';
import { DataTable } from '../ui/DataTable';
import { Icon } from '../ui/Icon';
import { Tabs } from '../ui/Tabs';
import { useEditable } from './hooks';
import { AppliedSteps, Button, Go, Head, NeedData, RowsNote } from './parts';

/** Encoding by one-hot would replace the target with new columns, so the target can only be given numbers. */
const targetProblem = (op: TransformOp, target: string | null) =>
  op.type === 'encoding' && op.method === 'onehot' && target && op.columns.includes(target)
    ? `One-hot would remove ${target}, the column to predict. Use Label for it instead.`
    : '';

/** For methods the browser does not repeat, the server shows a few rows of the result without changing anything. */
function useServerPreview(op: TransformOp | null, allowed: boolean) {
  const sessionId = useWorkspace((s) => s.sessionId);
  const key = op && allowed ? JSON.stringify(op) : '';
  const [state, setState] = useState<{ key: string; data?: ServerPreview; error?: string }>({ key: '' });
  useEffect(() => {
    if (!key || !sessionId) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      api
        .previewTransform(sessionId, JSON.parse(key), ctl.signal)
        .then((data) => setState({ key, data }))
        .catch((e) => !ctl.signal.aborted && setState({ key, error: toApiError(e).message }));
    }, 350);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [key, sessionId]);
  return state.key === key ? state : { key, data: undefined, error: undefined };
}

function PreviewTable({ data, columns }: { data: ServerPreview; columns: string[] }) {
  const { before, after } = data.preview;
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="First rows before and after, scrollable">
      <table className="data">
        <caption className="vh">First rows before and after</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th scope="col" key={c}>
                <div className="colhead">{c}</div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {after.slice(0, before.length).map((r, i) => (
            <tr key={i}>
              {columns.map((c) => (
                <td key={c}>
                  <del>
                    <span className="vh">was </span>
                    {cell(before[i]?.[c])}
                  </del>{' '}
                  <ins>
                    <span className="vh">now </span>
                    {cell(r[c])}
                  </ins>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TransformPage() {
  const ws = useWorkspace();
  const editable = useEditable();
  const [type, setType] = useState<TransformType>('encoding');
  const [draft, setDraft] = useState<TransformOp | null>(null);
  const planned = project(ws);
  const base = planned.error ? { frame: ws.frame, columns: ws.columns } : planned;
  const group = groupOf(type);
  const offered: ColumnInfo[] = base.columns.filter((c) =>
    group.applies === 'categorical'
      ? c.type === 'categorical' || c.type === 'datetime'
      : group.applies === 'numerical'
        ? c.type === 'numerical' && c.name !== ws.target && c.unique !== 2
        : false,
  );
  const op: TransformOp | null = draft?.type === type ? draft : null;
  const complete = !!op && !!op.method && (type === 'class_balancing' || op.columns.length > 0);
  const missing = missingTotal(base.columns);
  const blocked =
    op && complete
      ? targetProblem(op, ws.target) || (missing ? 'Some values are still missing. Clean them first.' : '')
      : '';
  const local = useMemo(
    () => (op && complete && !blocked && base.frame && canCompute(op) ? runTransform(op, base.frame) : null),
    [op, complete, blocked, base.frame],
  );
  const askServer =
    !!op &&
    complete &&
    !blocked &&
    !ws.plan.length &&
    (!base.frame || !canCompute(op)) &&
    !(op.type === 'encoding' && op.method === 'onehot');
  const remote = useServerPreview(op, askServer);
  if (!ws.sessionId) return <NeedData title="Transform columns" />;

  const text = base.columns.filter((c) => c.type === 'categorical').length;
  const queued = ws.plan.filter((o): o is TransformOp => o.kind === 'transform');
  const start = (method: string): TransformOp => {
    const kept = op?.columns ?? offered.filter((c) => c.name !== ws.target).map((c) => c.name);
    return {
      kind: 'transform',
      type,
      method,
      columns: type === 'class_balancing' ? [] : kept.length || offered.length !== 1 ? kept : [offered[0].name],
    };
  };
  const toggle = (name: string, on: boolean) => {
    const from = op ?? start('');
    const set = new Set(from.columns);
    if (on) set.add(name);
    else set.delete(name);
    setDraft({ ...from, columns: offered.map((c) => c.name).filter((c) => set.has(c)) });
  };
  const add = () => {
    ws.addToPlan(op!);
    setDraft(null);
    announce('Added to the plan. Not applied yet.');
  };
  const canAdd = complete && !blocked && !(local && !local.ok) && !remote.error;
  const wide =
    op?.type === 'encoding' && op.method === 'onehot'
      ? offered.filter((c) => op.columns.includes(c.name) && (c.unique ?? 0) > 30)
      : [];
  const checked = (c: ColumnInfo) => (op ? op.columns.includes(c.name) : c.name !== ws.target || offered.length === 1);
  const balanceOff = type === 'class_balancing' && ws.target !== ws.suggested;

  let result = null;
  if (blocked || (local && !local.ok) || remote.error)
    result = (
      <div className="blockbox" role="status">
        <h2>This cannot be planned yet</h2>
        <p>{blocked || (local && !local.ok && local.error) || remote.error}</p>
        {missing > 0 && (
          <div className="row">
            <Go to="/clean" primary>
              Go to Clean
            </Go>
          </div>
        )}
      </div>
    );
  else if (op && local?.ok) {
    const f = local.frame;
    const added = f.columns.filter((c) => !base.frame!.columns.includes(c));
    const removed = base.frame!.columns.filter((c) => !f.columns.includes(c));
    const lead = added.length ? added : op.columns;
    result = (
      <>
        {added.length > 0 && (
          <p className="colsx">
            {removed.map((c) => (
              <del key={c}>{c}</del>
            ))}{' '}
            {added.slice(0, 24).map((c) => (
              <ins key={c}>{c}</ins>
            ))}{' '}
            {added.length > 24 && <span className="muted">and {int(added.length - 24)} more</span>}
          </p>
        )}
        {local.notes.length > 0 && (
          <ul className="notes">
            {local.notes.slice(0, 8).map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
        <DataTable
          frame={f}
          columns={[...lead, ...f.columns.filter((c) => !lead.includes(c))]}
          target={ws.target}
          size={10}
          label="Rows after this transform"
          title={
            <h2>
              {added.length || removed.length
                ? `${base.frame!.columns.length} columns become ${f.columns.length}`
                : `${plural(op.columns.length, 'column')} changed`}
            </h2>
          }
        />
      </>
    );
  } else if (op && complete && remote.data)
    result = (
      <>
        <div className="tbar">
          <h2>First rows, worked out by the server</h2>
        </div>
        <p className="hint gap-b">
          {int(remote.data.new_row_count)} rows and {int(remote.data.new_column_count)} columns after.
        </p>
        {type === 'class_balancing' ? null : <PreviewTable data={remote.data} columns={op.columns} />}
      </>
    );
  else if (askServer)
    result = (
      <p className="blockbox" role="status">
        Asking the server for a preview…
      </p>
    );
  else if (op && complete)
    result = (
      <p className="blockbox">The server works this one out. You will see the result after you apply the plan.</p>
    );
  else if (base.frame)
    result = (
      <DataTable
        frame={base.frame}
        target={ws.target}
        size={12}
        label="Current rows"
        title={<h2>{ws.plan.length ? 'Rows with the plan applied' : 'Current rows'}</h2>}
      />
    );
  else
    result =
      ws.plan.length && ws.frame ? (
        <p className="blockbox">
          The plan has a step only the server can work out. The rows are shown again after you apply it.
        </p>
      ) : (
        <RowsNote />
      );

  return (
    <>
      <Head
        title="Transform columns"
        action={
          <Go to={missing ? '/clean' : '/train'} primary={!text || missing > 0}>
            {missing ? 'Go to Clean' : 'Continue to Train'}
          </Go>
        }
      >
        {missing
          ? `${plural(missing, 'value')} are still missing. Transforms need complete columns, so clean those first.`
          : text
            ? `${plural(text, 'text column')} left to encode before training.`
            : ws.plan.length
              ? 'With the plan applied, every column is numeric.'
              : 'Every column is numeric and ready for training.'}
      </Head>
      <Tabs
        label="Transform groups"
        value={type}
        panel="transform"
        onChange={(t) => (setType(t), setDraft(null))}
        items={TRANSFORM_GROUPS.map((g) => ({
          key: g.type,
          label: (
            <>
              {g.label}
              {[...ws.plan, ...ws.ops].some((o) => o.kind === 'transform' && o.type === g.type) && (
                <>
                  <Icon name="check" size={14} />
                  <span className="vh"> planned or applied</span>
                </>
              )}
            </>
          ),
        }))}
      />
      <div className="work is-tf" id="transform" role="tabpanel" aria-labelledby={`transform-${type}`}>
        <div className="work-s">
          <section className="insp method" aria-label={`${group.label} settings`}>
            <p className="hint">{group.about}</p>
            {type === 'class_balancing' && (
              <p className="hint">
                The server does this before it sets test rows aside, so scores can look better than they would on new
                data. Marks on filled values are also lost.
              </p>
            )}
            {balanceOff ? (
              <p className="blockbox">
                The server can only balance{' '}
                {ws.suggested ? <b className="mono">{ws.suggested}</b> : 'the target it detected'}, not the target you
                chose. Change the target in Upload to use this.
              </p>
            ) : (
              <>
                <fieldset disabled={!editable || (group.applies !== 'target' && !offered.length)}>
                  <legend>Method</legend>
                  {group.methods.map((m) => (
                    <label key={m.key} className={`opt ${op?.method === m.key ? 'is-on' : ''}`}>
                      <input
                        type="radio"
                        name="method"
                        value={m.key}
                        checked={op?.method === m.key}
                        onChange={() => setDraft(start(m.key))}
                      />
                      <span>
                        {m.label}
                        {m.suggested && <em> suggested</em>}
                      </span>
                    </label>
                  ))}
                </fieldset>
                {group.applies !== 'target' && (
                  <fieldset disabled={!editable}>
                    <legend>Columns</legend>
                    {offered.length ? (
                      <div className="chk">
                        {offered.map((c) => (
                          <label key={c.name}>
                            <input
                              type="checkbox"
                              checked={checked(c)}
                              onChange={(e) => toggle(c.name, e.target.checked)}
                            />
                            <span className="mono">{c.name}</span>
                            {c.name === ws.target && <small className="muted">target</small>}
                          </label>
                        ))}
                      </div>
                    ) : (
                      <p className="hint">
                        {type === 'encoding' ? 'No text columns are left to encode.' : 'No suitable number columns.'}
                      </p>
                    )}
                  </fieldset>
                )}
              </>
            )}
            {wide.length > 0 && (
              <p className="hint warn">
                {wide.map((c) => `${c.name} has ${int(c.unique!)} different values`).join('. ')}. One-hot adds a column
                for almost every one.
              </p>
            )}
            {op && (
              <div className="row">
                <Button primary off={!canAdd || !editable} onClick={add}>
                  Add to plan
                </Button>
                <Button onClick={() => setDraft(null)}>Cancel</Button>
              </div>
            )}
          </section>
          {queued.length > 0 && (
            <section className="insp" aria-label="Planned transforms">
              <h2>In the plan</h2>
              <ul className="queued">
                {queued.map((o) => (
                  <li key={JSON.stringify(o)}>
                    <span>{describeOp(o)}</span>
                    <button
                      type="button"
                      className="iconb"
                      aria-label={`Remove from the plan: ${describeOp(o)}`}
                      onClick={() => ws.removeFromPlan(o)}
                    >
                      <Icon name="x" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <AppliedSteps />
        </div>
        <div className="work-m">{result}</div>
      </div>
    </>
  );
}
