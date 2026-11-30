import type { Theme } from '../useTheme';

interface ThemeToggleProps {
  theme: Theme;
  onToggle: () => void;
  className?: string;
}

export function ThemeToggle({ theme, onToggle, className = '' }: ThemeToggleProps) {
  const dark = theme === 'dark';
  return (
    <button
      className={`square-btn ${className}`}
      title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      onClick={onToggle}
    >
      {dark ? '☀' : '☾'}
    </button>
  );
}
