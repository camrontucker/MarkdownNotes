import { useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { json, jsonParseLinter } from '@codemirror/lang-json';
import { yaml as yamlLanguage } from '@codemirror/lang-yaml';
import { forEachDiagnostic, linter, type Diagnostic } from '@codemirror/lint';
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { useStoredBoolean, useStoredNumber } from '../storage';
import { loadYaml, parseJson, parseYaml, type Json, type Parsed, type YamlModule } from '../structuredData';
import type { NoteType } from '../types';
import { MOBILE_QUERY, useMediaQuery } from '../useMediaQuery';
import type { Theme } from '../useTheme';
import { CopyButton } from './CopyButton';
import { CopyMenu } from './CopyMenu';
import { tableFormats, tableRows, textFormats, valueFormats, type CopyFormat } from '../copyFormats';
import { Icon, type IconName } from './Icon';
import { JsonTree } from './JsonTree';
import { CsvTable } from './CsvTable';
import { XmlTree } from './XmlTree';
import { xml as xmlLanguage } from '@codemirror/lang-xml';
import { applyXmlOp, formatXml, parseXml, xmlToJson } from '../xml';
import { applyJsonOp, applyYamlOp, writeJsonLike, type TreeOp } from '../treeEdit';
import { parseCsv, rowsToCsv, rowsToObjects, type CsvData } from '../csv';
import { redo, undo } from '@codemirror/commands';
import { ResizeHandle } from './ResizeHandle';
import { MobileToolbar } from './MobileToolbar';
import { useMobileLock } from '../useMobileLock';
import { useMobilePane } from '../mobilePane';

interface CodeNoteEditorProps {
  type: NoteType;
  content: string;
  onChange: (content: string) => void;
  theme: Theme;
  typeButton: React.ReactNode;
  settingsButton: React.ReactNode;
  historyButton: React.ReactNode;
  /** Phones: opens the notes list, at the far left of the top bar. */
  menuButton?: React.ReactNode;
  reveal?: { text: string; n: number } | null;
}

const editorTheme = EditorView.theme({
  '&': { height: '100%', fontSize: '15px' },
  '.cm-scroller': { overflow: 'auto', fontFamily: "'SFMono-Regular', Consolas, Menlo, monospace" },
  '.cm-content': { padding: '16px 0' },
  '.cm-gutters': { backgroundColor: 'transparent', border: 'none' },
  '.cm-lineNumbers .cm-gutterElement': { color: 'var(--text-muted)', fontSize: '12px' },
});

function sortKeys(value: Json): Json {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort((a, b) => a.localeCompare(b)).map((k) => [k, sortKeys(value[k])]));
  }
  return value;
}

/** Sorts every map's keys A–Z in place; each key's comments travel with it. */
function sortYaml(yaml: YamlModule, text: string) {
  const doc = yaml.parseDocument(text);
  const keyText = (key: unknown) => String(yaml.isScalar(key) ? key.value : key);
  // A comment at the very top describes the file, not the first key: keep it at the top.
  const first = yaml.isMap(doc.contents) ? doc.contents.items[0] : undefined;
  if (first && yaml.isNode(first.key) && first.key.commentBefore) {
    doc.commentBefore = [doc.commentBefore, first.key.commentBefore].filter(Boolean).join('\n');
    first.key.commentBefore = undefined;
  }
  yaml.visit(doc, {
    Map(_, map) {
      map.items.sort((a, b) => keyText(a.key).localeCompare(keyText(b.key)));
    },
  });
  return doc.toString();
}

/** What a tool gets: the note's text, its parsed value, CSV rows (CSV notes), and the YAML library once loaded. */
interface ToolInput {
  text: string;
  value: Json;
  rows: string[][];
  /** The parsed document, for XML notes. */
  doc: Document | null;
  yaml: YamlModule | null;
}

/**
 * A toolbar action that needs valid content: `rewrite` replaces the note (undoably). `needsYaml` tools
 * wait for the YAML library. (Copying, and "Copy as …", is the copy button's menu: see copyFormatsFor.)
 */
interface Tool {
  label: string;
  title: string;
  icon: IconName;
  needsYaml?: boolean;
  rewrite: (input: ToolInput) => string;
}

