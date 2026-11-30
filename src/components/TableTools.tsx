import { Icon } from './Icon';

interface TableToolsProps {
  /** The hovered cell; new rows and columns are inserted after its row and column. */
  cell: HTMLTableCellElement;
  onEdit: () => void;
}

/** Changes the table around a cell and returns the cell to put the caret in, if any. */
type Change = (cell: HTMLTableCellElement) => HTMLTableCellElement | undefined;

function addRowAfter(cell: HTMLTableCellElement): HTMLTableCellElement {
  const row = cell.parentElement as HTMLTableRowElement;
  const table = row.closest('table')!;
  const inHeader = row.parentElement?.nodeName === 'THEAD';
  const section = inHeader ? (table.tBodies[0] ?? table.createTBody()) : (row.parentElement as HTMLTableSectionElement);
  const added = section.insertRow(inHeader ? 0 : row.sectionRowIndex + 1);
  for (let i = 0; i < row.cells.length; i++) added.insertCell();
  return added.cells[cell.cellIndex];
}

function addColumnAfter(cell: HTMLTableCellElement): HTMLTableCellElement {
  const index = cell.cellIndex + 1;
  const table = cell.closest('table')!;
  for (const row of table.rows) {
    const inHeader = row.parentElement?.nodeName === 'THEAD';
    const added = document.createElement(inHeader ? 'th' : 'td');
    if (inHeader) added.textContent = `Header ${index + 1}`;
    row.insertBefore(added, row.cells[index] ?? null);
  }
  return table.rows[0].cells[index];
}

/** Removes the cell's row and returns a neighbouring cell for the caret. */
function deleteRow(cell: HTMLTableCellElement): HTMLTableCellElement | undefined {
  const row = cell.parentElement as HTMLTableRowElement;
  const table = row.closest('table')!;
  const neighbour = table.rows[row.rowIndex + 1] ?? table.rows[row.rowIndex - 1];
  row.remove();
  return neighbour?.cells[cell.cellIndex];
}

/** Removes the cell's column and returns a neighbouring cell for the caret. */
function deleteColumn(cell: HTMLTableCellElement): HTMLTableCellElement | undefined {
  const index = cell.cellIndex;
  const row = cell.parentElement as HTMLTableRowElement;
  for (const r of cell.closest('table')!.rows) r.cells[index]?.remove();
  return row.cells[index] ?? row.cells[index - 1];
}

function placeCaret(cell: HTMLTableCellElement | undefined) {
  if (!cell) return;
  const range = document.createRange();
  range.selectNodeContents(cell);
  getSelection()?.removeAllRanges();
  getSelection()?.addRange(range);
}

/**
 * Buttons around the hovered cell: "+" on the left/top edges inserts a row below / column to the
 * right; "×" on the right/bottom edges deletes its row / column.
 */
export function TableTools({ cell, onEdit }: TableToolsProps) {
  const table = cell.closest('table');
  const pane = cell.closest<HTMLElement>('.preview-pane');
  const preview = cell.closest<HTMLElement>('.markdown-preview');
  if (!cell.isConnected || !table || !pane || !preview) return null;
  const paneRect = pane.getBoundingClientRect();
  const tableRect = table.getBoundingClientRect();
  const cellRect = cell.getBoundingClientRect();
  const x = (clientX: number) => clientX - paneRect.left + pane.scrollLeft;
  const y = (clientY: number) => clientY - paneRect.top + pane.scrollTop;

  const inHeader = cell.parentElement?.parentElement?.nodeName === 'THEAD';
  const onlyColumn = (cell.parentElement as HTMLTableRowElement).cells.length === 1;

  const tools: { title: string; icon: 'plus' | 'x'; left: number; top: number; change: Change; hidden?: boolean }[] = [
    { title: 'Insert row below', icon: 'plus', left: x(tableRect.left) - 22, top: y(cellRect.bottom) - 10, change: addRowAfter },
    { title: 'Insert column to the right', icon: 'plus', left: x(cellRect.right) - 10, top: y(tableRect.top) - 22, change: addColumnAfter },
    // Markdown tables always need a header row, so it can't be deleted.
    {
      title: 'Delete row',
      icon: 'x',
      left: x(tableRect.right) + 2,
      top: y((cellRect.top + cellRect.bottom) / 2) - 10,
      change: deleteRow,
      hidden: inHeader,
    },
    {
      title: 'Delete column',
      icon: 'x',
      left: x((cellRect.left + cellRect.right) / 2) - 10,
      top: y(tableRect.bottom) + 2,
      change: deleteColumn,
      hidden: onlyColumn,
    },
  ];

  const edit = (change: Change) => {
    // Focus first so the preview isn't re-rendered underneath the DOM change.
    preview.focus();
    placeCaret(change(cell));
    onEdit();
  };

  return (
    <div className="table-tools">
      {tools
        .filter((tool) => !tool.hidden)
        .map((tool) => (
          <button
            key={tool.title}
            title={tool.title}
            className={tool.icon === 'x' ? 'delete' : undefined}
            style={{ left: tool.left, top: tool.top }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => edit(tool.change)}
          >
            <Icon name={tool.icon} />
          </button>
        ))}
    </div>
  );
}
