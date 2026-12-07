import { redo as cmRedo, undo as cmUndo } from '@codemirror/commands';
import { EditorSelection, type Line, type SelectionRange, type Text, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { PANEL_KINDS } from './markdownRender';

export type Command = (view: EditorView) => void;

const BLOCK = /^(#{1,6} |> )/;
const LIST = /^(- \[[ x]\] |[-*+] |\d+\. )/;
const PANEL_OPEN = new RegExp(`^:::(${PANEL_KINDS.join('|')})\\b`);

function apply(view: EditorView, spec: TransactionSpec) {
  view.dispatch(spec);
  view.focus();
}

/** A caret inside a word stands for that word, so formatting applies to it rather than inserting a placeholder. */
function wordAround(view: EditorView, range: SelectionRange): SelectionRange {
  if (!range.empty) return range;
  const word = view.state.wordAt(range.head);
  return word && word.from < range.head && range.head < word.to ? word : range;
}

/** Replaces each selection with `template`, where `$` stands for the selected text (or `placeholder`), then selects that text. */
const inline =
  (template: string, placeholder = ''): Command =>
  (view) =>
    apply(
      view,
      view.state.changeByRange((selected) => {
        const range = wordAround(view, selected);
        const text = view.state.sliceDoc(range.from, range.to) || placeholder;
        const slot = template.indexOf('$');
        const insert = slot === -1 ? template : template.replace('$', text);
        const start = range.from + (slot === -1 ? insert.length : slot);
        return {
          changes: { from: range.from, to: range.to, insert },
          range: EditorSelection.range(start, slot === -1 ? start : start + text.length),
        };
      })
    );

function changePrefix(view: EditorView, family: RegExp, next: (current: string) => string) {
  apply(
    view,
    view.state.changeByRange((range) => {
      const line = view.state.doc.lineAt(range.from);
      const current = line.text.match(family)?.[0] ?? '';
      const insert = next(current);
      const shift = (pos: number) => Math.max(line.from, pos + insert.length - current.length);
      return {
        changes: { from: line.from, to: line.from + current.length, insert },
        range: EditorSelection.range(shift(range.from), shift(range.to)),
      };
    })
  );
}

const togglePrefix =
  (prefix: string, family: RegExp): Command =>
  (view) =>
    changePrefix(view, family, (current) => (current === prefix ? '' : prefix));

/** Inserts `template` as its own block, blank-line separated, and selects `placeholder` within it. */
const insertBlock =
  (template: string, placeholder = ''): Command =>
  (view) => {
    const { doc } = view.state;
    const line = doc.lineAt(view.state.selection.main.head);
    const onEmptyLine = !line.text.trim();
    const afterText = line.number > 1 && doc.line(line.number - 1).text.trim() !== '';
    const lead = onEmptyLine ? (afterText ? '\n' : '') : '\n\n';
    const insert = `${lead}${template}\n`;
    const from = onEmptyLine ? line.from : line.to;
    const anchor = from + (placeholder ? insert.indexOf(placeholder) : insert.length);
    apply(view, {
      changes: { from, to: onEmptyLine ? line.to : from, insert },
      selection: { anchor, head: anchor + placeholder.length },
    });
  };

export const blockTypes = [
  { label: 'Normal text', prefix: '' },
  ...[1, 2, 3, 4, 5, 6].map((level) => ({ label: `Heading ${level}`, prefix: `${'#'.repeat(level)} ` })),
  { label: 'Quote', prefix: '> ' },
];

export function blockTypeOf(lineText: string): string {
  const marker = lineText.match(BLOCK)?.[0] ?? '';
  return blockTypes.find((type) => type.prefix === marker)?.label ?? 'Normal text';
}

export const setBlock =
  (prefix: string): Command =>
  (view) =>
    changePrefix(view, BLOCK, () => prefix);

export const bold = inline('**$**');
export const italic = inline('_$_');
export const underline = inline('<u>$</u>');
export const strikethrough = inline('~~$~~');
export const inlineCode = inline('`$`');
export const image = inline('![$](https://)', 'image description');
export const mention = inline('@[$]', 'Name');
export const emoji = (char: string) => inline(char);
/**
 * A status at the caret, its text selected. With the caret (or selection) in a status already, such as the
 * one just added with its text still selected, the new one goes after it rather than inside it.
 */
export const status =
  (color: string): Command =>
  (view) => {
    const { from, to } = view.state.selection.main;
    const line = view.state.doc.lineAt(from);
    for (const m of line.text.matchAll(/:status\[[^\]]*\]\{\w+\}/g)) {
      const start = line.from + m.index!;
      const end = start + m[0].length;
      if (from < start || to > end) continue;
      const text = end + ` :status[`.length;
      apply(view, { changes: { from: end, insert: ` :status[STATUS]{${color}}` }, selection: EditorSelection.range(text, text + 'STATUS'.length) });
      return;
    }
    inline(`:status[$]{${color}}`, 'STATUS')(view);
  };
/** Colors the selection; text that already has a color (selected inside it, or the whole `:color[…]{…}`) just changes color. */
export const textColor =
  (color: string): Command =>
  (view) =>
    apply(
      view,
      view.state.changeByRange((selected) => {
        const range = wordAround(view, selected);
        const line = view.state.doc.lineAt(range.from);
        for (const m of line.text.matchAll(/:color\[([^\]]*)\]\{(\w+)\}/g)) {
          const start = line.from + m.index!;
          const textFrom = start + ':color['.length;
          const textTo = textFrom + m[1].length;
          const end = start + m[0].length;
          const inside = range.from >= textFrom && range.to <= textTo;
          const whole = range.from === start && range.to === end;
          if (!inside && !whole) continue;
          const nameFrom = textTo + 2;
          return {
            changes: { from: nameFrom, to: nameFrom + m[2].length, insert: color },
            range: EditorSelection.range(textFrom, textTo),
          };
        }
        const text = view.state.sliceDoc(range.from, range.to) || 'text';
        const insert = `:color[${text}]{${color}}`;
        const from = range.from + ':color['.length;
        return { changes: { from: range.from, to: range.to, insert }, range: EditorSelection.range(from, from + text.length) };
      })
    );
