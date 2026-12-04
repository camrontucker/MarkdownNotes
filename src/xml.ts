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

/** An XPath-style path to an element, e.g. `/catalog/book[2]/title`; the index only when there are siblings of the same name. */
export function pathOf(el: Element): string {
  const parts: string[] = [];
  for (let e: Element | null = el; e; e = e.parentElement) {
    const same = e.parentElement ? [...e.parentElement.children].filter((s) => s.tagName === e!.tagName) : [];
    parts.unshift(same.length > 1 ? `${e.tagName}[${same.indexOf(e) + 1}]` : e.tagName);
  }
  return '/' + parts.join('/');
}
