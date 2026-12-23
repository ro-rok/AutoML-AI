import type { ReactNode } from 'react';
import { MODELS, modelName } from '../data/catalog';
import { int, plural } from '../data/format';
import { isStale, trainingBlocks } from '../state/selectors';
import { useWorkspace } from '../state/workspace';
import { Icon } from '../ui/Icon';
import { useEditable } from './hooks';
import { Button, Go, Head, NeedData } from './parts';

function Check({ ok, children, fix }: { ok: boolean; children: ReactNode; fix: string }) {
  return (
    <li className={ok ? 'ok' : 'no'}>
      <Icon name={ok ? 'check' : 'warn'} />
      <span>{children}</span>
      {!ok && (
        <Go to={fix} small>
          Fix
        </Go>
      )}
    </li>
  );
}

function Progress() {
  const { train, asked, results } = useWorkspace();
  if (train.status === 'starting' || train.status === 'running') {
    const { job } = train;
    const percent = Math.round(job?.progress ?? 0);
    return (
      <div className="upl">
        <h2>{job?.current_model ? `Training ${modelName(job.current_model)}` : 'Starting the training run'}</h2>
        <div
          className="prog"
          role="progressbar"
          aria-label="Training progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <i style={{ width: `${percent}%` }} />
        </div>
        <p role="status">
          {job?.total_iterations ? `Model ${Math.max(1, job.current_iteration)} of ${job.total_iterations}. ` : ''}You
          can leave this page. The run continues on the server.
        </p>
      </div>
    );
  }
  if (train.status === 'failed')
    return (
      <div className="upl" role="alert">
        <h2>Training did not finish</h2>
        <p>{train.error}</p>
      </div>
    );
  if (train.status === 'done' && !results.length)
    return (
      <div className="upl" role="alert">
        <h2>No model produced a result</h2>
        <p>
          The server ran {plural(asked.length, 'model')} and every one failed. Check that the target has exactly two
          values, stored as 0 and 1, then try again.
        </p>
      </div>
    );
  if (train.status === 'done')
    return (
      <div className="upl">
        <h2>Training finished</h2>
        <p>
          {results.length === asked.length
            ? `All ${asked.length} models returned results.`
            : `${results.length} of ${asked.length} models returned results.`}
        </p>
        <div className="row">
          <Go to="/results" primary>
            See results
          </Go>
        </div>
      </div>
    );
  return null;
}

export function TrainPage() {
  const ws = useWorkspace();
  const editable = useEditable();
  if (!ws.sessionId) return <NeedData title="Train models" />;
  const { missing, text, target, targetOk } = trainingBlocks(ws);
  const running = ws.train.status === 'starting' || ws.train.status === 'running';
  const ready = !missing && !text.length && targetOk && ws.models.length > 0;
  const testRows = Math.round(ws.rows * ws.testSize);
  const pick = (key: string, on: boolean) =>
    ws.setTraining({ models: MODELS.map((m) => m.key).filter((k) => (k === key ? on : ws.models.includes(k))) });
  const stale = isStale(ws);
  return (
    <>
      <Head title="Train models">Every model learns from the same rows and is scored on the same rows held back.</Head>
      {ws.plan.length > 0 && (
        <p className="warnl">
          <Icon name="warn" /> {plural(ws.plan.length, 'planned change is', 'planned changes are')} not applied yet, so
          training would not include {ws.plan.length === 1 ? 'it' : 'them'}.
        </p>
      )}
      <div className="work is-tf">
        <div className="work-s">
          <section className="insp">
            <h2>Before you start</h2>
            <ul className="chkl">
              <Check ok={targetOk} fix="/upload">
                {!target ? (
                  'No target chosen'
                ) : targetOk ? (
                  <>
                    Target is <span className="mono">{target.name}</span>
                  </>
                ) : (
                  `${target.name} does not have exactly two values`
                )}
              </Check>
              <Check ok={!missing} fix="/clean">
                {missing ? `${plural(missing, 'missing value')} left` : 'No missing values'}
              </Check>
              <Check ok={!text.length} fix="/transform">
                {text.length ? `${plural(text.length, 'column')} still text` : 'All columns are numeric'}
              </Check>
            </ul>
            <Progress />
            {!running && (
              <div className="row">
                <Button
                  primary={ws.train.status !== 'done' || !ws.results.length}
                  off={!ready || !editable}
                  onClick={() => void ws.startTraining()}
                >
                  {ws.results.length || ws.train.status === 'failed'
                    ? 'Train again'
                    : `Train ${plural(ws.models.length, 'model')}`}
                </Button>
                {ws.train.status !== 'done' && ws.results.length > 0 && (
                  <Go to="/results">{stale ? 'See earlier results' : 'See results'}</Go>
                )}
              </div>
            )}
            {!ws.models.length && <p className="hint">Choose at least one model.</p>}
          </section>
        </div>
        <div className="work-m">
          <section className="card">
            <div className="card-h">
              <h2>Models</h2>
              <p>
                {ws.models.length} of {MODELS.length} chosen
              </p>
            </div>
            <ul className="models">
              {MODELS.map((m) => (
                <li key={m.key}>
                  <label>
                    <input
                      type="checkbox"
                      checked={ws.models.includes(m.key)}
                      disabled={running}
                      onChange={(e) => pick(m.key, e.target.checked)}
                    />
                    <span>{m.name}</span>
                  </label>
                  <small>{m.note}</small>
                </li>
              ))}
            </ul>
          </section>
          <section className="card">
            <div className="card-h">
              <h2>Settings</h2>
              <p>The defaults suit most tables.</p>
            </div>
            <div className="settings">
              <label className="fld">
                <span>
                  Rows held back for testing: <b>{Math.round(ws.testSize * 100)}%</b>
                </span>
                <input
                  type="range"
                  min={10}
                  max={40}
                  step={5}
                  value={Math.round(ws.testSize * 100)}
                  disabled={running}
                  onChange={(e) => ws.setTraining({ testSize: Number(e.target.value) / 100 })}
                  aria-valuetext={`${Math.round(ws.testSize * 100)} percent`}
                />
                <small>
                  About {int(testRows)} of {int(ws.rows)} rows.
                </small>
              </label>
              <label className="fld">
                <span>Random seed</span>
                <input
                  type="number"
                  min={0}
                  max={999999}
                  step={1}
                  value={ws.seed}
                  disabled={running}
                  onChange={(e) => ws.setTraining({ seed: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                />
                <small>The same seed gives the same split every time.</small>
              </label>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
