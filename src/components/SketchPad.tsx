import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PEN_SIZES, SKETCH_COLORS, strokePath, type Sketch, type SketchColor, type Stroke } from '../sketch';
import { Icon } from './Icon';

type Tool = 'pen' | 'eraser';

/**
 * A full-screen drawing pad for a sketch: draw with a finger, mouse or pen (pen pressure is kept).
 * Once a pen has touched the pad, fingers scroll instead of drawing, so a resting palm leaves no marks.
 * `onDone` gets the finished sketch, or null when everything was erased.
 */
export function SketchPad({ initial, onDone, onCancel }: { initial?: Sketch; onDone: (sketch: Sketch | null) => void; onCancel: () => void }) {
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

  // A new sketch takes the pad's size; an existing one is scaled to fit its width.
  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const fit = () => {
      const available = surface.clientWidth - 16;
      if (!size) {
        const width = Math.round(Math.min(available, 1000));
        setSize({ width, height: Math.round(Math.max(240, Math.min(surface.clientHeight - 16, width * 1.5))) });
      } else setScale(available / size.width);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(surface);
    return () => ro.disconnect();
  }, [size]);

  const changed = past.length > 0;
  function cancel() {
    if (!changed || confirm('Discard the changes to this drawing?')) onCancel();
  }
  function done() {
    if (!size) return onCancel();
    onDone(strokes.length ? { ...size, strokes } : null);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel();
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
    } else if (current.stroke) commit([...strokes, current.stroke]);
  }

  const touchAction = penSeen ? 'pan-x pan-y' : 'none';

  return (
    <div className="sketch-pad" role="dialog" aria-label="Drawing pad">
      <div className="sketch-bar">
        <button className="sketch-btn" onClick={cancel}>
          Cancel
        </button>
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
          <button
            className="tool-btn"
            title="More room below"
            disabled={!size}
            onClick={() => size && setSize({ ...size, height: Math.round(size.height + (surfaceRef.current?.clientHeight ?? 400) / scale / 2) })}
          >
            <Icon name="expand" />
          </button>
        </div>
        <button className="sketch-btn primary" onClick={done}>
          Done
        </button>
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
    </div>
  );
}
