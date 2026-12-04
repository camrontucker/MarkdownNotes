import type { NoteType } from './types';

const HEADING_MARK = /^#+\s*/;

/** The kinds of note, in menu order. */
export const NOTE_TYPES = [
  { id: 'markdown', label: 'Markdown', icon: 'markdown' },
  { id: 'json', label: 'JSON', icon: 'braces' },
  { id: 'yaml', label: 'YAML', icon: 'list-tree' },
  { id: 'xml', label: 'XML', icon: 'code' },
  { id: 'csv', label: 'CSV', icon: 'table' },
  { id: 'text', label: 'Plain text', icon: 'file-text' },
  // A whole-page drawing: its text is stroke data (see sketch.ts), so it doesn't turn into the text kinds.
  { id: 'sketch', label: 'Sketch', icon: 'pencil' },
] as const satisfies readonly { id: NoteType; label: string; icon: string }[];

/** The fields that decide a note's name and kind. */
export interface Titled {
  content: string;
  type?: NoteType;
  title?: string;
}

export const typeOf = (note: { type?: NoteType }): NoteType => note.type ?? 'markdown';
export const typeInfo = (type: NoteType) => NOTE_TYPES.find((t) => t.id === type) ?? NOTE_TYPES[0];

/** A Markdown note's name is its first line; other kinds keep their name separately. */
export function noteTitle(note: Titled): string {
  return typeOf(note) === 'markdown' ? titleOf(note.content) : note.title?.trim() || 'Untitled';
}

export function noteInitial(note: Titled): string {
  return noteTitle(note).charAt(0).toUpperCase();
}

/** The change that renames a note: Markdown rewrites its heading, other kinds set the name. */
export function renamed(note: Titled, name: string): Partial<Titled> {
  return typeOf(note) === 'markdown' ? { content: withTitle(note.content, name) } : { title: name };
}

/** What a new note of each kind starts as. */
export function starterContent(type: NoteType): string {
  if (type === 'markdown') return '# Untitled\n\n';
  if (type === 'json') return '{\n  \n}\n';
  // The others start empty; their previews offer a way to begin.
  return '';
}

export function titleOf(content: string): string {
  const firstLine = content.split('\n').find((line) => line.trim()) ?? '';
  return firstLine.trim().replace(HEADING_MARK, '').slice(0, 80) || 'Untitled';
}

export function withTitle(content: string, title: string): string {
  const lines = content.split('\n');
  const first = lines.findIndex((line) => line.trim());
  const mark = first === -1 ? null : lines[first].match(HEADING_MARK);
  if (!mark) return `# ${title}\n\n${content}`;
  lines[first] = mark[0] + title;
  return lines.join('\n');
}
