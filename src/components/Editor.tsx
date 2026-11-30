import { useMemo, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { markdown } from '@codemirror/lang-markdown';
import { EditorView } from '@codemirror/view';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

interface EditorProps {
  content: string;
  onChange: (content: string) => void;
}

const editorTheme = EditorView.theme({
  '&': { height: '100%', fontSize: '15px' },
  '.cm-scroller': { overflow: 'auto', fontFamily: "'SFMono-Regular', Consolas, Menlo, monospace" },
  '.cm-content': { padding: '16px 0' },
});

export function Editor({ content, onChange }: EditorProps) {
  const [previewVisible, setPreviewVisible] = useState(true);

  const html = useMemo(() => {
    const rawHtml = marked.parse(content, { async: false }) as string;
    return DOMPurify.sanitize(rawHtml);
  }, [content]);

  return (
    <div className="editor-area">
      <div className="editor-toolbar">
        <button
          className={`toggle-btn ${previewVisible ? 'active' : ''}`}
          onClick={() => setPreviewVisible((v) => !v)}
        >
          {previewVisible ? 'Hide Preview' : 'Show Preview'}
        </button>
      </div>
      <div className="editor-panes">
        <div className="pane editor-pane">
          <CodeMirror
            value={content}
            height="100%"
            theme="light"
            extensions={[markdown(), editorTheme]}
            onChange={onChange}
            basicSetup={{ lineNumbers: false, foldGutter: false }}
          />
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
