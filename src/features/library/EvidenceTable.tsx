import { Fragment, useMemo, useState } from 'react';
import type { LibraryTable } from '../../api/generated/types.gen';
import { RateHistory } from './RateHistory';

const size = 15;

function Cell({ value }: { value: string }) {
  if (!value.trim()) return <span className="lib-empty">—</span>;
  if (/^https:\/\/(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s\\]*$/i.test(value)) {
    return (
      <a href={value} rel="noopener noreferrer" target="_blank">
        {new URL(value).hostname}
      </a>
    );
  }
  if (/^(盈利|命中|相容|未中|亏损|待到期|待核对|待核验)$/.test(value))
    return <strong data-result={value}>{value}</strong>;
  return <>{value}</>;
}

function Records({ table, rows }: { table: LibraryTable; rows: string[][] }) {
  const [page, setPage] = useState(0);
  const [expanded, expand] = useState<number | null>(null);
  const start = page * size;
  const visible = rows.slice(start, start + size);
  const short = table.columns.slice(0, 6);
  const pages = Math.ceil(rows.length / size);
  return (
    <>
      <div className="lib-page">
        <span role="status">
          {rows.length} / {table.rows.length} 条记录
        </span>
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
                {short.map((c) => (
                  <th scope="col" key={c}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((row, i) => {
                const index = start + i;
                const open = expanded === index;
                return (
                  <Fragment key={index}>
                    <tr aria-selected={open}>
                      <td>
                        <button
                          type="button"
                          aria-expanded={open}
                          aria-label={
                            (open ? '收起' : '展开') +
                            '第 ' +
                            (index + 1) +
                            ' 条'
                          }
                          onClick={() => expand(open ? null : index)}
                        >
                          {open ? '收起' : '详情'}
                        </button>
                      </td>
                      {short.map((c, k) => (
                        <td data-label={c} key={c}>
                          <Cell value={row[k]} />
                        </td>
                      ))}
                    </tr>
                    {open && (
                      <tr className="lib-detail">
                        <td colSpan={short.length + 1}>
                          <dl>
                            {table.columns.map((c, k) => (
                              <div key={c}>
                                <dt>{c}</dt>
                                <dd>
                                  <Cell value={row[k]} />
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

function day(s: string) {
  return /^\d{4}-\d{2}-\d{2}/.exec(s)?.[0] ?? '';
}

export function EvidenceTable({ table }: { table: LibraryTable }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  const [ascending, order] = useState(false);
  const group = table.columns.indexOf(table.category_column ?? '');
  const date = table.columns.indexOf(table.date_column ?? '');
  const categories = useMemo(
    () =>
      group < 0
        ? []
        : [...new Set(table.rows.map((row) => row[group]).filter(Boolean))],
    [table, group],
  );
  const rows = useMemo(() => {
    const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const filtered = table.rows.filter((row) => {
      if (category && row[group] !== category) return false;
      if (from || until) {
        const d = day(row[date]);
        if (!d || (from && d < from) || (until && d > until)) return false;
      }
      if (!terms.length) return true;
      const haystack = row.join(' ').toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
    if (date >= 0)
      filtered.sort((a, b) => {
        const missing = Number(!day(a[date])) - Number(!day(b[date]));
        return missing || (ascending ? 1 : -1) * a[date].localeCompare(b[date]);
      });
    return filtered;
  }, [table, query, category, from, until, group, date, ascending]);
  const reset = () => {
    setQuery('');
    setCategory('');
    setFrom('');
    setUntil('');
    order(false);
  };
  const invalid = Boolean(from && until && from > until);
  const filters = JSON.stringify([query, category, from, until, ascending]);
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
        {group >= 0 && (
          <label>
            {table.category_column}
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">全部</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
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
            <RateHistory table={table} rows={rows} date={date} group={group} />
          )}
          <Records key={filters} table={table} rows={rows} />
        </>
      )}
    </>
  );
}
