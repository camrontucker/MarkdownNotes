import { RangeSetBuilder, StateField, type Text } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { BLOCK_KINDS, PANEL_KINDS } from './markdownRender';

const DIRECTIVE_OPEN = /^:::(\w+)/;
const DIRECTIVE_CLOSE = /^:::\s*$/;
const COLUMN_BREAK = /^\|\|\|\s*$/;
const CODE_FENCE = /^(`{3,}|~{3,})/;

const toneOf = (kind: string) => ((PANEL_KINDS as readonly string[]).includes(kind) ? kind : 'grey');

/** A closing fence repeats the opening character at least as many times, with nothing else on the line. */
function closesCode(text: string, fence: string): boolean {
  const trimmed = text.trim();
  return trimmed.length >= fence.length && trimmed === fence[0].repeat(trimmed.length);
}

/** Line classes for every closed `:::kind` block and fenced code block; a `:::` inside code doesn't count. */
function blockLineClasses(doc: Text): Map<number, string[]> {
  const classes = new Map<number, string[]>();
  const tag = (line: number, ...names: string[]) => classes.set(line, [...(classes.get(line) ?? []), ...names]);
  let directive: { kind: string; line: number } | null = null;
  let code: { fence: string; line: number } | null = null;

  for (let n = 1; n <= doc.lines; n++) {
    const text = doc.line(n).text;
    if (code) {
      if (closesCode(text, code.fence)) {
        for (let i = code.line; i <= n; i++) tag(i, 'cm-block', 'cm-code', ...(i === code.line || i === n ? ['cm-block-fence'] : []));
        code = null;
      }
      continue;
    }
    const fence = CODE_FENCE.exec(text)?.[1];
    if (fence) {
      code = { fence, line: n };
    } else if (!directive) {
      const kind = DIRECTIVE_OPEN.exec(text)?.[1];
      if (kind && BLOCK_KINDS.includes(kind)) directive = { kind, line: n };
    } else if (DIRECTIVE_CLOSE.test(text)) {
      for (let i = directive.line; i <= n; i++) {
        const isFence =
          i === directive.line || i === n || (directive.kind === 'columns' && COLUMN_BREAK.test(doc.line(i).text));
        tag(i, 'cm-block', `tone-${toneOf(directive.kind)}`, ...(isFence ? ['cm-block-fence'] : []));
      }
      directive = null;
    }
  }
  return classes;
}

function blockDecorations(doc: Text): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const classes = blockLineClasses(doc);
  for (const line of [...classes.keys()].sort((a, b) => a - b)) {
    const { from } = doc.line(line);
    builder.add(from, from, Decoration.line({ class: [...new Set(classes.get(line))].join(' ') }));
  }
  return builder.finish();
}

export const blockHighlighting = StateField.define<DecorationSet>({
  create: (state) => blockDecorations(state.doc),
  update: (decorations, tr) => (tr.docChanged ? blockDecorations(tr.state.doc) : decorations),
  provide: (field) => EditorView.decorations.from(field),
});
