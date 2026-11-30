import { useMemo, useRef, useState } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { markdown } from '@codemirror/lang-markdown';
import { EditorView } from '@codemirror/view';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { markdownCommands } from '../markdownCommands';
import type { Theme } from '../useTheme';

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

interface ToolbarButton {
  label: string;
  title: string;
  command: keyof typeof markdownCommands;
}

const toolbarGroups: ToolbarButton[][] = [
  [
    { label: 'H1', title: 'Heading 1', command: 'h1' },
    { label: 'H2', title: 'Heading 2', command: 'h2' },
    { label: 'H3', title: 'Heading 3', command: 'h3' },
  ],
  [
    { label: 'B', title: 'Bold', command: 'bold' },
    { label: 'I', title: 'Italic', command: 'italic' },
    { label: 'S', title: 'Strikethrough', command: 'strikethrough' },
  ],
  [
    { label: '•', title: 'Bullet list', command: 'bulletList' },
    { label: '1.', title: 'Numbered list', command: 'numberedList' },
    { label: '☑', title: 'Task list', command: 'taskList' },
  ],
  [
    { label: '❝', title: 'Blockquote', command: 'blockquote' },
    { label: '</>', title: 'Inline code', command: 'inlineCode' },
    { label: '{ }', title: 'Code block', command: 'codeBlock' },
    { label: '🔗', title: 'Link', command: 'link' },
    { label: '―', title: 'Horizontal rule', command: 'horizontalRule' },
  ],
];

export function Editor({ content, onChange, theme, onToggleTheme }: EditorProps) {
  const [previewVisible, setPreviewVisible] = useState(true);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const editorRef = useRef<ReactCodeMirrorRef>(null);

  const html = useMemo(() => {
    const rawHtml = marked.parse(content, { async: false }) as string;
    return DOMPurify.sanitize(rawHtml);
  }, [content]);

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

  function runCommand(command: keyof typeof markdownCommands) {
    const view = editorRef.current?.view;
    if (!view) return;
    markdownCommands[command](view);
  }

  return (
    <div className="editor-area">
      <div className="editor-toolbar">
        <div className="format-toolbar">
          {toolbarGroups.map((group, i) => (
            <div className="format-group" key={i}>
              {group.map((btn) => (
                <button
                  key={btn.command}
                  className="format-btn"
                  title={btn.title}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    runCommand(btn.command);
                  }}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className="toolbar-right">
          <button
            className={`toggle-btn ${previewVisible ? 'active' : ''}`}
            onClick={() => setPreviewVisible((v) => !v)}
          >
            {previewVisible ? 'Hide Preview' : 'Show Preview'}
          </button>
          <button
            className="theme-toggle-btn"
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={onToggleTheme}
          >
            {theme === 'dark' ? '☀' : '☾'}
          </button>
        </div>
      </div>
      <div className="editor-panes">
        <div className="pane editor-pane">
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
            <span>
              Ln {cursor.line}, Col {cursor.column}
            </span>
          </div>
        </div>
        {previewVisible && (
          <div className="pane preview-pane">
            <div className="markdown-preview" dangerouslySetInnerHTML={{ __html: html }} />
          </div>
        )}
      </div>
    </div>
  );
}
