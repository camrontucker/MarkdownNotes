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

/**
 * Maps the selection inside the rendered preview to a range in the markdown source by
 * matching the selected text (or, for a bare caret, the text just before it), using how
 * often that text appears earlier in the preview to pick the same occurrence in the source.
 */
export function sourceRangeOf(preview: HTMLElement, source: string): { from: number; to: number } | null {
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

  // Caret: anchor on the text leading up to it within the same line of rendered text.
  const needle = textBefore.slice(-30).split('\n').pop() ?? '';
  if (!needle) return null;
  const at = nthIndexOf(source, needle, countOf(textBefore, needle) - 1);
  if (at === -1) return null;
  return { from: at + needle.length, to: at + needle.length };
}
