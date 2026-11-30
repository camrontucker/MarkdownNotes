import { useMemo, useRef, useState } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { markdown } from '@codemirror/lang-markdown';
import { EditorView } from '@codemirror/view';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import * as md from '../markdownCommands';
import { useStoredNumber } from '../storage';
import type { Theme } from '../useTheme';
import { ResizeHandle } from './ResizeHandle';
import { ThemeToggle } from './ThemeToggle';

interface EditorProps {
  content: string;
  onChange: (content: string) => void;
  theme: Theme;
  onToggleTheme: () => void;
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

const toolbar: { label: string; title: string; run: md.Command }[][] = [
  [
    { label: 'H1', title: 'Heading 1', run: md.h1 },
    { label: 'H2', title: 'Heading 2', run: md.h2 },
    { label: 'H3', title: 'Heading 3', run: md.h3 },
  ],
  [
    { label: 'B', title: 'Bold', run: md.bold },
    { label: 'I', title: 'Italic', run: md.italic },
    { label: 'S', title: 'Strikethrough', run: md.strikethrough },
  ],
  [
    { label: '•', title: 'Bullet list', run: md.bulletList },
    { label: '1.', title: 'Numbered list', run: md.numberedList },
    { label: '☑', title: 'Task list', run: md.taskList },
  ],
  [
    { label: '❝', title: 'Blockquote', run: md.blockquote },
    { label: '</>', title: 'Inline code', run: md.inlineCode },
    { label: '{ }', title: 'Code block', run: md.codeBlock },
    { label: '🔗', title: 'Link', run: md.link },
    { label: '―', title: 'Horizontal rule', run: md.horizontalRule },
  ],
];

export function Editor({ content, onChange, theme, onToggleTheme }: EditorProps) {
  const [previewVisible, setPreviewVisible] = useState(true);
  const [previewWidth, setPreviewWidth] = useStoredNumber('mdnotes.previewWidth', 480);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const editorRef = useRef<ReactCodeMirrorRef>(null);

  const html = useMemo(() => DOMPurify.sanitize(marked.parse(content, { async: false })), [content]);

  const cursorTracker = useMemo(
    () =>
      EditorView.updateListener.of((update) => {
        if (!update.docChanged && !update.selectionSet) return;
        const pos = update.state.selection.main.head;
        const line = update.state.doc.lineAt(pos);
        setCursor({ line: line.number, column: pos - line.from + 1 });
      }),
    []
  );

  function run(command: md.Command) {
    const view = editorRef.current?.view;
    if (view) command(view);
  }

  return (
    <div className="editor-area">
      <div className="editor-toolbar">
        <div className="format-toolbar">
          {toolbar.map((group, i) => (
            <div className="format-group" key={i}>
              {group.map((btn) => (
                <button
                  key={btn.title}
                  className="format-btn"
                  title={btn.title}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    run(btn.run);
                  }}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className="toolbar-right">
          <button className={`toggle-btn ${previewVisible ? 'active' : ''}`} onClick={() => setPreviewVisible((v) => !v)}>
            {previewVisible ? 'Hide Preview' : 'Show Preview'}
          </button>
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        </div>
      </div>
      <div className="editor-panes">
        <div className="editor-pane">
          <div className="editor-scroll">
            <CodeMirror
              ref={editorRef}
              value={content}
              height="100%"
              theme={theme}
              extensions={[markdown(), editorTheme, cursorTracker]}
              onChange={onChange}
              basicSetup={{ lineNumbers: true, foldGutter: false }}
            />
          </div>
          <div className="editor-status-bar">
            Ln {cursor.line}, Col {cursor.column}
          </div>
        </div>
        {previewVisible && (
          <>
            <ResizeHandle width={previewWidth} min={240} max={1000} direction={-1} onResize={setPreviewWidth} />
            <div className="preview-pane" style={{ width: previewWidth }}>
              <div className="markdown-preview" dangerouslySetInnerHTML={{ __html: html }} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
