import { useState } from 'react';

const MAX = 10;

interface TableSizePickerProps {
  onPick: (rows: number, columns: number) => void;
}

/** Hover a grid to choose rows × columns; the first row becomes the header. */
export function TableSizePicker({ onPick }: TableSizePickerProps) {
  const [size, setSize] = useState({ rows: 0, columns: 0 });
  const cells = Array.from({ length: MAX * MAX }, (_, i) => ({ row: Math.floor(i / MAX) + 1, column: (i % MAX) + 1 }));

  return (
    <div className="table-picker" onMouseLeave={() => setSize({ rows: 0, columns: 0 })}>
      <div className="table-picker-label">{size.rows ? `${size.rows} × ${size.columns} table` : 'Choose table size'}</div>
      <div className="table-picker-grid">
        {cells.map(({ row, column }) => (
          <button
            key={`${row}-${column}`}
            className={row <= size.rows && column <= size.columns ? 'selected' : undefined}
            aria-label={`${row} by ${column}`}
            onMouseEnter={() => setSize({ rows: row, columns: column })}
            onFocus={() => setSize({ rows: row, columns: column })}
            onClick={() => onPick(row, column)}
          />
        ))}
      </div>
    </div>
  );
}
