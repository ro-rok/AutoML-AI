import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { cell, int, num } from '../data/format';
import { describe, runClean, totals } from '../data/frame';
import type { CleanStrategy } from '../data/types';
import { useKeepAwake } from '../state/server';
import { Histogram } from '../ui/charts';
import { Icon, Mark } from '../ui/Icon';
import { useTheme } from '../ui/theme';
import { paintCells, readPalette, type Reading } from './cells';
import { mountFormation } from './formation';
import { onResize } from './onResize';
import { BASE, EXAMPLE, FRAMES } from './sample';
import '../styles/site.css';

const REPO = 'https://github.com/ro-rok/AutoML-AI';
const [FILE, CLEANED] = FRAMES;
const GAPS = describe(FILE)
  .filter((c) => c.missing)
  .sort((a, b) => b.missing - a.missing);

function Top() {
  const { theme, toggle } = useTheme();
  const [open, setOpen] = useState(false);
  const [solid, setSolid] = useState(false);
  const bar = useRef<HTMLElement>(null);
  const menu = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const onScroll = () => setSolid(scrollY > 24);
    onScroll();
    addEventListener('scroll', onScroll, { passive: true });
    return () => removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      menu.current?.focus();
    };
    const away = (e: MouseEvent) => !bar.current?.contains(e.target as Node) && setOpen(false);
    addEventListener('keydown', key);
    document.addEventListener('click', away);
    return () => {
      removeEventListener('keydown', key);
      document.removeEventListener('click', away);
    };
  }, [open]);
  return (
    <header className={`top ${solid ? 'is-solid' : ''}`} ref={bar}>
      <Link className="brand" to="/">
        <Mark />
        AutomatedML AI
      </Link>
      <nav aria-label="Site" id="site-nav" className={open ? 'open' : ''}>
        <ul onClick={() => setOpen(false)}>
          <li>
            <a href="#how">How it works</a>
          </li>
          <li>
            <a href="#layers">Layers</a>
          </li>
          <li>
            <a href="#options">Options</a>
          </li>
          <li>
            <a href="#know">Good to know</a>
          </li>
          <li>
            <a href={REPO}>GitHub</a>
          </li>
        </ul>
      </nav>
      <button
        className="icon-btn"
        type="button"
        onClick={toggle}
        aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
      >
        <Icon name="sun" size={18} />
      </button>
      <Link className="btn solid sm" to="/upload">
        Open the app
      </Link>
      <button
        ref={menu}
        className="btn sm keep menu-btn"
        type="button"
        aria-expanded={open}
        aria-controls="site-nav"
        onClick={() => setOpen(!open)}
      >
        Menu
      </button>
    </header>
  );
}

