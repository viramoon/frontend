import { Fragment, useMemo, useState } from 'react';
import type {
  LibrarySource,
  LibraryTable,
  LibraryColumn,
} from '../../api/generated/types.gen';
import { missingCell, region } from '../../api/libraryWeb';
import { RateHistory } from './RateHistory';
import { choiceLabels, observationDay } from './tableValues';

const size = 15;

function Cell({ value, column }: { value: string; column?: LibraryColumn }) {
  if (missingCell(value, column))
    return (
      <span className="lib-empty">
        {value.trim() ? value : '—'}
        <small>（缺失）</small>
      </span>
    );
  if (/^(盈利|命中|相容|未中|亏损|待到期|待核对|待核验)$/.test(value))
    return <strong data-result={value}>{value}</strong>;
  return <>{value}</>;
}

function Records({
  table,
  rows,
  source,
  positions,
}: {
  table: LibraryTable;
  rows: string[][];
  source?: LibrarySource;
  positions: Map<string[], number>;
}) {
  const [page, setPage] = useState(0);
  const [all, setAll] = useState(false);
  const [expanded, expand] = useState<number | null>(null);
  const start = page * size;
  const visible = rows.slice(start, start + size);
  const short = all ? table.columns : table.columns.slice(0, 6);
  const pages = Math.ceil(rows.length / size);
  return (
    <>
      <div className="lib-page">
        <span role="status">
          {rows.length} / {table.rows.length} 条记录
        </span>
        {table.columns.length > 6 && (
          <button type="button" aria-pressed={all} onClick={() => setAll(!all)}>
            {all ? '收起扩展列' : '展开全部列'}
          </button>
        )}
        {pages > 1 && (
          <div>
            <button
              type="button"
              disabled={!page}
              onClick={() => {
                expand(null);
                setPage(page - 1);
              }}
            >
              上一页
            </button>
            <span>
              {page + 1} / {pages}
            </span>
            <button
              type="button"
              disabled={page + 1 >= pages}
              onClick={() => {
                expand(null);
                setPage(page + 1);
              }}
            >
              下一页
            </button>
          </div>
        )}
      </div>
      {rows.length === 0 ? (
        <p>没有匹配记录。</p>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-label={table.title + '明细'}
          className="lib-scroll lib-data"
        >
          <table>
            <thead>
              <tr>
                <th scope="col">全部字段</th>
                {short.map((c, k) => (
                  <th scope="col" key={c}>
                    {c}
                    {source && source.columns[k].label !== c && (
                      <small>原列 · {source.columns[k].label}</small>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((row, i) => {
                const index = start + i;
                const open = expanded === index;
                const position = positions.get(row);
                return (
                  <Fragment key={index}>
                    <tr aria-selected={open}>
                      <td>
                        <button
                          type="button"
                          aria-expanded={open}
                          aria-label={
                            source
                              ? (open ? '收起' : '展开') +
                                '原表第 ' +
                                position +
                                ' 行'
                              : (open ? '收起' : '展开') +
                                '第 ' +
                                (index + 1) +
                                ' 条'
                          }
                          onClick={() => expand(open ? null : index)}
                        >
                          {open ? '收起' : '详情'}
                        </button>
                        {source && <small>原表第 {position} 行</small>}
                      </td>
                      {short.map((c, k) => (
                        <td data-label={c} key={c}>
                          <Cell value={row[k]} column={source?.columns[k]} />
                        </td>
                      ))}
                    </tr>
                    {open && (
                      <tr className="lib-detail">
                        <td colSpan={short.length + 1}>
                          <dl>
                            {table.columns.map((c, k) => (
                              <div key={c}>
                                <dt>
                                  {c}
                                  {source && (
                                    <small>
                                      原列 · {source.columns[k].label} ·{' '}
                                      {source.columns[k].unit}
                                    </small>
                                  )}
                                </dt>
                                <dd>
                                  <Cell
                                    value={row[k]}
                                    column={source?.columns[k]}
                                  />
                                </dd>
                              </div>
                            ))}
                          </dl>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function EvidenceTable({
  table,
  source,
}: {
  table: LibraryTable;
  source?: LibrarySource;
}) {
  const [query, setQuery] = useState('');
  const [line, setLine] = useState('');
  const [category, setCategory] = useState('');
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  const [ascending, order] = useState(false);
  const group = table.columns.indexOf(table.category_column ?? '');
  const date = table.columns.indexOf(table.date_column ?? '');
  const first = source ? (region(source.locator)?.first ?? 1) : 1;
  const positions = useMemo(
    () => new Map(table.rows.map((r, i) => [r, first + i])),
    [table, first],
  );
  const categories = useMemo(
    () =>
      group < 0
        ? []
        : [...new Set(table.rows.map((row) => row[group]).filter(Boolean))],
    [table, group],
  );
  const categoryLabels = useMemo(
    () => choiceLabels(categories, '类别'),
    [categories],
  );
  // Parse each distinct source value once for sorting, filtering and plots.
  // Invalid values remain visible without a range and sort after real days.
  const days = useMemo(() => {
    const parsed = new Map<string, string | undefined>();
    if (date >= 0) {
      for (const row of table.rows) {
        const raw = row[date];
        if (!parsed.has(raw))
          parsed.set(raw, observationDay(raw, source?.columns[date]));
      }
    }
    return parsed;
  }, [table, date, source]);
  const rows = useMemo(() => {
    const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const filtered = table.rows.filter((row) => {
      if (line && String(positions.get(row)) !== line) return false;
      if (group >= 0 && category && row[group] !== category) return false;
      if (date >= 0 && (from || until)) {
        const d = days.get(row[date]);
        if (!d || (from && d < from) || (until && d > until)) return false;
      }
      if (!terms.length) return true;
      const haystack = row.join(' ').toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
    if (date >= 0)
      filtered.sort((a, b) => {
        const left = days.get(a[date]);
        const right = days.get(b[date]);
        if (!left || !right) return Number(!left) - Number(!right);
        return (
          (ascending ? 1 : -1) *
          (left.localeCompare(right) || a[date].localeCompare(b[date]))
        );
      });
    return filtered;
  }, [
    table,
    query,
    category,
    from,
    until,
    group,
    date,
    ascending,
    line,
    positions,
    days,
  ]);
  const reset = () => {
    setQuery('');
    setLine('');
    setCategory('');
    setFrom('');
    setUntil('');
    order(false);
  };
  const invalid = Boolean(from && until && from > until);
  const filters = JSON.stringify([
    query,
    category,
    from,
    until,
    ascending,
    line,
  ]);
  return (
    <>
      <p className="lib-description">{table.description}</p>
      <div className="lib-tools">
        <label className="lib-search">
          查找记录
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            type="search"
            placeholder="标的、观点或结果"
            autoComplete="off"
          />
        </label>
        {source && (
          <label>
            原表行号
            <input
              inputMode="numeric"
              maxLength={8}
              autoComplete="off"
              placeholder={first + ' – ' + (first + table.rows.length - 1)}
              value={line}
              onChange={(e) => setLine(e.target.value.trim())}
            />
          </label>
        )}
        {group >= 0 && (
          <label>
            {table.category_column}
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">全部</option>
              {categories.map((c, i) => (
                <option key={c} value={c}>
                  {categoryLabels[i]}
                </option>
              ))}
            </select>
          </label>
        )}
        {date >= 0 && (
          <>
            <label>
              {table.date_column}起
              <input
                value={from}
                type="date"
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label>
              {table.date_column}止
              <input
                value={until}
                type="date"
                onChange={(e) => setUntil(e.target.value)}
              />
            </label>
            <button type="button" onClick={() => order(!ascending)}>
              {ascending ? '从早到晚' : '从晚到早'}
            </button>
          </>
        )}
        <button type="button" onClick={reset}>
          重置
        </button>
      </div>
      {invalid ? (
        <p role="alert">开始日期应早于或等于结束日期。</p>
      ) : (
        <>
          {date >= 0 && (
            <RateHistory
              table={table}
              rows={rows}
              date={date}
              group={group}
              days={days}
              columns={source?.columns}
            />
          )}
          <Records
            key={filters}
            table={table}
            rows={rows}
            positions={positions}
            source={source}
          />
        </>
      )}
    </>
  );
}
