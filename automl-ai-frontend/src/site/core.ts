// The standing core. Real cells as bricks around a cylinder: one sector per column, ten rows to a course, forty courses to a layer.
// Drawn with three.js when there is a graphics card, and as a Canvas 2D projection of the same model when there is not.
import { isMissing } from '../data/format';
import type { Frame } from '../data/types';
import { colourIndex, mix, normaliser, PER, readPalette, rgb, type Reading, type Rgb } from './cells';
import { onResize } from './onResize';

const TAU = Math.PI * 2;
const R = 19.1;
const COURSES = 40;
const SEAM = 1.3;
const CAP_H = 2.4;
/** The recorded run scored 80 held-out rows. Logistic Regression was right on 58. Which rows was not recorded, so the ring shows counts only. */
export const HELD_OUT = 80;
export const RIGHT = 58;

export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (t: number) => 1 - (1 - t) ** 3;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const angle = (columns: number, k: number, slot: number) =>
  ((k + ((slot + 0.5) / PER) * 0.965 + 0.0175) / columns) * TAU;

interface Brick {
  k: number;
  course: number;
  slot: number;
  t: number;
  colour: number;
  filled: boolean;
  bool: boolean;
  at: number;
}
export interface Layer {
  frame: Frame;
  C: number;
  bricks: Brick[];
}
export interface View {
  units: number;
  look: number;
  cx: number;
  cy: number;
  tilt: number;
  rot: number;
}
export interface CoreState {
  p: number;
  rot: number;
  pull: number[];
  view: View;
}
interface Spot {
  x: number;
  y: number;
  front: boolean;
}
interface Pick {
  layer: number;
  theta: number;
  course: number;
}
interface Renderer {
  resize(w: number, h: number): void;
  render(): void;
  retheme(): void;
  project(layer: number, theta: number, course: number): Spot;
  pick(x: number, y: number): Pick | null;
  dispose(): void;
}
export type Core = Awaited<ReturnType<typeof createCore>>;

function buildLayers(frames: Frame[], base: string[]): Layer[] {
  return frames.map((frame) => {
    const bricks: Brick[] = [];
    frame.columns.forEach((c, k) => {
      const level = normaliser(frame, c);
      const colour = colourIndex(c, base);
      const bool = frame.types[c] === 'boolean';
      frame.rows.forEach((r, j) => {
        const v = r.v[c];
        if (isMissing(v)) return;
        const at = (j / frame.rows.length) * 0.72 + (((j * 7919 + k * 104729) % 97) / 97) * 0.1;
        bricks.push({
          k,
          course: Math.floor(j / PER),
          slot: j % PER,
          t: level(v),
          colour,
          filled: !!frame.filled[c]?.has(r.i),
          bool,
          at,
        });
      });
    });
    return { frame, C: frame.columns.length, bricks };
  });
}

/** Everything that follows from progress p (0–4): how much of each layer has landed, how far it is pressed, and where it sits. */
function stackAt(p: number) {
  const f = [0, 1, 2, 3].map((k) => clamp(p - k));
  let y = 0;
  const layers = [0, 1, 2].map((k) => {
    const above = f.slice(k + 1, 3).reduce((a, b) => a + ease(b), 0);
    const press = above <= 1 ? lerp(1, 0.6, above) : lerp(0.6, 0.4, above - 1);
    const h = COURSES * press;
    const layer = { f: f[k], press, y, h };
    if (k === 0 || f[k] > 0) y += h * (k === 0 ? 1 : ease(clamp(f[k] * 1.4))) + SEAM * ease(k < 2 ? f[k + 1] : f[3]);
    return layer;
  });
  return { layers, cap: { f: f[3], y } };
}

