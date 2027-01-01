import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { useViewportTiers } from '../hooks/useViewportTiers';

const pageSize = 64;

/** Window the DOM, never the underlying series. Cells come from the source row. */
export function ReadingTable<T>({
  label,
  caption = label,
  rows,
  columns,
  tableClass = '',
}: {
  label: string;
  caption?: string;
  rows: readonly T[];
  columns: readonly {
    title: string;
    read: (row: T, index: number) => ReactNode;
  }[];
  tableClass?: string;
}) {
  const viewport = useViewportTiers();
  const [selected, select] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const last = Math.max(0, Math.ceil(rows.length / pageSize) - 1);
  const page = Math.min(selected, last);
  const start = page * pageSize;
  const end = Math.min(start + pageSize, rows.length);
  const canToggleDensity = rows.length > 8;
  const progressPct =
    last > 0 ? Math.round(((page + 1) / (last + 1)) * 100) : 100;

  const handlePagesKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft' && page > 0) {
      event.preventDefault();
      select(page - 1);
    } else if (event.key === 'ArrowRight' && page < last) {
      event.preventDefault();
      select(page + 1);
    } else if (event.key === 'Home' && page > 0) {
      event.preventDefault();
      select(0);
    } else if (event.key === 'End' && page < last) {
      event.preventDefault();
      select(last);
    }
  };

  return (
    <div
      {...viewport}
      className="reading-table"
      data-row-count={rows.length}
      data-page={page + 1}
      data-expanded={expanded ? 'true' : undefined}
    >
      {(last > 0 || canToggleDensity) && (
        <div className="reading-table-toolbar">
          {last > 0 && (
            <div
              role="group"
              aria-label={label + '分页'}
              className="reading-pages"
              onKeyDown={handlePagesKeyDown}
            >
              <button type="button" onClick={() => select(0)} disabled={!page}>
                首页
              </button>
              <button
                type="button"
                onClick={() => select(page - 1)}
                disabled={!page}
              >
                上一页
              </button>
              <span aria-live="polite">
                第 {start + 1}–{end} 行，共 {rows.length} 行
              </span>
              <span className="reading-page-capsule" aria-hidden="true">
                <span>
                  页 {page + 1}/{last + 1}
                </span>
                <span className="reading-page-bar">
                  <i style={{ width: `${progressPct}%` }} />
                </span>
              </span>
              <button
                type="button"
                onClick={() => select(page + 1)}
                disabled={page === last}
              >
                下一页
              </button>
              <button
                type="button"
                onClick={() => select(last)}
                disabled={page === last}
              >
                末页
              </button>
            </div>
          )}
          {canToggleDensity && (
            <button
              type="button"
              className="reading-density-btn"
              aria-expanded={expanded}
              onClick={() => setExpanded((prev) => !prev)}
            >
              {expanded ? '收起台账' : '展开台账'}
            </button>
          )}
        </div>
      )}
      {!rows.length ? (
        <p role="status">{label}暂无读数。</p>
      ) : (
        <div
          className="result-table-wrap"
          role="region"
          aria-label={label}
          tabIndex={0}
        >
          <table className={`result-table ${tableClass}`}>
            <caption>{caption}</caption>
            <thead>
              <tr>
                {columns.map((column) => (
                  <th key={column.title} scope="col">
                    {column.title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(start, end).map((row, i) => (
                <tr key={start + i}>
                  {columns.map(({ title, read }, j) => {
                    const value = read(row, start + i) ?? '不可用';
                    return j === 0 ? (
                      <th key={title} scope="row">
                        {value}
                      </th>
                    ) : (
                      <td key={title}>{value}</td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
