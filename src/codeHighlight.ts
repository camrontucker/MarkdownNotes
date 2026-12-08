import { LanguageDescription, type LanguageSupport } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { classHighlighter, highlightCode } from '@lezer/highlight';

/**
 * Syntax coloring for fenced code blocks (```json, ```python, …), by the name after the fence. The editor
 * and the preview use the same language list; each language is loaded the first time a note uses it.
 * Names it doesn't know (or none) stay plain.
 */
export const codeLanguages = languages;

/** The name after a code block's fence, from its class (language-xyz). */
const nameOf = (code: HTMLElement) => /(?:^|\s)language-(\S+)/.exec(code.className)?.[1];

/** The language named by a preview code element's class, if it's one we know. */
function languageOf(code: HTMLElement) {
  if (code.closest('.md-mermaid')) return null;
  const name = nameOf(code);
  return name ? LanguageDescription.matchLanguageName(codeLanguages, name, true) : null;
}

/**
 * Shows the block's language in its corner (data-lang, drawn by CSS so it isn't part of the text):
 * the language's proper name, or the name as written when it isn't one we know.
 */
function label(code: HTMLElement) {
  const pre = code.parentElement;
  if (pre?.tagName !== 'PRE' || code.closest('.md-mermaid')) return;
  const name = nameOf(code);
  const shown = name ? (languageOf(code)?.name ?? name) : '';
  if (shown) {
    if (pre.dataset.lang !== shown) pre.dataset.lang = shown;
  } else delete pre.dataset.lang;
}

/** Replaces a code element's contents with colored spans (tok-* classes, styled in App.css). */
function color(code: HTMLElement, support: LanguageSupport) {
  const text = code.textContent ?? '';
  const colored = document.createDocumentFragment();
  highlightCode(
    text,
    support.language.parser.parse(text),
    classHighlighter,
    (part, classes) => {
      if (!classes) return colored.append(part);
      const span = document.createElement('span');
      span.className = classes;
      span.textContent = part;
      colored.append(span);
    },
    () => colored.append('\n')
  );
  code.replaceChildren(colored);
}

/** Colors the code blocks in a freshly rendered preview. */
export async function highlightCodeBlocks(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('pre > code').forEach(label);
  for (const code of root.querySelectorAll<HTMLElement>('pre > code[class*="language-"]')) {
    const language = languageOf(code);
    if (!language) continue;
    const text = code.textContent;
    const support = language.support ?? (await language.load().catch(() => null));
    // The preview may have been re-rendered, or this block edited, while the language loaded.
    if (!support || !code.isConnected || code.textContent !== text) continue;
    if (document.activeElement === root && root.ownerDocument.getSelection()?.containsNode(code, true)) recolorAtCaret(root);
    else color(code, support);
  }
}

/** Characters of `code`'s text before the caret, when the caret is in it. */
function caretOffset(code: HTMLElement): number | null {
  const selection = getSelection();
  if (!selection?.rangeCount || !selection.isCollapsed || !code.contains(selection.focusNode)) return null;
  const before = document.createRange();
  before.selectNodeContents(code);
  before.setEnd(selection.focusNode!, selection.focusOffset);
  return before.toString().length;
}

function placeCaret(code: HTMLElement, offset: number) {
  const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
  let left = offset;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (left <= node.length) {
      getSelection()?.collapse(node, left);
      return;
    }
    left -= node.length;
  }
  getSelection()?.collapse(code, code.childNodes.length);
}

/**
 * While typing in the preview: colors again the code block the caret is in, keeping the caret where it was.
 * A language not loaded yet is loaded first.
 */
export function recolorAtCaret(root: HTMLElement) {
  const node = getSelection()?.focusNode;
  const code = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('pre > code');
  if (!code || !root.contains(code)) return;
  label(code);
  const language = languageOf(code);
  if (!language) return;
  const apply = (support: LanguageSupport) => {
    if (!code.isConnected) return;
    const offset = caretOffset(code);
    color(code, support);
    if (offset !== null) placeCaret(code, offset);
  };
  if (language.support) apply(language.support);
  else void language.load().then(apply, () => {});
}
