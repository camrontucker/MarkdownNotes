/**
 * Markdown typing shortcuts for the editable preview: typing what you'd type in Markdown turns into the
 * formatting it stands for, the way it does in most rich-text editors.
 *
 * At the start of a paragraph, followed by a space:
 *   - * +  bulleted list     1. 1)  numbered list     [ ] [x]  checklist
 *   # … ######  heading      >  quote
 * At the start of a paragraph, followed by Enter:
 *   ```lang  code block      ---  divider
 * Anywhere, as the closing mark is typed:
 *   `code`  **bold**  *italic* / _italic_  ~~strikethrough~~
 *
 * Backspace straight after a conversion puts back what was typed.
 */

/** Undoes the last conversion, while the caret hasn't moved on from it. */
let lastConversion: { revert: () => void; caret: Node; offset: number } | null = null;

const SPACE = /[  ]/;

function placeCaret(node: Node, offset: number) {
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  const selection = getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function caretRange(): Range | null {
  const selection = getSelection();
  if (!selection?.rangeCount || !selection.isCollapsed) return null;
  return selection.getRangeAt(0);
}

/** The paragraph the caret is in, when it's one these shortcuts may turn into another kind of block. */
function paragraphAt(preview: HTMLElement, range: Range): HTMLParagraphElement | null {
  const at = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const p = at?.closest('p');
  if (!p || !preview.contains(p) || p.closest('li, pre, td, th, summary, .md-panel-title')) return null;
  return p;
}

/** The paragraph's text from its start up to the caret. */
function textBefore(p: HTMLElement, range: Range) {
  const before = document.createRange();
  before.setStart(p, 0);
  before.setEnd(range.startContainer, range.startOffset);
  return before.toString();
}

/** Removes the first `count` characters of the paragraph's text (the typed marker), across inline elements. */
function dropLeading(p: HTMLElement, count: number) {
  const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
  let left = count;
  for (let node = walker.nextNode() as Text | null; node && left > 0; node = walker.nextNode() as Text | null) {
    const take = Math.min(left, node.data.length);
    node.data = node.data.slice(take);
    left -= take;
  }
}

/** Moves the paragraph's content into `block` (or a new element inside it), replacing the paragraph. */
function convert(p: HTMLParagraphElement, markerLength: number, build: () => { outer: HTMLElement; inner: HTMLElement; merged?: boolean }) {
  const original = p.cloneNode(true) as HTMLParagraphElement;
  dropLeading(p, markerLength);
  const { outer, inner, merged } = build();
  inner.append(...p.childNodes);
  if (!inner.textContent) inner.append(document.createElement('br'));
  if (merged) p.remove();
  else p.replaceWith(outer);
  // The caret goes where the typed text began.
  const first = inner.firstChild!;
  const caret = first.nodeName === 'INPUT' ? inner : first.nodeType === Node.TEXT_NODE ? first : inner;
  const offset = first.nodeName === 'INPUT' ? 1 : 0;
  placeCaret(caret, offset);
  const removed = merged ? inner : outer;
  lastConversion = {
    caret,
    offset,
    revert: () => {
      removed.replaceWith(original);
      // Leave the caret after the marker, so typing carries on as if nothing happened.
      const text = original.firstChild;
      if (text?.nodeType === Node.TEXT_NODE) placeCaret(text, Math.min(markerLength, (text as Text).length));
      else placeCaret(original, 0);
    },
  };
}

/** A list of `tag` to add an item to: the one right before the paragraph when it matches, else a new one. */
function listFor(p: HTMLElement, tag: 'ul' | 'ol', start: number, task: boolean) {
  const li = document.createElement('li');
  const prev = p.previousElementSibling;
  const prevIsTask = !!prev?.querySelector(':scope > li > input[type=checkbox]');
  if (prev?.nodeName === tag.toUpperCase() && prevIsTask === task) {
    prev.append(li);
    return { outer: prev as HTMLElement, inner: li, merged: true };
  }
  const list = document.createElement(tag);
  if (tag === 'ol' && start !== 1) list.setAttribute('start', String(start));
  list.append(li);
  return { outer: list, inner: li };
}

/** After a space at the start of a paragraph: lists, checklists, headings and quotes. Returns whether it converted. */
function blockOnSpace(preview: HTMLElement, range: Range): boolean {
  const p = paragraphAt(preview, range);
  if (!p) return false;
  const typed = textBefore(p, range);
  if (!SPACE.test(typed.slice(-1))) return false;
  const marker = typed.slice(0, -1);
  const length = typed.length;

  if (/^[-*+]$/.test(marker)) return convert(p, length, () => listFor(p, 'ul', 1, false)), true;
  const numbered = marker.match(/^(\d{1,9})[.)]$/);
  if (numbered) return convert(p, length, () => listFor(p, 'ol', Number(numbered[1]), false)), true;
  const task = marker.match(/^(?:[-*+] )?\[( |x|X)?\]$/);
  if (task) {
    convert(p, length, () => {
      const parts = listFor(p, 'ul', 1, true);
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = !!task[1]?.trim();
      parts.inner.append(box, ' ');
      return parts;
    });
    return true;
  }
  const heading = marker.match(/^(#{1,6})$/);
  if (heading) {
    convert(p, length, () => {
      const h = document.createElement(`h${heading[1].length}`);
      return { outer: h, inner: h };
    });
    return true;
  }
  if (marker === '>') {
    convert(p, length, () => {
      const quote = document.createElement('blockquote');
      const inner = document.createElement('p');
      quote.append(inner);
      return { outer: quote, inner };
    });
    return true;
  }
  return false;
}

/** Inline marks, closed by the character just typed. Bold is tried before italic so `**` isn't read as two `*`. */
const INLINE: { pattern: RegExp; tag: string }[] = [
  { pattern: /`([^`]+)`$/, tag: 'code' },
  { pattern: /\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, tag: 'strong' },
  { pattern: /__([^_\s](?:[^_]*[^_\s])?)__$/, tag: 'strong' },
  { pattern: /~~([^~\s](?:[^~]*[^~\s])?)~~$/, tag: 'del' },
  { pattern: /(?<![*\w])\*([^*\s](?:[^*]*[^*\s])?)\*$/, tag: 'em' },
  // Not inside a word, so snake_case_names stay as they are.
  { pattern: /(?<![_\w])_([^_\s](?:[^_]*[^_\s])?)_$/, tag: 'em' },
];

/**
 * Marks the caret is left after when it steps out of new inline formatting, so what's typed next is
 * plain. The serializer drops it.
 */
export const CARET_MARK = '​';

/** After `, *, _ or ~: wraps the marked text when the mark just closed. Only within one run of plain text. */
function inlineMark(range: Range): boolean {
  const node = range.startContainer;
  if (node.nodeType !== Node.TEXT_NODE || node.parentElement?.closest('code, pre, a')) return false;
  const text = node as Text;
  const end = range.startOffset;
  for (const { pattern, tag } of INLINE) {
    const match = text.data.slice(0, end).match(pattern);
    if (!match) continue;
    const typed = match[0];
    text.splitText(end);
    const marked = text.splitText(end - typed.length);
    marked.data = match[1];
    const el = document.createElement(tag);
    marked.replaceWith(el);
    el.append(marked);
    const after = document.createTextNode(CARET_MARK);
    el.after(after);
    placeCaret(after, 1);
    lastConversion = {
      caret: after,
      offset: 1,
      revert: () => {
        const back = document.createTextNode(typed);
        el.replaceWith(back);
        after.remove();
        placeCaret(back, back.length);
      },
    };
    return true;
  }
  return false;
}

/**
 * Call on each `input` event in the preview. Returns whether it changed the preview (the caller then
 * re-reads it, which it does anyway).
 */
export function autoFormatOnInput(preview: HTMLElement, event: InputEvent): boolean {
  lastConversion = null;
  if (event.inputType !== 'insertText' || !event.data) return false;
  const range = caretRange();
  if (!range || !preview.contains(range.startContainer)) return false;
  const typed = event.data.slice(-1);
  if (SPACE.test(typed)) return blockOnSpace(preview, range);
  if ('`*_~'.includes(typed)) return inlineMark(range);
  return false;
}

/** Call on Enter in the preview, before its own handling: code blocks and dividers. Returns whether it handled the key. */
export function autoFormatOnEnter(preview: HTMLElement): boolean {
  lastConversion = null;
  const range = caretRange();
  if (!range) return false;
  const p = paragraphAt(preview, range);
  if (!p) return false;
  const text = (p.textContent ?? '').replaceAll(CARET_MARK, '').trim();
  // Enter on an empty last line of a quote leaves the quote.
  const quote = p.parentElement;
  if (!text && quote?.nodeName === 'BLOCKQUOTE' && quote.lastElementChild === p && quote.childElementCount > 1) {
    quote.after(p);
    placeCaret(p, 0);
    return true;
  }
  const fence = text.match(/^```\s*([\w+#.-]*)$/);
  if (fence) {
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    if (fence[1]) code.className = `language-${fence[1]}`;
    const line = document.createTextNode('\n');
    code.append(line);
    pre.append(code);
    p.replaceWith(pre);
    placeCaret(line, 0);
    return true;
  }
  if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(text)) {
    const next = document.createElement('p');
    next.append(document.createElement('br'));
    p.replaceWith(document.createElement('hr'), next);
    placeCaret(next, 0);
    return true;
  }
  return false;
}

/** Call on Backspace: straight after a conversion, puts back what was typed. Returns whether it did. */
export function autoFormatOnBackspace(): boolean {
  const last = lastConversion;
  lastConversion = null;
  const range = caretRange();
  if (!last || !range || range.startContainer !== last.caret || range.startOffset !== last.offset) return false;
  last.revert();
  return true;
}
