const HEADING_MARK = /^#+\s*/;
const LINE_MARK = /^([#>]+|[-*+]( \[[ x]\])?|\d+\.)\s*/;

function textLines(content: string): string[] {
  return content
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

export function titleOf(content: string): string {
  return textLines(content)[0]?.replace(HEADING_MARK, '').slice(0, 80) || 'Untitled';
}

export function previewOf(content: string): string {
  return textLines(content)[1]?.replace(LINE_MARK, '').slice(0, 80) ?? '';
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
