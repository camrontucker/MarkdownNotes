import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PEN_SIZES, serializeSketch, SKETCH_COLORS, strokePath, trimSketch, type Sketch, type SketchColor, type Stroke } from '../sketch';
import { Icon } from './Icon';
import { recognize, type Progress } from '../handwriting';

type Tool = 'pen' | 'eraser';

/**
 * A drawing pad for a sketch: draw with a finger, mouse or pen (pen pressure is kept). Once a pen has
 * touched the pad, fingers scroll instead of drawing, so a resting palm leaves no marks.
 *
 * Over a Markdown note it fills the screen, and `onDone` gets the finished sketch (null when everything
 * was erased). As a Sketch note's editor (`embedded`), it sits in the page and saves each change through
 * `onChange`; `toolbarEnd` adds the note's own buttons to its toolbar.
 */
export function SketchPad({ initial, onDone, onCancel, embedded = false, onChange, toolbarStart, toolbarEnd }: {
  initial?: Sketch;
  /** The finished sketch (null: none, e.g. all erased or replaced by text), and text converted from it to put after it. */
  onDone?: (sketch: Sketch | null, text?: string) => void;
  onCancel?: () => void;
  embedded?: boolean;
  /** Embedded: the sketch's text after each change. */
  onChange?: (source: string) => void;
  /** Embedded: buttons at the start of the toolbar (on phones, the one that opens the notes list). */
  toolbarStart?: React.ReactNode;
  toolbarEnd?: React.ReactNode;
}) {
  const [convert, setConvert] = useState<
    { phase: 'working'; progress: Progress | null } | { phase: 'result'; text: string } | { phase: 'error'; message: string } | null
  >(null);
  const converting = useRef(0);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const liveRef = useRef<SVGPathElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(initial ? { width: initial.width, height: initial.height } : null);
  const [strokes, setStrokes] = useState<Stroke[]>(initial?.strokes ?? []);
  const [past, setPast] = useState<Stroke[][]>([]);
  const [future, setFuture] = useState<Stroke[][]>([]);
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState<SketchColor>('ink');
  const [penSize, setPenSize] = useState<number>(PEN_SIZES[1]);
  const [penSeen, setPenSeen] = useState(false);
  const [scale, setScale] = useState(1);
  // The stroke being drawn, or the strokes from before an erase began.
  const drawing = useRef<{ pointer: number; stroke?: Stroke; before?: Stroke[] } | null>(null);

  // A new sketch takes the pad's size; an existing one is scaled to fit its width. Sketches are saved
  // trimmed to their drawing, so one narrower than the pad gets the page back around it, with room to carry on.
  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const fit = () => {
      const available = surface.clientWidth - 16;
      const width = Math.round(Math.min(available, 1000));
      const height = Math.round(Math.max(240, Math.min(surface.clientHeight - 16, width * 1.5)));
      if (!size) setSize({ width, height });
      else if (size.width < width) setSize({ width, height: Math.max(size.height, height) });
      else setScale(available / size.width);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(surface);
    return () => ro.disconnect();
  }, [size]);

  // Embedded: save each change, trimmed to the drawing (the pad keeps its page; only the saved copy is cut
  // down). Opening a note isn't a change, and an empty new note stays empty.
  const lastSaved = useRef(initial ? serializeSketch(trimSketch(initial)) : '');
  useEffect(() => {
    if (!embedded || !size || (!strokes.length && !lastSaved.current)) return;
    const source = serializeSketch(trimSketch({ ...size, strokes }));
    if (source === lastSaved.current) return;
    lastSaved.current = source;
    onChange?.(source);
  }, [embedded, size, strokes, onChange]);

  const changed = past.length > 0;
  function cancel() {
    if (!changed || confirm('Discard the changes to this drawing?')) onCancel?.();
  }
  function done() {
    if (!size) return onCancel?.();
    onDone?.(strokes.length ? { ...size, strokes } : null);
  }
  /** More room below, about half a screen. */
  function grow() {
    if (size) setSize({ ...size, height: Math.round(size.height + (surfaceRef.current?.clientHeight ?? 400) / scale / 2) });
  }

  async function toText() {
    if (!size || !strokes.length) return;
    const run = ++converting.current;
    setConvert({ phase: 'working', progress: null });
    try {
      const text = await recognize({ ...size, strokes }, (progress) => {
        if (converting.current === run) setConvert({ phase: 'working', progress });
      });
      if (converting.current === run) setConvert({ phase: 'result', text });
    } catch (err) {
      if (converting.current !== run) return;
      const offline = !navigator.onLine;
      setConvert({
        phase: 'error',
        message: offline
          ? 'The handwriting reader is downloaded the first time it is used, which needs a connection. Try again when you are online.'
          : `The handwriting couldn't be read: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }
  const closeConvert = () => {
    converting.current++;
    setConvert(null);
  };

  function progressText(p: Progress | null) {
    if (!p) return 'Getting ready…';
    if (p.stage === 'download') return `Downloading the handwriting reader (first time only)… ${p.percent}%`;
    if (p.stage === 'starting') return 'Starting the handwriting reader…';
    return p.parts > 1 ? `Reading line ${p.part} of ${p.parts}…` : 'Reading…';
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // While the text panel is open, keys belong to it.
      if (convert) {
        if (e.key === 'Escape') closeConvert();
        return;
      }
      if (embedded) {
        // In the page, typing elsewhere (search, renaming) keeps its own undo.
        const target = e.target as HTMLElement;
        if (target.closest('input, textarea, [contenteditable="true"], .cm-editor')) return;
      } else if (e.key === 'Escape') cancel();
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        redo();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  function commit(next: Stroke[], before = strokes) {
    setPast((p) => [...p, before]);
    setFuture([]);
    setStrokes(next);
  }
  function undo() {
    if (!past.length) return;
    setFuture((f) => [strokes, ...f]);
    setStrokes(past[past.length - 1]);
    setPast((p) => p.slice(0, -1));
  }
  function redo() {
    if (!future.length) return;
    setPast((p) => [...p, strokes]);
    setStrokes(future[0]);
    setFuture((f) => f.slice(1));
  }

  const local = (e: { clientX: number; clientY: number }, svg: Element) => {
    const rect = svg.getBoundingClientRect();
    return [(e.clientX - rect.left) / scale, (e.clientY - rect.top) / scale] as const;
  };

  /** Strokes left after erasing around (x, y). */
  function eraseAt(list: Stroke[], x: number, y: number) {
    const reach = 10 / scale;
    return list.filter((s) => !s.points.some(([px, py]) => Math.hypot(px - x, py - y) < reach + s.size));
  }

  function down(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button > 0 || drawing.current) return;
    if (e.pointerType === 'pen') setPenSeen(true);
    else if (e.pointerType === 'touch' && penSeen) return; // a palm or finger while using a pen: let it scroll
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId); // keep the stroke when it strays off the pad
    } catch {
      // The pointer is already gone; drawing still works without capture.
    }
    const [x, y] = local(e, e.currentTarget);
    if (tool === 'eraser') {
      drawing.current = { pointer: e.pointerId, before: strokes };
      setStrokes(eraseAt(strokes, x, y));
      return;
    }
    const stroke: Stroke = { color, size: penSize, points: [[x, y, e.pointerType === 'pen' ? e.pressure : undefined]] };
    drawing.current = { pointer: e.pointerId, stroke };
    liveRef.current?.setAttribute('d', strokePath(stroke));
    liveRef.current?.setAttribute('fill', SKETCH_COLORS[color]);
  }

  function move(e: React.PointerEvent<SVGSVGElement>) {
    const current = drawing.current;
    if (!current || current.pointer !== e.pointerId) return;
    const svg = e.currentTarget;
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
    if (current.before) {
      let next = strokes;
      for (const ev of events.length ? events : [e.nativeEvent]) next = eraseAt(next, ...local(ev, svg));
      if (next.length !== strokes.length) setStrokes(next);
      return;
    }
    const stroke = current.stroke!;
    for (const ev of events.length ? events : [e.nativeEvent]) {
      const [x, y] = local(ev, svg);
      stroke.points.push([x, y, ev.pointerType === 'pen' ? ev.pressure : undefined]);
    }
    liveRef.current?.setAttribute('d', strokePath(stroke));
  }

  function up(e: React.PointerEvent<SVGSVGElement>) {
    const current = drawing.current;
    if (!current || current.pointer !== e.pointerId) return;
    drawing.current = null;
    liveRef.current?.setAttribute('d', '');
    if (current.before) {
      if (current.before.length !== strokes.length) commit(strokes, current.before);
    } else if (current.stroke) {
      commit([...strokes, current.stroke]);
      // Writing near the bottom makes room for more, like turning to a longer page.
      const lowest = Math.max(...current.stroke.points.map((p) => p[1]));
      if (size && lowest > size.height - 60) grow();
    }
  }

  const touchAction = penSeen ? 'pan-x pan-y' : 'none';

  return (
    <div className={`sketch-pad ${embedded ? 'embedded' : ''}`} role={embedded ? undefined : 'dialog'} aria-label="Drawing pad">
      <div className="sketch-bar">
        {embedded && toolbarStart}
        {!embedded && (
          <button className="sketch-btn" onClick={cancel}>
            Cancel
          </button>
        )}
        <div className="sketch-tools">
          {(Object.keys(SKETCH_COLORS) as SketchColor[]).map((c) => (
            <button
              key={c}
              className={`sketch-color ${tool === 'pen' && color === c ? 'active' : ''}`}
              title={c === 'ink' ? 'Ink' : c[0].toUpperCase() + c.slice(1)}
              style={{ color: SKETCH_COLORS[c] }}
              onClick={() => (setColor(c), setTool('pen'))}
            >
              <span />
            </button>
          ))}
          <span className="sketch-sep" />
          {PEN_SIZES.map((s) => (
            <button key={s} className={`sketch-size ${penSize === s ? 'active' : ''}`} title={`Pen size ${s}`} onClick={() => (setPenSize(s), setTool('pen'))}>
              <span style={{ width: s + 3, height: s + 3 }} />
            </button>
          ))}
          <span className="sketch-sep" />
          <button className={`tool-btn ${tool === 'eraser' ? 'active' : ''}`} title="Eraser (removes whole strokes)" onClick={() => setTool('eraser')}>
            <Icon name="eraser" />
          </button>
          <button className="tool-btn" title="Undo" disabled={!past.length} onClick={undo}>
            <Icon name="undo" />
          </button>
          <button className="tool-btn" title="Redo" disabled={!future.length} onClick={redo}>
            <Icon name="redo" />
          </button>
          <button className="tool-btn" title="Clear" disabled={!strokes.length} onClick={() => commit([])}>
            <Icon name="trash" />
          </button>
          <button className="tool-btn" title="More room below" disabled={!size} onClick={grow}>
            <Icon name="expand" />
          </button>
          {!embedded && (
            <button className="sketch-btn sketch-to-text" title="Convert handwriting to text" disabled={!strokes.length || !!convert} onClick={() => void toText()}>
              <Icon name="type" />
              To text
            </button>
          )}
        </div>
        {embedded ? (
          <div className="toolbar-right">{toolbarEnd}</div>
        ) : (
          <button className="sketch-btn primary" onClick={done}>
            Done
          </button>
        )}
      </div>
      <div className="sketch-surface" ref={surfaceRef}>
        {size && (
          <svg
            className="sketch-canvas"
            viewBox={`0 0 ${size.width} ${size.height}`}
            width={size.width * scale}
            height={size.height * scale}
            style={{ touchAction, backgroundSize: `${24 * scale}px ${24 * scale}px`, cursor: tool === 'eraser' ? 'cell' : 'crosshair' }}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
          >
            {strokes.map((s, i) => (
              <path key={i} d={strokePath(s)} fill={SKETCH_COLORS[s.color]} />
            ))}
            <path ref={liveRef} />
          </svg>
        )}
      </div>
      {convert && (
        <div className="sketch-convert" role="region" aria-label="Handwriting to text">
          {convert.phase === 'working' && (
            <>
              <p className="sketch-convert-status">
                <span className="sketch-spinner" />
                {progressText(convert.progress)}
              </p>
              {convert.progress?.stage === 'download' && (
                <div className="sketch-progress">
                  <span style={{ width: `${convert.progress.percent}%` }} />
                </div>
              )}
              <div className="sketch-convert-actions">
                <button className="sketch-btn" onClick={closeConvert}>
                  Cancel
                </button>
              </div>
            </>
          )}
          {convert.phase === 'error' && (
            <>
              <p className="sketch-convert-status error">{convert.message}</p>
              <div className="sketch-convert-actions">
                <button className="sketch-btn" onClick={closeConvert}>
                  Close
                </button>
                <button className="sketch-btn primary" onClick={() => void toText()}>
                  Try again
                </button>
              </div>
            </>
          )}
          {convert.phase === 'result' && (
            <>
              <label className="sketch-convert-label" htmlFor="sketch-text">
                {convert.text ? 'Check the text, then choose where it goes' : 'No writing was recognised. You can type the text here.'}
              </label>
              <textarea
                id="sketch-text"
                className="sketch-convert-text"
                value={convert.text}
                rows={Math.min(8, Math.max(3, convert.text.split('\n').length + 1))}
                onChange={(e) => setConvert({ phase: 'result', text: e.target.value })}
              />
              <div className="sketch-convert-actions">
                <button className="sketch-btn" onClick={closeConvert}>
                  Back
                </button>
                <button
                  className="sketch-btn"
                  disabled={!convert.text.trim() || !size}
                  title="Keep the drawing and add the text after it"
                  onClick={() => size && onDone?.({ ...size, strokes }, convert.text.trim())}
                >
                  Keep drawing too
                </button>
                <button className="sketch-btn primary" disabled={!convert.text.trim()} onClick={() => onDone?.(null, convert.text.trim())}>
                  Replace with text
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
