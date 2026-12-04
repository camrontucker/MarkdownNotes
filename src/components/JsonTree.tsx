import { useMemo, useState } from 'react';
import { copyToClipboard } from './CopyButton';
import { Icon } from './Icon';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** Levels open when a note is first shown; deeper ones start folded. */
const OPEN_DEPTH = 2;

/** A JavaScript-style path to a value, e.g. `$.users[0].name`. */
function childPath(path: string, key: string | number) {
  if (typeof key === 'number') return `${path}[${key}]`;
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
}

const isContainer = (v: Json): v is Json[] | { [key: string]: Json } => typeof v === 'object' && v !== null;

/** The parsed note, or where parsing failed. */
export function parseJson(text: string): { value: Json } | { error: string } | null {
  if (!text.trim()) return null;
  try {
    return { value: JSON.parse(text) as Json };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

/** A collapsible view of a JSON note: each value with its type, sizes of objects and arrays, and its path on click. */
export function JsonTree({ text }: { text: string }) {
  const parsed = useMemo(() => parseJson(text), [text]);
  // Paths toggled away from their default (open down to OPEN_DEPTH, folded below).
  const [toggled, setToggled] = useState<Set<string>>(() => new Set());
  const [allOpen, setAllOpen] = useState<boolean | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  if (!parsed) return <p className="json-empty">Empty. Type or paste JSON in the editor.</p>;
  if ('error' in parsed) {
    return (
      <div className="json-error">
        <strong>Not valid JSON</strong>
        <span>{parsed.error}</span>
      </div>
    );
  }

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
  const setAll = (open: boolean) => {
    setAllOpen(open);
    setToggled(new Set());
  };

  function row(key: string | number | null, value: Json, path: string, depth: number) {
    const container = isContainer(value);
    const open = container && isOpen(path, depth);
    const entries = container ? (Array.isArray(value) ? value.map((v, i) => [i, v] as const) : Object.entries(value)) : [];
    return (
      <div key={path} className="json-node">
        <div
          className={`json-row ${selected === path ? 'selected' : ''}`}
          style={{ paddingLeft: depth * 16 + 4 }}
          title={path}
          onClick={() => {
            setSelected(path);
            if (container) toggle(path);
          }}
        >
          <span className={`json-caret ${container ? '' : 'none'} ${open ? 'open' : ''}`}>
            {container && <Icon name="chevron-right" />}
          </span>
          {key !== null && <span className={typeof key === 'number' ? 'json-index' : 'json-key'}>{key}</span>}
          {key !== null && <span className="json-colon">:</span>}
          {container ? (
            <span className="json-summary">
              {Array.isArray(value) ? `[ ${value.length} ]` : `{ ${entries.length} }`}
              <span className="json-type">{Array.isArray(value) ? 'array' : 'object'}</span>
            </span>
          ) : (
            <span className={`json-value ${value === null ? 'null' : typeof value}`}>
              {typeof value === 'string' ? `"${value}"` : String(value)}
            </span>
          )}
        </div>
        {open && entries.map(([k, v]) => row(k, v, childPath(path, k), depth + 1))}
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
      {row(null, parsed.value, '$', 0)}
    </div>
  );
}
