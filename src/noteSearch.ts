import { pathTo } from './folderTree';
import { noteTitle, typeOf } from './noteText';
import type { Folder, Note } from './types';

export interface SearchResult {
  note: Note;
  title: string;
  /** Folder names from the top level down, e.g. "Work / Sprints". */
  path: string;
  matches: number;
  /** A line around the first match, split so the matched words can be highlighted. */
  snippet: { text: string; match: boolean }[];
  /** The first match, for jumping to it in the editor. */
  firstMatch: string;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Notes containing every word of the query (case-insensitive), the most matches first. */
export function searchNotes(query: string, notes: Note[], folders: Folder[]): SearchResult[] {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const any = new RegExp(words.map(escapeRegExp).join('|'), 'gi');
  const folderName = new Map(folders.map((f) => [f.id, f.name]));

  const results: SearchResult[] = [];
  for (const note of notes) {
    // A non-Markdown note's name isn't in its text, so it's searched as well. A sketch's text is stroke
    // data, so only its name is.
    const body = typeOf(note) === 'sketch' ? '' : note.content;
    const text = `${body}\n${note.title ?? ''}`.toLowerCase();
    if (!words.every((w) => text.includes(w.toLowerCase()))) continue;
    const found = [...body.matchAll(any)];
    const first = found[0];
    results.push({
      note,
      title: noteTitle(note),
      path: pathTo(folders, note.folderId).reverse().map((id) => folderName.get(id)).join(' / '),
      matches: Math.max(found.length, 1),
      // Matched only by name: the note's opening line stands in for a snippet.
      snippet: first ? snippetAround(body, first.index ?? 0, any) : [{ text: body ? body.split('\n')[0].slice(0, 90) : 'Sketch', match: false }],
      firstMatch: first?.[0] ?? '',
    });
  }
  return results.sort((a, b) => b.matches - a.matches || b.note.updatedAt - a.note.updatedAt);
}

/** The line containing `index`, trimmed to about 90 characters around it, split into matched and plain parts. */
function snippetAround(content: string, index: number, pattern: RegExp) {
  const lineStart = content.lastIndexOf('\n', index - 1) + 1;
  const lineEnd = content.indexOf('\n', index);
  let line = content.slice(lineStart, lineEnd === -1 ? undefined : lineEnd);
  let offset = index - lineStart;
  if (offset > 40) {
    line = '…' + line.slice(offset - 30);
    offset = 31;
  }
  if (line.length > 90) line = line.slice(0, 90) + '…';
  // Drop markdown markers at the start of the line (headings, list bullets, quotes) for readability.
  line = line.replace(/^(#{1,6}|[-*+]|\d+\.|>)\s+(\[[ x]\]\s+)?/, '');

  const parts: { text: string; match: boolean }[] = [];
  let last = 0;
  for (const m of line.matchAll(new RegExp(pattern.source, 'gi'))) {
    if (m.index! > last) parts.push({ text: line.slice(last, m.index), match: false });
    parts.push({ text: m[0], match: true });
    last = m.index! + m[0].length;
  }
  if (last < line.length) parts.push({ text: line.slice(last), match: false });
  return parts;
}
