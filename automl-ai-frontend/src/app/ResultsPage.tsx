import { useState } from 'react';
import { METRICS, modelName } from '../data/catalog';
import { int, num, plural } from '../data/format';
import type { TrainingResult } from '../data/types';
import { isStale } from '../state/selectors';
import { useWorkspace } from '../state/workspace';
import { Confusion } from '../ui/charts';
import { Icon } from '../ui/Icon';
import { Go, Head, NeedData } from './parts';

const best = (all: TrainingResult[], key: string) =>
  [...all].sort((a, b) => (b.metrics[key] ?? -1) - (a.metrics[key] ?? -1))[0];
const time = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.max(1, Math.round(ms))} ms`);
/** The accuracy of always guessing the more common value in the test rows. */
const baseline = (m: number[][]) => {
  const rows = m.map((r) => r.reduce((a, b) => a + b, 0));
  const total = rows.reduce((a, b) => a + b, 0);
  return { total, share: total ? Math.max(...rows) / total : 0 };
};

function Reading({ results }: { results: TrainingResult[] }) {
  const byAccuracy = best(results, 'accuracy');
  const byF1 = best(results, 'f1');
  const matrix = byAccuracy.confusion_matrix;
  const base = matrix ? baseline(matrix) : null;
  const never = results.filter((r) => r.metrics.recall === 0);
  return (
    <section className="read">
      <h2>How to read this</h2>
      {results.length > 1 && (
        <p>
          {byAccuracy === byF1
            ? `${modelName(byAccuracy.model_type)} leads on both accuracy and F1.`
            : `${modelName(byAccuracy.model_type)} is most accurate (${num(byAccuracy.metrics.accuracy, 3)}), but ${modelName(byF1.model_type)} has the best F1 (${num(byF1.metrics.f1, 3)}), so it balances finding the 1s against false alarms better.`}
        </p>
      )}
      {base && (
        <p>
          Always guessing the more common value would score {base.share.toFixed(3)} accuracy here.
          {byAccuracy.metrics.accuracy <= base.share + 0.005
            ? ' The best accuracy is no better than that, so judge these models by F1 and recall instead.'
            : ''}
        </p>
      )}
      {never.length > 0 && (
        <p>{never.map((r) => modelName(r.model_type)).join(' and ')} found none of the rows where the target is 1.</p>
      )}
      {base && (
        <p>
          There were {int(base.total)} test rows, so one row is worth {(1 / base.total).toPrecision(2)} of accuracy.
          Small gaps between models may be chance.
        </p>
      )}
    </section>
  );
}

export function ResultsPage() {
  const ws = useWorkspace();
  const [metric, setMetric] = useState('accuracy');
  if (!ws.sessionId) return <NeedData title="Results" />;
  if (!ws.results.length)
    return (
      <>
        <Head title="Results" />
        <section className="blockbox">
          <h2>{ws.train.status === 'running' ? 'Training is still running' : 'No results yet'}</h2>
          <p>
            {ws.train.status === 'running'
              ? 'Results appear here when it finishes.'
              : 'Train at least one model to compare scores.'}
          </p>
          <div className="row">
            <Go to="/train" primary>
              Go to Train
            </Go>
          </div>
        </section>
      </>
    );
  const shown = METRICS.filter((m) => ws.results.some((r) => r.metrics[m.key] !== undefined));
  const m = shown.find((x) => x.key === metric) ?? shown[0];
  const sorted = [...ws.results].sort((a, b) => (b.metrics[m.key] ?? -1) - (a.metrics[m.key] ?? -1));
  const top = sorted[0].metrics[m.key];
  const leaders = sorted.filter((r) => r.metrics[m.key] === top).map((r) => modelName(r.model_type));
  const failed = ws.asked.filter((k) => !ws.results.some((r) => r.model_type === k));
  return (
    <>
      <Head
        title="Results"
        action={
          <Go to="/export" primary>
            Continue to Export
          </Go>
        }
      >
        {leaders.length > 1
          ? `${leaders.length} models share the best ${m.phrase}`
          : `${leaders[0]} has the best ${m.phrase}`}
        , {num(top, 3)}. Scores come from one test split.
      </Head>
      {isStale(ws) && (
        <p className="warnl">
          <Icon name="warn" />{' '}
          <span>The table changed after this run, so these scores do not describe your current data.</span>{' '}
          <Go to="/train" small>
            Train again
          </Go>
        </p>
      )}
      {failed.length > 0 && (
        <p className="warnl">
          <Icon name="warn" /> {failed.map(modelName).join(', ')} returned no result. The server gave no reason.
        </p>
      )}
      <div className="seg" role="group" aria-label="Rank by">
        {shown.map((x) => (
          <button key={x.key} type="button" aria-pressed={x === m} onClick={() => setMetric(x.key)}>
            {x.label}
          </button>
        ))}
      </div>
      <p className="hint">{m.about}</p>
      <div className="table-wrap res" tabIndex={0} role="region" aria-label="Model comparison, scrollable">
        <table className="plain">
          <thead>
            <tr>
              <th scope="col">Model</th>
              <th scope="col" className="wide">
                {m.label}
              </th>
              {shown
                .filter((x) => x !== m)
                .map((x) => (
                  <th scope="col" className="n" key={x.key}>
                    {x.label}
                  </th>
                ))}
              <th scope="col" className="n">
                Time
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.model_id}>
                <th scope="row">{modelName(r.model_type)}</th>
                <td className="wide">
                  <span className="mbar2">
                    <i style={{ width: `${(r.metrics[m.key] ?? 0) * 100}%` }} />
                    <b>{num(r.metrics[m.key], 3)}</b>
                  </span>
                </td>
                {shown
                  .filter((x) => x !== m)
                  .map((x) => (
                    <td className="n" key={x.key}>
                      {num(r.metrics[x.key], 3)}
                    </td>
                  ))}
                <td className="n">{time(r.training_time)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Reading results={ws.results} />
      {sorted.some((r) => r.confusion_matrix) && (
        <>
          <h2 className="sec">Where each model was right and wrong</h2>
          <div className="confs">
            {sorted.map(
              (r) =>
                r.confusion_matrix && (
                  <Confusion key={r.model_id} matrix={r.confusion_matrix} caption={modelName(r.model_type)} />
                ),
            )}
          </div>
        </>
      )}
      <p className="hint after">
        {plural(ws.results.length, 'model')} trained to predict {ws.target}.
      </p>
    </>
  );
}
