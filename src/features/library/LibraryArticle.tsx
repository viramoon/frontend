import { useState } from 'react';
import type { LibraryDocument } from '../../api/generated/types.gen';

function InlineTable({
  rows,
  heading,
  match,
}: {
  rows: string[][];
  heading: string;
  match: (text: string) => boolean;
}) {
  const [page, setPage] = useState(0);
  const visible = rows
    .slice(1)
    .map((row, i) => ({ row, line: i + 2 }))
    .filter((x) => match(x.row.join(' ')));
  const size = 25;
  if (!visible.length && !match(rows[0].join(' '))) return null;
  return (
    <>
      <div
        className="lib-scroll"
        role="region"
        tabIndex={0}
        aria-label={heading + '数据'}
      >
        <table>
          <thead>
            <tr>
              <th scope="col">文内行</th>
              {rows[0].map((x, i) => (
                <th scope="col" key={i}>
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible
              .slice(page * size, (page + 1) * size)
              .map(({ row, line }) => (
                <tr key={line}>
                  <th scope="row">{line}</th>
                  {row.map((x, j) => (
                    <td key={j}>{x}</td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {visible.length > size && (
        <div className="lib-page">
          <span>
            {page + 1} / {Math.ceil(visible.length / size)} 页
          </span>
          <div>
            <button
              type="button"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              文内表上一页
            </button>
            <button
              type="button"
              disabled={(page + 1) * size >= visible.length}
              onClick={() => setPage(page + 1)}
            >
              文内表下一页
            </button>
          </div>
        </div>
      )}
    </>
  );
}
export function Article({ doc }: { doc: LibraryDocument }) {
  const [large, setLarge] = useState(false);
  const [search, setSearch] = useState('');
  const terms = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const match = (value: string) =>
    terms.every((t) => value.toLowerCase().includes(t));
  const sections = doc.sections
    .map((s, i) => ({ s, i }))
    .filter(
      ({ s }) =>
        match(s.heading) ||
        s.body.split('\n').some(match) ||
        s.table.some((row) => match(row.join(' '))),
    );
  return (
    <article className={large ? 'lib-article lib-large' : 'lib-article'}>
      <div className="lib-reading">
        <details>
          <summary>文章目录</summary>
          {sections.map(({ s, i }) => (
            <button
              key={i}
              type="button"
              onClick={(e) => {
                e.currentTarget.closest('details')?.removeAttribute('open');
                const to = document.getElementById('lib-section-' + i);
                to?.focus({ preventScroll: true });
                to?.scrollIntoView?.({ block: 'start' });
              }}
            >
              {i + 1} · {s.heading}
            </button>
          ))}
        </details>
        <button
          type="button"
          aria-pressed={large}
          onClick={() => setLarge(!large)}
        >
          {large ? '标准字号' : '放大正文'}
        </button>
      </div>
      <label className="lib-query">
        检索正文与文内表
        <input
          type="search"
          autoComplete="off"
          maxLength={120}
          value={search}
          placeholder="按段落或表格行查找"
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      {terms.length > 0 && (
        <p role="status">匹配 {sections.length} 节 · 保留原节号和行号</p>
      )}
      {sections.map(({ s, i }) => {
        const showAll = match(s.heading);
        return (
          <section key={i}>
            <h3 id={'lib-section-' + i} tabIndex={-1}>
              <small>第 {i + 1} 节</small>
              {s.heading}
            </h3>
            {s.body.split('\n').map((p, k) =>
              p.trim() && (showAll || match(p)) ? (
                <p key={k}>
                  <small
                    aria-label={'第 ' + (i + 1) + ' 节第 ' + (k + 1) + ' 段'}
                  >
                    {i + 1}.{k + 1}
                  </small>
                  <span>{p}</span>
                </p>
              ) : null,
            )}
            {s.table.length > 0 && (
              <InlineTable
                key={search}
                heading={s.heading}
                rows={s.table}
                match={showAll ? () => true : match}
              />
            )}
          </section>
        );
      })}
    </article>
  );
}
