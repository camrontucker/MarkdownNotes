import { useEffect, useMemo, useRef, useState } from 'react';
import type { CsvData } from '../csv';
import { useStoredBoolean } from '../storage';
import { ContextMenu, type MenuAction } from './ContextMenu';
import { Icon } from './Icon';
import { ParseError } from './ParseError';

/** Rows drawn at once; filtering narrows a larger table down. */
const MAX_ROWS = 1000;

const NAMES: Record<string, string> = { ',': 'Comma', '\t': 'Tab', ';': 'Semicolon', '|': 'Pipe' };

/** Compares numbers as numbers and everything else as text, so 9 sorts before 10. */
function compare(a: string, b: string) {
  const x = Number(a.replace(/[,\s$%]/g, ''));
  const y = Number(b.replace(/[,\s$%]/g, ''));
  if (a.trim() && b.trim() && !Number.isNaN(x) && !Number.isNaN(y)) return x - y;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/** The cell being edited: its row in the data (header included) and column, and the text typed so far. */
interface Editing {
  r: number;
  c: number;
  value: string;
}

interface CsvTableProps {
  data: CsvData | { error: string } | null;
  /** Called with the whole table after an edit; the note's text is rewritten from it. None: read only. */
  onEdit?: (rows: string[][]) => void;
  /** Undo / redo the note's last change (the editor's history), for Ctrl+Z in the table. */
  onUndo: () => void;
  onRedo: () => void;
  /** Opens the hidden editor at an error. */
  onEditText?: () => void;
}

/**
 * A CSV note as a table you can edit: click a cell to change it (Enter / Tab move on, Esc cancels),
 * and use the row and column menus, or right-click, to insert or delete. Column headings sort the view;
 * the filter narrows it. Sorting and filtering only change what's shown, never the note.
 */
export function CsvTable({ data, onEdit: edit, onUndo, onRedo, onEditText }: CsvTableProps) {
  // Read only: sorting and filtering still work; nothing changes the note.
  const readOnly = !edit;
  const onEdit = (rows: string[][]) => edit?.(rows);
  const [hasHeader, setHasHeader] = useStoredBoolean('mdnotes.csvHeader', true);
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null);
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState<Editing | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; actions: MenuAction[] } | null>(null);
  const tableRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => (data && 'rows' in data ? data.rows : []), [data]);

  const view = useMemo(() => {
    const width = Math.max(1, ...rows.map((r) => r.length));
    const header = hasHeader ? rows[0] ?? [] : [];
    // `r` is each row's index in the data, so edits land in the right place whatever the sort.
    let body = rows.map((cells, r) => ({ cells, r })).slice(hasHeader ? 1 : 0);
    const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length) body = body.filter((row) => words.every((w) => row.cells.some((c) => c.toLowerCase().includes(w))));
    if (sort) {
      // Blank cells stay at the bottom whichever way the column is sorted.
      const blank = (s: string | undefined) => !s?.trim();
      body = [...body].sort((a, b) => {
        const x = a.cells[sort.col];
        const y = b.cells[sort.col];
        if (blank(x) || blank(y)) return Number(blank(x)) - Number(blank(y));
        return sort.dir * compare(x, y);
      });
    }
    return { width, header, body };
  }, [rows, hasHeader, filter, sort]);

  // Keep the cell being edited in view and focused.
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editing?.r, editing?.c]);

  if (data && 'error' in data) return <ParseError format="CSV" error={data.error} onEditText={onEditText} />;
  if (!data || rows.length === 0) {
    return (
      <div className="json-empty csv-start">
        <p>Empty. Type or paste CSV in the editor, one row per line{readOnly ? '.' : ', or start a table here.'}</p>
        {!readOnly && (
          <button onClick={() => onEdit([['Column 1', 'Column 2'], ['', '']])}>
            <Icon name="table" />
            Start a table
          </button>
        )}
      </div>
    );
  }

  const width = view.width;
  const copy = () => rows.map((r) => [...r]);
  const pad = (r: string[], n: number) => (r.length < n ? [...r, ...Array<string>(n - r.length).fill('')] : r);

  /** Saves the cell being edited; `then` picks the next cell to edit, if any. */
  function commit(next?: { r: number; c: number } | null) {
    if (editing) {
      const current = rows[editing.r]?.[editing.c] ?? '';
      if (editing.value !== current) {
        const all = copy();
        all[editing.r] = pad(all[editing.r] ?? [], editing.c + 1);
        all[editing.r][editing.c] = editing.value;
        onEdit(all);
      }
    }
    setEditing(next ? { ...next, value: rows[next.r]?.[next.c] ?? '' } : null);
  }

  /** The visible rows' data indices, header first when there is one, for moving between cells. */
  const order = [...(hasHeader ? [0] : []), ...view.body.slice(0, MAX_ROWS).map((b) => b.r)];

  function move(e: React.KeyboardEvent, ed: Editing) {
    const i = order.indexOf(ed.r);
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const r = order[i + 1];
      commit(r === undefined ? null : { r, c: ed.c });
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const step = e.shiftKey ? -1 : 1;
      let c = ed.c + step;
      let r = ed.r;
      if (c >= width) [c, r] = [0, order[i + 1]];
      else if (c < 0) [c, r] = [width - 1, order[i - 1]];
      commit(r === undefined ? null : { r, c });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setEditing(null);
    }
  }

  function startEditing(r: number, c: number) {
    if (readOnly || (editing?.r === r && editing.c === c)) return;
    if (editing) commit({ r, c });
    else setEditing({ r, c, value: rows[r]?.[c] ?? '' });
  }

  // Row and column changes, each one edit of the note.
  function insertRow(at: number) {
    const all = copy();
    all.splice(at, 0, Array<string>(width).fill(''));
    onEdit(all);
    setEditing({ r: at, c: 0, value: '' });
  }
  function deleteRow(r: number) {
    const all = copy();
    all.splice(r, 1);
    onEdit(all);
    setEditing(null);
  }
  function insertColumn(at: number) {
    const name = hasHeader ? `Column ${width + 1}` : '';
    onEdit(rows.map((row, r) => {
      const cells = pad(row, at);
      return [...cells.slice(0, at), r === 0 ? name : '', ...cells.slice(at)];
    }));
    if (hasHeader) setEditing({ r: 0, c: at, value: name });
  }
  function deleteColumn(c: number) {
    onEdit(rows.map((row) => row.filter((_, i) => i !== c)));
    setEditing(null);
    setSort((s) => (s?.col === c ? null : s && s.col > c ? { ...s, col: s.col - 1 } : s));
  }

  const rowActions = (r: number): MenuAction[] => readOnly ? [] : [
    { label: 'Insert row above', icon: <Icon name="plus" />, run: () => insertRow(r) },
    { label: 'Insert row below', icon: <Icon name="plus" />, run: () => insertRow(r + 1) },
    { label: 'Delete row', icon: <Icon name="trash" />, danger: true, run: () => deleteRow(r) },
  ];
  const columnActions = (c: number): MenuAction[] => [
    { label: 'Sort ascending', icon: <Icon name="chevron-down" />, run: () => setSort({ col: c, dir: 1 }) },
    { label: 'Sort descending', icon: <Icon name="chevron-down" />, run: () => setSort({ col: c, dir: -1 }) },
    ...(readOnly ? [] : [
      { label: 'Insert column left', icon: <Icon name="plus" />, run: () => insertColumn(c) },
      { label: 'Insert column right', icon: <Icon name="plus" />, run: () => insertColumn(c + 1) },
      { label: 'Delete column', icon: <Icon name="trash" />, danger: true, run: () => deleteColumn(c) },
    ]),
  ];

  function openMenu(e: React.MouseEvent, actions: MenuAction[]) {
    e.preventDefault();
    e.stopPropagation();
    if (!actions.length) return;
    commit();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setMenu({ x: e.type === 'contextmenu' ? e.clientX : rect.left, y: e.type === 'contextmenu' ? e.clientY : rect.bottom + 2, actions });
  }

  function toggleSort(col: number) {
    setSort((s) => (s?.col !== col ? { col, dir: 1 } : s.dir === 1 ? { col, dir: -1 } : null));
  }

  function cell(r: number, c: number, text: string | undefined, header = false) {
    const isEditing = editing?.r === r && editing.c === c;
    if (isEditing) {
      return (
        <textarea
          ref={inputRef}
          className="csv-input"
          rows={Math.max(1, editing.value.split('\n').length)}
          value={editing.value}
          onChange={(e) => setEditing({ ...editing, value: e.target.value })}
          onKeyDown={(e) => move(e, editing)}
          onBlur={() => commit()}
          onClick={(e) => e.stopPropagation()}
          aria-label={header ? `Column ${c + 1} name` : `Row ${r}, column ${c + 1}`}
        />
      );
    }
    return <span className="csv-cell-text">{text ?? ''}</span>;
  }

  const total = rows.length - (hasHeader ? 1 : 0);
  const shown = view.body.slice(0, MAX_ROWS);
  const lastRow = rows.length;

  return (
    <div
      className="csv-view"
      ref={tableRef}
      onKeyDown={(e) => {
        // Undo / redo the note while the table (not a cell) has focus.
        if (editing || !(e.ctrlKey || e.metaKey)) return;
        const key = e.key.toLowerCase();
        const action = key === 'z' && !e.shiftKey ? onUndo : key === 'y' || key === 'z' ? onRedo : null;
        if (!action) return;
        e.preventDefault();
        action();
      }}
      tabIndex={-1}
    >
      <div className="json-bar">
        <input className="csv-filter" type="search" placeholder="Filter rows" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <label
          className="csv-option"
          title={
            hasHeader
              ? 'The first line is shown as the column headings (and renamed by clicking them). Untick to list it as an ordinary row.'
              : 'The first line is listed as an ordinary row. Tick to show it as the column headings instead.'
          }
        >
          <input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} />
          First row is headings
        </label>
        <span className="csv-meta">
          {view.body.length === total ? `${total} rows` : `${view.body.length} of ${total} rows`} · {width} columns · {NAMES[data.delimiter] ?? data.delimiter}
        </span>
      </div>
      {data.ragged.length > 0 && (
        <p className="csv-warning">
          {data.ragged.length === 1 ? 'Line' : 'Lines'} {data.ragged.slice(0, 5).join(', ')}
          {data.ragged.length > 5 ? ` and ${data.ragged.length - 5} more` : ''} {data.ragged.length === 1 ? 'has' : 'have'} a different number of fields than the first row.
        </p>
      )}
      <div className="csv-scroll">
        <table className="csv-table">
          <thead>
            <tr>
              <th className="csv-rownum">#</th>
              {Array.from({ length: width }, (_, c) => (
                <th
                  key={c}
                  aria-sort={sort?.col === c ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                  className={editing?.r === 0 && editing.c === c && hasHeader ? 'editing' : ''}
                  onContextMenu={(e) => openMenu(e, columnActions(c))}
                >
                  <div className="csv-th">
                    {hasHeader ? (
                      <span className="csv-th-name" title={readOnly ? undefined : 'Click to rename'} onClick={() => startEditing(0, c)}>
                        {cell(0, c, view.header[c]?.trim() ? view.header[c] : undefined, true) }
                        {!view.header[c]?.trim() && !(editing?.r === 0 && editing.c === c) && <span className="csv-unnamed">Column {c + 1}</span>}
                      </span>
                    ) : (
                      <span className="csv-th-name">Column {c + 1}</span>
                    )}
                    <button className={`csv-th-btn ${sort?.col === c ? 'active' : ''}`} title="Sort by this column" onClick={() => toggleSort(c)}>
                      <span className={`csv-sort ${sort?.col === c && sort.dir === -1 ? 'desc' : ''}`}>
                        <Icon name="chevron-down" />
                      </span>
                    </button>
                    <button className="csv-th-btn" title="Column options" onClick={(e) => openMenu(e, columnActions(c))}>
                      ⋯
                    </button>
                  </div>
                </th>
              ))}
              <th className="csv-add-col">
                {!readOnly && (
                  <button title="Add a column" onClick={() => insertColumn(width)}>
                    <Icon name="plus" />
                  </button>
                )}
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ cells, r }) => (
              <tr key={r}>
                <td className="csv-rownum" title={readOnly ? undefined : 'Row options'} onClick={(e) => openMenu(e, rowActions(r))} onContextMenu={(e) => openMenu(e, rowActions(r))}>
                  {hasHeader ? r : r + 1}
                </td>
                {Array.from({ length: width }, (_, c) => (
                  <td
                    key={c}
                    className={`${cells[c] === undefined ? 'missing' : ''} ${editing?.r === r && editing.c === c ? 'editing' : ''}`}
                    onClick={() => startEditing(r, c)}
                    onContextMenu={(e) => openMenu(e, [...rowActions(r), ...columnActions(c).slice(2)])}
                  >
                    {cell(r, c, cells[c])}
                  </td>
                ))}
                <td className="csv-add-col" />
              </tr>
            ))}
          </tbody>
        </table>
        {!readOnly && (
          <button className="csv-add-row" onClick={() => insertRow(lastRow)}>
            <Icon name="plus" />
            Add row
          </button>
        )}
        {view.body.length > MAX_ROWS && <p className="csv-more">Showing the first {MAX_ROWS} rows. Filter to find others.</p>}
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} actions={menu.actions} onClose={() => setMenu(null)} />}
    </div>
  );
}
