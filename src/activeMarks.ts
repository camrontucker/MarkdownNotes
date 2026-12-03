import { syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';

/** Inline formats the toolbar shows as on. */
export type Mark = 'bold' | 'italic' | 'underline' | 'strikethrough' | 'code' | 'color' | `color:${string}`;

const NODE_MARKS: Record<string, Mark> = { StrongEmphasis: 'bold', Emphasis: 'italic', InlineCode: 'code', Strikethrough: 'strikethrough' };

/** Whether `pos` sits between an opening and closing marker on the same line. */
function between(before: string, after: string, open: string, close: string) {
  if (!after.includes(close)) return false;
  if (open === close) return (before.split(open).length - 1) % 2 === 1;
  return before.lastIndexOf(open) > before.lastIndexOf(close);
}

/** The inline formats around the caret in the markdown source. */
export function marksInSource(state: EditorState): Set<Mark> {
  const marks = new Set<Mark>();
  const pos = state.selection.main.head;
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1); node; node = node.parent) {
    const mark = NODE_MARKS[node.name];
    if (mark) marks.add(mark);
  }
  const line = state.doc.lineAt(pos);
  const before = line.text.slice(0, pos - line.from);
  const after = line.text.slice(pos - line.from);
  if (between(before, after, '<u>', '</u>')) marks.add('underline');
  if (between(before, after, '~~', '~~')) marks.add('strikethrough');
  // :color[text]{name}
  if (before.lastIndexOf(':color[') > before.lastIndexOf(']{')) {
    const name = after.match(/^[^\]]*\]\{(\w+)\}/)?.[1];
    if (name) marks.add('color').add(`color:${name}`);
  }
  return marks;
}

const TAG_MARKS: Record<string, Mark> = { STRONG: 'bold', B: 'bold', EM: 'italic', I: 'italic', U: 'underline', S: 'strikethrough', DEL: 'strikethrough', CODE: 'code' };

/** The inline formats around the caret in the preview. */
export function marksInPreview(preview: HTMLElement): Set<Mark> {
  const marks = new Set<Mark>();
  let node = window.getSelection()?.focusNode ?? null;
  for (; node && node !== preview; node = node.parentNode) {
    const mark = TAG_MARKS[node.nodeName];
    if (mark) marks.add(mark);
    const el = node as HTMLElement;
    if (el.classList?.contains('md-color') && el.dataset.color) marks.add('color').add(`color:${el.dataset.color}`);
  }
  return marks;
}

/** The list a markdown line belongs to, for the toolbar's list buttons. */
export function listTypeOf(lineText: string): 'task' | 'bullet' | 'numbered' | null {
  if (/^\s*[-*+] \[[ xX]\] /.test(lineText)) return 'task';
  if (/^\s*[-*+] /.test(lineText)) return 'bullet';
  if (/^\s*\d+[.)] /.test(lineText)) return 'numbered';
  return null;
}

