import { Icon } from './Icon';

interface TableToolsProps {
  /** The hovered cell; new rows and columns are inserted after its row and column. */
  cell: HTMLTableCellElement;
  onEdit: () => void;
}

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

function selectCellContents(cell: HTMLTableCellElement) {
  const range = document.createRange();
  range.selectNodeContents(cell);
  getSelection()?.removeAllRanges();
  getSelection()?.addRange(range);
}

/** "+" buttons on the hovered cell's row (left edge) and column (top edge) for inserting after them. */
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

  const edit = (change: (cell: HTMLTableCellElement) => HTMLTableCellElement) => {
    // Focus first so the preview isn't re-rendered underneath the DOM change.
    preview.focus();
    selectCellContents(change(cell));
    onEdit();
  };

  return (
    <div className="table-tools">
      <button
        title="Insert row below"
        style={{ left: x(tableRect.left) - 22, top: y(cellRect.bottom) - 10 }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => edit(addRowAfter)}
      >
        <Icon name="plus" />
      </button>
      <button
        title="Insert column to the right"
        style={{ left: x(cellRect.right) - 10, top: y(tableRect.top) - 22 }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => edit(addColumnAfter)}
      >
        <Icon name="plus" />
      </button>
    </div>
  );
}