/** Without a graphics card, WebGL runs on the processor at a few frames a second. Canvas 2D looks better there. */
function hasGraphicsCard() {
  try {
    const g = document.createElement('canvas').getContext('webgl2');
    if (!g) return false;
    const info = g.getExtension('WEBGL_debug_renderer_info');
    const name = info ? String(g.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    g.getExtension('WEBGL_lose_context')?.loseContext();
    return !/swiftshader|llvmpipe|softpipe|basic render/i.test(name);
  } catch {
    return false;
  }
}

export async function createCore(host: HTMLElement, frames: Frame[], base: string[], signal: AbortSignal) {
  const layers = buildLayers(frames, base);
  const state: CoreState = {
    p: 1,
    rot: 0,
    pull: [0, 0, 0],
    view: { units: 74, look: 20, cx: 0.5, cy: 0.5, tilt: 0.19, rot: 0 },
  };
  let canvas = document.createElement('canvas');
  let impl: Renderer | null = null;
  if (hasGraphicsCard()) {
    try {
      impl = await drawWithThree(canvas, layers, state);
    } catch {
      canvas = document.createElement('canvas'); // a canvas keeps its first context, so the fallback needs a new one
    }
  }
  const r = impl ?? drawFlat(canvas, layers, state);
  if (signal.aborted) {
    r.dispose();
    return null;
  }
  host.dataset.renderer = impl ? 'webgl' : '2d';
  canvas.setAttribute('aria-hidden', 'true');
  host.prepend(canvas);
  const resize = () => {
    r.resize(Math.max(1, host.clientWidth), Math.max(1, host.clientHeight));
    r.render();
  };
  resize();
  const stopWatching = onResize(host, resize);
  return {
    layers,
    state,
    render: r.render,
    retheme: r.retheme,
    /** Screen position of a spot on the core, and whether it faces the reader. */
    project: r.project,
    cellAt(clientX: number, clientY: number): (Reading & Pick) | null {
      const box = canvas.getBoundingClientRect();
      const hit = r.pick(clientX - box.left, clientY - box.top);
      if (!hit) return null;
      const { frame, C } = layers[hit.layer];
      const q = ((((hit.theta % TAU) + TAU) % TAU) / TAU) * C;
      const k = Math.floor(q);
      const row = frame.rows[hit.course * PER + Math.floor(clamp((q - k - 0.0175) / 0.965, 0, 0.999) * PER)];
      const column = frame.columns[k];
      if (!row || !column) return null;
      return { ...hit, row: row.i, column, value: row.v[column], filled: !!frame.filled[column]?.has(row.i) };
    },
    dispose() {
      stopWatching();
      r.dispose();
      canvas.remove();
    },
  };
}

async function drawWithThree(canvas: HTMLCanvasElement, layers: Layer[], s: CoreState): Promise<Renderer> {
  const T = await import('three');
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(24, 1, 1, 2000);
  const spin = new T.Group();
  const key = new T.DirectionalLight(0xffffff, 3);
  const fill = new T.DirectionalLight(0xffffff, 0.5);
  const sky = new T.HemisphereLight(0xffffff, 0x223330, 0.7);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -60, right: 60, top: 80, bottom: -80, near: 1, far: 300 });
  key.shadow.bias = -0.0012;
  key.shadow.normalBias = 0.06;
  scene.add(spin, key, key.target, fill, fill.target, sky);

  const box = new T.BoxGeometry(1, 1, 1);
  box.translate(0, 0, -0.5);
  const drum = new T.CylinderGeometry(R - 2.5, R - 2.5, 1, 72);
  const brick = new T.MeshStandardMaterial({ roughness: 0.82, metalness: 0.02 });
  const inside = new T.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const o = new T.Object3D();
  const col = new T.Color();
  const bricks = (count: number) => {
    const m = new T.InstancedMesh(box, brick, count);
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    return m;
  };
  const groups = layers.map((L) => {
    const g = new T.Group();
    const m = bricks(L.bricks.length);
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    const plug = new T.Mesh(drum, inside);
    plug.receiveShadow = true;
    g.add(m, plug);
    spin.add(g);
    return { g, m, plug, drawn: -1 };
  });
  const cap = bricks(HELD_OUT);
  const capPlug = new T.Mesh(drum, inside);
  spin.add(cap, capPlug);

  const placeLayer = (k: number, f: number) => {
    const L = layers[k];
    const G = groups[k];
    if (Math.abs(G.drawn - f) < 1e-5) return;
    G.drawn = f;
    const w = ((TAU * R) / L.C / PER) * 0.93;
    L.bricks.forEach((c, i) => {
      const t = clamp((f - c.at) / 0.17);
      const e = 1 - (1 - t) ** 2.4;
      const th = angle(L.C, c.k, c.slot);
      const out = c.filled ? 1.7 : c.bool ? (c.t ? 1.15 : -0.75) : -0.5 + c.t * 1.5;
      const r = R + out + (1 - e) * 5;
      const grow = clamp(t * 5);
      o.position.set(Math.sin(th) * r, c.course + 0.5 + (1 - e) * (26 + (c.slot % 4) * 3), Math.cos(th) * r);
      o.rotation.set((1 - e) * (1.4 + (c.slot % 3)), th, (1 - e) * 1.1);
      o.scale.set(w * grow, 0.84 * grow, 3.6 * grow);
      o.updateMatrix();
      G.m.setMatrixAt(i, o.matrix);
    });
    G.m.instanceMatrix.needsUpdate = true;
    const level = clamp((f - 0.02) / 0.8) * COURSES;
    G.plug.scale.y = Math.max(0.01, level);
    G.plug.position.y = level / 2;
    G.plug.visible = level > 0.1;
  };
  const placeCap = (f: number, y: number) => {
    cap.visible = capPlug.visible = f > 0.001;
    if (!cap.visible) return;
    for (let i = 0; i < HELD_OUT; i++) {
      const t = ease(clamp((f - (i / HELD_OUT) * 0.7) / 0.3));
      const th = ((i + 0.5) / HELD_OUT) * TAU;
      const h = i < RIGHT ? CAP_H : CAP_H * 0.32;
      const grow = clamp(t * 4);
      o.position.set(Math.sin(th) * (R + 0.2), y + h / 2 + (1 - t) * 16, Math.cos(th) * (R + 0.2));
      o.rotation.set(0, th, 0);
      o.scale.set(1.32 * grow, h * grow, 3.2 * grow);
      o.updateMatrix();
      cap.setMatrixAt(i, o.matrix);
    }
    cap.instanceMatrix.needsUpdate = true;
    const h = CAP_H * 0.3 * ease(f);
    capPlug.scale.y = Math.max(0.01, h);
    capPlug.position.y = y + h / 2;
  };

  const paint = (c: InstanceType<typeof T.Color>, a: Rgb) =>
    c.setRGB(a[0] / 255, a[1] / 255, a[2] / 255, T.SRGBColorSpace);
  const retheme = () => {
    const P = readPalette();
    const lo = new T.Color();
    const hi = new T.Color();
    paint(lo, P.rock);
    groups.forEach((G, k) => {
      layers[k].bricks.forEach((c, i) => {
        if (c.filled) paint(col, P.imputed);
        else col.copy(lo).lerp(paint(hi, P.columns[c.colour]), P.light ? 0.3 + c.t * 0.7 : 0.2 + c.t * 0.72);
        G.m.setColorAt(i, col);
      });
      if (G.m.instanceColor) G.m.instanceColor.needsUpdate = true;
    });
    for (let i = 0; i < HELD_OUT; i++) cap.setColorAt(i, paint(col, i < RIGHT ? P.text : P.line));
    if (cap.instanceColor) cap.instanceColor.needsUpdate = true;
    paint(inside.color, P.core);
    key.intensity = P.light ? 2.7 : 3.4;
    fill.intensity = P.light ? 0.9 : 0.55;
    sky.intensity = P.light ? 1.7 : 0.55;
    sky.color.set(P.light ? 0xffffff : 0xe8eaf2);
    sky.groundColor.set(P.light ? 0xc4c6cc : 0x101116);
    fill.color.set(P.light ? 0xffffff : 0xc4c8d8);
  };
  retheme();

  let W = 1;
  let H = 1;
  const v3 = new T.Vector3();
  const ray = new T.Raycaster();
  return {
    retheme,
    resize(w, h) {
      [W, H] = [w, h];
      renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
      renderer.setSize(W, H, false);
    },
    render() {
      const st = stackAt(s.p);
      groups.forEach((G, k) => {
        const L = st.layers[k];
        G.g.visible = k === 0 || L.f > 0.001;
        G.g.position.set(Math.cos(s.rot) * s.pull[k], L.y, Math.sin(s.rot) * s.pull[k]);
        G.g.scale.y = L.press;
        if (G.g.visible) placeLayer(k, L.f);
      });
      placeCap(st.cap.f, st.cap.y);
      spin.rotation.y = s.rot;
      const { units, look, tilt, cx, cy } = s.view;
      const dist = units / 2 / Math.tan((cam.fov * Math.PI) / 360);
      cam.aspect = W / H;
      cam.position.set(0, look + Math.sin(tilt) * dist, Math.cos(tilt) * dist);
      cam.lookAt(0, look, 0);
      cam.setViewOffset(W, H, (0.5 - cx) * W, (0.5 - cy) * H, W, H);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      key.position.set(-62, look + 62, 70);
      key.target.position.set(0, look, 0);
      fill.position.set(80, look - 10, 40);
      fill.target.position.set(0, look, 0);
      renderer.render(scene, cam);
    },
    project(k, theta, course) {
      const st = stackAt(s.p);
      const L = k === 3 ? { y: st.cap.y, press: 1 } : st.layers[k];
      const a = theta + s.rot;
      v3.set(Math.sin(a) * (R + 1) + (s.pull[k] ?? 0), L.y + course * L.press, Math.cos(a) * (R + 1)).project(cam);
      return { x: ((v3.x + 1) / 2) * W, y: ((1 - v3.y) / 2) * H, front: Math.cos(a) > 0.12 };
    },
    pick(x, y) {
      ray.setFromCamera(new T.Vector2((x / W) * 2 - 1, 1 - (y / H) * 2), cam);
      const { origin: a, direction: d } = ray.ray;
      let best: (Pick & { t: number }) | null = null;
      stackAt(s.p).layers.forEach((L, k) => {
        if (k && L.f < 0.999) return;
        const ax = a.x - s.pull[k];
        const A = d.x * d.x + d.z * d.z;
        const B = 2 * (ax * d.x + a.z * d.z);
        const disc = B * B - 4 * A * (ax * ax + a.z * a.z - (R + 0.6) ** 2);
        if (disc < 0) return;
        const t = (-B - Math.sqrt(disc)) / (2 * A);
        const py = a.y + d.y * t;
        if (py < L.y || py > L.y + L.h || (best && best.t < t)) return;
        best = {
          t,
          layer: k,
          theta: Math.atan2(ax + d.x * t, a.z + d.z * t) - s.rot,
          course: Math.min(COURSES - 1, Math.floor((py - L.y) / L.press)),
        };
      });
      return best;
    },
    dispose() {
      [...groups.map((G) => G.m), cap].forEach((m) => m.dispose());
      [box, drum, brick, inside].forEach((x) => x.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

/** The same bricks without perspective: only the half that faces the reader. */
function drawFlat(canvas: HTMLCanvasElement, layers: Layer[], s: CoreState): Renderer {
  const x = canvas.getContext('2d')!;
  let P = readPalette();
  let W = 1;
  let H = 1;
  let dpr = 1;
  const lit = (c: Rgb, l: number) => rgb(c.map((v) => Math.round(clamp((v * l) / 255) * 255)) as Rgb);
  const u = () => H / s.view.units;
  const X = (v: number) => W * s.view.cx + v * u();
  const Y = (y: number, z: number) =>
    H * s.view.cy - ((y - s.view.look) * Math.cos(s.view.tilt) - z * Math.sin(s.view.tilt)) * u();
  const ellipse = (y: number, r: number, fill: string, px = 0) => {
    x.beginPath();
    x.ellipse(X(px), Y(y, 0), r * u(), r * u() * Math.sin(s.view.tilt), 0, 0, TAU);
    x.fillStyle = fill;
    x.fill();
  };
  return {
    retheme() {
      P = readPalette();
    },
    resize(w, h) {
      [W, H] = [w, h];
      dpr = Math.min(2, devicePixelRatio || 1);
      canvas.width = W * dpr;
      canvas.height = H * dpr;
    },
    render() {
      const st = stackAt(s.p);
      const U = u();
      const cos = Math.cos(s.view.tilt);
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.clearRect(0, 0, W, H);
      st.layers.forEach((L, k) => {
        if (k && L.f <= 0.001) return;
        const { bricks, C } = layers[k];
        const half = ((TAU * R) / C / PER) * 0.46;
        const px = s.pull[k];
        const level = clamp((L.f - 0.02) / 0.8) * L.h;
        ellipse(L.y, R - 2, rgb(P.core), px);
        x.fillRect(X(px - R + 2), Y(L.y + level, 0), (R - 2) * 2 * U, level * cos * U);
        for (const c of bricks) {
          const t = clamp((L.f - c.at) / 0.17);
          const th = angle(C, c.k, c.slot) + s.rot;
          const cz = Math.cos(th);
          if (t <= 0 || cz < 0.02) continue;
          const e = 1 - (1 - t) ** 2.4;
          const r = R + (c.filled ? 1.4 : c.bool ? (c.t ? 1 : -0.7) : -0.5 + c.t * 1.3);
          const x0 = Math.sin(th) * r - cz * half;
          const x1 = Math.sin(th) * r + cz * half;
          const h = 0.84 * L.press;
          const light = clamp(0.42 + 0.75 * (Math.sin(th) * -0.55 + cz * 0.62));
          x.fillStyle = lit(
            c.filled ? P.imputed : mix(P.rock, P.columns[c.colour], 0.32 + c.t * 0.68),
            P.light ? 0.62 + light * 0.42 : 0.28 + light * 0.86,
          );
          x.fillRect(
            X(px + x0),
            Y(L.y + (c.course + 0.08) * L.press + (1 - e) * 26 + h, cz * r),
            Math.max(0.5, (x1 - x0) * U),
            Math.max(0.6, h * cos * U),
          );
        }
        if (L.f > 0.8) ellipse(L.y + L.h, R - 0.4, rgb(P.rock), px);
      });
      if (st.cap.f <= 0.001) return;
      for (let i = 0; i < HELD_OUT; i++) {
        const th = ((i + 0.5) / HELD_OUT) * TAU + s.rot;
        const cz = Math.cos(th);
        const t = ease(clamp((st.cap.f - (i / HELD_OUT) * 0.7) / 0.3));
        if (cz < 0.02 || !t) continue;
        const h = i < RIGHT ? CAP_H : CAP_H * 0.32;
        x.fillStyle = lit(i < RIGHT ? P.text : P.line, P.light ? 1 : 0.55 + cz * 0.45);
        x.fillRect(X(Math.sin(th) * R - 0.65 * cz), Y(st.cap.y + h + (1 - t) * 16, cz * R), 1.3 * cz * U, h * U);
      }
    },
    project(k, theta, course) {
      const st = stackAt(s.p);
      const L = k === 3 ? { y: st.cap.y, press: 1 } : st.layers[k];
      const a = theta + s.rot;
      return {
        x: X(Math.sin(a) * (R + 1) + (s.pull[k] ?? 0)),
        y: Y(L.y + course * L.press, Math.cos(a) * R),
        front: Math.cos(a) > 0.12,
      };
    },
    pick(px, py) {
      const st = stackAt(s.p);
      for (let k = 2; k >= 0; k--) {
        const L = st.layers[k];
        const wx = (px - W * s.view.cx) / u() - s.pull[k];
        if ((k && L.f < 0.999) || Math.abs(wx) > R) continue;
        const z = Math.sqrt(R * R - wx * wx);
        const y = ((H * s.view.cy - py) / u() + z * Math.sin(s.view.tilt)) / Math.cos(s.view.tilt) + s.view.look;
        if (y >= L.y && y <= L.y + L.h)
          return {
            layer: k,
            theta: Math.atan2(wx, z) - s.rot,
            course: Math.min(COURSES - 1, Math.floor((y - L.y) / L.press)),
          };
      }
      return null;
    },
    dispose() {},
  };
}
