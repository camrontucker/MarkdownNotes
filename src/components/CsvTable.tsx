import { useMemo, useState } from 'react';
import type { CsvData } from '../csv';
import { useStoredBoolean } from '../storage';
import { Icon } from './Icon';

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

/** A CSV note as a table: sort by a column (click its heading), filter rows by text, and switch the header row on or off. */
export function CsvTable({ data }: { data: CsvData | { error: string } | null }) {
  const [hasHeader, setHasHeader] = useStoredBoolean('mdnotes.csvHeader', true);
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null);
  const [filter, setFilter] = useState('');

  const view = useMemo(() => {
    if (!data || 'error' in data) return null;
    const width = Math.max(0, ...data.rows.map((r) => r.length));
    const header = hasHeader ? data.rows[0] ?? [] : [];
    let body = (hasHeader ? data.rows.slice(1) : data.rows).map((cells, i) => ({ cells, n: i + 1 }));
    const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length) body = body.filter((r) => words.every((w) => r.cells.some((c) => c.toLowerCase().includes(w))));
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
  }, [data, hasHeader, filter, sort]);

  if (!data) return <p className="json-empty">Empty. Type or paste CSV in the editor, one row per line.</p>;
  if ('error' in data) {
    return (
      <div className="json-error">
        <strong>Not valid CSV</strong>
        <span>{data.error}</span>
      </div>
    );
  }
  if (!view) return null;

  const total = data.rows.length - (hasHeader ? 1 : 0);
  const shown = view.body.slice(0, MAX_ROWS);
  const columnName = (i: number) => (hasHeader && view.header[i]?.trim()) || `Column ${i + 1}`;

  function toggleSort(col: number) {
    setSort((s) => (s?.col !== col ? { col, dir: 1 } : s.dir === 1 ? { col, dir: -1 } : null));
  }

  return (
    <div className="csv-view">
      <div className="json-bar">
        <input className="csv-filter" type="search" placeholder="Filter rows" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <label className="csv-option">
          <input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} />
          Header row
        </label>
        <span className="csv-meta">
          {view.body.length === total ? `${total} rows` : `${view.body.length} of ${total} rows`} · {view.width} columns · {NAMES[data.delimiter] ?? data.delimiter}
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
              {Array.from({ length: view.width }, (_, i) => (
                <th key={i} onClick={() => toggleSort(i)} title="Sort by this column" aria-sort={sort?.col === i ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                  <span>{columnName(i)}</span>
                  {sort?.col === i && <span className={`csv-sort ${sort.dir === -1 ? 'desc' : ''}`}><Icon name="chevron-down" /></span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.n}>
                <td className="csv-rownum">{r.n}</td>
                {Array.from({ length: view.width }, (_, i) => (
                  <td key={i} className={r.cells[i] === undefined ? 'missing' : ''}>{r.cells[i] ?? ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {view.body.length > MAX_ROWS && <p className="csv-more">Showing the first {MAX_ROWS} rows. Filter to find others.</p>}
      </div>
    </div>
  );
}
