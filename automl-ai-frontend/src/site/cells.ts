// One mark is one cell: ten rows to a line, one block per column, the first row of the file at the base.
// A missing cell is an outline, a filled cell has its own colour, and brightness follows the value.
import { isMissing } from '../data/format';
import { numbers, present } from '../data/frame';
import type { Cell, Frame } from '../data/types';

export type Rgb = [number, number, number];
export const PER = 10;
export interface Reading {
  row: number;
  column: string;
  value: Cell;
  filled: boolean;
}

const hex = (s: string): Rgb => {
  const m = /^#(..)(..)(..)/.exec(s.trim());
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [128, 128, 128];
};
export const mix = (a: Rgb, b: Rgb, t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t)) as Rgb;
export const rgb = (c: Rgb) => `rgb(${c.join(',')})`;

/** The canvas uses the same tokens as the rest of the page. */
export function readPalette() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => hex(css.getPropertyValue(name));
  return {
    light: document.documentElement.dataset.theme === 'light',
    columns: [1, 2, 3, 4, 5, 6].map((i) => v(`--col-${i}`)),
    bg: v('--bg'),
    hole: v('--hole'),
    imputed: v('--imputed'),
    void: v('--void'),
    text: v('--text'),
    rock: v('--rock'),
    core: v('--core'),
    line: v('--line-2'),
  };
}
export type Palette = ReturnType<typeof readPalette>;

/** One-hot columns keep the colour of the column they came from. */
export function colourIndex(name: string, base: string[]) {
  const i = base.indexOf(name);
  return (
    (i >= 0
      ? i
      : Math.max(
          0,
          base.findIndex((b) => name.startsWith(`${b}_`)),
        )) % 6
  );
}
/** Value to 0–1, clipped at the 3rd and 97th percentile so one large income does not flatten the rest. */
export function normaliser(f: Frame, c: string): (v: Cell) => number {
  if (f.types[c] === 'numerical') {
    const sorted = numbers(f, c).sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.03)] ?? 0;
    const hi = sorted[Math.floor(sorted.length * 0.97)] ?? 1;
    return (v) => Math.max(0, Math.min(1, (Number(v) - lo) / (hi - lo || 1)));
  }
  const kinds = [...new Set(present(f, c))].sort();
  return (v) =>
    typeof v === 'boolean' ? Number(v) : kinds.length < 2 ? 1 : kinds.indexOf(v as string) / (kinds.length - 1);
}

/** Draws a table at the canvas's CSS size and returns a function that reads the cell under a point. */
export function paintCells(
  cv: HTMLCanvasElement,
  f: Frame,
  base: string[],
  P: Palette,
  gap = 3,
): ((x: number, y: number) => Reading | null) | null {
  const dpr = Math.min(3, devicePixelRatio || 1);
  const W = Math.round(cv.clientWidth * dpr);
  const H = Math.round(cv.clientHeight * dpr);
  const x = cv.getContext('2d');
  if (!W || !H || !x) return null;
  cv.width = W;
  cv.height = H;
  const lines = Math.ceil(f.rows.length / PER);
  const g = gap ? Math.max(1, Math.round(gap * dpr)) : 1;
  const bw = (W - g * (f.columns.length - 1)) / f.columns.length;
  const cw = bw / PER;
  const ch = H / lines;
  const padX = cw >= 3.4 ? 1 : 0;
  const padY = ch >= 2.6 ? Math.max(1, Math.round(ch * 0.14)) : 0;
  const low = P.light ? 0.34 : 0.4;
  f.columns.forEach((c, k) => {
    const level = normaliser(f, c);
    const shades = Array.from({ length: 9 }, (_, i) =>
      rgb(mix(P.bg, P.columns[colourIndex(c, base)], low + ((1 - low) * i) / 8)),
    );
    f.rows.forEach((r, j) => {
      const v = r.v[c];
      const line = lines - 1 - Math.floor(j / PER);
      const x0 = Math.round(k * (bw + g) + (j % PER) * cw);
      const y0 = Math.round(line * ch);
      const w = Math.max(1, Math.round(k * (bw + g) + ((j % PER) + 1) * cw) - x0 - padX);
      const h = Math.max(1, Math.round((line + 1) * ch) - y0 - padY);
      if (isMissing(v)) {
        x.fillStyle = rgb(P.hole);
        x.fillRect(x0, y0, w, h);
        if (cw > 5 && ch > 4 * dpr) {
          x.strokeStyle = rgb(P.void);
          x.lineWidth = Math.max(1, dpr * 0.8);
          x.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);
        }
        return;
      }
      x.fillStyle = f.filled[c]?.has(r.i) ? rgb(P.imputed) : shades[Math.round(level(v) * 8)];
      x.fillRect(x0, y0, w, h);
    });
  });
  return (px, py) => {
    const k = Math.floor((px * dpr) / (bw + g));
    const slot = Math.floor((px * dpr - k * (bw + g)) / cw);
    const row = f.rows[(lines - 1 - Math.floor((py * dpr) / ch)) * PER + slot];
    const column = f.columns[k];
    if (!column || slot < 0 || slot >= PER || !row) return null;
    return { row: row.i, column, value: row.v[column], filled: !!f.filled[column]?.has(row.i) };
  };
}
