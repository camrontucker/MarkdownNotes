const TEXT_BLOCKS = 'p, h1, h2, h3, h4, h5, h6';

/** Drops inline wrappers (status badges, colors, bold…) that a split left with no text. */
function removeEmptyInlines(root: ParentNode) {
  for (const element of [...root.querySelectorAll('*')].reverse()) {
    if (element.nodeName !== 'BR' && !element.textContent) element.remove();
  }
}

function placeCaretAtStart(element: HTMLElement) {
  const range = document.createRange();
  range.setStart(element, 0);
  range.collapse(true);
  getSelection()?.removeAllRanges();
  getSelection()?.addRange(range);
}

/**
 * A line break in a code block. Inserted by hand: the browser's own (even for insertText "\n") splits the
 * code element in two, which then saves as two blocks.
 */
function newLineInCode(range: Range, pre: HTMLElement) {
  range.deleteContents();
  const code = pre.querySelector('code') ?? pre;
  const after = document.createRange();
  after.selectNodeContents(code);
  after.setStart(range.endContainer, range.endOffset);
  // A newline at the very end of a block doesn't show, so a second one holds the new empty line.
  const atEnd = after.toString() === '';
  const text = document.createTextNode(atEnd ? '\n\n' : '\n');
  range.insertNode(text);
  getSelection()?.collapse(text, 1);
}

/**
 * Enter in the preview, made to behave like a new line in the markdown editor: the text after the
 * caret moves into a new plain paragraph, rather than the browser cloning the heading, badge or
 * other element the caret is in. Lists keep the browser's own behaviour (a new item), code blocks
 * get a line break, and table cells ignore Enter. Returns whether it handled the key.
 */
export function handleEnter(preview: HTMLElement): boolean {
  const selection = getSelection();
  if (!selection?.rangeCount) return false;
  const range = selection.getRangeAt(0);
  const at = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  if (!at || !preview.contains(at) || at.closest('li')) return false;

  if (at.closest('pre')) {
    newLineInCode(range, at.closest('pre')!);
    return true;
  }
  // A line break can't exist in a table cell or an expand's one-line title.
  if (at.closest('td, th, summary')) return true;

  const block = at.closest<HTMLElement>(TEXT_BLOCKS);
  if (!block || !preview.contains(block)) return false;

  range.deleteContents();
  const tail = document.createRange();
  tail.setStart(range.startContainer, range.startOffset);
  tail.setEnd(block, block.childNodes.length);
  const moved = tail.extractContents();
  removeEmptyInlines(moved);
  removeEmptyInlines(block);
  if (!block.textContent) block.replaceChildren(document.createElement('br'));

  const paragraph = document.createElement('p');
  paragraph.append(moved.textContent ? moved : document.createElement('br'));
  block.after(paragraph);
  placeCaretAtStart(paragraph);
  return true;
}