/** The markup never re-renders: the scene moves these elements itself. */
function Formation() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => mountFormation(root.current!), []);
  return (
    <div className="formation" ref={root}>
      <div className="stage">
        <div className="core3d" />
        <div className="layers" role="group" aria-label="Pull out a layer">
          <button type="button" aria-pressed="false" className="is-off">
            <b>1</b>
            <span>The file</span>
          </button>
          <button type="button" aria-pressed="false" className="is-off">
            <b>2</b>
            <span>Gaps filled</span>
          </button>
          <button type="button" aria-pressed="false" className="is-off">
            <b>3</b>
            <span>Encoded, scaled</span>
          </button>
        </div>
        <div className="tag" hidden>
          <span className="line" />
          <span className="dot" />
          <div className="card" />
        </div>
        <div className="controls" role="group" aria-label="Play the layers">
          <button type="button" data-run>
            Run
          </button>
          <button type="button" data-next>
            Next layer
          </button>
          <output aria-live="polite" />
        </div>
      </div>
      <div className="panels">
        <section className="panel hero" aria-labelledby="h1">
          <h1 id="h1">
            <span>
              <em>Every</em> <em>change</em>
            </span>{' '}
            <span>
              <em>is a</em> <em>layer.</em>
            </span>
          </h1>
          <div className="intro">
            <p className="lead">
              AutomatedML turns a CSV into a table a model can learn from. Fill the gaps, convert the columns, then
              train and compare up to eight models. No code.
            </p>
            <div className="cta">
              <Link className="btn solid" to="/upload">
                Open the app
              </Link>
              <a className="btn" href="#how">
                How it works
              </a>
            </div>
          </div>
        </section>
        <section className="panel" id="how" aria-labelledby="p1">
          <div>
            <h2 id="p1">The file is the bottom layer</h2>
            <p>
              Each brick is one value from a made-up sample file, ten rows to a course. The holes are{' '}
              {totals(FILE).missing} values nobody recorded. They stay holes until you decide what goes there.
            </p>
            <ul className="gaplist" aria-label="Missing values by column">
              {GAPS.map((g) => (
                <li key={g.name}>
                  <span>{g.name}</span>
                  <i className="bar" style={{ '--n': g.missing } as CSSProperties} aria-hidden="true" />
                  <b>{g.missing}</b>
                </li>
              ))}
            </ul>
            <p className="small muted">Score and target have none.</p>
          </div>
        </section>
        <section className="panel r" aria-labelledby="p2">
          <div>
            <h2 id="p2">Filling the gaps lays down a second</h2>
            <p>
              Age and income take their average. City and segment take their most common value. All{' '}
              {int(FILE.rows.length)} rows stay.
            </p>
            <p>
              Filled values keep one highlight colour in every table and chart, so an estimate is never mistaken for a
              reading.
            </p>
          </div>
        </section>
        <section className="panel" aria-labelledby="p3">
          <div>
            <h2 id="p3">Encoding and scaling make the third</h2>
            <p>
              City and segment become four true-or-false columns, so six columns turn into eight. Age, income and score
              move to one scale.
            </p>
            <p>
              Row {EXAMPLE.row} now reads 0.00 for income. It was filled with the average, and the average is the new
              zero.
            </p>
          </div>
        </section>
        <section className="panel r" aria-labelledby="p4">
          <div>
            <h2 id="p4">The models sit on top</h2>
            <p>
              In one run on this file, three models were scored on 80 rows held back from training. Logistic Regression
              had the best accuracy, 0.725. XGBoost had the best F1, 0.639.
            </p>
            <p>
              The ring shows how many of the 80 it got right. It is one split, recorded on 7 December 2026, so a gap of
              a few rows could be chance.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}

