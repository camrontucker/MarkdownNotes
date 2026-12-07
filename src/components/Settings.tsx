import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DIAGRAM_STYLES } from '../mermaidRender';
import { fontByName, installedFonts, type FontKind } from '../previewFonts';
import type { Sync } from '../useSync';
import type { Settings } from '../useSettings';
import { StorageSettings } from './StorageSettings';
import { Icon } from './Icon';

const KINDS: FontKind[] = ['Sans-serif', 'Monospace', 'Serif'];

const SECTIONS = [
  { id: 'settings-storage', label: 'Storage', icon: 'folder' },
  { id: 'settings-appearance', label: 'Appearance', icon: 'eye' },
] as const;

const THEMES = [
  { id: 'system', label: 'System', icon: 'monitor' },
  { id: 'light', label: 'Light', icon: 'sun' },
  { id: 'dark', label: 'Dark', icon: 'moon' },
] as const;

/** Opens the settings panel: theme, preview typography, and future preferences. */
export function SettingsButton({ settings, sync, className = '' }: { settings: Settings; sync: Sync; className?: string }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button className={`square-btn ${open ? 'open' : ''} ${className}`} title="Settings" onClick={() => setOpen((o) => !o)}>
        <Icon name="settings" />
      </button>
      {open && <SettingsPanel settings={settings} sync={sync} onClose={close} />}
    </>
  );
}

function SettingsPanel({ settings, sync, onClose }: { settings: Settings; sync: Sync; onClose: () => void }) {
  const { themeChoice, setThemeChoice, fontSize, setFontSize, lineHeight, setLineHeight, setTrialFont, reset } = settings;

  // All sections are on one scrolling page; the nav jumps to a section and marks the one being read.
  const [current, setCurrent] = useState<string>(SECTIONS[0].id);
  const panelRef = useRef<HTMLElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  // While a nav jump scrolls, the section passed on the way isn't marked.
  const jumping = useRef<string | null>(null);

  const sectionTop = (id: string) => {
    const section = document.getElementById(id);
    return section ? section.offsetTop - (topRef.current?.offsetHeight ?? 0) : 0;
  };

  function jumpTo(id: string) {
    const panel = panelRef.current;
    if (!panel) return;
    setCurrent(id);
    const target = Math.min(sectionTop(id), panel.scrollHeight - panel.clientHeight);
    jumping.current = Math.abs(panel.scrollTop - target) < 1 ? null : id;
    panel.scrollTo({ top: target, behavior: 'smooth' });
  }

  function onScroll() {
    const panel = panelRef.current;
    if (!panel) return;
    const atBottom = panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 2;
    if (jumping.current) {
      if (Math.abs(panel.scrollTop - sectionTop(jumping.current)) < 2 || atBottom) jumping.current = null;
      return;
    }
    // The last section that has reached the top; at the very bottom, the last section.
    const reached = SECTIONS.filter((s) => sectionTop(s.id) <= panel.scrollTop + 8);
    setCurrent(atBottom ? SECTIONS[SECTIONS.length - 1].id : (reached.pop() ?? SECTIONS[0]).id);
  }

  // The last section is made at least a screen tall (see App.css) so a jump can bring it to the top;
  // that needs the pinned header's height, which changes with the panel's width.
  useEffect(() => {
    const top = topRef.current;
    const panel = panelRef.current;
    if (!top || !panel) return;
    const observer = new ResizeObserver(() => panel.style.setProperty('--settings-top-height', `${top.offsetHeight}px`));
    observer.observe(top);
    return () => observer.disconnect();
  }, []);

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
      <aside className="settings-panel" aria-label="Settings" ref={panelRef} onScroll={onScroll} onWheel={() => (jumping.current = null)} onTouchStart={() => (jumping.current = null)}>
        <div className="settings-top" ref={topRef}>
          <header className="settings-header">
            <h2>Settings</h2>
            <button className="square-btn" title="Close settings" onClick={onClose}>
              <Icon name="x" />
            </button>
          </header>
          <nav className="settings-nav">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                className={current === s.id ? 'selected' : ''}
                aria-current={current === s.id ? 'true' : undefined}
                onClick={() => jumpTo(s.id)}
              >
                <Icon name={s.icon} />
                {s.label}
              </button>
            ))}
          </nav>
        </div>

        <StorageSettings sync={sync} />

        <section className="settings-section" id="settings-appearance">
          <div className="settings-heading">
            <h3>Appearance</h3>
            <button className="settings-reset" onClick={reset}>
              Reset to defaults
            </button>
          </div>
          <div className="settings-row">
            <span>Theme</span>
            <div className="segmented">
              {THEMES.map((t) => (
                <button key={t.id} className={themeChoice === t.id ? 'selected' : ''} onClick={() => setThemeChoice(t.id)}>
                  <Icon name={t.icon} />
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <div className="settings-row">
            <span>Diagrams</span>
            <div className="segmented">
              {DIAGRAM_STYLES.map((s) => (
                <button
                  key={s.id}
                  className={settings.diagramStyle === s.id ? 'selected' : ''}
                  onClick={() => settings.setDiagramStyle(s.id)}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <div className="settings-row">
            <span>Font</span>
            <FontSelect settings={settings} />
          </div>
          <p className="settings-text settings-device-note">
            Font size and line spacing are set separately {settings.mobile ? 'for phones' : 'for larger screens'}.
          </p>
          <label className="settings-row">
            <span>Font size</span>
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
        </section>
      </aside>
    </>
  );
}

/** A dropdown of installed fonts, each shown in its own face; hovering one tries it on the preview. */
function FontSelect({ settings }: { settings: Settings }) {
  const { fontName, setFontName, setTrialFont } = settings;
  const [open, setOpen] = useState(false);
  const fonts = useMemo(() => installedFonts(), []);
  const current = fontByName(fontName);

  function close() {
    setOpen(false);
    setTrialFont(null);
  }

  return (
    <div className="font-select">
      <button className={`font-select-btn ${open ? 'open' : ''}`} style={{ fontFamily: current.stack }} onClick={() => (open ? close() : setOpen(true))}>
        <span>{current.name}</span>
        <Icon name="chevron-down" />
      </button>
      {open && (
        <>
          <div className="font-select-backdrop" onMouseDown={close} />
          <div className="font-select-list" role="listbox" aria-label="Preview font" onMouseLeave={() => setTrialFont(null)}>
            {KINDS.map((kind) => (
              <div key={kind}>
                <div className="font-group">{kind}</div>
                {fonts
                  .filter((f) => f.kind === kind)
                  .map((f) => (
                    <button
                      key={f.name}
                      role="option"
                      aria-selected={f.name === fontName}
                      className={f.name === fontName ? 'selected' : ''}
                      style={{ fontFamily: f.stack }}
                      onMouseEnter={() => setTrialFont(f.name)}
                      onClick={() => {
                        setFontName(f.name);
                        close();
                      }}
                    >
                      {f.name}
                    </button>
                  ))}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
