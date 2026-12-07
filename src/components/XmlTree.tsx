import { useState } from 'react';
import { pathOf, type Address, type XmlEditResult, type XmlOp, type XmlParsed } from '../xml';
import { ContextMenu, type MenuAction } from './ContextMenu';
import { copyToClipboard } from './CopyButton';
import { Icon } from './Icon';
import { InlineEdit } from './InlineEdit';
import { ParseError } from './ParseError';

/** Levels open when a note is first shown; deeper ones start folded. */
const OPEN_DEPTH = 3;

const isBlankText = (c: Node) => c.nodeType === Node.TEXT_NODE && !c.textContent?.trim();
const isText = (c: Node) => c.nodeType === Node.TEXT_NODE || c.nodeType === Node.CDATA_SECTION_NODE;

/** What is being edited in place, on the node at `at` (an address joined with dots). */
type Editing = { at: string; field: 'tag' | 'text' | { attr: string; part: 'name' | 'value' } };

const sameField = (a: Editing['field'], b: Editing['field']) =>
  typeof a === 'string' || typeof b === 'string' ? a === b : a.attr === b.attr && a.part === b.part;

/**
 * A collapsible view of an XML note: elements with their attributes and text, and the path of the one clicked.
 * With `onEdit` it can be edited: click a tag, attribute or text to change it, and use a row's ⋯ menu
 * (or right-click) to add elements and attributes, insert, duplicate or delete.
 */
