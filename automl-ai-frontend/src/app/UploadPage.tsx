import { useRef, useState, type DragEvent } from 'react';
import { bytes, cell, int, TYPE_LABEL } from '../data/format';
import { missingTotal } from '../state/selectors';
import { useWorkspace } from '../state/workspace';
import { announce } from '../ui/announce';
import { Lattice, Legend } from '../ui/charts';
import { Icon } from '../ui/Icon';
import { useEditable } from './hooks';
import { Button, Go, Head } from './parts';

const SAMPLES = [
  {
    file: 'stroke.csv',
    name: 'Stroke prediction',
    about: '5,110 rows, 12 columns, 201 missing values. A good first try, because it has gaps to fill.',
  },
  { file: 'heart.csv', name: 'Heart disease', about: '918 rows, 12 columns, nothing missing.' },
  { file: 'water_potability.csv', name: 'Water potability', about: '3,276 rows, 10 columns, 1,434 missing values.' },
];
const LIMIT = 100 * 1024 * 1024;
const problemWith = (f: File) =>
  !/\.(csv|xlsx)$/i.test(f.name)
    ? `${f.name} is not a CSV or XLSX file.`
    : f.size > LIMIT
      ? `${f.name} is ${bytes(f.size)}. The limit is 100 MB.`
      : f.size === 0
        ? `${f.name} is empty.`
        : '';

