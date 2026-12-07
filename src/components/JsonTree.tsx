import { useState } from 'react';
import type { Json, Parsed } from '../structuredData';
import { freeKey, type Seg, type TreeOp } from '../treeEdit';
import { ContextMenu, type MenuAction } from './ContextMenu';
import { copyToClipboard } from './CopyButton';
import { Icon } from './Icon';
import { InlineEdit } from './InlineEdit';
import { ParseError } from './ParseError';

/** Levels open when a note is first shown; deeper ones start folded. */
const OPEN_DEPTH = 2;

/** A JavaScript-style path to a value, e.g. `$.users[0].name`. */
function childPath(path: string, key: string | number) {
  if (typeof key === 'number') return `${path}[${key}]`;
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
}

const pathText = (segs: Seg[]) => segs.reduce<string>((p, s) => childPath(p, s), '$');

const isContainer = (v: Json): v is Json[] | { [key: string]: Json } => typeof v === 'object' && v !== null;

/**
 * Reads what was typed into a value's box, keeping the value's kind: a number stays a number when
 * the text is one, true/false stay booleans, null stays null when cleared; anything else becomes text.
 */
function typedValue(text: string, old: Json): Json {
  if (typeof old === 'number' && text.trim() !== '' && !Number.isNaN(Number(text))) return Number(text);
  if (typeof old === 'boolean' && /^(true|false)$/i.test(text.trim())) return text.trim().toLowerCase() === 'true';
  if (old === null && (text.trim() === '' || text.trim() === 'null')) return null;
  return text;
}

/** The value as another kind, from the "Change type" menu. */
function convert(v: Json, kind: string): Json {
  const text = isContainer(v) ? '' : v === null ? '' : String(v);
  switch (kind) {
    case 'string':
      return text;
    case 'number':
      return Number(text) || 0;
    case 'boolean':
      return text === 'true' || (typeof v === 'number' && v !== 0);
    case 'null':
      return null;
    case 'object':
      return isContainer(v) && !Array.isArray(v) ? v : {};
    default:
      return Array.isArray(v) ? v : [];
  }
}

const KINDS = [
  ['string', 'Text'],
  ['number', 'Number'],
  ['boolean', 'True / false'],
  ['null', 'Null'],
  ['object', 'Object'],
  ['array', 'List'],
] as const;

const kindOf = (v: Json) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

/** What is being edited in place: a key's name or a value. */
type Editing = { path: string; field: 'key' | 'value' };

/**
 * A collapsible view of a JSON or YAML note: each value with its type, sizes of objects and arrays,
 * and its path on click. With `onEdit` it can be edited: click a key or value to change it, and use a
 * row's ⋯ menu (or right-click) to add, insert, duplicate, delete or change the type.
 * `format` names the kind in the empty and error messages.
 */