const JSON_TOOLS: Tool[] = [
  { label: 'Format', icon: 'indent', title: 'Format with 2-space indents', rewrite: ({ value }) => JSON.stringify(value, null, 2) + '\n' },
  { label: 'Compact', icon: 'fold-line', title: 'Put it all on one line', rewrite: ({ value }) => JSON.stringify(value) },
  { label: 'Sort keys', icon: 'sort-az', title: 'Sort object keys A–Z, at every level', rewrite: ({ value }) => JSON.stringify(sortKeys(value), null, 2) + '\n' },
];

// YAML rewrites go through the parsed document, so comments are kept.
const YAML_TOOLS: Tool[] = [
  { label: 'Format', icon: 'indent', title: 'Tidy indents and spacing (comments are kept)', needsYaml: true, rewrite: ({ text, yaml }) => yaml!.parseDocument(text).toString() },
  { label: 'Sort keys', icon: 'sort-az', title: 'Sort keys A–Z, at every level (comments are kept)', needsYaml: true, rewrite: ({ text, yaml }) => sortYaml(yaml!, text) },
];

// XML rewrites keep comments, CDATA and the <?xml?> line.
const XML_TOOLS: Tool[] = [
  { label: 'Format', icon: 'indent', title: 'Indent each element on its own line', rewrite: ({ doc, text }) => formatXml(doc!, text) },
  { label: 'Compact', icon: 'fold-line', title: 'Remove the indents and line breaks between elements', rewrite: ({ doc, text }) => formatXml(doc!, text, '') },
];

const TOOLS: Partial<Record<NoteType, Tool[]>> = { json: JSON_TOOLS, yaml: YAML_TOOLS, xml: XML_TOOLS };

/** The "Copy as …" menu for a note: conversions of its parsed value (when it's valid), then of its text. */
function copyFormatsFor(type: NoteType, text: string, parsed: Parsed | undefined, rows: string[][]): CopyFormat[] {
  const value = parsed && 'value' in parsed ? parsed.value : undefined;
  const formats: CopyFormat[] = [];
  if (value !== undefined) {
    if (type === 'csv') {
      formats.push(...valueFormats(value, null), ...tableFormats(rows, { csv: false }).map((f, i) => ({ ...f, divider: i === 0 })));
    } else {
      formats.push(...valueFormats(value, type === 'json' ? 'json' : type === 'yaml' ? 'yaml' : null));
      // A list of objects is a table too.
      const table = tableRows(value);
      if (table) formats.push(...tableFormats(table).map((f, i) => ({ ...f, divider: i === 0 })));
    }
  }
  return [...formats, ...textFormats(text, type === 'text' ? '' : type)];
}
const FORMAT_NAME: Partial<Record<NoteType, string>> = { json: 'JSON', yaml: 'YAML', csv: 'CSV', xml: 'XML' };

/** Marks where the browser's XML reader stopped (it reports a line, not an exact spot). */
const xmlLinter = linter(
  (view): Diagnostic[] => {
    const result = parseXml(view.state.doc.toString());
    if (!result || !('error' in result)) return [];
    const line = view.state.doc.line(Math.min(Math.max(result.line ?? 1, 1), view.state.doc.lines));
    return [{ from: line.from, to: line.to, severity: 'error', message: result.error }];
  },
  { delay: 300 }
);

/** The YAML library once loaded (null until then); YAML notes and "Copy as YAML" need it. */
function useYaml(needed: boolean) {
  const [mod, setMod] = useState<YamlModule | null>(null);
  useEffect(() => {
    if (!needed) return;
    let live = true;
    void loadYaml().then((m) => live && setMod(m));
    return () => {
      live = false;
    };
  }, [needed]);
  return mod;
}

/** Marks YAML errors in the editor, like the JSON checker does. */
const yamlLinter = (getYaml: () => YamlModule | null) =>
  linter(
    (view): Diagnostic[] => {
      const yaml = getYaml();
      if (!yaml) return [];
      const length = view.state.doc.length;
      return yaml.parseDocument(view.state.doc.toString()).errors.map((e) => {
        const from = Math.min(e.pos[0], length);
        return { from, to: Math.min(Math.max(e.pos[1], from + 1), length), severity: 'error', message: e.message };
      });
    },
    { delay: 300 }
  );

