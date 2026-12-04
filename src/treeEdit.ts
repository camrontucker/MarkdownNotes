/**
 * Edits made in the JSON / YAML tree view, applied to the note's text. JSON is rewritten from the edited
 * value (keeping its indent style); YAML is edited through its document, so comments and layout survive.
 */
import type { Json, YamlModule } from './structuredData';

/** A step from a container to one of its values: a key in an object, an index in a list. */
export type Seg = string | number;

export type TreeOp =
  | { op: 'set'; path: Seg[]; value: Json }
  | { op: 'delete'; path: Seg[] }
  | { op: 'rename'; path: Seg[]; key: string }
  /** Adds into the container at `parent`, at position `index` (its end when past it); `key` names it in an object. */
  | { op: 'insert'; parent: Seg[]; index: number; key?: string; value: Json }
  | { op: 'duplicate'; path: Seg[] };

type JsonObject = { [key: string]: Json };
const isObject = (v: Json): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A key not already in `obj`: the name itself, else "name 2", "name 3"… */
export function freeKey(obj: Record<string, unknown>, name: string) {
  if (!(name in obj)) return name;
  let n = 2;
  while (`${name} ${n}` in obj) n++;
  return `${name} ${n}`;
}

/** Returns `root` with the value at `path` replaced by `fn` of it; objects keep their key order. */
function update(root: Json, path: Seg[], fn: (v: Json) => Json): Json {
  if (path.length === 0) return fn(root);
  const [head, ...rest] = path;
  if (Array.isArray(root)) return root.map((v, i) => (i === head ? update(v, rest, fn) : v));
  if (isObject(root)) return Object.fromEntries(Object.entries(root).map(([k, v]) => [k, k === head ? update(v, rest, fn) : v]));
  return root;
}

function insertInto(container: Json, index: number, key: string | undefined, value: Json): Json {
  if (Array.isArray(container)) return [...container.slice(0, index), value, ...container.slice(index)];
  if (isObject(container)) {
    const entries = Object.entries(container);
    entries.splice(index, 0, [freeKey(container, key ?? 'key'), value]);
    return Object.fromEntries(entries);
  }
  return container;
}

export function applyJsonOp(root: Json, op: TreeOp): Json {
  switch (op.op) {
    case 'set':
      return update(root, op.path, () => op.value);
    case 'insert':
      return update(root, op.parent, (c) => insertInto(c, op.index, op.key, op.value));
    case 'delete':
    case 'rename':
    case 'duplicate': {
      const last = op.path[op.path.length - 1];
      return update(root, op.path.slice(0, -1), (parent) => {
        if (Array.isArray(parent)) {
          const i = last as number;
          if (op.op === 'delete') return parent.filter((_, j) => j !== i);
          if (op.op === 'duplicate') return [...parent.slice(0, i + 1), structuredClone(parent[i]), ...parent.slice(i + 1)];
          return parent;
        }
        if (!isObject(parent)) return parent;
        const entries = Object.entries(parent);
        const at = entries.findIndex(([k]) => k === last);
        if (op.op === 'delete') entries.splice(at, 1);
        else if (op.op === 'rename') {
          if (op.key !== last && op.key in parent) return parent; // that name is taken: leave it
          entries[at] = [op.key, entries[at][1]];
        } else entries.splice(at + 1, 0, [freeKey(parent, `${String(last)} copy`), structuredClone(entries[at][1])]);
        return Object.fromEntries(entries);
      });
    }
  }
}

/** Writes JSON back the way the note had it: on one line if it was, else with its indent. */
export function writeJsonLike(original: string, value: Json): string {
  const trimmed = original.trim();
  if (!trimmed.includes('\n')) return JSON.stringify(value) + (original.endsWith('\n') ? '\n' : '');
  const indent = original.match(/\n([ \t]+)\S/)?.[1] ?? '  ';
  return JSON.stringify(value, null, indent) + '\n';
}

export function applyYamlOp(yaml: YamlModule, text: string, op: TreeOp): string {
  const doc = yaml.parseDocument(text);
  const nodeAt = (path: Seg[]) => (path.length ? doc.getIn(path, true) : doc.contents);
  switch (op.op) {
    case 'set': {
      // A plain value changed to another plain value: edit it in place, keeping its comments.
      const old = nodeAt(op.path);
      if (yaml.isScalar(old) && (op.value === null || typeof op.value !== 'object')) {
        old.value = op.value;
        // Drop a quoting style that no longer fits (e.g. a number typed into a quoted string).
        if (typeof op.value !== 'string') old.type = undefined;
        break;
      }
      if (op.path.length === 0) doc.contents = doc.createNode(op.value) as typeof doc.contents;
      else doc.setIn(op.path, doc.createNode(op.value));
      break;
    }
    case 'delete':
      doc.deleteIn(op.path);
      break;
    case 'insert': {
      const c = nodeAt(op.parent);
      if (yaml.isSeq(c)) c.items.splice(op.index, 0, doc.createNode(op.value));
      else if (yaml.isMap(c)) {
        const taken = Object.fromEntries(c.items.map((p) => [String(yaml.isScalar(p.key) ? p.key.value : p.key), true]));
        c.items.splice(op.index, 0, doc.createPair(freeKey(taken, op.key ?? 'key'), op.value));
      }
      break;
    }
    case 'rename':
    case 'duplicate': {
      const last = op.path[op.path.length - 1];
      const parent = nodeAt(op.path.slice(0, -1));
      if (yaml.isSeq(parent) && op.op === 'duplicate') {
        const item = parent.items[last as number];
        parent.items.splice((last as number) + 1, 0, yaml.isNode(item) ? item.clone() : item);
      } else if (yaml.isMap(parent)) {
        const keyOf = (k: unknown) => String(yaml.isScalar(k) ? k.value : k);
        const at = parent.items.findIndex((p) => keyOf(p.key) === String(last));
        const pair = parent.items[at];
        if (!pair) break;
        const taken = Object.fromEntries(parent.items.map((p) => [keyOf(p.key), true]));
        if (op.op === 'rename') {
          if (op.key !== String(last) && taken[op.key]) break; // that name is taken: leave it
          const key = doc.createNode(op.key);
          // Keep a comment written above the key.
          if (yaml.isNode(pair.key) && pair.key.commentBefore) key.commentBefore = pair.key.commentBefore;
          pair.key = key;
        } else {
          const copy = doc.createPair(freeKey(taken, `${keyOf(pair.key)} copy`), null);
          copy.value = (yaml.isNode(pair.value) ? pair.value.clone() : pair.value) as typeof copy.value;
          parent.items.splice(at + 1, 0, copy);
        }
      }
      break;
    }
  }
  return doc.toString();
}