export function XmlTree({ parsed, onEdit, onStart, onEditText }: {
  parsed: XmlParsed;
  onEdit?: (op: XmlOp) => XmlEditResult | null;
  /** Fills an empty note with a root element. */
  onStart?: () => void;
  /** Opens the hidden editor at an error. */
  onEditText?: () => void;
}) {
  const [toggled, setToggled] = useState<Set<string>>(() => new Set());
  const [allOpen, setAllOpen] = useState<boolean | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; actions: MenuAction[] } | null>(null);

  if (!parsed) {
    return (
      <div className="json-empty csv-start">
        <p>Empty. Type or paste XML in the editor{onStart ? ', or start here.' : '.'}</p>
        {onStart && (
          <button onClick={() => (onStart(), setEditing({ at: '0', field: 'tag' }))}>
            <Icon name="plus" />
            Start with a root element
          </button>
        )}
      </div>
    );
  }
  if ('error' in parsed) return <ParseError format="XML" error={parsed.error} onEditText={onEditText} />;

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

  /** Runs an edit, then starts naming what it added. */
  function run(op: XmlOp) {
    const result = onEdit?.(op);
    if (!result?.added) return;
    const { at, attr } = result.added;
    setEditing({ at: at.join('.'), field: attr ? { attr, part: 'name' } : 'tag' });
  }

  const isEditing = (key: string, field: Editing['field']) => editing?.at === key && sameField(editing.field, field);
  const stopThen = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };

  function openMenu(e: React.MouseEvent, actions: MenuAction[]) {
    if (!actions.length) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setMenu({ x: e.type === 'contextmenu' ? e.clientX : rect.left, y: e.type === 'contextmenu' ? e.clientY : rect.bottom + 2, actions });
  }

  function elementActions(el: Element, at: Address, depth: number, empty: boolean): MenuAction[] {
    const key = at.join('.');
    const isRoot = el.parentNode?.nodeType === Node.DOCUMENT_NODE;
    const list: MenuAction[] = [
      {
        label: 'Add child element',
        icon: <Icon name="plus" />,
        run: () => {
          if (!isOpen(key, depth)) toggle(key);
          run({ op: 'addChild', at });
        },
      },
      { label: 'Add attribute', icon: <Icon name="plus" />, run: () => run({ op: 'addAttr', at }) },
    ];
    if (empty) list.push({ label: 'Add text', icon: <Icon name="type" />, run: () => setEditing({ at: key, field: 'text' }) });
    if (!isRoot) {
      list.push(
        { label: 'Insert element after', icon: <Icon name="plus" />, run: () => run({ op: 'insertAfter', at }) },
        { label: 'Duplicate', icon: <Icon name="copy" />, run: () => run({ op: 'duplicate', at }) },
        { label: 'Delete', icon: <Icon name="trash" />, danger: true, run: () => run({ op: 'delete', at }) }
      );
    }
    return list;
  }

  const deleteOnly = (at: Address): MenuAction[] => (onEdit ? [{ label: 'Delete', icon: <Icon name="trash" />, danger: true, run: () => run({ op: 'delete', at }) }] : []);

  /** Text that can be clicked to edit, or the box editing it. */
  function editableText(key: string, at: Address, text: string, className: string) {
    if (isEditing(key, 'text')) {
      return (
        <InlineEdit
          label="Text"
          value={text}
          className={className}
          onCommit={(t) => (setEditing(null), run({ op: 'text', at, text: t }))}
          onCancel={() => setEditing(null)}
        />
      );
    }
    return (
      <span className={className} title={onEdit ? 'Click to edit' : undefined} onClick={onEdit ? stopThen(() => setEditing({ at: key, field: 'text' })) : undefined}>
        {text}
      </span>
    );
  }

  function attributes(el: Element, key: string, at: Address) {
    return [...el.attributes].map((a) => {
      const nameField = { attr: a.name, part: 'name' } as const;
      const valueField = { attr: a.name, part: 'value' } as const;
      return (
        <span
          key={a.name}
          className="xml-attr"
          onContextMenu={
            onEdit
              ? (e) =>
                  openMenu(e, [
                    { label: 'Rename attribute', icon: <Icon name="type" />, run: () => setEditing({ at: key, field: nameField }) },
                    { label: 'Delete attribute', icon: <Icon name="trash" />, danger: true, run: () => run({ op: 'removeAttr', at, name: a.name }) },
                  ])
              : undefined
          }
        >
          {' '}
          {isEditing(key, nameField) ? (
            <InlineEdit
              label="Attribute name"
              value={a.name}
              className="xml-attr-name"
              onCommit={(t) => {
                setEditing(null);
                if (t.trim()) run({ op: 'renameAttr', at, name: a.name, to: t.trim() });
                else run({ op: 'removeAttr', at, name: a.name });
              }}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <span
              className="xml-attr-name"
              title={onEdit ? 'Click to rename (right-click to delete)' : undefined}
              onClick={onEdit ? stopThen(() => setEditing({ at: key, field: nameField })) : undefined}
            >
              {a.name}
            </span>
          )}
          =
          {isEditing(key, valueField) ? (
            <InlineEdit
              label="Attribute value"
              value={a.value}
              className="json-value string"
              onCommit={(t) => (setEditing(null), run({ op: 'attr', at, name: a.name, value: t }))}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <span
              className="json-value string"
              title={onEdit ? 'Click to edit' : undefined}
              onClick={onEdit ? stopThen(() => setEditing({ at: key, field: valueField })) : undefined}
            >
              "{a.value}"
            </span>
          )}
        </span>
      );
    });
  }

  function menuButton(actions: () => MenuAction[]) {
    if (!onEdit) return null;
    return (
      <button className="json-row-menu" title="Options" onClick={(e) => openMenu(e, actions())}>
        ⋯
      </button>
    );
  }

  function node(n: Node, at: Address, depth: number): React.ReactNode {
    const key = at.join('.');
    const indent = { paddingLeft: depth * 16 + 4 };
    if (n.nodeType === Node.COMMENT_NODE) {
      return (
        <div key={key} className={`json-row xml-comment ${onEdit ? 'editable' : ''}`} style={indent} onContextMenu={(e) => openMenu(e, deleteOnly(at))}>
          <span className="json-caret none" />
          {'<!--'}
          {editableText(key, at, n.textContent ?? '', 'xml-comment-text')}
          {'-->'}
          {menuButton(() => deleteOnly(at))}
        </div>
      );
    }
    if (isText(n)) {
      return (
        <div key={key} className={`json-row xml-text ${onEdit ? 'editable' : ''}`} style={indent} onContextMenu={(e) => openMenu(e, deleteOnly(at))}>
          <span className="json-caret none" />
          {editableText(key, at, n.textContent?.trim() ?? '', 'xml-text-value')}
          {menuButton(() => deleteOnly(at))}
        </div>
      );
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return null;
    const el = n as Element;
    const path = pathOf(el);
    const kids = [...el.childNodes].map((c, i) => [c, i] as const).filter(([c]) => !isBlankText(c));
    const textOnly = kids.length > 0 && kids.every(([c]) => isText(c));
    const empty = kids.length === 0;
    const container = !empty && !textOnly;
    const open = container && isOpen(key, depth);
    const childCount = el.children.length;
    const editingText = isEditing(key, 'text');
    const actions = () => elementActions(el, at, depth, empty);
    return (
      <div key={key} className="json-node">
        <div
          className={`json-row ${selected === path ? 'selected' : ''} ${onEdit ? 'editable' : ''}`}
          style={indent}
          title={path}
          onClick={() => {
            setSelected(path);
            if (container) toggle(key);
          }}
          onContextMenu={(e) => onEdit && openMenu(e, actions())}
        >
          <span className={`json-caret ${container ? '' : 'none'} ${open ? 'open' : ''}`}>{container && <Icon name="chevron-right" />}</span>
          <span className="xml-tag">
            &lt;
            {isEditing(key, 'tag') ? (
              <InlineEdit
                label="Element name"
                value={el.tagName}
                className="xml-tag-name"
                onCommit={(t) => (setEditing(null), t.trim() && run({ op: 'rename', at, name: t.trim() }))}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <span
                className="xml-tag-name"
                title={onEdit ? 'Click to rename' : undefined}
                onClick={onEdit ? stopThen(() => (setSelected(path), setEditing({ at: key, field: 'tag' }))) : undefined}
              >
                {el.tagName}
              </span>
            )}
            {attributes(el, key, at)}
            {empty && !editingText ? ' />' : '>'}
          </span>
          {(textOnly || editingText) && editableText(key, at, el.textContent?.trim() ?? '', 'xml-inline-text')}
          {container && !open && (
            <span className="json-summary">
              {childCount} {childCount === 1 ? 'element' : 'elements'}
            </span>
          )}
          {menuButton(actions)}
        </div>
        {open && kids.map(([c, i]) => node(c, [...at, i], depth + 1))}
        {open && onEdit && (
          <button
            className="json-add"
            style={{ paddingLeft: (depth + 1) * 16 + 22 }}
            onClick={() => run({ op: 'addChild', at })}
          >
            <Icon name="plus" />
            Add element
          </button>
        )}
      </div>
    );
  }

  const doc = parsed.doc;
  const top = [...doc.childNodes].map((c, i) => [c, i] as const).filter(([c]) => c.nodeType === Node.ELEMENT_NODE || c.nodeType === Node.COMMENT_NODE);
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
      {top.map(([c, i]) => node(c, [i], 0))}
      {menu && <ContextMenu x={menu.x} y={menu.y} actions={menu.actions} onClose={() => setMenu(null)} />}
    </div>
  );
}
