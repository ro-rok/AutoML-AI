// Scroll decides how much of the core exists. Run, Pause and Next layer do the same by hand. Nothing takes over the scroll.
import { cell, isMissing, num } from '../data/format';
import { useTheme } from '../ui/theme';
import { angle, clamp, createCore, HELD_OUT, RIGHT, type View } from './core';
import { BASE, EXAMPLE, FRAMES } from './sample';

type Side = 'left' | 'right';
/** intro: the first layer builds itself. scroll: follows the page. run: plays by itself. held: stays where a button left it. */
type Mode = 'intro' | 'scroll' | 'run' | 'held';
interface Note {
  layer: number;
  label: string;
  value: string;
  filled?: boolean;
  more?: string;
  theta?: number;
  course?: number;
}

const TAU = Math.PI * 2;
const zero = (v: unknown) => typeof v === 'number' && Math.abs(v) < 1e-9;
const at = (k: number) => FRAMES[k].rows.find((r) => r.i === EXAMPLE.row)!.v[EXAMPLE.column];
const label = `Row ${EXAMPLE.row}, ${EXAMPLE.column}`;
const NOTES: Note[] = [
  { layer: 0, label, value: '∅ missing' },
  { layer: 0, label, value: '∅ missing' },
  { layer: 1, label, value: num(at(1)), filled: true, more: 'filled with the mean' },
  { layer: 2, label, value: zero(at(2)) ? '0.00' : num(at(2)), filled: true, more: 'computed, not missing' },
  { layer: 3, label: 'Logistic Regression', value: `${RIGHT} of ${HELD_OUT} right`, more: 'one split, 7 Dec 2026' },
];
const STATE: [string, string][] = [
  ['Laying the file', ''],
  ['Layer 1', '400 rows, 77 gaps'],
  ['Layer 2', '77 gaps filled'],
  ['Layer 3', '6 columns to 8'],
  ['Top', '80 rows held out'],
];
const wide = () => innerWidth > 1080;

/** Camera and turn for each stop. The income column is kept facing the readout. */
function pose(p: number, side: Side): View {
  const room = Math.max(130, innerHeight - 470);
  const phone = (50 * innerHeight) / room;
  const units = wide()
    ? [76, 76, 94, 113, 117]
    : innerWidth > 700
      ? [118, 122, 138, 158, 162]
      : [phone, Math.max(phone, 122), 134, 150, 154];
  const look = [20, 20, 31, 42, 43.5];
  const k = clamp(p, 0, 4);
  const i = Math.min(3, Math.floor(k));
  const t = k - i;
  const between = (a: number[]) => a[i] + (a[i + 1] - a[i]) * (t * t * (3 - 2 * t));
  const cy = wide()
    ? 0.5
    : innerWidth > 700
      ? k < 1.02
        ? 0.69
        : 0.36
      : k < 1.02
        ? (400 + room / 2) / innerHeight + 0.025
        : 0.35;
  return {
    units: between(units),
    look: between(look),
    cx: 0.5,
    cy,
    tilt: 0.19,
    rot: (-1.5 / (k > 2.4 ? 8 : 6)) * TAU + (side === 'left' ? -0.42 : 0.42),
  };
}

export function mountFormation(root: HTMLElement): () => void {
  const ctl = new AbortController();
  let stop = () => {};
  const host = root.querySelector<HTMLElement>('.core3d')!;
  void createCore(host, FRAMES, BASE, ctl.signal).then((core) => {
    if (core && ctl.signal.aborted) core.dispose();
    else if (core) stop = start(root, host, core, ctl.signal);
  });
  return () => {
    ctl.abort();
    stop();
  };
}

