import { Icon } from './Icon';

interface TableToolsProps {
  table: HTMLTableElement;
  onEdit: () => void;
}

function addRow(table: HTMLTableElement): HTMLTableCellElement {
  const columns = table.rows[0]?.cells.length ?? 1;
  const row = (table.tBodies[0] ?? table.createTBody()).insertRow();
  for (let i = 0; i < columns; i++) row.insertCell();
  return row.cells[0];
}

function addColumn(table: HTMLTableElement): HTMLTableCellElement {
  for (const row of table.rows) {
    const inHeader = row.parentElement?.nodeName === 'THEAD';
    const cell = document.createElement(inHeader ? 'th' : 'td');
    if (inHeader) cell.textContent = `Header ${row.cells.length + 1}`;
    row.appendChild(cell);
  }
  return table.rows[0].cells[table.rows[0].cells.length - 1];
}

function selectCellContents(cell: HTMLTableCellElement) {
  const range = document.createRange();
  range.selectNodeContents(cell);
  getSelection()?.removeAllRanges();
  getSelection()?.addRange(range);
}

/** "+" buttons below and beside a hovered preview table for adding a row or a column. */
export function TableTools({ table, onEdit }: TableToolsProps) {
  const pane = table.closest<HTMLElement>('.preview-pane');
  const preview = table.closest<HTMLElement>('.markdown-preview');
  if (!table.isConnected || !pane || !preview) return null;
  const tableRect = table.getBoundingClientRect();
  const paneRect = pane.getBoundingClientRect();
  const left = tableRect.left - paneRect.left + pane.scrollLeft;
  const top = tableRect.top - paneRect.top + pane.scrollTop;

  const edit = (change: (table: HTMLTableElement) => HTMLTableCellElement) => {
    // Focus first so the preview isn't re-rendered underneath the DOM change.
    preview.focus();
    selectCellContents(change(table));
    onEdit();
  };

  return (
    <div className="table-tools">
      <button
        title="Add row"
        style={{ left: left + tableRect.width / 2 - 10, top: top + tableRect.height + 4 }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => edit(addRow)}
      >
        <Icon name="plus" />
      </button>
      <button
        title="Add column"
        style={{ left: left + tableRect.width + 4, top: top + tableRect.height / 2 - 10 }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => edit(addColumn)}
      >
        <Icon name="plus" />
      </button>
    </div>
  );
}
