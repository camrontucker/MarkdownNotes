/**
 * Freehand sketches, kept in a Markdown note as a ```sketch block:
 *
 *   ```sketch
 *   360x240
 *   ink 4 12,30 14,31 …
 *   blue 8 40,60,55 42,61,60 …
 *   ```
 *
 * The first line is the drawing's size; each line after it is a stroke: colour, pen size, then points
 * as x,y, or x,y,pressure (0–100) when drawn with a pen that reports pressure.
 */
import { getStroke } from 'perfect-freehand';

export const SKETCH_COLORS = {
  ink: 'currentColor',
  red: '#e5484d',
  orange: '#f76b15',
  green: '#30a46c',
  blue: '#0b84f3',
  purple: '#8e4ec6',
} as const;
export type SketchColor = keyof typeof SKETCH_COLORS;
export const PEN_SIZES = [2, 4, 8] as const;

export interface Stroke {
  color: SketchColor;
  size: number;
  /** [x, y, pressure 0–1]; pressure is undefined for finger and mouse strokes. */
  points: [number, number, number?][];
}

export interface Sketch {
  width: number;
  height: number;
  strokes: Stroke[];
}

const clampSize = (n: number) => (Number.isFinite(n) && n > 0 ? Math.min(n, 64) : 4);
const round = (n: number) => Math.round(n * 10) / 10;

export function parseSketch(source: string): Sketch {
  const [head = '', ...lines] = source.trim().split('\n');
  const size = head.match(/^(\d+)x(\d+)$/);
  const sketch: Sketch = { width: size ? Number(size[1]) : 600, height: size ? Number(size[2]) : 400, strokes: [] };
  for (const line of size ? lines : [head, ...lines]) {
    const [color, width, ...points] = line.trim().split(/\s+/);
    if (!points.length) continue;
    sketch.strokes.push({
      color: color in SKETCH_COLORS ? (color as SketchColor) : 'ink',
      size: clampSize(Number(width)),
      points: points
        .map((p) => p.split(',').map(Number))
        .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
        .map(([x, y, p]) => [x, y, Number.isFinite(p) ? p / 100 : undefined]),
    });
  }
  return sketch;
}

/** The sketch cut down to its drawing, with a small margin: the empty page around it is left out. */
export function trimSketch(sketch: Sketch, margin = 12): Sketch {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of sketch.strokes) {
    // The ink spreads about the pen's width either side of the line drawn.
    const r = s.size * 1.6;
    for (const [x, y] of s.points) {
      minX = Math.min(minX, x - r);
      minY = Math.min(minY, y - r);
      maxX = Math.max(maxX, x + r);
      maxY = Math.max(maxY, y + r);
    }
  }
  if (minX > maxX) return sketch;
  const dx = margin - minX;
  const dy = margin - minY;
  return {
    width: Math.ceil(maxX - minX + margin * 2),
    height: Math.ceil(maxY - minY + margin * 2),
    strokes: sketch.strokes.map((s) => ({ ...s, points: s.points.map(([x, y, p]) => [x + dx, y + dy, p]) })),
  };
}

export function serializeSketch(sketch: Sketch): string {
  const lines = sketch.strokes.map(
    (s) =>
      `${s.color} ${s.size} ${s.points
        .map(([x, y, p]) => (p === undefined ? `${round(x)},${round(y)}` : `${round(x)},${round(y)},${Math.round(p * 100)}`))
        .join(' ')}`
  );
  return [`${Math.round(sketch.width)}x${Math.round(sketch.height)}`, ...lines].join('\n');
}

/** The filled outline of a stroke, as SVG path data. */
export function strokePath(stroke: Stroke): string {
  const pressured = stroke.points.some((p) => p[2] !== undefined);
  const outline = getStroke(
    stroke.points.map(([x, y, p]) => [x, y, p ?? 0.5]),
    { size: stroke.size * 1.6, thinning: pressured ? 0.6 : 0.4, smoothing: 0.5, streamline: 0.45, simulatePressure: !pressured }
  );
  if (!outline.length) return '';
  const [first, ...rest] = outline;
  // Quadratic curves through the midpoints keep the outline smooth.
  let d = `M${round(first[0])} ${round(first[1])}`;
  for (let i = 0; i < rest.length; i++) {
    const [x, y] = rest[i];
    const [nx, ny] = rest[(i + 1) % rest.length];
    d += ` Q${round(x)} ${round(y)} ${round((x + nx) / 2)} ${round((y + ny) / 2)}`;
  }
  return `${d}Z`;
}

/** The sketch as SVG markup, for the preview. Ink takes the text colour, so it reads in light and dark themes. */
export function sketchSvg(sketch: Sketch): string {
  const paths = sketch.strokes.map((s) => `<path d="${strokePath(s)}" fill="${SKETCH_COLORS[s.color]}"/>`).join('');
  return `<svg viewBox="0 0 ${sketch.width} ${sketch.height}" width="${sketch.width}" role="img" aria-label="Sketch">${paths}</svg>`;
}
