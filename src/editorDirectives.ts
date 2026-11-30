import { RangeSetBuilder, StateField, type Text } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { BLOCK_KINDS, PANEL_KINDS } from './markdownRender';

const OPEN = /^:::(\w+)/;
const CLOSE = /^:::\s*$/;
const COLUMN_BREAK = /^\|\|\|\s*$/;

function lineDecoration(kind: string, isFence: boolean): Decoration {
  const tone = (PANEL_KINDS as readonly string[]).includes(kind) ? kind : 'grey';
  return Decoration.line({ class: `cm-directive tone-${tone}${isFence ? ' cm-directive-fence' : ''}` });
}

/** Tints every line of each closed `:::kind` … `:::` block; the fences (and `|||` column breaks) are emphasized. */
function directiveDecorations(doc: Text): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  let open: { kind: string; line: number } | null = null;

  for (let n = 1; n <= doc.lines; n++) {
    const text = doc.line(n).text;
    if (!open) {
      const kind = text.match(OPEN)?.[1];
      if (kind && BLOCK_KINDS.includes(kind)) open = { kind, line: n };
    } else if (CLOSE.test(text)) {
      for (let i = open.line; i <= n; i++) {
        const line = doc.line(i);
        const isFence = i === open.line || i === n || (open.kind === 'columns' && COLUMN_BREAK.test(line.text));
        builder.add(line.from, line.from, lineDecoration(open.kind, isFence));
      }
      open = null;
    }
  }
  return builder.finish();
}

export const directiveHighlighting = StateField.define<DecorationSet>({
  create: (state) => directiveDecorations(state.doc),
  update: (decorations, tr) => (tr.docChanged ? directiveDecorations(tr.state.doc) : decorations),
  provide: (field) => EditorView.decorations.from(field),
});
