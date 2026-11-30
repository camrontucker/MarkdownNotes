import { EditorSelection } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

function wrapSelection(view: EditorView, before: string, after: string = before) {
  const { state } = view;
  const changes = state.changeByRange((range) => {
    const selectedText = state.sliceDoc(range.from, range.to);
    const insert = `${before}${selectedText}${after}`;
    return {
      changes: { from: range.from, to: range.to, insert },
      range: selectedText
        ? EditorSelection.range(range.from + before.length, range.from + before.length + selectedText.length)
        : EditorSelection.cursor(range.from + before.length),
    };
  });
  view.dispatch(changes);
  view.focus();
}

function togglePrefix(view: EditorView, prefix: string) {
  const { state } = view;
  const changes = state.changeByRange((range) => {
    const line = state.doc.lineAt(range.from);
    const hasPrefix = line.text.startsWith(prefix);
    const insert = hasPrefix ? line.text.slice(prefix.length) : prefix + line.text;
    const delta = hasPrefix ? -prefix.length : prefix.length;
    return {
      changes: { from: line.from, to: line.to, insert },
      range: EditorSelection.range(
        Math.max(line.from, range.from + delta),
        Math.max(line.from, range.to + delta)
      ),
    };
  });
  view.dispatch(changes);
  view.focus();
}

function insertAtLineStart(view: EditorView, text: string) {
  const { state } = view;
  const changes = state.changeByRange((range) => {
    const line = state.doc.lineAt(range.from);
    return {
      changes: { from: line.from, insert: text },
      range: EditorSelection.range(range.from + text.length, range.to + text.length),
    };
  });
  view.dispatch(changes);
  view.focus();
}

export const markdownCommands = {
  bold: (view: EditorView) => wrapSelection(view, '**'),
  italic: (view: EditorView) => wrapSelection(view, '_'),
  strikethrough: (view: EditorView) => wrapSelection(view, '~~'),
  inlineCode: (view: EditorView) => wrapSelection(view, '`'),
  h1: (view: EditorView) => togglePrefix(view, '# '),
  h2: (view: EditorView) => togglePrefix(view, '## '),
  h3: (view: EditorView) => togglePrefix(view, '### '),
  bulletList: (view: EditorView) => togglePrefix(view, '- '),
  numberedList: (view: EditorView) => togglePrefix(view, '1. '),
  blockquote: (view: EditorView) => togglePrefix(view, '> '),
  taskList: (view: EditorView) => togglePrefix(view, '- [ ] '),
  codeBlock: (view: EditorView) => wrapSelection(view, '```\n', '\n```'),
  link: (view: EditorView) => {
    const { state } = view;
    const { from, to } = state.selection.main;
    const selectedText = state.sliceDoc(from, to);
    const label = selectedText || 'link text';
    const insert = `[${label}](url)`;
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + label.length + 3, head: from + label.length + 6 },
    });
    view.focus();
  },
  horizontalRule: (view: EditorView) => insertAtLineStart(view, '\n---\n'),
};
