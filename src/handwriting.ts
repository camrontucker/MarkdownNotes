/**
 * Handwriting to text, on the device. A sketch is split into lines (from its strokes' positions), each
 * line is drawn as an image, and a handwriting model (TrOCR) reads it in the browser.
 *
 * The model's files (about 68 MB) come from huggingface.co the first time, and the browser keeps them,
 * so later conversions work offline. The engine that runs it (ONNX Runtime, about 27 MB) ships with the
 * app and is only fetched when first needed. Nothing drawn is sent anywhere.
 */
import { strokePath, type Sketch, type Stroke } from './sketch';

/** Microsoft's TrOCR, trained on English handwriting, converted to run in the browser. */
const MODEL = 'Xenova/trocr-small-handwritten';

export type Progress =
  | { stage: 'download'; percent: number }
  | { stage: 'starting' }
  | { stage: 'reading'; part: number; parts: number };

type Reader = (image: unknown) => Promise<{ generated_text: string }[]>;
let reader: Promise<{ read: Reader; RawImage: typeof import('@huggingface/transformers').RawImage }> | null = null;

/** Safari before 26 without WebGPU needs the engine build without WebGPU support (as transformers.js itself decides). */
function needsPlainEngine() {
  const ua = navigator.userAgent;
  const safari = /AppleWebKit/.test(ua) && !/Chrome|Chromium|Edg|CriOS|FxiOS|Android/.test(ua);
  const version = Number(ua.match(/Version\/(\d+)/)?.[1] ?? 0);
  return safari && version < 26 && !('gpu' in navigator);
}

function loadReader(onProgress: (p: Progress) => void) {
  reader ??= (async () => {
    const [{ pipeline, env, RawImage }, engine] = await Promise.all([
      import('@huggingface/transformers'),
      needsPlainEngine()
        ? Promise.all([import('onnxruntime-web/ort-wasm-simd-threaded.wasm?url'), import('onnxruntime-web/ort-wasm-simd-threaded.mjs?url')])
        : Promise.all([
            import('onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'),
            import('onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url'),
          ]),
    ]);
    // The engine from this site rather than a CDN; the model from huggingface.co, kept in the browser's cache.
    env.backends.onnx.wasm!.wasmPaths = { wasm: engine[0].default, mjs: engine[1].default };
    env.allowLocalModels = false;
    env.useBrowserCache = true;

    const files = new Map<string, { loaded: number; total: number }>();
    const read = (await pipeline('image-to-text', MODEL, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (info: { status: string; file?: string; loaded?: number; total?: number }) => {
        if (info.status !== 'progress' || !info.file || !info.total) return;
        files.set(info.file, { loaded: info.loaded ?? 0, total: info.total });
        const all = [...files.values()];
        const percent = (100 * all.reduce((n, f) => n + f.loaded, 0)) / all.reduce((n, f) => n + f.total, 0);
        onProgress({ stage: 'download', percent: Math.min(99, Math.round(percent)) });
      },
    })) as unknown as Reader;
    return { read, RawImage };
  })();
  // A failed load (e.g. offline the first time) can be tried again.
  reader.catch(() => (reader = null));
  return reader;
}

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function boxOf(strokes: Stroke[]): Box {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const s of strokes) {
    for (const [x, y] of s.points) {
      box.minX = Math.min(box.minX, x - s.size);
      box.maxX = Math.max(box.maxX, x + s.size);
      box.minY = Math.min(box.minY, y - s.size);
      box.maxY = Math.max(box.maxY, y + s.size);
    }
  }
  return box;
}

interface Mark {
  stroke: Stroke;
  box: Box;
  /** Horizontal and vertical centre. */
  cx: number;
  cy: number;
}

