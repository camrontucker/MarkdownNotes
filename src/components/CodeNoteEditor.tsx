import { useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { json, jsonParseLinter } from '@codemirror/lang-json';
import { linter } from '@codemirror/lint';
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { useStoredBoolean, useStoredNumber, useStoredString } from '../storage';
import type { NoteType } from '../types';
import { MOBILE_QUERY, useMediaQuery } from '../useMediaQuery';
import type { Theme } from '../useTheme';
import { CopyButton } from './CopyButton';
import { Icon } from './Icon';
import { JsonTree, parseJson } from './JsonTree';
import { ResizeHandle } from './ResizeHandle';

interface CodeNoteEditorProps {
  type: NoteType;
  content: string;
  onChange: (content: string) => void;
  theme: Theme;
  typeButton: React.ReactNode;
  settingsButton: React.ReactNode;
  historyButton: React.ReactNode;
  reveal?: { text: string; n: number } | null;
}

const editorTheme = EditorView.theme({
  '&': { height: '100%', fontSize: '15px' },
  '.cm-scroller': { overflow: 'auto', fontFamily: "'SFMono-Regular', Consolas, Menlo, monospace" },
  '.cm-content': { padding: '16px 0' },
  '.cm-gutters': { backgroundColor: 'transparent', border: 'none' },
  '.cm-lineNumbers .cm-gutterElement': { color: 'var(--text-muted)', fontSize: '12px' },
});

type Json = ReturnType<typeof JSON.parse>;

function sortKeys(value: Json): Json {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort((a, b) => a.localeCompare(b)).map((k) => [k, sortKeys(value[k])]));
  }
  return value;
}

/** JSON tools: each rewrites the whole note, and does nothing while it isn't valid JSON. */
const JSON_TOOLS = [
  { label: 'Format', title: 'Format with 2-space indents', run: (v: Json) => JSON.stringify(v, null, 2) + '\n' },
  { label: 'Compact', title: 'Put it all on one line', run: (v: Json) => JSON.stringify(v) },
  { label: 'Sort keys', title: 'Sort object keys A–Z, at every level', run: (v: Json) => JSON.stringify(sortKeys(v), null, 2) + '\n' },
];

/**
 * Editor for non-Markdown notes. JSON gets syntax checking, formatting tools and a tree preview;
 * plain text is just the editor. Loaded on first use, so Markdown-only use never downloads it.
 */
export default function CodeNoteEditor({ type, content, onChange, theme, typeButton, settingsButton, historyButton, reveal }: CodeNoteEditorProps) {
  const isJson = type === 'json';
  const [showPreview, setShowPreview] = useStoredBoolean('mdnotes.previewVisible', true);
  const [showEditor, setShowEditor] = useStoredBoolean('mdnotes.editorVisible', true);
  const mobile = useMediaQuery(MOBILE_QUERY);
  const [mobilePane, setMobilePane] = useStoredString('mdnotes.mobilePane', 'preview');
  const [previewWidth, setPreviewWidth] = useStoredNumber('mdnotes.previewWidth', 480);
  // Plain text has no preview: the editor is the whole note.
  const editorVisible = !isJson || (mobile ? mobilePane === 'editor' : showEditor);
  const previewVisible = isJson && (mobile ? mobilePane !== 'editor' : showPreview);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const editorRef = useRef<ReactCodeMirrorRef>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const parsed = useMemo(() => (isJson ? parseJson(content) : null), [isJson, content]);

  const extensions = useMemo(() => {
    const cursorTracker = EditorView.updateListener.of((update) => {
      if (!update.docChanged && !update.selectionSet) return;
      const pos = update.state.selection.main.head;
      const line = update.state.doc.lineAt(pos);
      setCursor({ line: line.number, column: pos - line.from + 1 });
    });
    const base = [editorTheme, cursorTracker];
    return isJson ? [...base, json(), linter(jsonParseLinter(), { delay: 300 })] : [...base, EditorView.lineWrapping];
  }, [isJson]);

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

  const valid = parsed && 'value' in parsed;
  const label = isJson ? 'JSON' : 'text';

  return (
    <div className="editor-area">
      <div className="editor-toolbar">
        <div className="format-toolbar">
          {isJson && (
            <div className="format-group">
              {JSON_TOOLS.map((tool) => (
                <button key={tool.label} className="tool-btn text-tool" title={tool.title} disabled={!valid} onClick={() => valid && rewrite(tool.run(parsed.value))}>
                  {tool.label}
                </button>
              ))}
              <span className={`json-status ${parsed === null ? '' : valid ? 'ok' : 'bad'}`} title={parsed && 'error' in parsed ? parsed.error : undefined}>
                {parsed === null ? 'Empty' : valid ? 'Valid JSON' : 'Invalid JSON'}
              </span>
            </div>
          )}
        </div>
        <div className="toolbar-right">
          {typeButton}
          {historyButton}
          {isJson && (
            <>
              <button
                className={`tool-btn ${editorVisible ? 'open' : ''}`}
                title={mobile ? 'JSON editor' : editorVisible ? 'Hide JSON editor' : 'Show JSON editor'}
                disabled={!mobile && editorVisible && !previewVisible}
                onClick={() => (mobile ? setMobilePane('editor') : setShowEditor((v) => !v))}
              >
                <Icon name="code" />
              </button>
              <button
                className={`tool-btn ${previewVisible ? 'open' : ''}`}
                title={mobile ? 'Tree view' : previewVisible ? 'Hide tree view' : 'Show tree view'}
                disabled={!mobile && previewVisible && !editorVisible}
                onClick={() => (mobile ? setMobilePane('preview') : setShowPreview((v) => !v))}
              >
                <Icon name="eye" />
              </button>
            </>
          )}
          {settingsButton}
        </div>
      </div>
      <div className="editor-panes">
        <div className="editor-pane" hidden={!editorVisible}>
          <CopyButton className="pane-copy" title={`Copy ${label}`} data={() => ({ text: editorRef.current?.view?.state.doc.toString() ?? content })} />
          <div className="editor-scroll">
            <CodeMirror
              ref={editorRef}
              value={content}
              height="100%"
              theme={theme}
              extensions={extensions}
              onChange={onChange}
              basicSetup={{ lineNumbers: true, foldGutter: isJson }}
              placeholder={isJson ? undefined : 'Start typing…'}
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
            <div ref={previewRef} className="preview-pane json-pane" style={editorVisible ? { width: previewWidth } : { flex: 1, maxWidth: 'none' }}>
              <JsonTree text={content} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
