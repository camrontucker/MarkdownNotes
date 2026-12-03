import type { Theme } from './useTheme';

type Mermaid = typeof import('mermaid').default;

let loading: Promise<Mermaid> | null = null;
let configuredTheme: Theme | null = null;
let counter = 0;
/** Rendered SVG by theme + source, so re-rendering the preview while typing doesn't flicker. */
const cache = new Map<string, string>();

/** Mermaid is large, so it's loaded the first time a note has a diagram. */
function load(): Promise<Mermaid> {
  loading ??= import('mermaid').then((m) => m.default);
  return loading;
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
    mermaid.initialize({ startOnLoad: false, theme: theme === 'dark' ? 'dark' : 'default', securityLevel: 'strict' });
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
