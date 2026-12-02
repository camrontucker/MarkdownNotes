import { useCallback, useEffect, useMemo, useState } from 'react';
import { installedFonts, PREVIEW_FONTS, type FontKind } from '../previewFonts';
import type { Settings } from '../useSettings';
import { Icon } from './Icon';

const KINDS: (FontKind | 'All')[] = ['All', 'Sans-serif', 'Monospace', 'Serif'];
const SAMPLE = 'The quick brown fox jumps over the lazy dog — 0123456789 {}[]';

/** Opens the settings panel: theme, preview typography, and future preferences. */
export function SettingsButton({ settings, className = '' }: { settings: Settings; className?: string }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button className={`square-btn ${open ? 'open' : ''} ${className}`} title="Settings" onClick={() => setOpen((o) => !o)}>
        <Icon name="settings" />
      </button>
      {open && <SettingsPanel settings={settings} onClose={close} />}
    </>
  );
}

function SettingsPanel({ settings, onClose }: { settings: Settings; onClose: () => void }) {
  const { theme, toggleTheme, fontName, setFontName, fontSize, setFontSize, lineHeight, setLineHeight, setTrialFont, reset } =
    settings;
  const [kind, setKind] = useState<FontKind | 'All'>('All');
  const fonts = useMemo(() => installedFonts(), []);
  const shown = fonts.filter((f) => kind === 'All' || f.kind === kind);

  useEffect(() => {
    const closeOnEscape = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('keydown', closeOnEscape);
      setTrialFont(null);
    };
  }, [onClose, setTrialFont]);

  return (
    <>
      <div className="settings-backdrop" onMouseDown={onClose} />
      <aside className="settings-panel" aria-label="Settings">
        <header className="settings-header">
          <h2>Settings</h2>
          <button className="square-btn" title="Close settings" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>

        <section className="settings-section">
          <h3>Appearance</h3>
          <div className="settings-row">
            <span>Theme</span>
            <div className="segmented">
              {(['light', 'dark'] as const).map((t) => (
                <button key={t} className={theme === t ? 'selected' : ''} onClick={() => theme !== t && toggleTheme()}>
                  {t === 'light' ? '☀ Light' : '☾ Dark'}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="settings-section settings-fonts">
          <h3>Preview text</h3>
          <label className="settings-row">
            <span>Size</span>
            <input type="range" min={11} max={22} step={0.5} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} />
            <output>{fontSize}px</output>
          </label>
          <label className="settings-row">
            <span>Line spacing</span>
            <input
              type="range"
              min={1.2}
              max={2}
              step={0.05}
              value={lineHeight}
              onChange={(e) => setLineHeight(Number(e.target.value))}
            />
            <output>{lineHeight.toFixed(2)}</output>
          </label>
          <div className="settings-row">
            <span>Font</span>
            <div className="segmented small">
              {KINDS.map((k) => (
                <button key={k} className={kind === k ? 'selected' : ''} onClick={() => setKind(k)}>
                  {k === 'Sans-serif' ? 'Sans' : k === 'Monospace' ? 'Mono' : k}
                </button>
              ))}
            </div>
          </div>
          <p className="settings-hint">
            Hover a font to try it on the preview; click to keep it. Showing {fonts.length} of {PREVIEW_FONTS.length} fonts
            (the rest aren't installed on this computer).
          </p>
          <div className="font-list" role="listbox" aria-label="Preview font" onMouseLeave={() => setTrialFont(null)}>
            {shown.map((f) => (
              <button
                key={f.name}
                role="option"
                aria-selected={f.name === fontName}
                className={`font-option ${f.name === fontName ? 'selected' : ''}`}
                onMouseEnter={() => setTrialFont(f.name)}
                onClick={() => setFontName(f.name)}
              >
                <span className="font-name">
                  {f.name}
                  <span className="font-kind">{f.kind}</span>
                </span>
                <span className="font-sample" style={{ fontFamily: f.stack, fontSize }}>
                  {SAMPLE}
                </span>
              </button>
            ))}
          </div>
          <button className="settings-reset" onClick={reset}>
            Reset preview text to defaults
          </button>
        </section>
      </aside>
    </>
  );
}
