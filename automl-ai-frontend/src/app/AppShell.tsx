import { Component, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { STEPS } from '../data/catalog';
import { int, plural } from '../data/format';
import { useAssistant } from '../state/assistant';
import { missingTotal, nextStep, project, stepState } from '../state/selectors';
import { useKeepAwake, useServer } from '../state/server';
import { useWorkspace } from '../state/workspace';
import { announce } from '../ui/announce';
import { Lattice } from '../ui/charts';
import { Confirm } from '../ui/Dialog';
import { Icon, Mark } from '../ui/Icon';
import { useTheme } from '../ui/theme';
import { Chat } from './Chat';
import { focusComposer, useEditable } from './hooks';
import { Button, Head } from './parts';
import '../styles/app.css';

function useMedia(query: string) {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const update = () => setOn(m.matches);
    m.addEventListener('change', update);
    return () => m.removeEventListener('change', update);
  }, [query]);
  return on;
}
const usePath = () => useLocation().pathname.replace(/^\/|\/$/g, '');

function Side({ onStartOver }: { onStartOver: () => void }) {
  const ws = useWorkspace();
  const { theme, toggle } = useTheme();
  const missing = missingTotal(ws.columns);
  return (
    <aside className="side" id="side">
      <div className="brand">
        <Link to="/" aria-label="AutomatedML AI, home page">
          <Mark />
          AutomatedML AI
        </Link>
      </div>
      {ws.sessionId ? (
        <section className="dsc" aria-label="Open dataset">
          <Link to="/upload" className="dsc-n" title={ws.fileName}>
            {ws.fileName}
          </Link>
          {ws.frame && <Lattice frame={ws.frame} size={28} gap={5} perRow={6} hidden />}
          <p>
            <span>
              {int(ws.rows)} × {int(ws.columns.length)}
            </span>
            <span className={missing ? 'warn' : ''}>{missing ? `${int(missing)} missing` : 'None missing'}</span>
          </p>
        </section>
      ) : (
        <section className="dsc is-none">
          <p>No dataset open</p>
        </section>
      )}
      <nav aria-label="Steps">
        <ol className="steps">
          {STEPS.map((x) => {
            const st = stepState(ws, x.id);
            return (
              <li key={x.id}>
                <NavLink to={`/${x.id}`} className={`is-${st.status}`}>
                  <i aria-hidden="true">{st.status === 'done' && <Icon name="check" size={12} />}</i>
                  <span>{x.label}</span>
                  <small>
                    {st.note}
                    {st.status === 'blocked' && <span className="vh">Not available yet</span>}
                  </small>
                </NavLink>
              </li>
            );
          })}
        </ol>
      </nav>
      <div className="side-f">
        {ws.sessionId ? (
          <button type="button" className="lk" onClick={onStartOver}>
            Start over
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          className="iconb"
          onClick={toggle}
          aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
        >
          <Icon name="sun" />
        </button>
      </div>
    </aside>
  );
}

function Banner() {
  const ws = useWorkspace();
  const { wake, check } = useServer();
  const bar = (text: ReactNode, action?: ReactNode, tone = '') => (
    <div className={`banner ${tone}`} role="status">
      <Icon name={tone ? 'check' : 'warn'} />
      <p>{text}</p>
      {action}
    </div>
  );
  if (ws.busy === 'rebuild') return bar('Uploading your file again and repeating the applied steps…');
  if (ws.status === 'expired')
    return bar(
      'The server no longer has this session. You can still read what is in this browser.',
      <Button small onClick={() => void ws.rebuild()}>
        Rebuild it from my file
      </Button>,
    );
  if (wake === 'waking') return bar('The server is waking up. This can take up to a minute.');
  if (wake === 'down')
    return bar(
      'The server is not answering. Your work in this browser is safe.',
      <Button small onClick={() => void check().then(() => ws.restore())}>
        Try again
      </Button>,
    );
  if (ws.status === 'unreachable')
    return bar(
      `Your session could not be opened. ${ws.statusError}`,
      <Button small onClick={() => void ws.restore()}>
        Try again
      </Button>,
    );
  if (ws.notice)
    return bar(
      ws.notice.text,
      <button type="button" className="iconb" aria-label="Dismiss" onClick={() => ws.say(null)}>
        <Icon name="x" />
      </button>,
      ws.notice.tone === 'ok' ? 'is-ok' : '',
    );
  const left = ws.expiresAt ? Date.parse(ws.expiresAt) - Date.now() : Infinity;
  if (ws.sessionId && left < 864e5)
    return bar(
      `This session ends in ${left < 36e5 ? 'less than an hour' : `about ${Math.round(left / 36e5)} hours`}.`,
      <Button small onClick={() => void ws.extend()}>
        Extend by 7 days
      </Button>,
    );
  return null;
}

function PlanBar() {
  const ws = useWorkspace();
  const editable = useEditable();
  if (!ws.sessionId || !ws.plan.length) return null;
  const p = project(ws);
  const fewer = missingTotal(ws.columns) - missingTotal(p.columns);
  const after = p.frame
    ? `${int(p.frame.rows.length)} rows and ${int(p.frame.columns.length)} columns after.`
    : p.rows === null
      ? 'The row count is known once it is applied.'
      : '';
  return (
    <section className="plan" aria-label="Plan">
      <p>
        <b>{plural(ws.plan.length, 'planned change')}</b>{' '}
        <span className={p.error ? 'warn' : ''}>
          {p.error || `${fewer > 0 ? `${int(fewer)} fewer missing. ` : ''}${after}`}
        </span>
      </p>
      <Button small quiet off={!!ws.busy} onClick={() => (ws.clearPlan(), announce('Plan cleared'))}>
        Clear
      </Button>
      <Button primary off={!editable || !!p.error} onClick={() => void ws.applyPlan()}>
        {ws.busy === 'apply' ? 'Applying…' : 'Apply plan'}
      </Button>
    </section>
  );
}

/** A fault in one screen must not take the rest of the app, or the data, with it. */
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <>
        <Head title="This screen stopped working">
          Your data and applied steps are safe. Reload the page, or choose another step.
        </Head>
        <Button primary onClick={() => location.reload()}>
          Reload
        </Button>
      </>
    );
  }
}

