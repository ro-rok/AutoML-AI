import { useState } from 'react';
import { api, toApiError, type ExportSections } from '../api/client';
import { bytes, int, isMissing } from '../data/format';
import type { Cell, Frame } from '../data/types';
import { isStale } from '../state/selectors';
import { useWorkspace } from '../state/workspace';
import { announce } from '../ui/announce';
import { Icon } from '../ui/Icon';
import { Button, Go, Head, NeedData } from './parts';

const SECTIONS: { key: keyof ExportSections; label: string }[] = [
  { key: 'datasetSummary', label: 'Dataset summary' },
  { key: 'edaCharts', label: 'Charts' },
  { key: 'cleaningSummary', label: 'Cleaning summary' },
  { key: 'transformSummary', label: 'Transform summary' },
  { key: 'modelEvaluation', label: 'Model evaluation' },
];

function save(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const quote = (v: Cell) =>
  isMissing(v) ? '' : /[",\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
const toCsv = (f: Frame) =>
  [f.columns.map(quote).join(','), ...f.rows.map((r) => f.columns.map((c) => quote(r.v[c])).join(','))].join('\n');

type Kind = 'pdf' | 'notebook' | 'csv';
type Outcome = { state: 'busy' | 'done' | 'failed'; text: string };

export function ExportPage() {
  const ws = useWorkspace();
  const [on, setOn] = useState<ExportSections>({
    datasetSummary: true,
    edaCharts: true,
    cleaningSummary: true,
    transformSummary: true,
    modelEvaluation: true,
    featureImportance: false,
  });
  const [outcome, setOutcome] = useState<Partial<Record<Kind, Outcome>>>({});
  if (!ws.sessionId) return <NeedData title="Export" />;
  const stem = ws.fileName.replace(/\.[^.]+$/, '') || 'automl';
  const tell = (kind: Kind, o: Outcome) => (
    setOutcome((x) => ({ ...x, [kind]: o })),
    o.state !== 'busy' && announce(o.text)
  );
  const run = async (kind: 'pdf' | 'notebook') => {
    if (!ws.sessionId || outcome[kind]?.state === 'busy') return;
    tell(kind, { state: 'busy', text: 'The server is making the file…' });
    try {
      const blob = await api.exportFile(kind, ws.sessionId, on);
      const name = kind === 'pdf' ? `${stem}-report.pdf` : `${stem}-pipeline.ipynb`;
      save(name, blob);
      ws.markExported();
      tell(kind, { state: 'done', text: `Downloaded ${name}, ${bytes(blob.size)}.` });
    } catch (e) {
      const err = toApiError(e);
      tell(kind, {
        state: 'failed',
        text:
          err.kind === 'server'
            ? `The server could not make this file, so nothing was downloaded. Your data and results are not affected.`
            : err.message,
      });
    }
  };
  const csv = () => {
    if (!ws.frame) return;
    save(`${stem}-prepared.csv`, new Blob([toCsv(ws.frame)], { type: 'text/csv' }));
    ws.markExported();
    tell('csv', { state: 'done', text: `Downloaded ${stem}-prepared.csv.` });
  };
  const line = (kind: Kind, title: string, about: string, button: string, act: () => void, off = false) => {
    const o = outcome[kind];
    return (
      <li>
        <div>
          <h3>{title}</h3>
          <p>{about}</p>
          {o && (
            <p className={o.state === 'failed' ? 'warn' : ''} role={o.state === 'failed' ? 'alert' : 'status'}>
              {o.text}
            </p>
          )}
        </div>
        <Button
          off={off || o?.state === 'busy'}
          onClick={act}
          label={`${o?.state === 'busy' ? 'Working…' : button}: download ${title}`}
        >
          <Icon name="download" /> {o?.state === 'busy' ? 'Working…' : button}
        </Button>
      </li>
    );
  };
  return (
    <>
      <Head title="Export">Take the prepared table, a report or a notebook with you.</Head>
      {!ws.results.length ? (
        <p className="warnl">
          <Icon name="warn" /> <span>No models have been trained, so the report will not have scores.</span>{' '}
          <Go to="/train" small>
            Go to Train
          </Go>
        </p>
      ) : (
        isStale(ws) && (
          <p className="warnl">
            <Icon name="warn" />{' '}
            <span>The table changed after the last training run, so the scores describe older data.</span>{' '}
            <Go to="/train" small>
              Train again
            </Go>
          </p>
        )
      )}
      <div className="work is-tf is-exp">
        <div className="work-m">
          <section className="card">
            <div className="card-h">
              <h2>Downloads</h2>
              <p>Everything reflects the steps applied so far.</p>
            </div>
            <ul className="dl">
              {line(
                'csv',
                'Prepared data',
                ws.frame
                  ? `CSV, ${int(ws.frame.rows.length)} rows and ${int(ws.frame.columns.length)} columns`
                  : 'Not available, because the rows of this table are only on the server',
                'CSV',
                csv,
                !ws.frame,
              )}
              {line(
                'pdf',
                'PDF report',
                'Made on the server with the sections you choose',
                'PDF',
                () => void run('pdf'),
              )}
              {line(
                'notebook',
                'Jupyter notebook',
                'A short starting notebook made on the server',
                'Notebook',
                () => void run('notebook'),
              )}
            </ul>
          </section>
        </div>
        <div className="work-s">
          <section className="insp">
            <fieldset>
              <legend>Sections in the report</legend>
              <div className="chk is-col">
                {SECTIONS.map((s) => (
                  <label key={s.key}>
                    <input
                      type="checkbox"
                      checked={on[s.key]}
                      onChange={(e) => setOn({ ...on, [s.key]: e.target.checked })}
                    />
                    <span>{s.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </section>
        </div>
      </div>
    </>
  );
}