export function JsonTree({ parsed, format, onEdit, onEditText }: { parsed: Parsed; format: string; onEdit?: (op: TreeOp) => void; onEditText?: () => void }) {
  // Paths toggled away from their default (open down to OPEN_DEPTH, folded below).
  const [toggled, setToggled] = useState<Set<string>>(() => new Set());
  const [allOpen, setAllOpen] = useState<boolean | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; actions: MenuAction[] } | null>(null);

  if (!parsed) {
    return (
      <div className="json-empty csv-start">
        <p>Empty. Type or paste {format} in the editor{onEdit ? ', or start here.' : '.'}</p>
        {onEdit && (
          <button onClick={() => onEdit({ op: 'set', path: [], value: {} })}>
            <Icon name="plus" />
            Start with an empty object
          </button>
        )}
      </div>
    );
  }
  if ('error' in parsed) return <ParseError format={format} error={parsed.error} onEditText={onEditText} />;

  const isOpen = (path: string, depth: number) => {
    const base = allOpen ?? depth < OPEN_DEPTH;
    return toggled.has(path) ? !base : base;
  };
  const toggle = (path: string) =>
    setToggled((prev) => {
      const next = new Set(prev);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  /** Makes sure a container is open, e.g. after adding into it. */
  const openUp = (path: string, depth: number) => {
    if (!isOpen(path, depth)) toggle(path);
  };
  const setAll = (open: boolean) => {
    setAllOpen(open);
    setToggled(new Set());
  };

  /** Adds a new empty value into `container` at `index`, then opens its name (objects) or value (lists) for typing. */
  function add(container: Json, segs: Seg[], depth: number, index: number) {
    if (!onEdit || !isContainer(container)) return;
    if (Array.isArray(container)) {
      onEdit({ op: 'insert', parent: segs, index, value: '' });
      setEditing({ path: pathText([...segs, index]), field: 'value' });
    } else {
      const key = freeKey(container, 'key');
      onEdit({ op: 'insert', parent: segs, index, key, value: '' });
      setEditing({ path: pathText([...segs, key]), field: 'key' });
    }
    openUp(pathText(segs), depth);
  }

  function actionsFor(value: Json, segs: Seg[], depth: number, parent: Json | null): MenuAction[] {
    if (!onEdit) return [];
    const list: MenuAction[] = [];
    if (isContainer(value)) {
      const size = Array.isArray(value) ? value.length : Object.keys(value).length;
      list.push({ label: Array.isArray(value) ? 'Add item' : 'Add property', icon: <Icon name="plus" />, run: () => add(value, segs, depth, size) });
    }
    if (parent !== null) {
      const last = segs[segs.length - 1];
      const at = Array.isArray(parent) ? (last as number) : Object.keys(parent as object).indexOf(last as string);
      list.push(
        { label: Array.isArray(parent) ? 'Insert item after' : 'Insert property after', icon: <Icon name="plus" />, run: () => add(parent, segs.slice(0, -1), depth - 1, at + 1) },
        { label: 'Duplicate', icon: <Icon name="copy" />, run: () => onEdit({ op: 'duplicate', path: segs }) }
      );
    }
    list.push({
      label: 'Change type',
      icon: <Icon name="type" />,
      submenu: KINDS.map(([kind, label]) => ({
        label,
        active: kindOf(value) === kind,
        run: () => onEdit({ op: 'set', path: segs, value: convert(value, kind) }),
      })),
    });
    if (parent !== null) list.push({ label: 'Delete', icon: <Icon name="trash" />, danger: true, run: () => onEdit({ op: 'delete', path: segs }) });
    return list;
  }

  function openMenu(e: React.MouseEvent, actions: MenuAction[]) {
    if (!actions.length) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setMenu({ x: e.type === 'contextmenu' ? e.clientX : rect.left, y: e.type === 'contextmenu' ? e.clientY : rect.bottom + 2, actions });
  }

  function row(key: string | number | null, value: Json, segs: Seg[], depth: number, parent: Json | null) {
    const path = pathText(segs);
    const container = isContainer(value);
    const open = container && isOpen(path, depth);
    const entries = container ? (Array.isArray(value) ? value.map((v, i) => [i, v] as const) : Object.entries(value)) : [];
    const editingKey = editing?.path === path && editing.field === 'key';
    const editingValue = editing?.path === path && editing.field === 'value';
    const stop = (e: React.MouseEvent) => e.stopPropagation();
    return (
      <div key={path} className="json-node">
        <div
          className={`json-row ${selected === path ? 'selected' : ''} ${onEdit ? 'editable' : ''}`}
          style={{ paddingLeft: depth * 16 + 4 }}
          title={path}
          onClick={() => {
            setSelected(path);
            if (container) toggle(path);
          }}
          onContextMenu={(e) => openMenu(e, actionsFor(value, segs, depth, parent))}
        >
          <span className={`json-caret ${container ? '' : 'none'} ${open ? 'open' : ''}`}>
            {container && <Icon name="chevron-right" />}
          </span>
          {key !== null &&
            (editingKey ? (
              <InlineEdit
                label="Property name"
                value={String(key)}
                className="json-key"
                onCommit={(text) => {
                  setEditing(null);
                  if (text.trim()) onEdit?.({ op: 'rename', path: segs, key: text });
                }}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <span
                className={typeof key === 'number' ? 'json-index' : 'json-key'}
                title={onEdit && typeof key === 'string' ? 'Click to rename' : undefined}
                onClick={onEdit && typeof key === 'string' ? (e) => (stop(e), setEditing({ path, field: 'key' })) : undefined}
              >
                {key}
              </span>
            ))}
          {key !== null && <span className="json-colon">:</span>}
          {container ? (
            <span className="json-summary">
              {Array.isArray(value) ? `[ ${value.length} ]` : `{ ${entries.length} }`}
              <span className="json-type">{Array.isArray(value) ? 'array' : 'object'}</span>
            </span>
          ) : editingValue ? (
            <InlineEdit
              label="Value"
              value={value === null ? '' : String(value)}
              className={`json-value ${kindOf(value)}`}
              onCommit={(text) => {
                setEditing(null);
                onEdit?.({ op: 'set', path: segs, value: typedValue(text, value) });
              }}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <span
              className={`json-value ${value === null ? 'null' : typeof value}`}
              title={onEdit ? 'Click to edit' : undefined}
              onClick={onEdit ? (e) => (stop(e), setSelected(path), setEditing({ path, field: 'value' })) : undefined}
            >
              {typeof value === 'string' ? `"${value}"` : String(value)}
            </span>
          )}
          {onEdit && (
            <button className="json-row-menu" title="Options" onClick={(e) => openMenu(e, actionsFor(value, segs, depth, parent))}>
              ⋯
            </button>
          )}
        </div>
        {open && entries.map(([k, v]) => row(k, v, [...segs, k], depth + 1, value))}
        {open && onEdit && (
          <button className="json-add" style={{ paddingLeft: (depth + 1) * 16 + 22 }} onClick={() => add(value, segs, depth, entries.length)}>
            <Icon name="plus" />
            {Array.isArray(value) ? 'Add item' : 'Add property'}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="json-tree">
      <div className="json-bar">
        <button onClick={() => setAll(true)}>Expand all</button>
        <button onClick={() => setAll(false)}>Collapse all</button>
        {selected && (
          <button className="json-path" title="Copy path" onClick={() => void copyToClipboard({ text: selected })}>
            <code>{selected}</code>
            <Icon name="copy" />
          </button>
        )}
      </div>
      {/* Only open levels are rendered, so large documents stay quick. */}
      {row(null, parsed.value, [], 0, null)}
      {menu && <ContextMenu x={menu.x} y={menu.y} actions={menu.actions} onClose={() => setMenu(null)} />}
    </div>
  );
}