function DropZone({ replacing }: { replacing: boolean }) {
  const { upload, openFile, cancelUpload } = useWorkspace();
  const [problem, setProblem] = useState('');
  const [over, setOver] = useState(false);
  const lastFile = useRef<File | null>(null);
  const take = async (file?: File) => {
    if (!file) return;
    const why = problemWith(file);
    setProblem(why);
    if (why) return;
    lastFile.current = file;
    if (await openFile(file)) announce(`${file.name} is open`);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void take(e.dataTransfer.files[0]);
  };
  if (upload.status === 'sending' || upload.status === 'reading')
    return (
      <section className="upl is-box">
        <h2>{upload.status === 'sending' ? `Uploading ${upload.file}` : `Reading ${upload.file}`}</h2>
        <div
          className="prog"
          role="progressbar"
          aria-label="Upload progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={upload.progress}
        >
          <i style={{ width: `${upload.progress}%` }} />
        </div>
        <p>{upload.status === 'sending' ? `${upload.progress}% sent` : 'Sent. The server is checking the columns.'}</p>
        <Button onClick={cancelUpload}>Cancel upload</Button>
      </section>
    );
  if (upload.status === 'failed')
    return (
      <section className="upl is-box is-bad" role="alert">
        <h2>{upload.file} was not uploaded</h2>
        <p>
          {upload.error}
          {replacing ? ' The dataset you had open is unchanged.' : ''}
        </p>
        <div className="row">
          {lastFile.current && (
            <Button primary onClick={() => void take(lastFile.current!)}>
              Try again
            </Button>
          )}
          <Button onClick={cancelUpload}>Choose another file</Button>
        </div>
      </section>
    );
  return (
    <section
      className={`drop ${over ? 'is-over' : ''}`}
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <h2>Drop a CSV or XLSX file here</h2>
      <p>
        Up to 100 MB, though very large files can take too long for the server. Do not upload sensitive or personal
        information.
        {replacing ? ' A new file replaces the one that is open.' : ''}
      </p>
      <label className={`btn ${replacing ? '' : 'is-primary'}`}>
        <Icon name="file" /> Choose a file
        <input
          type="file"
          className="vh"
          accept=".csv,.xlsx"
          onChange={(e) => (void take(e.target.files?.[0]), (e.target.value = ''))}
        />
      </label>
      {problem && (
        <p className="note warn" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}

function Samples() {
  const { openFile, fileName, sessionId, upload } = useWorkspace();
  const [loading, setLoading] = useState('');
  const [problem, setProblem] = useState('');
  const busy = !!loading || upload.status === 'sending' || upload.status === 'reading';
  const open = async (file: string) => {
    setLoading(file);
    setProblem('');
    try {
      const res = await fetch(`/sample/${file}`);
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      setLoading('');
      if (await openFile(new File([blob], file, { type: 'text/csv' }))) {
        scrollTo(0, 0);
        announce(`${file} is open`);
      }
    } catch {
      setLoading('');
      setProblem(`${file} could not be loaded. Check your connection and try again.`);
    }
  };
  return (
    <>
      <h2 className="sec">Sample files</h2>
      {problem && (
        <p className="warnl" role="alert">
          <Icon name="warn" /> {problem}
        </p>
      )}
      <ul className="dsl">
        {SAMPLES.map((s) => (
          <li className="ds" key={s.file}>
            <div>
              <h3>{s.name}</h3>
              <p>{s.about}</p>
            </div>
            {sessionId && fileName === s.file ? (
              <span className="tagx">Open now</span>
            ) : (
              <Button off={busy} label={`Open ${s.name}`} onClick={() => void open(s.file)}>
                {loading === s.file ? 'Loading…' : 'Open'}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function Columns() {
  const ws = useWorkspace();
  const editable = useEditable();
  const first = new Map(ws.schema.map((s) => [s.column, s.sample_values]));
  const known = !!ws.frame;
  return (
    <section className="card">
      <div className="card-h">
        <h2>Columns in {ws.fileName}</h2>
        <p>
          Check the types, then choose the column to predict. It needs exactly two different values, such as 0 and 1.
        </p>
      </div>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Detected columns, scrollable">
        <table className="plain">
          <thead>
            <tr>
              <th scope="col">Column</th>
              <th scope="col">Type</th>
              <th scope="col" className="n">
                Missing
              </th>
              <th scope="col" className="n">
                Distinct
              </th>
              <th scope="col">First values</th>
              <th scope="col">Predict this</th>
            </tr>
          </thead>
          <tbody>
            {ws.columns.map((c) => (
              <tr key={c.name} className={c.name === ws.target ? 'is-sel' : ''}>
                <th scope="row">{c.name}</th>
                <td>{TYPE_LABEL[c.type]}</td>
                <td className={`n ${c.missing ? 'warn' : ''}`}>{c.missing ? int(c.missing) : 'None'}</td>
                <td className="n">{c.unique === null ? '—' : int(c.unique)}</td>
                <td className="mono trim">{(first.get(c.name) ?? []).slice(0, 3).map(cell).join(', ')}</td>
                <td>
                  {!known || c.unique === 2 || c.name === ws.target ? (
                    <label className="rad">
                      <input
                        type="radio"
                        name="target"
                        value={c.name}
                        checked={c.name === ws.target}
                        disabled={!editable}
                        onChange={() => void ws.setTarget(c.name)}
                      />
                      <span>
                        {c.name === ws.target ? 'Target' : 'Use'}
                        <span className="vh"> {c.name}</span>
                      </span>
                    </label>
                  ) : (
                    <span className="muted">Not two-valued</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card-f">
        <Go to="/eda" primary>
          Continue to Explore
        </Go>
      </div>
    </section>
  );
}

export function UploadPage() {
  const ws = useWorkspace();
  const open = !!ws.sessionId;
  const missing = missingTotal(ws.columns);
  if (!open)
    return (
      <>
        <Head title="Upload a dataset">Start with your own file, or open a sample to see every step.</Head>
        <DropZone replacing={false} />
        <Samples />
      </>
    );
  return (
    <>
      <Head title="Upload a dataset">
        {ws.fileName} is open: {int(ws.rows)} rows, {int(ws.columns.length)} columns,{' '}
        {missing ? `${int(missing)} missing values` : 'nothing missing'}.
      </Head>
      {ws.frame && (
        <section className="glance">
          <Lattice frame={ws.frame} size={60} gap={9} />
          <Legend missing={missing > 0} filled={Object.values(ws.frame.filled).some((s) => s.size)} />
        </section>
      )}
      <Columns />
      <Samples />
      <h2 className="sec">Upload a different file</h2>
      <DropZone replacing />
      <p className="hint after">
        The file is sent to the AutomatedML server and kept for up to 7 days. A copy also stays in this browser so a
        reload does not lose your place. Start over removes both.
      </p>
    </>
  );
}
