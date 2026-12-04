/** XML notes: parsing with the browser's own XML reader, formatting, and conversion to JSON. */
import type { Json } from './structuredData';

export type XmlParsed = { doc: Document } | { error: string; line?: number } | null;

export function parseXml(text: string): XmlParsed {
  if (!text.trim()) return null;
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const problem = doc.getElementsByTagName('parsererror')[0];
  if (!problem) return { doc };
  // Browsers word this differently; most include "line N".
  const message = (problem.textContent ?? 'Not well-formed').replace(/\s+/g, ' ').replace(/^This page contains the following errors:\s*/i, '').replace(/Below is a rendering.*$/i, '').trim();
  const line = Number(message.match(/line (\d+)/i)?.[1]) || undefined;
  return { error: message, line };
}

const escapeText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (s: string) => escapeText(s).replace(/"/g, '&quot;');

function openTag(el: Element) {
  const attrs = [...el.attributes].map((a) => ` ${a.name}="${escapeAttr(a.value)}"`).join('');
  return `<${el.tagName}${attrs}`;
}

/** The `<?xml …?>` line, which the browser's reader doesn't keep. */
const declarationOf = (text: string) => text.match(/^\s*(<\?xml[^?]*\?>)/)?.[1];

/**
 * Re-indents the document, `indent` per level ('' puts it all on one line). Comments, CDATA and the
 * `<?xml?>` line are kept; an element mixing text and elements is written as it is, so no spacing in it changes.
 */
export function formatXml(doc: Document, text: string, indent = '  '): string {
  const nl = indent ? '\n' : '';
  const out: string[] = [];
  const declaration = declarationOf(text);
  if (declaration) out.push(declaration);

  function write(node: Node, depth: number) {
    const pad = indent.repeat(depth);
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      const children = [...el.childNodes].filter((c) => !(c.nodeType === Node.TEXT_NODE && !c.textContent?.trim()));
      if (children.length === 0) return out.push(`${pad}${openTag(el)}/>`);
      const onlyText = children.every((c) => c.nodeType === Node.TEXT_NODE || c.nodeType === Node.CDATA_SECTION_NODE);
      const mixed = !onlyText && children.some((c) => c.nodeType === Node.TEXT_NODE);
      if (onlyText || mixed) return out.push(pad + new XMLSerializer().serializeToString(el));
      out.push(`${pad}${openTag(el)}>`);
      for (const c of children) write(c, depth + 1);
      return out.push(`${pad}</${el.tagName}>`);
    }
    if (node.nodeType === Node.COMMENT_NODE) return out.push(`${pad}<!--${node.textContent}-->`);
    if (node.nodeType === Node.PROCESSING_INSTRUCTION_NODE) {
      const pi = node as ProcessingInstruction;
      return out.push(`${pad}<?${pi.target} ${pi.data}?>`);
    }
    if (node.nodeType === Node.DOCUMENT_TYPE_NODE) return out.push(new XMLSerializer().serializeToString(node));
    if (node.nodeType === Node.CDATA_SECTION_NODE) return out.push(`${pad}<![CDATA[${node.textContent}]]>`);
    if (node.textContent?.trim()) out.push(pad + escapeText(node.textContent.trim()));
  }

  for (const node of doc.childNodes) write(node, 0);
  return out.join(nl) + '\n';
}

/**
 * The common XML-to-JSON shape: attributes as "@name", text as "#text" (or the plain value when an
 * element has nothing else), and child elements by name, as a list when a name repeats.
 */
export function xmlToJson(el: Element): Json {
  const obj: Record<string, Json> = {};
  for (const a of el.attributes) obj[`@${a.name}`] = a.value;
  const text = [...el.childNodes]
    .filter((c) => c.nodeType === Node.TEXT_NODE || c.nodeType === Node.CDATA_SECTION_NODE)
    .map((c) => c.textContent ?? '')
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  const kids = [...el.children];
  if (kids.length === 0 && el.attributes.length === 0) return text;
  if (text) obj['#text'] = text;
  for (const k of kids) {
    const value = xmlToJson(k);
    const prev = obj[k.tagName];
    if (prev === undefined) obj[k.tagName] = value;
    else if (Array.isArray(prev) && repeated.has(prev)) prev.push(value);
    else {
      const list = [prev, value];
      repeated.add(list);
      obj[k.tagName] = list;
    }
  }
  return obj;
}

/** Lists made from repeated elements, so they're told apart from values that are lists themselves. */
const repeated = new WeakSet<Json[]>();

/** Where a node is: the index of each step down from the document, through childNodes. */
export type Address = number[];

export type XmlOp =
  /** Sets an element's text (or a text node's) */
  | { op: 'text'; at: Address; text: string }
  | { op: 'rename'; at: Address; name: string }
  | { op: 'attr'; at: Address; name: string; value: string }
  | { op: 'renameAttr'; at: Address; name: string; to: string }
  | { op: 'removeAttr'; at: Address; name: string }
  | { op: 'addAttr'; at: Address }
  | { op: 'addChild'; at: Address }
  | { op: 'insertAfter'; at: Address }
  | { op: 'duplicate'; at: Address }
  | { op: 'delete'; at: Address };

/** What an edit produced: the new text, and the element or attribute it added (to start naming it). */
export interface XmlEditResult {
  text: string;
  added?: { at: Address; attr?: string };
}

