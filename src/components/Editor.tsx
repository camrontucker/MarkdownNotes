import { useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { markdown } from '@codemirror/lang-markdown';
import { EditorSelection, Prec, Transaction, type TransactionSpec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { extendedHighlighting } from '../editorHighlighting';
import { listTypeOf, marksInPreview, marksInSource, type Mark } from '../activeMarks';
import { blockTypeOf, bold, italic, type Command } from '../markdownCommands';
import * as md from '../markdownCommands';
import { parseSketch, serializeSketch, trimSketch, type Sketch } from '../sketch';
import { SketchPad } from './SketchPad';
import { renderMarkdown } from '../markdownRender';
import { htmlToMarkdown } from '../markdownSerialize';
import { mermaidSource, renderMermaid, type DiagramStyle } from '../mermaidRender';
import { handleEnter } from '../previewKeys';
import { autoFormatOnBackspace, autoFormatOnEnter, autoFormatOnInput } from '../previewAutoFormat';
import { selectInPreview, sourceRangeOf, type SourceRange } from '../previewSelection';
import { useStoredBoolean, useStoredNumber } from '../storage';
import { MOBILE_QUERY, useMediaQuery } from '../useMediaQuery';
import type { Theme } from '../useTheme';
import { CopyButton, type CopyData } from './CopyButton';
import { CopyMenu } from './CopyMenu';
import { htmlToPlainText, textFormats, type CopyFormat } from '../copyFormats';
import { Icon } from './Icon';
import { ResizeHandle } from './ResizeHandle';
import { TableTools } from './TableTools';
import { Toolbar } from './Toolbar';
import { useMobileLock } from '../useMobileLock';
import { useMobilePane } from '../mobilePane';
import { openExternal } from '../native';
import { codeLanguages, highlightCodeBlocks, recolorAtCaret } from '../codeHighlight';

interface EditorProps {
  content: string;
  onChange: (content: string) => void;
  theme: Theme;
  diagramStyle: DiagramStyle;
  settingsButton: React.ReactNode;
  historyButton: React.ReactNode;
  /** Shows the note's kind and changes it. */
  typeButton: React.ReactNode;
  /** Phones: opens the notes list, at the far left of the top bar. */
  menuButton?: React.ReactNode;
  /** The open note; the editor is reused for each note, so per-note state resets when it changes. */
  noteId?: string;
  /** Selects and scrolls to this text (case-insensitive), e.g. a search match. */
  reveal?: { text: string; n: number } | null;
}

const editorTheme = EditorView.theme({
  '&': { height: '100%', fontSize: '15px' },
  '.cm-scroller': { overflow: 'auto', fontFamily: "'SFMono-Regular', Consolas, Menlo, monospace" },
  '.cm-content': { padding: '16px 0' },
  '.cm-gutters': { backgroundColor: 'transparent', border: 'none' },
  '.cm-lineNumbers .cm-gutterElement': {
    color: 'var(--text-muted)',
    fontSize: '12px',
    fontFamily: 'ui-monospace, Consolas, monospace',
  },
});

/** Ctrl/Cmd + key shortcuts, shared by the editor and the preview. */
const SHORTCUTS: Record<string, Command> = { b: bold, i: italic };

/** Preview blocks that get their own copy button. */
const COPYABLE_BLOCKS = 'pre, blockquote, .md-panel, table, .md-expand';

/** What a block's copy button copies: code and diagrams as their source, the rest as text plus formatting. */
function blockCopyData(el: HTMLElement): CopyData {
  if (el.matches('.md-mermaid')) return { text: mermaidSource(el) };
  if (el.matches('pre')) return { text: el.textContent ?? '' };
  if (el.matches('table')) {
    const rows = [...el.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => (c as HTMLElement).innerText.trim()).join('\t'));
    return { text: rows.join('\n'), html: el.outerHTML };
  }
  return { text: el.innerText.trim(), html: el.outerHTML };
}

export function Editor({ content, onChange, theme, diagramStyle, settingsButton, historyButton, typeButton, menuButton, reveal, noteId }: EditorProps) {
  const [showPreview, setShowPreview] = useStoredBoolean('mdnotes.previewVisible', true);
  // The editor stays mounted while hidden: toolbar commands run through its view.
  const [showEditor, setShowEditor] = useStoredBoolean('mdnotes.editorVisible', true);
  // Phones have room for one pane; the view buttons switch between the editor and the preview. The lock
  // makes either one read only, with no tools.
  const mobile = useMediaQuery(MOBILE_QUERY);
  const [mobilePane, setMobilePane] = useMobilePane();
  const editorVisible = mobile ? mobilePane === 'editor' : showEditor;
  const previewVisible = mobile ? mobilePane !== 'editor' : showPreview;
  const [locked, toggleLock] = useMobileLock();
  const toggleEditor = () => (mobile ? setMobilePane('editor') : setShowEditor((v) => !v));
  const togglePreview = () => (mobile ? setMobilePane('preview') : setShowPreview((v) => !v));
  const [previewWidth, setPreviewWidth] = useStoredNumber('mdnotes.previewWidth', 480);
  const [cursor, setCursor] = useState(() => ({ line: 1, column: 1, text: content.split('\n')[0] }));
  const [marks, setMarks] = useState<Set<Mark>>(() => new Set());
  /** The sketch open in the drawing pad: a new one to insert at `at`, or the `index`-th one in the note. */
  const [sketching, setSketching] = useState<{ at?: number; index?: number; initial?: Sketch } | null>(null);
  const [hoveredBlock, setHoveredBlock] = useState<{ el: HTMLElement; top: number; right: number } | null>(null);
  const [hoveredCell, setHoveredCell] = useState<HTMLTableCellElement | null>(null);
  const editorRef = useRef<ReactCodeMirrorRef>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const returnToPreview = useRef(false);
  // Where the caret was in the preview when it last lost focus, as a source range. On a phone, tapping a
  // toolbar button can take the focus away; a command then still applies where the caret was.
  const lastPreviewCaret = useRef<SourceRange | null>(null);
  // The preview's caret as it was when a finger or the mouse last went down outside it (on a toolbar
  // button, a menu item…), before the tap could move it: on phones the selection is put back at the start
  // of the note, so a command would land at the top. Cleared by tapping or typing in the preview.
  const tapCaret = useRef<SourceRange | null>(null);
  useEffect(() => {
    lastPreviewCaret.current = null;
    tapCaret.current = null;
  }, [noteId]);
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (previewRef.current?.contains(e.target as Node)) tapCaret.current = null;
      else tapCaret.current ??= lastPreviewCaret.current;
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, []);
  // Bumped to hand the caret back to the preview even when the rendered HTML hasn't changed.
  const [returnTick, setReturnTick] = useState(0);
  /** The text and selection from before a hovered menu item was previewed. */
  const previewOriginal = useRef<{ doc: string; selection: EditorSelection; fromPreview: boolean } | null>(null);

  const html = useMemo(() => renderMarkdown(content), [content]);

  function syncFromPreview() {
    if (previewRef.current) onChange(htmlToMarkdown(previewRef.current));
  }

  /** Tracks the copyable block under the pointer, positioned in the scrolling preview pane. */
  function trackHoveredBlock(e: React.MouseEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement;
    if (target.closest('.copy-btn')) return;
    const el = target.closest<HTMLElement>('.md-mermaid') ?? target.closest<HTMLElement>(COPYABLE_BLOCKS);
    if (!el || !previewRef.current?.contains(el)) return setHoveredBlock(null);
    if (el === hoveredBlock?.el) return;
    const pane = e.currentTarget;
    const paneRect = pane.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    setHoveredBlock({ el, top: rect.top - paneRect.top + pane.scrollTop + 4, right: paneRect.left + pane.clientWidth - rect.right - pane.scrollLeft + 4 });
  }

  // Keep the current cell while the pointer is in the margin around its table, where the + buttons sit.
  function trackHoveredCell(e: React.MouseEvent) {
    const target = e.target as HTMLElement;
    if (target.closest('.table-tools')) return;
    const cell = target.closest<HTMLTableCellElement>('.markdown-preview td, .markdown-preview th');
    if (cell) return setHoveredCell(cell);
    const rect = hoveredCell?.closest('table')?.getBoundingClientRect();
    const nearTable =
      rect && e.clientX > rect.left - 32 && e.clientX < rect.right + 32 && e.clientY > rect.top - 32 && e.clientY < rect.bottom + 32;
    if (!nearTable) setHoveredCell(null);
  }

  // While the preview has focus it owns its DOM; re-rendering would reset the caret. It re-syncs on blur.
  useEffect(() => {
    const preview = previewRef.current;
    // Re-rendering and handing the caret back keep the preview scrolled where it was.
    const pane = preview?.parentElement;
    const scrollTop = pane?.scrollTop ?? 0;
    if (preview && (document.activeElement !== preview || returnToPreview.current || previewOriginal.current)) {
      preview.innerHTML = html;
      void renderMermaid(preview, theme, diagramStyle);
      void highlightCodeBlocks(preview);
    }
    // After a toolbar command started from the preview, hand the caret back to it.
    const view = editorRef.current?.view;
    if (preview && view && returnToPreview.current) {
      returnToPreview.current = false;
      const { from, to } = view.state.selection.main;
      preview.focus({ preventScroll: true });
      selectInPreview(preview, view.state.doc.toString(), from, to);
    }
    if (pane && pane.scrollTop !== scrollTop) pane.scrollTo({ top: scrollTop });
  }, [html, previewVisible, theme, diagramStyle, returnTick]);

  // Keep the toolbar's text style in step with the caret while editing in the preview.
  useEffect(() => {
    const onSelectionChange = () => {
      const preview = previewRef.current;
      const view = editorRef.current?.view;
      if (!preview || !view || document.activeElement !== preview || previewOriginal.current) return;
      const range = sourceRangeOf(preview, view.state.doc.toString());
      if (!range) return;
      // Remembered for toolbar commands: tapping a button on a phone can clear the selection first.
      lastPreviewCaret.current = range;
      const line = view.state.doc.lineAt(range.to);
      setCursor({ line: line.number, column: range.to - line.from + 1, text: line.text });
      setMarks(marksInPreview(preview));
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, []);

  const latestContent = useRef(content);
  useEffect(() => {
    latestContent.current = content;
  });
  // Jump to a search match: select it in the editor and scroll it into view.
  useEffect(() => {
    if (!reveal) return;
    // When the search opened a different note, wait until the editor has loaded its text.
    let timer: ReturnType<typeof setTimeout>;
    let tries = 0;
    const select = () => {
      const view = editorRef.current?.view;
      if (!view) return;
      const doc = view.state.doc.toString();
      if (doc !== latestContent.current && tries++ < 30) {
        timer = setTimeout(select, 16);
        return;
      }
      const at = doc.toLowerCase().indexOf(reveal.text.toLowerCase());
      if (at < 0) return;
      view.dispatch({ selection: EditorSelection.range(at, at + reveal.text.length), effects: EditorView.scrollIntoView(at, { y: 'center' }) });
      view.focus();
    };
    timer = setTimeout(select, 0);
    return () => clearTimeout(timer);
  }, [reveal]);

  const extensions = useMemo(() => {
    const cursorTracker = EditorView.updateListener.of((update) => {
      if (!update.docChanged && !update.selectionSet) return;
      const pos = update.state.selection.main.head;
      const line = update.state.doc.lineAt(pos);
      setCursor({ line: line.number, column: pos - line.from + 1, text: line.text });
      // A hover preview shouldn't move the toolbar's idea of the current formatting.
      if (!previewOriginal.current) setMarks(marksInSource(update.state));
    });
    const shortcuts = Prec.high(keymap.of(Object.entries(SHORTCUTS).map(([key, run]) => ({ key: `Mod-${key}`, run: (view: EditorView) => (run(view), true) }))));
    return [markdown({ codeLanguages }), editorTheme, EditorView.lineWrapping, extendedHighlighting, cursorTracker, shortcuts];
  }, []);

  /** Puts the text back as it was before a hover preview. */
  function restoreFromPreview(view: EditorView) {
    const original = previewOriginal.current;
    if (!original) return null;
    previewOriginal.current = null;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: original.doc },
      selection: original.selection,
      annotations: Transaction.addToHistory.of(false),
    });
    return original;
  }

  /** Shows a command's effect while its menu item is hovered, kept out of undo history; null reverts it. */
  function previewCommand(command: Command | null, needsSelection = false) {
    const view = editorRef.current?.view;
    if (!view) return;
    // Inline formatting with nothing selected would only show empty markers.
    if (command && needsSelection && !previewOriginal.current) {
      const inPreview = document.activeElement === previewRef.current;
      // A caret inside a word counts: the formatting applies to that word.
      const inWord = (before: string, after: string) => /\w$/.test(before) && /^\w/.test(after);
      let empty: boolean;
      if (inPreview) {
        const sel = window.getSelection();
        const text = sel?.focusNode?.textContent ?? '';
        const at = sel?.focusOffset ?? 0;
        empty = !sel || (sel.isCollapsed && !inWord(text.slice(0, at), text.slice(at)));
      } else {
        const { main } = view.state.selection;
        const line = view.state.doc.lineAt(main.head);
        empty = main.empty && !inWord(line.text.slice(0, main.head - line.from), line.text.slice(main.head - line.from));
      }
      if (empty) return;
    }
    if (!command) {
      if (restoreFromPreview(view)?.fromPreview) {
        returnToPreview.current = true;
        setReturnTick((n) => n + 1);
      }
      return;
    }
    let original = restoreFromPreview(view);
    if (!original) {
      const preview = previewRef.current;
      const fromPreview = !!preview && document.activeElement === preview;
      if (fromPreview) {
        const range = sourceRangeOf(preview, view.state.doc.toString());
        if (range) view.dispatch({ selection: EditorSelection.range(range.from, range.to) });
      }
      original = { doc: view.state.doc.toString(), selection: view.state.selection, fromPreview };
    }
    previewOriginal.current = original;
    const quiet = {
      get state() {
        return view.state;
      },
      dispatch: (spec: TransactionSpec) => view.dispatch({ ...spec, annotations: Transaction.addToHistory.of(false) }),
      focus: () => {},
    } as unknown as EditorView;
    command(quiet);
  }

  /** Opens the drawing pad for a new sketch, to go where the caret is (in the editor or the preview). */
  function startSketch(view: EditorView) {
    const preview = previewRef.current;
    restoreFromPreview(view);
    const tapped = takeTapCaret(view);
    const range =
      preview && document.activeElement === preview
        ? (tapped ?? sourceRangeOf(preview, view.state.doc.toString()) ?? previewCaret(view, true))
        : editorVisible ? null : (tapped ?? previewCaret(view));
    setSketching({ at: range ? range.to : view.state.selection.main.head });
  }

  /** Opens the sketch tapped in the preview. */
  function openSketch(el: HTMLElement) {
    const preview = previewRef.current;
    if (!preview) return;
    const index = [...preview.querySelectorAll('.md-sketch')].indexOf(el);
    setSketching({ index, initial: parseSketch(decodeURIComponent(el.dataset.source ?? '')) });
  }

  /**
   * Puts the finished drawing into the note, followed by any text converted from it, as one undoable
   * change. With neither (all erased), an existing sketch is removed.
   */
  function finishSketch(sketch: Sketch | null, text?: string) {
    const target = sketching;
    setSketching(null);
    const view = editorRef.current?.view;
    if (!view || !target) return;
    // Only the drawing is kept, not the empty page around it.
    const fence = sketch ? `\`\`\`sketch\n${serializeSketch(trimSketch(sketch))}\n\`\`\`` : '';
    const markdown = [fence, text ?? ''].filter(Boolean).join('\n\n');
    if (target.index === undefined) {
      if (!markdown) return;
      const at = Math.min(target.at ?? 0, view.state.doc.length);
      view.dispatch({ selection: EditorSelection.cursor(at) });
      md.insertMarkdownBlock(markdown)(view);
      return;
    }
    const doc = view.state.doc.toString();
    // Sketch blocks in order, including indented ones (in a list item).
    const match = [...doc.matchAll(/^([ \t]*)```sketch[^\S\n]*\n[\s\S]*?^[ \t]*```[^\S\n]*$\n?/gm)][target.index];
    if (!match) return;
    const from = match.index;
    const indent = match[1];
    const insert = markdown ? `${markdown.split('\n').map((line) => (line ? indent + line : line)).join('\n')}\n` : '';
    view.dispatch({ changes: { from, to: from + match[0].length, insert } });
  }

  function run(command: Command) {
    const view = editorRef.current?.view;
    if (!view) return;
    if (command === md.sketch) return startSketch(view);
    const previewed = restoreFromPreview(view);
    if (previewed) {
      command(view);
      if (previewed.fromPreview) {
        returnToPreview.current = true;
        setReturnTick((n) => n + 1);
      }
      return;
    }
    const preview = previewRef.current;
    const tapped = takeTapCaret(view);
    if (preview && document.activeElement === preview) {
      // Carry the preview selection over to the source so the command applies to it: as it was before the
      // tap that ran the command, which on phones can move it (see tapCaret).
      const range = tapped ?? sourceRangeOf(preview, view.state.doc.toString()) ?? previewCaret(view, true);
      view.focus();
      if (range) placeCaret(view, range);
      command(view);
      returnToPreview.current = true;
      return;
    }
    // The preview lost the focus to the toolbar button (phones): apply where its caret was.
    const caret = editorVisible ? null : (tapped ?? previewCaret(view));
    if (caret) {
      placeCaret(view, caret);
      command(view);
      returnToPreview.current = true;
      setReturnTick((n) => n + 1);
      return;
    }
    command(view);
  }

  /**
   * Where the preview's caret last was (clamped to the note), if known: only with the preview the one pane
   * showing, unless `focused` (the preview has the focus, so the caret can only have been there).
   */
  function previewCaret(view: EditorView, focused = false) {
    if (editorVisible && !focused) return null;
    return clamp(view, lastPreviewCaret.current);
  }

  /** The caret from before the tap that started this command (see tapCaret), once; it's used up. */
  function takeTapCaret(view: EditorView) {
    const caret = tapCaret.current;
    tapCaret.current = null;
    return clamp(view, caret);
  }

  function clamp(view: EditorView, caret: SourceRange | null): SourceRange | null {
    if (!caret) return null;
    const length = view.state.doc.length;
    return { ...caret, from: Math.min(caret.from, length), to: Math.min(caret.to, length) };
  }

  /** Puts the editor's caret where the preview's was, starting the new paragraph it was on if need be. */
  function placeCaret(view: EditorView, range: SourceRange) {
    if (range.blankLine) view.dispatch({ changes: { from: range.from, to: range.to }, selection: EditorSelection.cursor(range.from) });
    else if (range.newParagraph) view.dispatch({ changes: { from: range.from, insert: '\n\n' }, selection: EditorSelection.cursor(range.from + 2) });
    else view.dispatch({ selection: EditorSelection.range(range.from, range.to) });
  }

  const markdownText = () => editorRef.current?.view?.state.doc.toString() ?? content;
  /** "Copy as …" for a Markdown note: the preview (with its diagrams drawn) when it's showing, else freshly rendered. */
  function markdownFormats(): CopyFormat[] {
    const rendered = previewRef.current?.innerHTML ?? renderMarkdown(markdownText());
    return [
      {
        label: 'Copy as formatted text',
        title: 'Headings, bold, lists and tables kept, for Word, Outlook, Google Docs or Teams',
        copy: () => ({ text: htmlToPlainText(rendered), html: rendered }),
      },
      { label: 'Copy as plain text', title: 'The words only, with the Markdown marks (#, **, -) taken out', copy: () => ({ text: htmlToPlainText(rendered) }) },
      { label: 'Copy as HTML', title: 'The HTML source, for a web page or an email template', copy: () => ({ text: renderMarkdown(markdownText()) }) },
      ...textFormats(markdownText(), 'markdown'),
    ];
  }

  return (
    <div className="editor-area">
      <Toolbar
        mobile={mobile}
        menuButton={menuButton}
        locked={locked}
        onLock={toggleLock}
        noteButtons={
          <>
            <CopyMenu title="Copy markdown" data={() => ({ text: markdownText() })} formats={markdownFormats} />
            {typeButton}
            {historyButton}
          </>
        }
        blockLabel={blockTypeOf(cursor.text)}
        activeMarks={marks}
        listType={listTypeOf(cursor.text)}
        onRun={run}
        onPreview={previewCommand}
      >
        {/* At least one pane stays visible: the button for the only visible pane is disabled. */}
        <button
          className={`tool-btn ${editorVisible ? 'open' : ''}`}
          title={mobile ? 'Markdown editor' : editorVisible ? 'Hide markdown editor' : 'Show markdown editor'}
          disabled={!mobile && editorVisible && !previewVisible}
          onClick={toggleEditor}
        >
          <Icon name="edit" />
        </button>
        <button
          className={`tool-btn ${previewVisible ? 'open' : ''}`}
          title={mobile ? 'Preview' : previewVisible ? 'Hide preview' : 'Show preview'}
          disabled={!mobile && previewVisible && !editorVisible}
          onClick={togglePreview}
        >
          <Icon name="eye" />
        </button>
        {/* Phones have settings in the side rail. */}
        {!mobile && settingsButton}
      </Toolbar>
      <div className="editor-panes">
        <div className="editor-pane" hidden={!editorVisible}>
          <CopyButton className="pane-copy" title="Copy markdown" data={() => ({ text: editorRef.current?.view?.state.doc.toString() ?? content })} />
          <div className="editor-scroll">
            <CodeMirror
              ref={editorRef}
              value={content}
              height="100%"
              theme={theme}
              extensions={extensions}
              onChange={onChange}
              readOnly={locked}
              editable={!locked}
              basicSetup={{ lineNumbers: true, foldGutter: false }}
            />
          </div>
          <div className="editor-status-bar">
            Ln {cursor.line}, Col {cursor.column}
          </div>
        </div>
        {previewVisible && (
          <>
            {editorVisible && (
              <ResizeHandle width={previewWidth} min={240}
                max={() => (previewRef.current?.closest('.editor-panes')?.clientWidth ?? 1200) - 200}
                direction={-1} onResize={setPreviewWidth} />
            )}
            <div
              className="preview-pane"
              style={editorVisible ? { width: previewWidth } : { flex: 1, maxWidth: 'none' }}
              onMouseMove={(e) => {
                trackHoveredCell(e);
                trackHoveredBlock(e);
              }}
              onMouseLeave={() => {
                setHoveredCell(null);
                setHoveredBlock(null);
              }}
            >
              <div className="pane-copy-anchor">
                <CopyButton
                  className="pane-copy"
                  title="Copy preview"
                  data={() => ({ text: previewRef.current?.innerText ?? '', html: previewRef.current?.innerHTML })}
                />
              </div>
              <div
                ref={previewRef}
                className={`markdown-preview ${locked ? 'locked' : ''}`}
                contentEditable={!locked}
                suppressContentEditableWarning
                onFocus={() => document.execCommand('defaultParagraphSeparator', false, 'p')}
                onBlur={() => {
                  if (!previewRef.current) return;
                  const view = editorRef.current?.view;
                  // Keep the last known caret if the selection is already gone.
                  const range = view && sourceRangeOf(previewRef.current, view.state.doc.toString());
                  if (range) lastPreviewCaret.current = range;
                  previewRef.current.innerHTML = html;
                  void renderMermaid(previewRef.current, theme, diagramStyle);
                  void highlightCodeBlocks(previewRef.current);
                }}
                onClick={(e) => {
                  const target = e.target as HTMLElement;
                  // Read only: tasks don't tick and sketches don't open for drawing.
                  if (locked && target.matches('input')) return e.preventDefault();
                  const sketch = target.closest<HTMLElement>('.md-sketch');
                  if (sketch) return locked ? undefined : openSketch(sketch);
                  // A link opens, as on any page, rather than putting the caret in it; selecting part of a
                  // link's text (dragging) still edits it, as do the arrow keys.
                  const link = target.closest<HTMLAnchorElement>('a[href]');
                  if (!link || !window.getSelection()?.isCollapsed) return;
                  e.preventDefault();
                  const href = link.getAttribute('href') ?? '';
                  if (href.startsWith('#')) {
                    // A link within the note: to an id, or to a heading by its text, as GitHub writes them (#my-heading).
                    const id = decodeURIComponent(href.slice(1));
                    const slug = (text: string) => text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
                    const to =
                      e.currentTarget.querySelector(`[id="${CSS.escape(id)}"]`) ??
                      [...e.currentTarget.querySelectorAll('h1, h2, h3, h4, h5, h6')].find((h) => slug(h.textContent ?? '') === slug(id));
                    to?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    link.blur();
                  } else void openExternal(link.href);
                }}
                onInput={(e) => {
                  if (locked) return;
                  autoFormatOnInput(e.currentTarget, e.nativeEvent as InputEvent);
                  syncFromPreview();
                  // Color code as it's typed (not mid-way through an accented or IME character).
                  if (!(e.nativeEvent as InputEvent).isComposing) recolorAtCaret(e.currentTarget);
                }}
                onKeyDown={(e) => {
                  // The keys move the caret: the one from before the last tap elsewhere is out of date.
                  tapCaret.current = null;
                  if (locked) return;
                  if (e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey && autoFormatOnBackspace()) {
                    e.preventDefault();
                    syncFromPreview();
                    recolorAtCaret(e.currentTarget);
                    return;
                  }
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    if (autoFormatOnEnter(e.currentTarget) || handleEnter(e.currentTarget)) {
                      e.preventDefault();
                      syncFromPreview();
                      recolorAtCaret(e.currentTarget);
                    }
                    return;
                  }
                  const command = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && SHORTCUTS[e.key.toLowerCase()];
                  if (!command) return;
                  e.preventDefault();
                  run(command);
                }}
              />
              <CopyButton
                className="block-copy"
                title="Copy block"
                style={hoveredBlock ? { top: hoveredBlock.top, right: hoveredBlock.right } : { display: 'none' }}
                data={() => (hoveredBlock ? blockCopyData(hoveredBlock.el) : { text: '' })}
              />
              {hoveredCell && !locked && <TableTools cell={hoveredCell} onEdit={syncFromPreview} />}
            </div>
          </>
        )}
      </div>
      {sketching && <SketchPad initial={sketching.initial} onDone={finishSketch} onCancel={() => setSketching(null)} />}
    </div>
  );
}
