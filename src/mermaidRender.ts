import type { Theme } from './useTheme';

type Mermaid = typeof import('mermaid').default;

let loading: Promise<Mermaid> | null = null;
let configuredTheme: Theme | null = null;
let counter = 0;
/** Rendered SVG by theme + source, so re-rendering the preview while typing doesn't flicker. */
const cache = new Map<string, string>();

/**
 * Mermaid is large (5 MB), so rather than bundling it into the single HTML file it's fetched from a CDN
 * the first time a note has a diagram. Diagrams need a connection; everything else works offline.
 * The `mermaid` package is only a dev dependency, for its types.
 */
const MERMAID_URL = 'https://cdn.jsdelivr.net/npm/mermaid@12.4.1/dist/mermaid.esm.min.mjs';

function load(): Promise<Mermaid> {
  loading ??= (import(/* @vite-ignore */ MERMAID_URL) as Promise<{ default: Mermaid }>).then(
    (m) => m.default,
    (err) => {
      loading = null; // try again next time, e.g. once back online
      throw new Error(`Couldn't load the diagram library (are you offline?). ${(err as Error).message}`);
    }
  );
  return loading;
}

/**
 * Diagram colors taken from the app's theme, so diagrams match the UI. Also turns off mermaid's drop shadow:
 * in the dark theme it's a light grey that reads as a glow around every shape.
 */
function appColors() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    dropShadow: 'none',
    fontFamily: 'inherit',
    background: v('--bg'),
    primaryColor: v('--bg-hover'),
    secondaryColor: v('--bg-sidebar'),
    tertiaryColor: v('--bg-active'),
    primaryTextColor: v('--text'),
    // --border is too faint against the box fill; the faint text color gives a clear but quiet outline.
    primaryBorderColor: v('--text-faint'),
    nodeBorder: v('--text-faint'), // what flowcharts actually read
    // Mermaid 12 outlines shapes with a light-to-dark gradient by default, which fades the border out
    // along each shape; a solid outline in the border color reads better.
    useGradient: false,
    lineColor: v('--text-muted'),
  };
}

/** A block's diagram source, stored URI-encoded in `data-source`. */
export const mermaidSource = (block: HTMLElement) => decodeURIComponent(block.dataset.source ?? '');

/** Draws every `.md-mermaid` block inside `root`. */
export async function renderMermaid(root: HTMLElement, theme: Theme) {
  const blocks = [...root.querySelectorAll<HTMLElement>('.md-mermaid')];
  if (blocks.length === 0) return;

  // Fill in what's cached right away; only new or changed diagrams wait for mermaid.
  const pending = blocks.filter((block) => {
    const svg = cache.get(`${theme}\n${mermaidSource(block)}`);
    if (svg) block.innerHTML = svg;
    return !svg;
  });
  if (pending.length === 0) return;

  const mermaid = await load();
  if (configuredTheme !== theme) {
    mermaid.initialize({ startOnLoad: false, theme: theme === 'dark' ? 'dark' : 'default', securityLevel: 'strict', themeVariables: appColors() });
    configuredTheme = theme;
  }
  for (const block of pending) {
    const source = mermaidSource(block);
    const key = `${theme}\n${source}`;
    try {
      const { svg } = await mermaid.render(`mermaid-${++counter}`, source);
      cache.set(key, svg);
      if (block.isConnected) block.innerHTML = svg;
    } catch (err) {
      // Typing a diagram passes through invalid states; show the error in place of the drawing.
      if (block.isConnected) {
        block.innerHTML = '';
        const message = document.createElement('pre');
        message.className = 'md-mermaid-error';
        message.textContent = `Mermaid: ${(err as Error).message}`;
        block.append(message);
      }
      // mermaid leaves its temporary error element behind in <body>.
      document.getElementById(`dmermaid-${counter}`)?.remove();
    }
  }
}