export function AppShell() {
  const ws = useWorkspace();
  const path = usePath();
  const go = useNavigate();
  const chat = useAssistant();
  const small = useMedia('(max-width: 900px)');
  const [menu, setMenu] = useState(false);
  const [asking, setAsking] = useState(false);
  const restore = ws.restore;
  const step = STEPS.find((x) => x.id === path);
  const docked = chat.open && !small && path !== 'assistant' && !!ws.sessionId;

  useKeepAwake();
  useEffect(() => void restore(), [restore]);
  useEffect(() => {
    setMenu(false);
    scrollTo(0, 0);
    if (step && useWorkspace.getState().sessionId) useWorkspace.getState().visit(step.id);
    const { notice, say } = useWorkspace.getState();
    if (notice?.tone === 'ok') say(null);
  }, [path, step]);
  useEffect(() => {
    if (small && chat.open && path !== 'assistant' && ws.sessionId) {
      chat.setOpen(false);
      go('/assistant');
      focusComposer();
    }
  }, [small, chat, path, go, ws.sessionId]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    addEventListener('keydown', close);
    return () => removeEventListener('keydown', close);
  }, [menu]);

  const missing = missingTotal(ws.columns);
  const title = step?.label ?? (path === 'assistant' ? 'Assistant' : 'Not found');
  return (
    <div className="app-ui">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <div className={`app ${docked ? 'has-chat' : ''} ${menu ? 'nav-open' : ''}`}>
        <Side onStartOver={() => setAsking(true)} />
        <header className="mbar">
          <button
            type="button"
            className="mnav"
            aria-expanded={menu}
            aria-controls="side"
            onClick={() => setMenu(!menu)}
          >
            <Icon name={menu ? 'x' : 'menu'} />
            <span>{title}</span>
            {step && (
              <small>
                {STEPS.indexOf(step) + 1} of {STEPS.length}
              </small>
            )}
          </button>
          {missing > 0 && <span className="warn mm">{int(missing)} missing</span>}
          {ws.sessionId &&
            (path === 'assistant' ? (
              <Link
                className="iconb"
                to={`/${ws.visited[ws.visited.length - 1] ?? nextStep(ws).id}`}
                aria-label="Close assistant"
              >
                <Icon name="x" />
              </Link>
            ) : (
              <Link className="iconb" to="/assistant" aria-label="Open assistant">
                <Icon name="chat" />
              </Link>
            ))}
        </header>
        <div className="mainc">
          <Banner />
          <main id="main" tabIndex={-1} className={path === 'assistant' ? 'is-chat' : ''}>
            <Boundary key={path}>
              <Outlet />
            </Boundary>
          </main>
          {(path === 'clean' || path === 'transform') && (
            <div id="planbar">
              <PlanBar />
            </div>
          )}
        </div>
        {docked ? (
          <aside className="chatp" aria-label="Assistant">
            <Chat step={step?.id ?? 'upload'} onClose={() => chat.setOpen(false)} />
          </aside>
        ) : (
          ws.sessionId &&
          path !== 'assistant' && (
            <button type="button" className="askb btn" onClick={() => (chat.setOpen(true), focusComposer())}>
              <Icon name="chat" /> Ask
            </button>
          )
        )}
      </div>
      {asking && (
        <Confirm
          title="Start over?"
          body={`This closes ${ws.fileName}, removes its copy from this browser and the server, and clears the applied steps and results. It cannot be undone.`}
          yes="Start over"
          onClose={() => setAsking(false)}
          onYes={() => {
            void ws.startOver();
            chat.clear();
            go('/upload');
          }}
        />
      )}
    </div>
  );
}

export function NotFound() {
  return (
    <>
      <Head title="This page does not exist">Your dataset and steps are unchanged. Choose where to go next.</Head>
      <nav className="nf" aria-label="Screens">
        <ul>
          <li>
            <Link to="/">Home page</Link>
          </li>
          {STEPS.map((s) => (
            <li key={s.id}>
              <Link to={`/${s.id}`}>{s.label}</Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
