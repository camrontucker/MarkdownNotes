import { RangeSetBuilder, StateField, type Text } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { BLOCK_KINDS, PANEL_KINDS, safeColor } from './markdownRender';

const DIRECTIVE_OPEN = /^:::(\w+)/;
const DIRECTIVE_CLOSE = /^:::\s*$/;
const COLUMN_BREAK = /^\|\|\|\s*$/;
const CODE_FENCE = /^(`{3,}|~{3,})/;
const INLINE = /:(status|color)\[[^\]\n]+\](?:\{(\w+)\})?|@\[[^\]\n]+\]/g;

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

/** Status badges, colored text, and mentions within one line of text. */
function inlineMarks(text: string): { from: number; to: number; className: string }[] {
  return [...text.matchAll(INLINE)].map((match) => ({
    from: match.index,
    to: match.index + match[0].length,
    className: match[1] ? `cm-inline-${match[1]} tone-${safeColor(match[2])}` : 'cm-inline-mention',
  }));
}

function highlightDecorations(doc: Text): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const lineClasses = blockLineClasses(doc);
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    const classes = lineClasses.get(n);
    if (classes) builder.add(line.from, line.from, Decoration.line({ class: [...new Set(classes)].join(' ') }));
    if (classes?.includes('cm-code')) continue;
    for (const mark of inlineMarks(line.text)) {
      builder.add(line.from + mark.from, line.from + mark.to, Decoration.mark({ class: mark.className }));
    }
  }
  return builder.finish();
}

/** Editor highlighting for the extended syntax: `:::` blocks, fenced code, and inline status/color/mention. */
export const extendedHighlighting = StateField.define<DecorationSet>({
  create: (state) => highlightDecorations(state.doc),
  update: (decorations, tr) => (tr.docChanged ? highlightDecorations(tr.state.doc) : decorations),
  provide: (field) => EditorView.decorations.from(field),
});