const nodeAt = (doc: Document, at: Address): Node | null => at.reduce<Node | null>((n, i) => n?.childNodes[i] ?? null, doc);
const addressOf = (node: Node): Address => {
  const at: number[] = [];
  for (let n: Node | null = node; n?.parentNode; n = n.parentNode) at.unshift([...n.parentNode.childNodes].indexOf(n as ChildNode));
  return at;
};
const isBlank = (n: Node | null): n is Text => !!n && n.nodeType === Node.TEXT_NODE && !n.textContent?.trim();

/** Puts `el` after `ref`, on its own line at the same indent when the file is indented. */
function placeAfter(ref: ChildNode, el: Node) {
  const before = ref.previousSibling;
  if (isBlank(before) && before.textContent!.includes('\n')) ref.after(before.cloneNode(), el);
  else ref.after(el);
}

/** Adds `el` as the last child of `parent`, indented like its other children (or one level in). */
function appendIndented(parent: Element, el: Node) {
  const last = parent.lastElementChild;
  if (last) return placeAfter(last, el);
  const outer = parent.previousSibling;
  const indent = isBlank(outer) && outer.textContent!.includes('\n') ? outer.textContent!.replace(/^[\s\S]*\n/, '') : '';
  if (parent.childNodes.length === 0 && (indent || parent.parentNode?.nodeType === Node.DOCUMENT_NODE)) {
    parent.append(`\n${indent}  `, el, `\n${indent}`);
  } else parent.append(el);
}

/** Writes the document back, keeping the `<?xml?>` line and putting top-level comments on their own lines. */
function serialize(doc: Document, original: string) {
  const s = new XMLSerializer();
  const parts = [...doc.childNodes].map((n) => s.serializeToString(n));
  const declaration = declarationOf(original);
  return [...(declaration ? [declaration] : []), ...parts].join('\n') + '\n';
}

/** Applies an edit from the tree view to the note's text; null when it can't (e.g. a name XML doesn't allow). */
export function applyXmlOp(text: string, op: XmlOp): XmlEditResult | null {
  const parsed = parseXml(text);
  if (!parsed || !('doc' in parsed)) return null;
  const doc = parsed.doc;
  const node = nodeAt(doc, op.at);
  if (!node) return null;
  const el = node as Element;
  let added: XmlEditResult['added'];
  try {
    switch (op.op) {
      case 'text': {
        const cdata = node.nodeType === Node.ELEMENT_NODE && node.childNodes.length === 1 && node.firstChild!.nodeType === Node.CDATA_SECTION_NODE;
        if (cdata) (node.firstChild as CDATASection).data = op.text;
        else if (node.nodeType === Node.ELEMENT_NODE) node.textContent = op.text;
        else if (node.nodeType === Node.TEXT_NODE) {
          // The tree shows text trimmed; keep the line breaks and indent around it.
          const data = (node as Text).data;
          (node as Text).data = data.match(/^\s*/)![0] + op.text + data.match(/\s*$/)![0];
        } else (node as CharacterData).data = op.text;
        break;
      }
      case 'rename': {
        const renamed = doc.createElementNS(el.namespaceURI, op.name);
        for (const a of el.attributes) renamed.setAttributeNS(a.namespaceURI, a.name, a.value);
        renamed.append(...el.childNodes);
        el.replaceWith(renamed);
        break;
      }
      case 'attr':
        el.setAttribute(op.name, op.value);
        break;
      case 'renameAttr': {
        if (op.to === op.name || el.hasAttribute(op.to)) break;
        // Rebuild the attributes so the renamed one keeps its place.
        const attrs = [...el.attributes].map((a) => [a.name === op.name ? op.to : a.name, a.value] as const);
        for (const a of [...el.attributes]) el.removeAttribute(a.name);
        for (const [n, v] of attrs) el.setAttribute(n, v);
        break;
      }
      case 'removeAttr':
        el.removeAttribute(op.name);
        break;
      case 'addAttr': {
        let name = 'name';
        for (let n = 2; el.hasAttribute(name); n++) name = `name${n}`;
        el.setAttribute(name, '');
        added = { at: op.at, attr: name };
        break;
      }
      case 'addChild':
      case 'insertAfter': {
        const parent = op.op === 'addChild' ? el : el.parentElement;
        const fresh = doc.createElementNS(parent?.namespaceURI ?? null, 'item');
        if (op.op === 'addChild') appendIndented(el, fresh);
        else placeAfter(el, fresh);
        added = { at: addressOf(fresh) };
        break;
      }
      case 'duplicate':
        placeAfter(el, el.cloneNode(true));
        break;
      case 'delete': {
        // Take the line's indent with it, so no blank line is left behind.
        const before = node.previousSibling;
        if (isBlank(before) && node.parentNode?.nodeType !== Node.DOCUMENT_NODE) before.remove();
        (node as ChildNode).remove();
        break;
      }
    }
  } catch {
    return null; // e.g. a name with characters XML doesn't allow
  }
  return { text: serialize(doc, text), added };
}

/** An XPath-style path to an element, e.g. `/catalog/book[2]/title`; the index only when there are siblings of the same name. */
export function pathOf(el: Element): string {
  const parts: string[] = [];
  for (let e: Element | null = el; e; e = e.parentElement) {
    const same = e.parentElement ? [...e.parentElement.children].filter((s) => s.tagName === e!.tagName) : [];
    parts.unshift(same.length > 1 ? `${e.tagName}[${same.indexOf(e) + 1}]` : e.tagName);
  }
  return '/' + parts.join('/');
}
