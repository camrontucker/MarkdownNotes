/** Reading and writing CSV (and tab-, semicolon- or pipe-separated) text, for CSV notes. */

export interface CsvData {
  rows: string[][];
  delimiter: string;
  /** Rows whose number of fields differs from the first row's (1-based line numbers), shown as a warning. */
  ragged: number[];
}

const DELIMITERS = [',', '\t', ';', '|'];

/** Picks the separator that appears most often, outside quotes, on the first line. */
export function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, '');
  let best = ',';
  let most = 0;
  for (const d of DELIMITERS) {
    const count = firstLine.split(d).length - 1;
    if (count > most) {
      best = d;
      most = count;
    }
  }
  return best;
}

/**
 * Parses CSV the way spreadsheets do: fields may be quoted, quotes inside are doubled (""),
 * and quoted fields can contain separators and line breaks. Throws if a quote is never closed.
 */
export function parseCsv(text: string, delimiter = detectDelimiter(text)): CsvData {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let quoteStart = 0;
  let line = 1;
  const rowLines: number[] = [];
  let rowLine = 1;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else {
        if (c === '\n') line++;
        field += c;
      }
      continue;
    }
    if (c === '"' && field === '') {
      quoted = true;
      quoteStart = line;
    } else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      rowLines.push(rowLine);
      row = [];
      field = '';
      line++;
      rowLine = line;
    } else field += c;
  }
  if (quoted) throw new Error(`A quote opened on line ${quoteStart} is never closed.`);
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
    rowLines.push(rowLine);
  }
  // Blank lines aren't rows.
  const kept = rows.map((r, i) => [r, rowLines[i]] as const).filter(([r]) => !(r.length === 1 && r[0].trim() === ''));
  const width = kept[0]?.[0].length ?? 0;
  return {
    rows: kept.map(([r]) => r),
    delimiter,
    ragged: kept.filter(([r]) => r.length !== width).map(([, l]) => l),
  };
}

/**
 * Writes rows back as CSV text. A field is quoted only when it has to be (it holds the separator,
 * a quote or a line break), so text edited in the table changes as little as possible.
 */
export function rowsToCsv(rows: string[][], delimiter = ','): string {
  const needsQuotes = (s: string) => s.includes(delimiter) || /["\r\n]/.test(s);
  const field = (s: string) => (needsQuotes(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return rows.length ? rows.map((r) => r.map(field).join(delimiter)).join('\n') + '\n' : '';
}

/** Each row after the header as an object keyed by the header's names (unnamed columns get "column N"). */
export function rowsToObjects(rows: string[][]): Record<string, string>[] {
  const [header = [], ...body] = rows;
  const names = header.map((h, i) => h.trim() || `column ${i + 1}`);
  return body.map((r) => Object.fromEntries(names.map((name, i) => [name, r[i] ?? ''])));
}

/** A Markdown table of the rows, the first being the header. */
export function rowsToMarkdown(rows: string[][]): string {
  const width = Math.max(...rows.map((r) => r.length));
  const cell = (s: string | undefined) => (s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => cell(r[i])).join(' | ')} |`;
  const [header, ...body] = rows;
  return [line(header), `|${' --- |'.repeat(width)}`, ...body.map(line)].join('\n') + '\n';
}