const LAYERS = [
  { name: 'The file', note: '400 rows, 6 columns, 77 missing' },
  { name: 'Gaps filled', note: '400 rows, 6 columns, 77 filled' },
  { name: 'Encoded and scaled', note: '400 rows, 8 columns' },
];
function readExample(k: number): Reading {
  const f = FRAMES[k];
  return {
    ...EXAMPLE,
    value: f.rows.find((r) => r.i === EXAMPLE.row)!.v[EXAMPLE.column],
    filled: !!f.filled[EXAMPLE.column]?.has(EXAMPLE.row),
  };
}
function Plate() {
  const [shown, setShown] = useState(1);
  const [reading, setReading] = useState<Reading | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const hit = useRef<ReturnType<typeof paintCells>>(null);
  const theme = useTheme((s) => s.theme);
  const frame = FRAMES[shown];
  useLayoutEffect(() => {
    const cv = canvas.current!;
    const paint = () => (hit.current = paintCells(cv, frame, BASE, readPalette()));
    paint();
    return onResize(cv, paint);
  }, [frame, theme]);
  const r = reading ?? readExample(shown);
  const value =
    typeof r.value === 'number' && Math.abs(r.value) < 1e-9 && r.column !== 'target' ? '0.00' : cell(r.value);
  return (
    <section className="band inv" id="layers" aria-labelledby="s-plate">
      <div className="wrap split">
        <div>
          <h2 id="s-plate">Take a layer out and read it</h2>
          <p>This is the same table, laid flat. Point at a cell to see its value.</p>
          <div className="pick" role="group" aria-label="Layer">
            {[2, 1, 0].map((k) => (
              <button key={k} type="button" aria-pressed={k === shown} onClick={() => (setShown(k), setReading(null))}>
                <b>{k + 1}</b>
                <strong>{LAYERS[k].name}</strong>
                <span className="small">{LAYERS[k].note}</span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="plate">
            <div className="names" aria-hidden="true">
              {frame.columns.map((c) => (
                <span key={c} title={c}>
                  {c}
                </span>
              ))}
            </div>
            <canvas
              ref={canvas}
              role="img"
              aria-label={`${LAYERS[shown].name}: ${LAYERS[shown].note}.`}
              onPointerMove={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                setReading(hit.current?.(e.clientX - box.left, e.clientY - box.top) ?? null);
              }}
              onPointerLeave={() => setReading(null)}
            />
          </div>
          <p className="plate-read">
            <span>
              Row {r.row}, {r.column}:{' '}
              <span className={r.filled ? 'fill' : ''}>
                {value}
                {r.filled ? ', filled' : ''}
              </span>
            </span>
            <span className="muted">First row at the base, ten rows to a line</span>
          </p>
        </div>
      </div>
    </section>
  );
}

const WAYS: { strategy: CleanStrategy; name: string }[] = [
  { strategy: 'fill_mean', name: 'Mean' },
  { strategy: 'fill_median', name: 'Median' },
  { strategy: 'fill_mode', name: 'Mode' },
  { strategy: 'drop_rows', name: 'Drop rows' },
];
function Options() {
  const income = describe(FILE).find((c) => c.name === 'income')!;
  const ways = useMemo(
    () =>
      WAYS.map((w) => {
        const r = runClean({ kind: 'clean', column: 'income', strategy: w.strategy }, FILE);
        const frame = r.ok ? r.frame : FILE;
        const fill = { fill_mean: income.mean, fill_median: income.median, fill_mode: income.mode }[
          w.strategy as string
        ];
        return {
          ...w,
          frame,
          fill: fill === undefined ? 'nothing' : num(fill),
          mean: num(describe(frame).find((c) => c.name === 'income')!.mean),
        };
      }),
    [income],
  );
  const row = (label: string, value: (w: (typeof ways)[number]) => string) => (
    <div role="row">
      <div className="rowh" role="rowheader">
        {label}
      </div>
      {ways.map((w) => (
        <div className="v" role="cell" data-l={label} key={w.name}>
          {value(w)}
        </div>
      ))}
    </div>
  );
  return (
    <section className="band" id="options" aria-labelledby="s-opt">
      <div className="wrap">
        <div className="head">
          <h2 id="s-opt">See each option before you choose</h2>
          <p>
            Income is missing in {income.missing} rows. These are four of the seven ways to handle that, worked out on
            the same data. The highlighted bars are the values each one would add.
          </p>
        </div>
        <div className="variants" role="table" aria-label={`Four ways to handle ${income.missing} missing incomes`}>
          <div role="row">
            <div className="rowh" role="columnheader">
              <span className="vh">Measure</span>
            </div>
            {ways.map((w) => (
              <div className="vhd" role="columnheader" key={w.name}>
                {w.name}
              </div>
            ))}
          </div>
          {row('Fills with', (w) => w.fill)}
          {row('Rows after', (w) => int(w.frame.rows.length))}
          {row('Average becomes', (w) => w.mean)}
          <div role="row">
            <div className="rowh" role="rowheader">
              Shape after
            </div>
            {ways.map((w) => (
              <div role="cell" key={w.name}>
                <Histogram frame={w.frame} column="income" w={260} h={110} bins={18} />
              </div>
            ))}
          </div>
        </div>
        <p className="gap">
          Mode is a poor choice here. Every income is different, so “the most common value” is arbitrary. Side by side,
          that is easy to see.
        </p>
        <p className="gap">
          <Link className="btn" to="/upload">
            Try it on a file
          </Link>
        </p>
      </div>
    </section>
  );
}

function Word() {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useTheme((s) => s.theme);
  useEffect(() => {
    const cv = ref.current!;
    const text = 'AutomatedML';
    let width = 0;
    let live = true;
    const draw = () => {
      const w = cv.clientWidth;
      const x = cv.getContext('2d');
      if (!live || !w || !x || w === width) return;
      width = w;
      const dpr = Math.min(2, devicePixelRatio || 1);
      x.font = '900 100px Anybody';
      const size = (100 * w * 0.985) / x.measureText(text).width;
      x.font = `900 ${size}px Anybody`;
      const h = Math.ceil(x.measureText(text).actualBoundingBoxAscent * 1.02);
      cv.style.height = `${h}px`;
      const cells = document.createElement('canvas');
      cells.style.cssText = `position:absolute;visibility:hidden;width:${w}px;height:${h}px`;
      document.body.append(cells);
      paintCells(cells, CLEANED, BASE, readPalette(), 0);
      cells.remove();
      cv.width = w * dpr;
      cv.height = h * dpr;
      x.scale(dpr, dpr);
      x.font = `900 ${size}px Anybody`;
      x.fillText(text, 0, h);
      x.globalCompositeOperation = 'source-in';
      x.drawImage(cells, 0, 0, w, h);
    };
    let stop = () => {};
    void document.fonts.load('900 80px Anybody').then(() => {
      if (live) stop = onResize(cv, draw);
    });
    return () => {
      live = false;
      stop();
    };
  }, [theme]);
  return <canvas ref={ref} role="img" aria-label="AutomatedML, spelled out in cells from the sample file" />;
}

export default function HomePage() {
  useKeepAwake(); // the server sleeps when idle, so it is woken while people read
  useEffect(() => {
    document.title = 'AutomatedML AI: prepare data and train models without code';
  }, []);
  return (
    <div className="site">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <Top />
      <main id="main" tabIndex={-1}>
        <Formation />
        <Plate />
        <Options />
        <section className="band inv" id="know" aria-labelledby="s-know">
          <div className="wrap">
            <h2 id="s-know">What it does, and what to know first</h2>
            <div className="cols2">
              <div>
                <h3>What you can do</h3>
                <ul className="ruled">
                  <li>Upload a CSV or XLSX file and see every column, gap and distribution.</li>
                  <li>Plan fills, encoding and scaling, see the effect, then apply them together.</li>
                  <li>Undo applied steps, one at a time or all at once.</li>
                  <li>Train up to eight classifiers on the same split and compare them on five measures.</li>
                  <li>Ask an AI assistant about your columns and scores.</li>
                  <li>Download the prepared table.</li>
                </ul>
              </div>
              <div>
                <h3>Good to know</h3>
                <ul className="ruled">
                  <li>It predicts columns with exactly two values, such as yes and no stored as 1 and 0.</li>
                  <li>
                    Files can be up to 100 MB, though very large ones can take too long for the server. They are kept
                    for up to 7 days.
                  </li>
                  <li>Do not upload sensitive or personal information.</li>
                  <li>The server sleeps when nobody uses it. Waking it can take up to a minute.</li>
                  <li>Scores come from one split, so treat small gaps between models as chance.</li>
                </ul>
              </div>
            </div>
          </div>
        </section>
        <section className="close" aria-labelledby="s-end">
          <div className="wrap">
            <div className="row">
              <div>
                <h2 id="s-end">Start with a sample file</h2>
                <p className="lead">There are three, and each opens with one click.</p>
              </div>
              <Link className="btn solid" to="/upload">
                Open the app
              </Link>
            </div>
          </div>
          <Word />
        </section>
      </main>
      <footer>
        <div className="wrap">
          <p>
            AutomatedML AI by <a href="https://github.com/ro-rok">Rohan</a> © {new Date().getFullYear()}
          </p>
          <ul>
            <li>
              <a href={REPO}>Source on GitHub</a>
            </li>
          </ul>
        </div>
      </footer>
    </div>
  );
}