function start(
  root: HTMLElement,
  host: HTMLElement,
  core: NonNullable<Awaited<ReturnType<typeof createCore>>>,
  signal: AbortSignal,
) {
  const $ = <E extends HTMLElement>(q: string) => root.querySelector<E>(q)!;
  const stage = $('.stage');
  const run = $<HTMLButtonElement>('[data-run]');
  const next = $<HTMLButtonElement>('[data-next]');
  const out = $('output');
  const tag = $('.tag');
  const card = $('.card');
  const line = $('.line');
  const names = $('.layers');
  const buttons = [...names.querySelectorAll('button')];
  const panels = [...root.querySelectorAll<HTMLElement>('.panel')];
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let p = still ? 1 : 0.3;
  let target = 1;
  let side: Side = 'right';
  let mode: Mode = still ? 'held' : 'intro';
  let note = 1;
  let hover: Note | null = null;
  let pulled: number | null = null;
  let drag = 0;
  let view = pose(1, 'right');
  let last = performance.now();
  let raf = 0;
  let shownState = -1;
  let shownNote: Note | null = null;

  const kick = () => {
    if (!raf && !signal.aborted) raf = requestAnimationFrame(frame);
  };
  const setMode = (m: Mode) => {
    mode = m;
    run.textContent = m === 'run' || m === 'intro' ? 'Pause' : Math.min(p, target) >= 3.99 ? 'Run again' : 'Run';
  };

  /** The card that reads one value, tied by a line to the brick it describes. */
  function placeReadout() {
    const n = hover ?? NOTES[note];
    const right = side === 'right';
    const theta =
      n.theta ??
      (n.layer === 3 ? -core.state.rot + (right ? 0.5 : -0.5) : angle(core.layers[n.layer].C, 1, EXAMPLE.row));
    const a = core.project(n.layer, theta, n.layer === 3 ? 1.2 : (n.course ?? 0.5) + 0.4);
    const landed = n.layer === 0 ? 0.25 : n.layer === 3 ? 3.9 : n.layer + 0.3;
    tag.hidden = p < landed || !a.front;
    if (tag.hidden) return;
    if (shownNote !== n) {
      shownNote = n;
      const value = document.createElement('b');
      value.textContent = n.value;
      if (n.filled) value.className = 'is-filled';
      card.replaceChildren(n.label, value, n.more ?? '');
    }
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const W = host.clientWidth;
    const edge = core.project(n.layer, -core.state.rot + (right ? 1.42 : -1.42), 0).x;
    const x = wide() ? clamp(right ? edge + 46 : edge - 46 - w, 12, W - w - 12) : right ? W - w - 14 : 14;
    const y = clamp(a.y + (wide() ? 34 : 26), 84, host.clientHeight - h - 76);
    const ex = right ? x - a.x : x - a.x + w;
    const ey = y - a.y + (wide() ? 18 : 0);
    tag.style.transform = `translate(${a.x}px,${a.y}px)`;
    card.style.transform = `translate(${x - a.x}px,${y - a.y}px)`;
    line.style.width = `${Math.hypot(ex, ey)}px`;
    line.style.transform = `rotate(${Math.atan2(ey, ex)}rad)`;
  }
  /** Layer names share the readout's side, away from the text. */
  function placeNames() {
    names.classList.toggle('left', side === 'left');
    const dir = side === 'right' ? 1 : -1;
    buttons.forEach((b, k) => {
      const built = k === 0 ? p > 0.5 : p > k + 0.55;
      b.classList.toggle('is-off', !(built && (note >= 2 || pulled !== null)));
      const a = core.project(k, -core.state.rot + dir * 1.4, k < NOTES[note].layer ? 9 : 30);
      b.style.transform = `translate(${dir > 0 ? a.x + 12 : a.x - 12 - b.offsetWidth}px,${a.y - 20}px)`;
    });
  }
  function sayState() {
    const s = p < 0.97 ? 0 : clamp(Math.floor(p + 0.03), 1, 4);
    if (s === shownState) return;
    shownState = s;
    const [a, b] = STATE[s];
    const long = document.createElement('span');
    long.className = 'long';
    long.textContent = b && `: ${b}`;
    out.replaceChildren(a, long);
  }

  function frame(now: number) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    let busy = false;
    if (mode === 'run') {
      p = Math.min(4, p + dt * 0.34);
      note = clamp(Math.floor(p + 0.02) + (p % 1 > 0.7 && p < 4 ? 1 : 0), 1, 4);
      busy = p < 4;
      target = p;
      if (!busy) setMode('held');
    } else {
      const d = target - p;
      if (Math.abs(d) > 0.0008) {
        p += mode === 'intro' ? Math.min(d, dt * 0.22) : d * Math.min(1, dt * 7);
        busy = true;
      } else {
        p = target;
        if (mode === 'intro') setMode('held');
      }
    }
    const want = pose(p, side);
    const follow = still ? 1 : 1 - Math.exp(-dt * 4.5);
    for (const k of Object.keys(want) as (keyof View)[]) {
      const d = want[k] - view[k];
      if (Math.abs(d) < 0.001) continue;
      view[k] += d * follow;
      busy = true;
    }
    core.state.pull.forEach((x, k) => {
      const d = (pulled === k ? (side === 'right' ? -11 : 11) : 0) - x;
      if (Math.abs(d) < 0.01) return;
      core.state.pull[k] += still ? d : d * Math.min(1, dt * 8);
      busy = true;
    });
    Object.assign(core.state, { p, rot: view.rot + drag, view });
    core.render();
    placeReadout();
    placeNames();
    sayState();
    if (busy) kick();
  }

  function stepOnce() {
    const from = p >= 3.98 ? 0 : Math.floor(p + 0.02);
    if (!from) p = still ? 1 : 0.05;
    target = Math.min(4, from + 1);
    note = target;
    if (still) p = target;
    setMode('held');
    last = performance.now();
    kick();
  }
  function toggleRun() {
    if (mode === 'run' || mode === 'intro') {
      target = p;
      setMode('held');
    } else {
      if (p >= 3.99) {
        p = 0.02;
        note = 1;
      }
      setMode('run');
      last = performance.now();
    }
    kick();
  }

  let seen = scrollY;
  /** Each panel brings its layer in as it arrives, then holds it while it is read. */
  function onScroll() {
    if (Math.abs(scrollY - seen) <= 3) return;
    seen = scrollY;
    follow();
  }
  function follow() {
    let t = 1;
    let n = 1;
    panels.forEach((el, i) => {
      if (!i) return;
      const f = clamp((innerHeight * 1.02 - el.getBoundingClientRect().top) / (innerHeight * 0.78));
      if (i > 1) t += f;
      if (f > 0.5) n = i;
    });
    target = still ? Math.round(t) : t;
    if (still) p = target;
    note = n;
    side = panels[n].classList.contains('r') && wide() && scrollY > innerHeight * 0.4 ? 'left' : 'right';
    hover = null;
    setMode('scroll');
    last = performance.now();
    kick();
  }

  function read(e: MouseEvent) {
    const c = core.cellAt(e.clientX, e.clientY);
    if (!c) {
      if (hover) kick();
      hover = null;
      return;
    }
    hover = {
      layer: c.layer,
      theta: c.theta,
      course: c.course,
      label: `Row ${c.row}, ${c.column}`,
      value: c.layer === 2 && c.column !== 'target' && zero(c.value) ? '0.00' : cell(c.value),
      filled: c.filled,
      more: c.filled ? 'filled' : isMissing(c.value) ? 'not recorded' : `layer ${c.layer + 1}`,
    };
    kick();
  }

  const on = { signal };
  let down: { x: number; drag: number } | null = null;
  run.addEventListener('click', toggleRun, on);
  next.addEventListener('click', stepOnce, on);
  addEventListener('scroll', onScroll, { passive: true, signal });
  addEventListener('resize', () => ((view = pose(p, side)), kick()), on);
  host.addEventListener('pointerdown', (e) => (down = { x: e.clientX, drag }), on);
  addEventListener('pointerup', () => (down = null), on);
  addEventListener('pointercancel', () => (down = null), on);
  host.addEventListener(
    'pointermove',
    (e) => {
      if (down) {
        drag = down.drag + (e.clientX - down.x) * 0.008;
        hover = null;
        kick();
      } else if (e.pointerType !== 'touch') read(e);
    },
    on,
  );
  host.addEventListener('pointerleave', () => ((hover = null), kick()), on);
  host.addEventListener('click', read, on);
  buttons.forEach((b, k) =>
    b.addEventListener(
      'click',
      () => {
        pulled = pulled === k ? null : k;
        buttons.forEach((x, i) => x.setAttribute('aria-pressed', String(i === pulled)));
        kick();
      },
      on,
    ),
  );
  const offTheme = useTheme.subscribe(() => (core.retheme(), kick()));
  const watcher = new IntersectionObserver(([e]) => {
    if (e.isIntersecting || mode !== 'run') return;
    target = p;
    setMode('held');
  });
  watcher.observe(stage);

  run.hidden = still;
  setMode(mode);
  if (scrollY > innerHeight * 0.3) follow();
  kick();
  host.dataset.ready = 'true';
  return () => {
    cancelAnimationFrame(raf);
    watcher.disconnect();
    offTheme();
    core.dispose();
  };
}
