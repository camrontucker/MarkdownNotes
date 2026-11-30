import { EditorSelection, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

export type Command = (view: EditorView) => void;

const HEADING = /^#{1,6} /;
const LIST = /^(- \[[ x]\] |[-*+] |\d+\. )/;
const QUOTE = /^> /;

function apply(view: EditorView, spec: TransactionSpec) {
  view.dispatch(spec);
  view.focus();
}

const wrap =
  (before: string, after = before): Command =>
  (view) =>
    apply(
      view,
      view.state.changeByRange((range) => {
        const text = view.state.sliceDoc(range.from, range.to);
        const start = range.from + before.length;
        return {
          changes: { from: range.from, to: range.to, insert: before + text + after },
          range: EditorSelection.range(start, start + text.length),
        };
      })
    );

/** Adds `prefix` to the line, swapping out any marker from the same `family`; removes it if already there. */
const linePrefix =
  (prefix: string, family: RegExp): Command =>
  (view) =>
    apply(
      view,
      view.state.changeByRange((range) => {
        const line = view.state.doc.lineAt(range.from);
        const current = line.text.match(family)?.[0] ?? '';
        const insert = current === prefix ? '' : prefix;
        const shift = (pos: number) => Math.max(line.from, pos + insert.length - current.length);
        return {
          changes: { from: line.from, to: line.from + current.length, insert },
          range: EditorSelection.range(shift(range.from), shift(range.to)),
        };
      })
    );

export const bold = wrap('**');
export const italic = wrap('_');
export const strikethrough = wrap('~~');
export const inlineCode = wrap('`');
export const codeBlock = wrap('```\n', '\n```');

export const h1 = linePrefix('# ', HEADING);
export const h2 = linePrefix('## ', HEADING);
export const h3 = linePrefix('### ', HEADING);
export const bulletList = linePrefix('- ', LIST);
export const numberedList = linePrefix('1. ', LIST);
export const taskList = linePrefix('- [ ] ', LIST);
export const blockquote = linePrefix('> ', QUOTE);

export const link: Command = (view) => {
  const { from, to } = view.state.selection.main;
  const label = view.state.sliceDoc(from, to) || 'link text';
  const urlStart = from + label.length + 3;
  apply(view, {
    changes: { from, to, insert: `[${label}](url)` },
    selection: { anchor: urlStart, head: urlStart + 3 },
  });
};

export const horizontalRule: Command = (view) => {
  const { to } = view.state.doc.lineAt(view.state.selection.main.head);
  const insert = '\n\n---\n';
  apply(view, { changes: { from: to, insert }, selection: { anchor: to + insert.length } });
};
