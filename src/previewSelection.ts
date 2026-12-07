/** Index of the nth occurrence of needle in text, or -1. */
function nthIndexOf(text: string, needle: string, n: number): number {
  let index = -1;
  for (let i = 0; i <= n; i++) {
    index = text.indexOf(needle, index + 1);
    if (index === -1) return -1;
  }
  return index;
}

function countOf(text: string, needle: string): number {
  let count = 0;
  for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, i + needle.length)) count++;
  return count;
}

/** DOM position of a character offset into the element's text. */
function domPoint(root: HTMLElement, offset: number): { node: Node; offset: number } | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (offset <= length) return { node, offset };
    offset -= length;
  }
  return null;
}

const LINE_MARKER = /^\s*(#{1,6}\s|>\s|([-*+]|\d+\.)\s(\[[ x]\]\s)?)/;

/**
 * The reverse of sourceRangeOf: selects in the preview the text at source[from, to), or for a
 * caret, places it after the rendered text that leads up to it on its line.
 */
export function selectInPreview(preview: HTMLElement, source: string, from: number, to: number): void {
  const text = preview.textContent ?? '';
  const lineStart = source.lastIndexOf('\n', from - 1) + 1;
  const needle = from === to ? source.slice(lineStart, from).replace(LINE_MARKER, '').slice(-30) : source.slice(from, to);
  if (!needle.trim()) return;
  const sourceIndex = from === to ? from - needle.length : from;
  const at = nthIndexOf(text, needle, countOf(source.slice(0, sourceIndex), needle));
  const start = at === -1 ? text.indexOf(needle) : at;
  if (start === -1) return;
  const startPoint = domPoint(preview, from === to ? start + needle.length : start);
  const endPoint = domPoint(preview, start + needle.length);
  if (!startPoint || !endPoint) return;
  const range = document.createRange();
  range.setStart(startPoint.node, startPoint.offset);
  range.setEnd(endPoint.node, endPoint.offset);
  getSelection()?.removeAllRanges();
  getSelection()?.addRange(range);
}

/**
 * Maps the selection inside the rendered preview to a range in the markdown source by
 * matching the selected text (or, for a bare caret, the text just before it), using how
 * often that text appears earlier in the preview to pick the same occurrence in the source.
 */
export function sourceRangeOf(preview: HTMLElement, source: string): SourceRange | null {
  const selection = getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!preview.contains(range.commonAncestorContainer)) return null;

  const before = document.createRange();
  before.setStart(preview, 0);
  before.setEnd(range.startContainer, range.startOffset);
  const textBefore = before.toString();

  if (!range.collapsed) {
    const needle = range.toString().trim();
    if (!needle) return null;
    const at = nthIndexOf(source, needle, countOf(textBefore, needle));
    const from = at === -1 ? source.indexOf(needle) : at;
    return from === -1 ? null : { from, to: from + needle.length };
  }

  // Caret: anchor on the text leading up to it within its own block (paragraph, list item, cell…), since
  // the rendered text runs blocks together without the source's line breaks.
  const start = range.startContainer;
  const block = (start instanceof Element ? start : start.parentElement)?.closest(BLOCKS);
  const scope = block && preview.contains(block) ? block : preview;
  const inBlock = document.createRange();
  inBlock.setStart(scope, 0);
  inBlock.setEnd(range.startContainer, range.startOffset);
  const needle = inBlock.toString().slice(-30).split('\n').pop() ?? '';
  if (needle) {
    const at = nthIndexOf(source, needle, countOf(textBefore, needle) - 1);
    return at === -1 ? null : { from: at + needle.length, to: at + needle.length };
  }
  // At the start of a block: anchor on the text just after the caret instead.
  const rest = document.createRange();
  rest.setStart(range.startContainer, range.startOffset);
  rest.setEnd(scope, scope.childNodes.length);
  const after = rest.toString().split('\n')[0].trimEnd().slice(0, 30);
  if (!after) {
    if (!(scope instanceof HTMLParagraphElement)) return null;
    // An empty line is kept in the source as a paragraph of `&nbsp;` (see markdownSerialize): the nth
    // empty paragraph is the nth such line. The command replaces it.
    const empties = [...preview.querySelectorAll('p')].filter((p) => !p.textContent?.replace(/[\s ​]/g, '') && !p.querySelector(':not(br)'));
    const blanks = [...source.matchAll(/^[ \t>]*(&nbsp;)[ \t]*$/gm)];
    const blank = empties.length === blanks.length ? blanks[empties.indexOf(scope)] : undefined;
    if (blank) {
      const from = blank.index! + blank[0].indexOf('&nbsp;');
      return { from, to: from + '&nbsp;'.length, blankLine: true };
    }
    // Not saved yet: a new paragraph after the end of the block before it.
    // Anchor on the end of the last block with text before it (lines started in the preview have no
    // line breaks between them in the rendered text, so the text just before the caret can't be used).
    const previous = [...preview.querySelectorAll<HTMLElement>(BLOCKS)]
      .filter((el) => el.compareDocumentPosition(scope) & Node.DOCUMENT_POSITION_FOLLOWING && !el.contains(scope) && el.textContent?.trim())
      .pop();
    // Its last piece of text appears in the source as it is (the block's whole text may not: a status shows
    // as its label only); the new paragraph goes after the end of that source line.
    let last: Text | null = null;
    const walker = previous && document.createTreeWalker(previous, NodeFilter.SHOW_TEXT);
    for (let node = walker?.nextNode(); node; node = walker!.nextNode()) if (node.textContent?.trim()) last = node as Text;
    if (!last) return null;
    const lead = last.data.trimEnd().slice(-30).split('\n').pop() ?? '';
    const upTo = document.createRange();
    upTo.setStart(preview, 0);
    upTo.setEnd(last, last.length);
    const at = nthIndexOf(source, lead, countOf(upTo.toString(), lead) - 1);
    if (!lead || at === -1) return null;
    const lineEnd = source.indexOf('\n', at + lead.length);
    const end = lineEnd === -1 ? source.length : lineEnd;
    return { from: end, to: end, newParagraph: true };
  }
  const at = nthIndexOf(source, after, countOf(textBefore, after));
  return at === -1 ? null : { from: at, to: at };
}

/**
 * A range in the markdown source. `newParagraph`: the caret is on a new, empty line after `from`.
 * `blankLine`: the range is a kept empty line's `&nbsp;`, which goes when something is put there.
 */
export interface SourceRange {
  from: number;
  to: number;
  newParagraph?: boolean;
  blankLine?: boolean;
}

const BLOCKS ='p, li, h1, h2, h3, h4, h5, h6, td, th, pre, blockquote, dt, dd, summary';
