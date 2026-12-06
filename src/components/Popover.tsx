import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';

/** Space kept between a popover and the edge of the screen. */
const EDGE = 8;

interface PopoverProps {
  x: number;
  y: number;
  className?: string;
  onClose: () => void;
  children: ReactNode;
}

/** A floating panel at (x, y) that closes on an outside press, Escape, or scroll. */
export function Popover({ x, y, className = '', onClose, children }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const closeOnOutsidePress = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const closeOnEscape = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('mousedown', closeOnOutsidePress);
    window.addEventListener('keydown', closeOnEscape);
    window.addEventListener('scroll', onClose, true);
    return () => {
      window.removeEventListener('mousedown', closeOnOutsidePress);
      window.removeEventListener('keydown', closeOnEscape);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [onClose]);

  // Kept on screen: one that would run off the right or bottom edge (a menu opened near the edge of a
  // phone) moves back in, before it's painted.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const left = Math.max(EDGE, Math.min(x, window.innerWidth - EDGE - width));
    const top = Math.max(EDGE, Math.min(y, window.innerHeight - EDGE - height));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }, [x, y]);

  return (
    <div ref={ref} className={`popover ${className}`} style={{ left: x, top: y }} onMouseDown={(e) => e.preventDefault()}>
      {children}
    </div>
  );
}