/**
 * Editor for non-Markdown notes. JSON and YAML get syntax checking, tools and a tree view;
 * plain text is just the editor. Loaded on first use, so Markdown-only use never downloads it.
 */
export default function CodeNoteEditor({ type, content, onChange, theme, typeButton, settingsButton, historyButton, menuButton, reveal }: CodeNoteEditorProps) {
  const format = FORMAT_NAME[type];
  const structured = !!format;
  const [showPreview, setShowPreview] = useStoredBoolean('mdnotes.previewVisible', true);
  const [showEditor, setShowEditor] = useStoredBoolean('mdnotes.editorVisible', true);
  const mobile = useMediaQuery(MOBILE_QUERY);
  const [mobilePane, setMobilePane] = useMobilePane();
  const [previewWidth, setPreviewWidth] = useStoredNumber('mdnotes.previewWidth', 480);
  // Plain text has no tree view: the editor is the whole note.
  const editorVisible = !structured || (mobile ? mobilePane === 'editor' : showEditor);
  const previewVisible = structured && (mobile ? mobilePane !== 'editor' : showPreview);
  // Phones: the lock makes the editor and the tree / table view read only, with no tools.
  const [locked, toggleLock] = useMobileLock();
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const editorRef = useRef<ReactCodeMirrorRef>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const yaml = useYaml(type === 'json' || type === 'yaml');
  const yamlRef = useRef(yaml);
  useEffect(() => {
    yamlRef.current = yaml;
    // Re-run the checker once the YAML library has arrived.
    const view = editorRef.current?.view;
    if (yaml && view && type === 'yaml') view.dispatch({});
  }, [yaml, type]);

  const csv = useMemo((): CsvData | { error: string } | null => {
    if (type !== 'csv' || !content.trim()) return null;
    try {
      return parseCsv(content);
    } catch (err) {
      return { error: (err as Error).message };
    }
  }, [type, content]);

  const xml = useMemo(() => (type === 'xml' ? parseXml(content) : null), [type, content]);

  const parsed: Parsed | undefined = useMemo(() => {
    if (type === 'xml') {
      if (!xml || 'error' in xml) return xml && { error: xml.error };
      const root = xml.doc.documentElement;
      return { value: { [root.tagName]: xmlToJson(root) } };
    }
    if (type === 'json') return parseJson(content);
    if (type === 'yaml') return yaml ? parseYaml(yaml, content) : undefined; // undefined: still loading
    if (type === 'csv') return !csv ? null : 'error' in csv ? csv : { value: rowsToObjects(csv.rows) };
    return null;
  }, [type, content, yaml, csv, xml]);

  const extensions = useMemo(() => {
    const cursorTracker = EditorView.updateListener.of((update) => {
      if (!update.docChanged && !update.selectionSet) return;
      const pos = update.state.selection.main.head;
      const line = update.state.doc.lineAt(pos);
      setCursor({ line: line.number, column: pos - line.from + 1 });
    });
    const base = [editorTheme, cursorTracker];
    if (type === 'json') return [...base, json(), linter(jsonParseLinter(), { delay: 300 })];
    if (type === 'yaml') return [...base, yamlLanguage(), yamlLinter(() => yamlRef.current)];
    if (type === 'xml') return [...base, xmlLanguage(), xmlLinter];
    // CSV lines stay unwrapped, so each line is one row.
    if (type === 'csv') return base;
    return [...base, EditorView.lineWrapping];
  }, [type]);

  // Jump to a search match.
  useEffect(() => {
    if (!reveal) return;
    const timer = setTimeout(() => {
      const view = editorRef.current?.view;
      if (!view) return;
      const at = view.state.doc.toString().toLowerCase().indexOf(reveal.text.toLowerCase());
      if (at < 0) return;
      if (mobile) setMobilePane('editor');
      view.dispatch({ selection: EditorSelection.range(at, at + reveal.text.length), effects: EditorView.scrollIntoView(at, { y: 'center' }) });
      view.focus();
    }, 0);
    return () => clearTimeout(timer);
  }, [reveal, mobile, setMobilePane]);

  /** Replaces the whole note through the editor, so the change can be undone. */
  function rewrite(next: string) {
    const view = editorRef.current?.view;
    if (!view) return onChange(next);
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } });
  }

  /** An edit made in the JSON / YAML tree view. */
  function editTree(op: TreeOp) {
    if (type === 'json') {
      // An empty note can only be started; otherwise edit the parsed value.
      const value = parsed && 'value' in parsed ? parsed.value : null;
      if (value === null && !(op.op === 'set' && op.path.length === 0)) return;
      rewrite(writeJsonLike(content, applyJsonOp(value, op)));
    } else if (type === 'yaml' && yaml) {
      rewrite(applyYamlOp(yaml, content, op));
    }
  }

  /** Shows the hidden editor with the cursor on the first error it marks, so it can be fixed. */
  function editText() {
    if (mobile) setMobilePane('editor');
    else setShowEditor(true);
    // Once the pane is showing.
    setTimeout(() => {
      const view = editorRef.current?.view;
      if (!view) return;
      let at: number | null = null;
      forEachDiagnostic(view.state, (d, from) => {
        if (at === null && d.severity === 'error') at = from;
      });
      if (at !== null) view.dispatch({ selection: EditorSelection.cursor(at), effects: EditorView.scrollIntoView(at, { y: 'center' }) });
      view.focus();
    }, 0);
  }
  /** Offered in the view's error message while the editor is hidden. */
  const onEditText = editorVisible || locked ? undefined : editText;

  /** Ctrl+Z / Ctrl+Y in the tree view undo and redo through the editor. */
  function previewKeys(e: React.KeyboardEvent) {
    const view = editorRef.current?.view;
    if (type === 'csv' || !view || !(e.ctrlKey || e.metaKey) || (e.target as HTMLElement).closest('input, textarea')) return;
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) undo(view);
    else if (key === 'y' || (key === 'z' && e.shiftKey)) redo(view);
    else return;
    e.preventDefault();
  }

  const valid = !!parsed && 'value' in parsed;
  const tools = TOOLS[type] ?? [];
  function runTool(tool: Tool) {
    if (!parsed || !('value' in parsed) || (tool.needsYaml && !yaml)) return;
    const input = { text: content, value: parsed.value, rows: csv && 'rows' in csv ? csv.rows : [], doc: xml && 'doc' in xml ? xml.doc : null, yaml };
    rewrite(tool.rewrite(input));
  }

  const viewName = type === 'csv' ? 'Table view' : 'Tree view';
  const status = parsed === undefined ? '' : parsed === null ? 'Empty' : valid ? `Valid ${format}` : `Invalid ${format}`;

  const toolButton = (tool: Tool) => (
    <button
      key={tool.label}
      className="tool-btn"
      title={`${tool.label}: ${tool.title}`}
      aria-label={tool.label}
      disabled={!valid || (tool.needsYaml && !yaml)}
      onClick={() => runTool(tool)}
    >
      <Icon name={tool.icon} />
    </button>
  );
  const rewriteTools = tools;
  const view = () => editorRef.current?.view;
  const editorText = () => view()?.state.doc.toString() ?? content;
  const copyMenu = (
    <CopyMenu
      title={`Copy ${format ?? 'text'}`}
      data={() => ({ text: editorText() })}
      formats={() => copyFormatsFor(type, editorText(), parsed, csv && 'rows' in csv ? csv.rows : [])}
    />
  );
  const historyTools = (
    <div className="format-group">
      <button className="tool-btn" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={locked} onClick={() => view() && undo(view()!)}>
        <Icon name="undo" />
      </button>
      <button className="tool-btn" title="Redo (Ctrl+Y)" aria-label="Redo" disabled={locked} onClick={() => view() && redo(view()!)}>
        <Icon name="redo" />
      </button>
    </div>
  );
  const statusBadge = structured && (
    <span className={`json-status ${!parsed ? '' : valid ? 'ok' : 'bad'}`} title={parsed && 'error' in parsed ? parsed.error : undefined}>
      {status}
    </span>
  );
  const viewButtons = structured && (
    <>
      <button
        className={`tool-btn ${editorVisible ? 'open' : ''}`}
        title={mobile ? `${format} editor` : editorVisible ? `Hide ${format} editor` : `Show ${format} editor`}
        disabled={!mobile && editorVisible && !previewVisible}
        onClick={() => (mobile ? setMobilePane('editor') : setShowEditor((v) => !v))}
      >
        <Icon name="edit" />
      </button>
      <button
        className={`tool-btn ${previewVisible ? 'open' : ''}`}
        title={mobile ? viewName : previewVisible ? `Hide ${viewName.toLowerCase()}` : `Show ${viewName.toLowerCase()}`}
        disabled={!mobile && previewVisible && !editorVisible}
        onClick={() => (mobile ? setMobilePane('preview') : setShowPreview((v) => !v))}
      >
        <Icon name="eye" />
      </button>
    </>
  );
  // Phones: the first two tools and the status in the tools row; the other tools and the note's own
  // buttons (type, history) in the expanded panel. Plain text has only the note's buttons, in the row.
  const mobileToolbar = structured ? (
    <MobileToolbar
      menu={menuButton}
      views={viewButtons}
      locked={locked}
      onLock={toggleLock}
      common={
        <>
          {historyTools}
          {rewriteTools.map(toolButton)}
          {statusBadge}
        </>
      }
      more={
        <>
          <div className="format-group">{copyMenu}</div>
          <div className="format-group">
            {typeButton}
            {historyButton}
          </div>
        </>
      }
    />
  ) : (
    <MobileToolbar
      menu={menuButton}
      locked={locked}
      onLock={toggleLock}
      common={
        <div className="format-group">
          {copyMenu}
          {typeButton}
          {historyButton}
        </div>
      }
    />
  );

  return (
    <div className="editor-area">
      {mobile ? (
        <div className="editor-toolbar mobile">{mobileToolbar}</div>
      ) : (
      <div className="editor-toolbar">
        <div className="format-toolbar">
          {structured && (
            <>
              {historyTools}
              {rewriteTools.length > 0 && <div className="format-group">{rewriteTools.map(toolButton)}</div>}
              <div className="format-group">{copyMenu}</div>
              <div className="format-group">{statusBadge}</div>
            </>
          )}
          {!structured && <div className="format-group">{copyMenu}</div>}
        </div>
        <div className="toolbar-right">
          {typeButton}
          {historyButton}
          {viewButtons}
          {settingsButton}
        </div>
      </div>
      )}
      <div className="editor-panes">
        <div className="editor-pane" hidden={!editorVisible}>
          <CopyButton className="pane-copy" title={`Copy ${format ?? 'text'}`} data={() => ({ text: editorRef.current?.view?.state.doc.toString() ?? content })} />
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
              basicSetup={{ lineNumbers: true, foldGutter: structured }}
              placeholder={structured ? undefined : 'Start typing…'}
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
            <div ref={previewRef} className="preview-pane json-pane" tabIndex={-1} onKeyDown={previewKeys} style={editorVisible ? { width: previewWidth } : { flex: 1, maxWidth: 'none' }}>
              {type === 'csv' ? (
                <CsvTable
                  data={csv}
                  onEdit={locked ? undefined : (rows) => rewrite(rowsToCsv(rows, csv && 'delimiter' in csv ? csv.delimiter : ','))}
                  onUndo={() => editorRef.current?.view && undo(editorRef.current.view)}
                  onRedo={() => editorRef.current?.view && redo(editorRef.current.view)}
                  onEditText={onEditText}
                />
              ) : type === 'xml' ? (
                <XmlTree
                  parsed={xml}
                  onEdit={locked ? undefined : (op) => {
                    const result = applyXmlOp(content, op);
                    if (result) rewrite(result.text);
                    return result;
                  }}
                  onStart={locked ? undefined : () => rewrite('<?xml version="1.0" encoding="UTF-8"?>\n<root>\n</root>\n')}
                  onEditText={onEditText}
                />
              ) : (
                parsed !== undefined && <JsonTree parsed={parsed} format={format!} onEdit={locked ? undefined : editTree} onEditText={onEditText} />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
