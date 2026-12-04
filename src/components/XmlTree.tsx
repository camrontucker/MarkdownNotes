import { useState } from 'react';
import { pathOf, type XmlParsed } from '../xml';
import { copyToClipboard } from './CopyButton';
import { Icon } from './Icon';

/** Levels open when a note is first shown; deeper ones start folded. */
const OPEN_DEPTH = 3;

/** What an element holds besides blank space: child elements, text, comments. */
function contentOf(el: Element) {
  return [...el.childNodes].filter((c) => !(c.nodeType === Node.TEXT_NODE && !c.textContent?.trim()));
}

/** A collapsible view of an XML note: elements with their attributes and text, and the path of the one clicked. */
export function XmlTree({ parsed }: { parsed: XmlParsed }) {
  const [toggled, setToggled] = useState<Set<string>>(() => new Set());
  const [allOpen, setAllOpen] = useState<boolean | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  if (!parsed) return <p className="json-empty">Empty. Type or paste XML in the editor.</p>;
  if ('error' in parsed) {
    return (
      <div className="json-error">
        <strong>Not valid XML</strong>
        <span>{parsed.error}</span>
      </div>
    );
  }

  const isOpen = (key: string, depth: number) => {
    const base = allOpen ?? depth < OPEN_DEPTH;
    return toggled.has(key) ? !base : base;
  };
  const toggle = (key: string) =>
    setToggled((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  function attributes(el: Element) {
    return [...el.attributes].map((a) => (
      <span key={a.name} className="xml-attr">
        {' '}
        <span className="xml-attr-name">{a.name}</span>=<span className="json-value string">"{a.value}"</span>
      </span>
    ));
  }

  function node(n: Node, key: string, depth: number): React.ReactNode {
    const indent = { paddingLeft: depth * 16 + 4 };
    if (n.nodeType === Node.COMMENT_NODE) {
      return <div key={key} className="json-row xml-comment" style={indent}><span className="json-caret none" />{`<!--${n.textContent}-->`}</div>;
    }
    if (n.nodeType === Node.TEXT_NODE || n.nodeType === Node.CDATA_SECTION_NODE) {
      return <div key={key} className="json-row xml-text" style={indent}><span className="json-caret none" />{n.textContent?.trim()}</div>;
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return null;
    const el = n as Element;
    const path = pathOf(el);
    const kids = contentOf(el);
    const textOnly = kids.length > 0 && kids.every((c) => c.nodeType === Node.TEXT_NODE || c.nodeType === Node.CDATA_SECTION_NODE);
    const container = kids.length > 0 && !textOnly;
    const open = container && isOpen(key, depth);
    const childCount = el.children.length;
    return (
      <div key={key} className="json-node">
        <div
          className={`json-row ${selected === path ? 'selected' : ''}`}
          style={indent}
          title={path}
          onClick={() => {
            setSelected(path);
            if (container) toggle(key);
          }}
        >
          <span className={`json-caret ${container ? '' : 'none'} ${open ? 'open' : ''}`}>{container && <Icon name="chevron-right" />}</span>
          <span className="xml-tag">
            &lt;{el.tagName}
            {attributes(el)}
            {kids.length === 0 ? ' />' : '>'}
          </span>
          {textOnly && <span className="xml-inline-text">{el.textContent?.trim()}</span>}
          {container && !open && <span className="json-summary">{childCount} {childCount === 1 ? 'element' : 'elements'}</span>}
        </div>
        {open && kids.map((c, i) => node(c, `${key}/${i}`, depth + 1))}
      </div>
    );
  }

  const root = parsed.doc.documentElement;
  return (
    <div className="json-tree">
      <div className="json-bar">
        <button onClick={() => (setAllOpen(true), setToggled(new Set()))}>Expand all</button>
        <button onClick={() => (setAllOpen(false), setToggled(new Set()))}>Collapse all</button>
        {selected && (
          <button className="json-path" title="Copy path" onClick={() => void copyToClipboard({ text: selected })}>
            <code>{selected}</code>
            <Icon name="copy" />
          </button>
        )}
      </div>
      {node(root, 'root', 0)}
    </div>
  );
}