const median = (xs: number[]) => {
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/** The letters of a line nearest a point across, which say where the line is there even when it slopes. */
function nearby(line: Mark[], x: number) {
  return [...line].sort((a, b) => Math.abs(a.cx - x) - Math.abs(b.cx - x)).slice(0, 3);
}

/** How far a line's middle is (just there, across the page) from a stroke's top-to-bottom span; 0 if it crosses it. */
function offLine(line: Mark[], mark: Mark) {
  const at = median(nearby(line, mark.cx).map((m) => m.cy));
  return Math.max(0, mark.box.minY - at, at - mark.box.maxY);
}

/**
 * Groups strokes into lines of writing, top to bottom. Letters are taken in the order they were drawn
 * (left to right, line by line, as people write), and each joins the line whose middle it crosses, judged
 * by that line's letters nearest it, so a line that drifts up or down stays whole. Coming back to the
 * left starts a new line unless the stroke is squarely on an earlier one. Dots, accents and commas then
 * join the line just under or around them.
 */
export function splitLines(strokes: Stroke[]): Stroke[][] {
  if (!strokes.length) return [];
  const marks: Mark[] = strokes.map((stroke) => {
    const box = boxOf([stroke]);
    return { stroke, box, cx: (box.minX + box.maxX) / 2, cy: (box.minY + box.maxY) / 2 };
  });
  const height = (m: Mark) => m.box.maxY - m.box.minY;
  const tallest = Math.max(...marks.map(height));
  // A typical letter's height (on the small side, as ascenders and descenders make some taller).
  const heights = marks.map(height).filter((h) => h >= tallest * 0.15).sort((a, b) => a - b);
  const letter = Math.max(1, heights[Math.floor(heights.length * 0.35)] ?? tallest);
  const small = (m: Mark) => height(m) < letter * 0.4;

  const lines: Mark[][] = [];
  let current: Mark[] | null = null;
  for (const mark of marks.filter((m) => !small(m))) {
    // Jumping back to the left, as when starting the next line.
    const last = current?.[current.length - 1];
    const back = !!last && mark.box.minX < last.box.minX - letter * 3;
    let best: Mark[] | null = null;
    let bestOff = Infinity;
    for (const line of lines) {
      const off = offLine(line, mark);
      // Carrying on the current line is the likeliest; after a jump left, only a stroke right on a line joins it.
      const reach = back ? letter * 0.1 : letter * 0.5;
      const score = line === current && !back ? off - letter * 0.01 : off;
      if (off <= reach && score < bestOff) {
        best = line;
        bestOff = score;
      }
    }
    if (!best) lines.push((best = []));
    best.push(mark);
    current = best;
  }
  if (!lines.length) return [strokes];

  // Dots, accents and crossbars sit above their letters, commas and full stops low: each joins the line
  // whose middle (near it) it's closest to, counting the space above a line as nearer than the space below,
  // and most likely the line of the letter it was drawn just after.
  const lineOf = new Map(lines.flatMap((line) => line.map((m) => [m, line] as const)));
  marks.forEach((mark, i) => {
    if (!small(mark)) return;
    const before = marks.slice(0, i).reverse().find((m) => !small(m));
    const after = before && Math.abs(before.cx - mark.cx) < letter * 2 ? lineOf.get(before) : undefined;
    let best = lines[0];
    let bestOff = Infinity;
    for (const line of lines) {
      const near = nearby(line, mark.cx);
      const at = median(near.map((m) => m.cy));
      // Past the end of a line (or before its start) is further from it.
      const across = Math.max(0, Math.min(...near.map((m) => Math.max(m.box.minX - mark.box.maxX, mark.box.minX - m.box.maxX))));
      const off =
        (mark.cy < at ? (at - mark.cy) * 0.5 : mark.cy - at) + across * 0.5 - (line === after ? letter * 0.6 : 0);
      if (off < bestOff) {
        best = line;
        bestOff = off;
      }
    }
    best.push(mark);
  });

  // In drawing order within each line, top to bottom.
  const order = new Map(marks.map((m, i) => [m, i]));
  return lines
    .map((line) => ({ line: line.sort((a, b) => order.get(a)! - order.get(b)!), cy: median(line.map((m) => m.cy)) }))
    .sort((a, b) => a.cy - b.cy)
    .map(({ line }) => line.map((m) => m.stroke));
}

/**
 * A line written uphill or downhill, straightened: the slope of its letters' middles across the page,
 * taken out. Letters keep their shape (each point moves up or down, not round), which for the slopes
 * people write at looks the same.
 */
export function straighten(strokes: Stroke[]): Stroke[] {
  const centres = strokes.map((s) => {
    const b = boxOf([s]);
    return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2, h: b.maxY - b.minY };
  });
  const tallest = Math.max(...centres.map((c) => c.h));
  const letters = centres.filter((c) => c.h >= tallest * 0.3);
  if (letters.length < 3) return strokes;
  const mx = letters.reduce((n, c) => n + c.x, 0) / letters.length;
  const my = letters.reduce((n, c) => n + c.y, 0) / letters.length;
  const sxx = letters.reduce((n, c) => n + (c.x - mx) ** 2, 0);
  if (sxx < tallest ** 2) return strokes;
  const slope = Math.max(-0.4, Math.min(0.4, letters.reduce((n, c) => n + (c.x - mx) * (c.y - my), 0) / sxx));
  if (Math.abs(slope) < 0.01) return strokes;
  return strokes.map((s) => ({ ...s, points: s.points.map(([x, y, p]) => [x, y - (x - mx) * slope, p] as typeof s.points[number]) }));
}

/** Draws a line of strokes black on white, straightened, about 96px tall, as the model expects a scanned line. */
function drawLine(line: Stroke[]): HTMLCanvasElement {
  const strokes = straighten(line);
  const box = boxOf(strokes);
  const pad = 12;
  const height = box.maxY - box.minY;
  const scale = Math.min(96 / Math.max(height, 1), 3);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil((box.maxX - box.minX) * scale + pad * 2);
  canvas.height = Math.ceil(height * scale + pad * 2);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(pad, pad);
  ctx.scale(scale, scale);
  ctx.translate(-box.minX, -box.minY);
  ctx.fillStyle = '#000';
  for (const s of strokes) ctx.fill(new Path2D(strokePath(s)));
  return canvas;
}

/** Reads the handwriting in a sketch: one line of text per line of writing. */
export async function recognize(sketch: Sketch, onProgress: (p: Progress) => void): Promise<string> {
  const { read, RawImage } = await loadReader(onProgress);
  onProgress({ stage: 'starting' });
  // Whole lines: the model was trained on whole lines, and reads pieces of one less well.
  const lines = splitLines(sketch.strokes);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    onProgress({ stage: 'reading', part: i + 1, parts: lines.length });
    const [result] = await read(RawImage.fromCanvas(drawLine(lines[i])));
    const text = result?.generated_text?.trim();
    if (text) out.push(text);
  }
  return out.join('\n');
}
