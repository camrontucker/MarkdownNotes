import { useEffect, useRef, type ReactNode } from 'react';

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

  return (
    <div ref={ref} className={`popover ${className}`} style={{ left: x, top: y }} onMouseDown={(e) => e.preventDefault()}>
      {children}
    </div>
  );
}
