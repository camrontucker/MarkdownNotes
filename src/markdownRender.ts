import DOMPurify from 'dompurify';
import { Marked, type TokenizerAndRendererExtension } from 'marked';
import { parseSketch, sketchSvg } from './sketch';

export const PANEL_KINDS = ['info', 'note', 'success', 'warning', 'error'] as const;
export const COLORS = ['grey', 'blue', 'green', 'yellow', 'red', 'purple'] as const;

const PANEL_ICONS: Record<string, string> = { info: 'i', note: '✎', success: '✓', warning: '!', error: '✕' };
export const BLOCK_KINDS: string[] = [...PANEL_KINDS, 'expand', 'columns'];

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function safeColor(color: string | undefined): string {
  return COLORS.includes(color as (typeof COLORS)[number]) ? color! : 'grey';
}

/** Marked `start` hook: index of the first match, or undefined so marked keeps scanning. */
function startAt(pattern: RegExp) {
  return (src: string) => {
    const index = src.search(pattern);
    return index === -1 ? undefined : index;
  };
}

/** `:::kind Title` … `:::` — panels, expand, and columns (sections split by a `|||` line). */
const blockDirective: TokenizerAndRendererExtension = {
  name: 'blockDirective',
  level: 'block',
  start: startAt(/^:::/m),
  tokenizer(src) {
    const match = /^:::(\w+)[^\S\n]*(.*)\n(?:([\s\S]*?)\n)?:::[^\S\n]*(?:\n+|$)/.exec(src);
    if (!match || !BLOCK_KINDS.includes(match[1])) return undefined;
    const [raw, kind, title, body = ''] = match;
    const parts = kind === 'columns' ? body.split(/^\|\|\|[^\S\n]*$/m) : [body];
    return {
      type: 'blockDirective',
      raw,
      kind,
      title: title.trim(),
      sections: parts.map((part) => this.lexer.blockTokens(part.trim(), [])),
    };
  },
  renderer(token) {
    const bodies: string[] = token.sections.map((section: never[]) => this.parser.parse(section));
    const title = escapeHtml(token.title);
    if (token.kind === 'columns') {
      return `<div class="md-columns">${bodies.map((b) => `<div class="md-column">${b}</div>`).join('')}</div>`;
    }
    if (token.kind === 'expand') {
      return `<details class="md-expand"><summary>${title || 'Click to expand'}</summary>${bodies[0]}</details>`;
    }
    const heading = title ? `<p class="md-panel-title">${title}</p>` : '';
    const icon = `<span class="md-panel-icon" contenteditable="false">${PANEL_ICONS[token.kind]}</span>`;
    return `<div class="md-panel tone-${token.kind}" data-kind="${token.kind}">${icon}<div class="md-panel-body">${heading}${bodies[0]}</div></div>`;
  },
};

/** `:status[Text]{color}` badges and `:color[text]{color}` colored text. */
const inlineDirective: TokenizerAndRendererExtension = {
  name: 'inlineDirective',
  level: 'inline',
  start: startAt(/:(status|color)\[/),
  tokenizer(src) {
    const match = /^:(status|color)\[([^\]\n]+)\](?:\{(\w+)\})?/.exec(src);
    if (!match) return undefined;
    return {
      type: 'inlineDirective',
      raw: match[0],
      kind: match[1],
      color: safeColor(match[3]),
      tokens: this.lexer.inlineTokens(match[2]),
    };
  },
  renderer(token) {
    const content = this.parser.parseInline(token.tokens ?? []);
    return `<span class="md-${token.kind} tone-${token.color}" data-color="${token.color}">${content}</span>`;
  },
};

/** `@[Name]` mentions. */
const mention: TokenizerAndRendererExtension = {
  name: 'mention',
  level: 'inline',
  start: startAt(/@\[/),
  tokenizer(src) {
    const match = /^@\[([^\]\n]+)\]/.exec(src);
    return match ? { type: 'mention', raw: match[0], name: match[1] } : undefined;
  },
  renderer(token) {
    return `<span class="md-mention">@${escapeHtml(token.name)}</span>`;
  },
};

const marked = new Marked({
  gfm: true,
  extensions: [blockDirective, inlineDirective, mention],
  // Task checkboxes stay enabled so they can be toggled in the editable preview.
  renderer: {
    // A kept empty line (see markdownSerialize): an empty paragraph, ready to type in.
    paragraph: ({ raw }) => (raw.trim() === '&nbsp;' ? '<p><br></p>\n' : false),
    checkbox: ({ checked }) => `<input type="checkbox"${checked ? ' checked' : ''}>`,
    // Mermaid diagrams are drawn after rendering (see mermaidRender); until then the source shows as code.
    // The source is URI-encoded: the sanitizer drops attributes containing "-->", a common mermaid arrow.
    code({ text, lang }) {
      // Sketches are drawn as SVG; tapping one in the preview opens it for drawing.
      if (lang?.trim() === 'sketch') {
        return `<div class="md-sketch" contenteditable="false" title="Tap to draw" data-source="${encodeURIComponent(text)}">${sketchSvg(parseSketch(text))}<wbr></div>`;
      }
      if (lang?.trim() !== 'mermaid') return false;
      return `<div class="md-mermaid" contenteditable="false" data-source="${encodeURIComponent(text)}"><pre><code>${escapeHtml(text)}</code></pre></div>`;
    },
  },
});

export function renderMarkdown(content: string): string {
  return DOMPurify.sanitize(marked.parse(content, { async: false }), { ADD_ATTR: ['contenteditable'] });
}
