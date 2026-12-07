import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';

// Matches the markdown the toolbar writes, so toolbar-made notes round-trip unchanged.
/**
 * An empty line made in the preview (an empty paragraph) is kept as a paragraph of just `&nbsp;`, since
 * markdown has no empty paragraphs; markdownRender shows it as an empty line again.
 */
export const BLANK_LINE = '&nbsp;';
const blankLine = `\n\n${BLANK_LINE}\n\n`;
const isEmptyParagraph = (node: HTMLElement) =>
  node.nodeName === 'P' && !node.textContent?.replace(/[\s ​]/g, '') && !node.querySelector(':not(br)');

const turndown = new TurndownService({
  headingStyle: 'atx',
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
  emDelimiter: '_',
  strongDelimiter: '**',
  hr: '---',
  // A paragraph with nothing in it at all comes here rather than to the rules.
  blankReplacement: (_content, node) => (node.nodeName === 'P' ? blankLine : (node as { isBlock?: boolean }).isBlock ? '\n\n' : ''),
});
turndown.use(gfm);

const hasClass = (name: string) => (node: HTMLElement) => node.classList?.contains(name);
const fenced = (opening: string, body: string) => `\n\n:::${opening}\n${body.trim()}\n:::\n\n`;
const textOf = (node: HTMLElement, selector: string) => node.querySelector(selector)?.textContent?.trim() ?? '';

// Later rules take precedence, so these override the GFM plugin and defaults where they overlap.
turndown.addRule('blankLine', { filter: (node) => isEmptyParagraph(node), replacement: () => blankLine });
turndown.addRule('strikethrough', { filter: ['del', 's'], replacement: (content) => `~~${content}~~` });

// Turndown's default pads markers to 4 columns ("-   item"); write "- item" / "1. item" like the toolbar.
turndown.addRule('listItem', {
  filter: 'li',
  replacement: (content, node) => {
    const list = node.parentElement!;
    const index = [...list.children].indexOf(node);
    const marker = list.nodeName === 'OL' ? `${(Number(list.getAttribute('start')) || 1) + index}. ` : '- ';
    const body = content.replace(/^\n+/, '').replace(/\n+$/, '\n').replace(/\n(?!$)/g, `\n${' '.repeat(marker.length)}`);
    return marker + body + (node.nextElementSibling && !body.endsWith('\n') ? '\n' : '');
  },
});

turndown.addRule('taskCheckbox', {
  filter: (node) => node.nodeName === 'INPUT' && (node as HTMLInputElement).type === 'checkbox',
  replacement: (_content, node) => ((node as HTMLInputElement).checked ? '[x] ' : '[ ] '),
});
turndown.addRule('underline', { filter: ['u'], replacement: (content) => `<u>${content}</u>` });

// Panel icons and titles, and expand summaries, are written into the opening fence instead.
turndown.addRule('blockChrome', {
  filter: (node) => hasClass('md-panel-icon')(node) || hasClass('md-panel-title')(node) || node.nodeName === 'SUMMARY',
  replacement: () => '',
});

turndown.addRule('panel', {
  filter: hasClass('md-panel'),
  replacement: (content, node) => {
    const title = textOf(node, '.md-panel-title');
    return fenced(`${node.dataset.kind}${title ? ` ${title}` : ''}`, content);
  },
});

turndown.addRule('expand', {
  filter: hasClass('md-expand'),
  replacement: (content, node) => fenced(`expand ${textOf(node, 'summary') || 'Click to expand'}`, content),
});

turndown.addRule('columns', {
  filter: hasClass('md-columns'),
  replacement: (_content, node) =>
    fenced('columns', [...node.children].map((column) => turndown.turndown(column as HTMLElement).trim()).join('\n|||\n')),
});

// A drawn diagram goes back to its ```mermaid source.
turndown.addRule('mermaid', {
  filter: hasClass('md-mermaid'),
  replacement: (_content, node) => `\n\n\`\`\`mermaid\n${decodeURIComponent(node.dataset.source ?? '').replace(/\n$/, '')}\n\`\`\`\n\n`,
});

// The sketch's <wbr> keeps turndown from treating it (it has no text) as blank and dropping it.
turndown.addRule('sketch', {
  filter: hasClass('md-sketch'),
  replacement: (_content, node) => `\n\n\`\`\`sketch\n${decodeURIComponent(node.dataset.source ?? '').replace(/\n$/, '')}\n\`\`\`\n\n`,
});

turndown.addRule('status', {
  filter: hasClass('md-status'),
  replacement: (content, node) => `:status[${content}]{${node.dataset.color}}`,
});

turndown.addRule('color', {
  filter: hasClass('md-color'),
  replacement: (content, node) => `:color[${content}]{${node.dataset.color}}`,
});

turndown.addRule('mention', {
  filter: hasClass('md-mention'),
  replacement: (_content, node) => `@[${node.textContent?.replace(/^@/, '').trim()}]`,
});

/** Accepts a live element (not just HTML) so checkbox state, which innerHTML doesn't capture, carries over. */
export function htmlToMarkdown(source: string | HTMLElement): string {
  // Zero-width spaces are caret markers left by the preview's typing shortcuts.
  return `${turndown.turndown(source).replace(/​/g, '')}\n`;
}
