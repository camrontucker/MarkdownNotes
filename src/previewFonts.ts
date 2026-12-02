export type FontKind = 'Sans-serif' | 'Monospace' | 'Serif';

export interface PreviewFont {
  name: string;
  kind: FontKind;
  /** Full CSS font-family value, with a generic fallback. */
  stack: string;
  /** Always available, so not checked for installation. */
  builtIn?: boolean;
}

const GENERIC: Record<FontKind, string> = { 'Sans-serif': 'sans-serif', Monospace: 'monospace', Serif: 'serif' };

const font = (name: string, kind: FontKind): PreviewFont => ({ name, kind, stack: `"${name}", ${GENERIC[kind]}` });

export const DEFAULT_FONT = 'System UI';

/** Fonts the app can offer. Only system-installed ones are shown, so the single-file build stays offline. */
export const PREVIEW_FONTS: PreviewFont[] = [
  { name: 'System UI', kind: 'Sans-serif', stack: "system-ui, 'Segoe UI', Roboto, sans-serif", builtIn: true },
  ...[
    'Segoe UI', 'Segoe UI Variable Text', 'Aptos', 'Bahnschrift', 'Calibri', 'Candara', 'Corbel', 'Selawik',
    'Arial', 'Arial Nova', 'Helvetica Neue', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Century Gothic', 'Gill Sans',
    'Franklin Gothic Medium', 'Lucida Sans Unicode', 'Leelawadee UI', 'Nirmala UI', 'Ebrima', 'Avenir Next',
    'SF Pro Text', 'Inter', 'Roboto', 'Open Sans', 'Source Sans 3', 'Source Sans Pro', 'IBM Plex Sans', 'Ubuntu',
    'Noto Sans', 'Lato', 'DejaVu Sans',
  ].map((name) => font(name, 'Sans-serif')),
  { name: 'Generic sans-serif', kind: 'Sans-serif', stack: 'sans-serif', builtIn: true },
  ...[
    'Cascadia Code', 'Cascadia Mono', 'Consolas', 'JetBrains Mono', 'Fira Code', 'Fira Mono', 'SF Mono', 'Menlo',
    'Monaco', 'IBM Plex Mono', 'Source Code Pro', 'Roboto Mono', 'Ubuntu Mono', 'Hack', 'DejaVu Sans Mono',
    'Lucida Console', 'Courier New',
  ].map((name) => font(name, 'Monospace')),
  { name: 'Generic monospace', kind: 'Monospace', stack: 'monospace', builtIn: true },
  ...[
    'Georgia', 'Cambria', 'Constantia', 'Sitka Text', 'Palatino Linotype', 'Book Antiqua', 'Charter',
    'Iowan Old Style', 'Garamond', 'Times New Roman', 'Source Serif 4', 'IBM Plex Serif', 'Noto Serif',
  ].map((name) => font(name, 'Serif')),
  { name: 'Generic serif', kind: 'Serif', stack: 'serif', builtIn: true },
];

export const fontByName = (name: string) => PREVIEW_FONTS.find((f) => f.name === name) ?? PREVIEW_FONTS[0];

/** Whether a font is installed: text measured in it differs from every generic fallback. */
function isInstalled(name: string, context: CanvasRenderingContext2D) {
  const sample = 'mmmmmmmmmmlli1WQ@#0Oo';
  return ['monospace', 'serif', 'sans-serif'].some((fallback) => {
    context.font = `72px ${fallback}`;
    const base = context.measureText(sample).width;
    context.font = `72px "${name}", ${fallback}`;
    return context.measureText(sample).width !== base;
  });
}

let installed: PreviewFont[] | null = null;

export function installedFonts(): PreviewFont[] {
  if (installed) return installed;
  const context = document.createElement('canvas').getContext('2d');
  installed = context ? PREVIEW_FONTS.filter((f) => f.builtIn || isInstalled(f.name, context)) : PREVIEW_FONTS;
  return installed;
}
