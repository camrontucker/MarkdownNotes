interface ResizeHandleProps {
  width: number;
  min: number;
  max: number;
  /** 1 if dragging right widens the pane (handle on its right edge), -1 if on its left edge. */
  direction: 1 | -1;
  onResize: (width: number) => void;
}

export function ResizeHandle({ width, min, max, direction, onResize }: ResizeHandleProps) {
  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const move = (ev: PointerEvent) =>
      onResize(Math.min(max, Math.max(min, width + direction * (ev.clientX - startX))));
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      document.body.classList.remove('resizing');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    document.body.classList.add('resizing');
  }

  return <div className="resize-handle" role="separator" aria-orientation="vertical" onPointerDown={startResize} />;
}
