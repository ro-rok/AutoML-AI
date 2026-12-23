import { useSearchParams } from 'react-router-dom';
import { int, num, plural, TYPE_LABEL } from '../data/format';
import { missingTotal, withGaps } from '../state/selectors';
import { useWorkspace } from '../state/workspace';
import { CorrelationTable, Histogram, SplitBar } from '../ui/charts';
import { DataTable, type RowFilter } from '../ui/DataTable';
import { Tabs } from '../ui/Tabs';
import { ColumnPanel, Go, Head, NeedData, RowsNote } from './parts';

type View = 'columns' | 'rows' | 'correlation';
const VIEWS: { key: View; label: string }[] = [
  { key: 'columns', label: 'Columns' },
  { key: 'rows', label: 'Rows' },
  { key: 'correlation', label: 'Correlation' },
];

export function ExplorePage() {
  const ws = useWorkspace();
  const [params, setParams] = useSearchParams();
  if (!ws.sessionId) return <NeedData title="Explore the data" />;
  const { frame, columns } = ws;
  const patch = (p: Record<string, string>) =>
    setParams((old) => ({ ...Object.fromEntries(old), ...p }), { replace: true });
  const view = VIEWS.find((v) => v.key === params.get('view'))?.key ?? 'columns';
  const info = columns.find((c) => c.name === params.get('col')) ?? withGaps(columns)[0] ?? columns[0];
  if (!info)
    return (
      <Head title="Explore the data">
        The server returned no column details for this file. Upload it again to continue.
      </Head>
    );
  const missing = missingTotal(columns);
  const filled = frame?.filled[info.name]?.size ?? 0;
  const asked = params.get('rows') as RowFilter | null;
  const filter: RowFilter = (asked === 'gaps' && info.missing) || (asked === 'filled' && filled) ? asked! : 'all';
  const filters: [RowFilter, string][] = [
    ['all', 'All rows'],
    ...(info.missing ? ([['gaps', `Missing ${info.name}`]] as [RowFilter, string][]) : []),
    ...(filled ? ([['filled', `Filled ${info.name}`]] as [RowFilter, string][]) : []),
  ];
  return (
    <>
      <Head
        title="Explore the data"
        action={
          <Go to={missing ? '/clean' : '/transform'} primary>
            Continue to {missing ? 'Clean' : 'Transform'}
          </Go>
        }
      >
        {int(ws.rows)} rows and {int(columns.length)} columns.{' '}
        {missing
          ? `${plural(missing, 'value')} missing in ${plural(withGaps(columns).length, 'column')}.`
          : 'No missing values.'}
      </Head>
      <div className="work">
        <div className="work-m">
          <Tabs label="Explore views" value={view} items={VIEWS} onChange={(v) => patch({ view: v })} panel="explore" />
          <div id="explore" role="tabpanel" aria-labelledby={`explore-${view}`}>
            {view === 'columns' && (
              <div className="table-wrap" tabIndex={0} role="region" aria-label="Column summary, scrollable">
                <table className="plain cols">
                  <thead>
                    <tr>
                      <th scope="col">Column</th>
                      <th scope="col">Type</th>
                      <th scope="col" className="spark">
                        Distribution
                      </th>
                      <th scope="col" className="n">
                        Missing
                      </th>
                      <th scope="col">Typical value</th>
                      <th scope="col" className="n">
                        Distinct
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {columns.map((c) => {
                      const spread = c.type === 'numerical' && c.unique !== 2;
                      return (
                        <tr key={c.name} className={c === info ? 'is-sel' : ''}>
                          <th scope="row">
                            <button
                              type="button"
                              className="lk"
                              aria-pressed={c === info}
                              onClick={() => patch({ col: c.name })}
                            >
                              {c.name}
                            </button>
                          </th>
                          <td>{TYPE_LABEL[c.type]}</td>
                          <td className="spark">
                            {spread ? (
                              frame ? (
                                <Histogram frame={frame} column={c.name} w={150} h={30} bins={20} axis={false} />
                              ) : (
                                <span className="muted">—</span>
                              )
                            ) : (
                              <SplitBar info={c} />
                            )}
                          </td>
                          <td className={`n ${c.missing ? 'warn' : 'muted'}`}>{c.missing ? int(c.missing) : 'None'}</td>
                          <td className="mono trim">
                            {spread
                              ? c.median === undefined
                                ? '—'
                                : num(c.median)
                              : c.mode === undefined || c.mode === null
                                ? '—'
                                : String(c.mode)}
                          </td>
                          <td className="n">{c.unique === null ? '—' : int(c.unique)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {view === 'rows' &&
              (frame ? (
                <DataTable
                  frame={frame}
                  size={18}
                  filter={filter}
                  column={info.name}
                  target={ws.target}
                  label={`Rows of ${ws.fileName}`}
                  onColumn={(col) => patch({ col })}
                  title={
                    <div className="seg" role="group" aria-label="Filter rows">
                      {filters.map(([k, l]) => (
                        <button key={k} type="button" aria-pressed={k === filter} onClick={() => patch({ rows: k })}>
                          {l}
                        </button>
                      ))}
                    </div>
                  }
                />
              ) : (
                <RowsNote />
              ))}
            {view === 'correlation' &&
              (frame || ws.summary ? <CorrelationTable frame={frame} summary={ws.summary} /> : <RowsNote />)}
          </div>
        </div>
        <div className="work-s">
          <ColumnPanel info={info} frame={frame} rows={ws.rows} target={ws.target} />
        </div>
      </div>
    </>
  );
}