export const date: Command = (view) => inline(new Date().toLocaleDateString(undefined, { dateStyle: 'medium' }))(view);

export const bulletList = togglePrefix('- ', LIST);
export const numberedList = togglePrefix('1. ', LIST);
export const taskList = togglePrefix('- [ ] ', LIST);

export const codeBlock = insertBlock('```\ncode\n```', 'code');
export const divider = insertBlock('---');
/** A `rows` × `columns` table whose first row is the header. */
export const table = (rows: number, columns: number): Command => {
  const row = (cell: (c: number) => string) => `| ${Array.from({ length: columns }, (_, c) => cell(c + 1)).join(' | ')} |`;
  const lines = [row((c) => `Header ${c}`), row(() => '---'), ...Array.from({ length: rows - 1 }, () => row(() => '   '))];
  return insertBlock(lines.join('\n'), 'Header 1');
};
/** The opening `:::kind` line of the panel containing `lineNumber`, if any. */
function enclosingPanel(doc: Text, lineNumber: number): Line | null {
  for (let n = lineNumber; n >= 1; n--) {
    const line = doc.line(n);
    // A closing fence above the cursor means it's outside; on the cursor's own line it's this panel's end.
    if (/^:::\s*$/.test(line.text)) {
      if (n < lineNumber) return null;
      continue;
    }
    if (line.text.startsWith(':::')) return PANEL_OPEN.test(line.text) ? line : null;
  }
  return null;
}

/** Switches the enclosing panel to `kind`, or inserts a new panel when the cursor isn't in one. */
export const panel =
  (kind: string): Command =>
  (view) => {
    const { doc, selection } = view.state;
    const opening = enclosingPanel(doc, doc.lineAt(selection.main.head).number);
    if (!opening) return insertBlock(`:::${kind}\nPanel text\n:::`, 'Panel text')(view);
    const current = opening.text.match(PANEL_OPEN)![1];
    apply(view, { changes: { from: opening.from + 3, to: opening.from + 3 + current.length, insert: kind } });
  };
export const expand = insertBlock(':::expand Click to expand\nHidden content\n:::', 'Click to expand');
export const columns = insertBlock(':::columns\nFirst column\n|||\nSecond column\n:::', 'First column');

export const link: Command = (view) => {
  const { from, to } = view.state.selection.main;
  const label = view.state.sliceDoc(from, to) || 'link text';
  const urlStart = from + label.length + 3;
  apply(view, {
    changes: { from, to, insert: `[${label}](https://)` },
    selection: { anchor: urlStart, head: urlStart + 8 },
  });
};

export const undo: Command = (view) => {
  cmUndo(view);
  view.focus();
};

export const redo: Command = (view) => {
  cmRedo(view);
  view.focus();
};
/** Opens the drawing pad. The editor picks this command out and inserts the sketch once it's drawn. */
export const sketch: Command = () => {};
/** Inserts ready-made Markdown (a sketch, converted handwriting) as its own block at the caret. */
export const insertMarkdownBlock = (markdown: string) => insertBlock(markdown);

export const mermaid = insertBlock('```mermaid\ngraph TD\n  A[Start] --> B[End]\n```', 'graph TD');

