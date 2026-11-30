import { useMemo, useRef, useState } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { markdown } from '@codemirror/lang-markdown';
import { EditorView } from '@codemirror/view';
import { directiveHighlighting } from '../editorDirectives';
import { blockTypeOf, type Command } from '../markdownCommands';
import { renderMarkdown } from '../markdownRender';
import { useStoredNumber } from '../storage';
import type { Theme } from '../useTheme';
import { Icon } from './Icon';
import { ResizeHandle } from './ResizeHandle';
import { ThemeToggle } from './ThemeToggle';
import { Toolbar } from './Toolbar';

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

export function Editor({ content, onChange, theme, onToggleTheme }: EditorProps) {
  const [previewVisible, setPreviewVisible] = useState(true);
  const [previewWidth, setPreviewWidth] = useStoredNumber('mdnotes.previewWidth', 480);
  const [cursor, setCursor] = useState(() => ({ line: 1, column: 1, text: content.split('\n')[0] }));
  const editorRef = useRef<ReactCodeMirrorRef>(null);

  const html = useMemo(() => renderMarkdown(content), [content]);

  const extensions = useMemo(() => {
    const cursorTracker = EditorView.updateListener.of((update) => {
      if (!update.docChanged && !update.selectionSet) return;
      const pos = update.state.selection.main.head;
      const line = update.state.doc.lineAt(pos);
      setCursor({ line: line.number, column: pos - line.from + 1, text: line.text });
    });
    return [markdown(), editorTheme, directiveHighlighting, cursorTracker];
  }, []);

  function run(command: Command) {
    const view = editorRef.current?.view;
    if (view) command(view);
  }

  return (
    <div className="editor-area">
      <Toolbar blockLabel={blockTypeOf(cursor.text)} onRun={run}>
        <button
          className={`tool-btn ${previewVisible ? 'open' : ''}`}
          title={previewVisible ? 'Hide preview' : 'Show preview'}
          onClick={() => setPreviewVisible((v) => !v)}
        >
          <Icon name="eye" />
        </button>
        <ThemeToggle theme={theme} onToggle={onToggleTheme} />
      </Toolbar>
      <div className="editor-panes">
        <div className="editor-pane">
          <div className="editor-scroll">
            <CodeMirror
              ref={editorRef}
              value={content}
              height="100%"
              theme={theme}
              extensions={extensions}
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
