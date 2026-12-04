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

/** Groups strokes into lines of writing, top to bottom: strokes that share most of their height are on one line. */
export function splitLines(strokes: Stroke[]): Stroke[][] {
  const items = strokes.map((s) => ({ s, b: boxOf([s]) })).sort((a, b) => a.b.minY - b.b.minY);
  const lines: { strokes: Stroke[]; b: Box }[] = [];
  for (const { s, b } of items) {
    const h = b.maxY - b.minY;
    let best: (typeof lines)[number] | null = null;
    let bestScore = 0;
    for (const line of lines) {
      const lineH = line.b.maxY - line.b.minY;
      const overlap = Math.min(b.maxY, line.b.maxY) - Math.max(b.minY, line.b.minY);
      // Small marks (dots, accents, commas) join the line they sit on or just above.
      const small = h < lineH * 0.35;
      const centre = (b.minY + b.maxY) / 2;
      const score = small
        ? centre > line.b.minY - lineH * 0.6 && centre < line.b.maxY + lineH * 0.2 ? 1 : 0
        : overlap / Math.max(1, Math.min(h, lineH));
      if (score > 0.4 && score > bestScore) {
        best = line;
        bestScore = score;
      }
    }
    if (best) {
      best.strokes.push(s);
      best.b = boxOf(best.strokes);
    } else lines.push({ strokes: [s], b });
  }
  return lines.sort((a, b) => a.b.minY - b.b.minY).map((l) => l.strokes);
}

/** A long line is read in parts (split at gaps between words), since the model reads short lines best. */
function splitLong(line: Stroke[]): Stroke[][] {
  const box = boxOf(line);
  const height = box.maxY - box.minY;
  if (box.maxX - box.minX < height * 9) return [line];
  // Words: strokes whose horizontal ranges are close together.
  const sorted = line.map((s) => ({ s, b: boxOf([s]) })).sort((a, b) => a.b.minX - b.b.minX);
  const words: { strokes: Stroke[]; minX: number; maxX: number }[] = [];
  for (const { s, b } of sorted) {
    const last = words[words.length - 1];
    if (last && b.minX - last.maxX < height * 0.35) {
      last.strokes.push(s);
      last.maxX = Math.max(last.maxX, b.maxX);
    } else words.push({ strokes: [s], minX: b.minX, maxX: b.maxX });
  }
  const parts: Stroke[][] = [];
  let current: typeof words = [];
  for (const word of words) {
    if (current.length && word.maxX - current[0].minX > height * 7) {
      parts.push(current.flatMap((w) => w.strokes));
      current = [];
    }
    current.push(word);
  }
  if (current.length) parts.push(current.flatMap((w) => w.strokes));
  return parts;
}

/** Draws strokes black on white, about 96px tall, as the model expects a scanned line. */
function drawLine(strokes: Stroke[]): HTMLCanvasElement {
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
  const lines = splitLines(sketch.strokes).map(splitLong);
  const parts = lines.reduce((n, l) => n + l.length, 0);
  const out: string[] = [];
  let done = 0;
  for (const line of lines) {
    const words: string[] = [];
    for (const part of line) {
      onProgress({ stage: 'reading', part: ++done, parts });
      const [result] = await read(RawImage.fromCanvas(drawLine(part)));
      const text = result?.generated_text?.trim();
      if (text) words.push(text);
    }
    if (words.length) out.push(words.join(' '));
  }
  return out.join('\n');
}
