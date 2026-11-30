const HEADING_MARK = /^#+\s*/;

export function titleOf(content: string): string {
  const firstLine = content.split('\n').find((line) => line.trim()) ?? '';
  return firstLine.trim().replace(HEADING_MARK, '').slice(0, 80) || 'Untitled';
}

export function initialOf(content: string): string {
  return titleOf(content).charAt(0).toUpperCase();
}

export function withTitle(content: string, title: string): string {
  const lines = content.split('\n');
  const first = lines.findIndex((line) => line.trim());
  const mark = first === -1 ? null : lines[first].match(HEADING_MARK);
  if (!mark) return `# ${title}\n\n${content}`;
  lines[first] = mark[0] + title;
  return lines.join('\n');
}
