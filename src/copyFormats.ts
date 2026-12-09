/** The conversions offered under a note's copy button ("Copy as …"). */
import { rowsToCsv, rowsToMarkdown } from './csv';
import { loadYaml, type Json } from './structuredData';
import type { CopyData } from './components/CopyButton';

export interface CopyFormat {
  label: string;
  title: string;
  /** Starts a new group in the menu. */
  divider?: boolean;
  copy: () => CopyData | Promise<CopyData>;
}

const text = (s: string): CopyData => ({ text: s });

/** Rows for a list of objects (the keys, in order of first appearance, as the header); null for anything else. */
export function tableRows(value: Json): string[][] | null {
  if (!Array.isArray(value) || !value.length) return null;
  if (!value.every((v) => v && typeof v === 'object' && !Array.isArray(v))) return null;
  const objects = value as { [key: string]: Json }[];
  const header = [...new Set(objects.flatMap((o) => Object.keys(o)))];
  const cell = (v: Json | undefined) => (v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  return [header, ...objects.map((o) => header.map((k) => cell(o[k])))];
}

/** Tab-separated rows, which spreadsheets (Excel, Google Sheets) paste into cells. */
export function rowsToTsv(rows: string[][]): string {
  return rows.map((r) => r.map((c) => c.replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n') + '\n';
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** An HTML table, the first row as its header. */
export function rowsToHtml(rows: string[][]): string {
  const [header = [], ...body] = rows;
  const line = (r: string[], tag: string) => `<tr>${header.map((_, i) => `<${tag}>${escapeHtml(r[i] ?? '')}</${tag}>`).join('')}</tr>`;
  return `<table><thead>${line(header, 'th')}</thead><tbody>${body.map((r) => line(r, 'td')).join('')}</tbody></table>`;
}

/** A fenced Markdown code block; the fence is longer than any run of backticks inside. */
export function codeBlock(body: string, lang = ''): string {
  const longest = Math.max(2, ...(body.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}${lang}\n${body.replace(/\n$/, '')}\n${fence}\n`;
}

/** Text as it reads on screen: HTML laid out off-screen so line breaks between blocks are kept. */
export function htmlToPlainText(html: string): string {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;white-space:normal';
  el.innerHTML = html;
  // Lists keep their bullets and numbers, and tasks their boxes, which the text alone would lose.
  for (const li of el.querySelectorAll('li')) {
    const box = li.querySelector<HTMLInputElement>(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]');
    const list = li.parentElement;
    const marker = box
      ? box.checked ? '☑ ' : '☐ '
      : list?.tagName === 'OL'
        ? `${Number(list.getAttribute('start') ?? 1) + [...list.children].indexOf(li)}. `
        : '• ';
    box?.remove();
    li.prepend(marker);
  }
  document.body.append(el);
  const result = el.innerText;
  el.remove();
  return result.replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/** Copy as a table: CSV, Markdown, spreadsheet cells and a formatted table. */
export function tableFormats(rows: string[][], { csv = true } = {}): CopyFormat[] {
  return [
    ...(csv ? [{ label: 'Copy as CSV', title: 'Comma-separated, with a header row', copy: () => text(rowsToCsv(rows)) }] : []),
    { label: 'Copy as Markdown table', title: 'To paste into a note', copy: () => text(rowsToMarkdown(rows)) },
    { label: 'Copy for a spreadsheet', title: 'Tab-separated, so Excel or Google Sheets puts each value in its own cell', copy: () => text(rowsToTsv(rows)) },
    {
      label: 'Copy as a formatted table',
      title: 'A real table when pasted into Word, Outlook or Google Docs',
      copy: () => ({ text: rowsToTsv(rows), html: rowsToHtml(rows) }),
    },
  ];
}

/** Copy as JSON, compact JSON and YAML, for any parsed value. */
export function valueFormats(value: Json, skip: 'json' | 'yaml' | null): CopyFormat[] {
  const formats: CopyFormat[] = [];
  if (skip !== 'json') formats.push({ label: 'Copy as JSON', title: 'Formatted with 2-space indents', copy: () => text(JSON.stringify(value, null, 2) + '\n') });
  formats.push({ label: 'Copy as one-line JSON', title: 'Compact, all on one line', copy: () => text(JSON.stringify(value)) });
  if (skip !== 'yaml') formats.push({ label: 'Copy as YAML', title: 'YAML', copy: async () => text((await loadYaml()).stringify(value)) });
  return formats;
}

/** Copy as a Markdown code block or as a quoted string, for any text. */
export function textFormats(body: string, lang: string): CopyFormat[] {
  return [
    { label: 'Copy as Markdown code block', title: `In a \`\`\`${lang || 'text'} block, to paste into a note or a chat`, copy: () => text(codeBlock(body, lang)), divider: true },
    { label: 'Copy as a quoted string', title: 'As one JSON string, with quotes and line breaks escaped, to paste into code', copy: () => text(JSON.stringify(body)) },
  ];
}
