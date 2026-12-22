import { useRef, useState } from 'react';
import type {
  LibraryDocument,
  LibraryTable,
  LibraryKind,
  ResearchLibrary,
} from '../../api/generated/types.gen';
import { EvidenceTable } from './EvidenceTable';
import './library.css';

type Entry = LibraryDocument | LibraryTable;
const kinds = { strategy: '策略研究', kol: 'KOL 战绩' } as const;
const allKinds: LibraryKind[] = ['strategy', 'kol'];

function Article({ doc }: { doc: LibraryDocument }) {
  const [large, setLarge] = useState(false);
  return (
    <article className={large ? 'lib-article lib-large' : 'lib-article'}>
      <div className="lib-reading">
        <details>
          <summary>文章目录</summary>
          {doc.sections.map((section, i) => (
            <button
              key={i}
              type="button"
              onClick={(event) => {
                event.currentTarget.closest('details')?.removeAttribute('open');
                const to = document.getElementById('lib-section-' + i);
                to?.focus({ preventScroll: true });
                to?.scrollIntoView({ block: 'start' });
              }}
            >
              {section.heading}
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
      {doc.sections.map((section, i) => (
        <section key={i}>
          <h3 id={'lib-section-' + i} tabIndex={-1}>
            {section.heading}
          </h3>
          {section.body
            .split('\n')
            .map((p, k) => p.trim() && <p key={k}>{p}</p>)}
          {section.table.length > 0 && (
            <div
              role="region"
              aria-label={section.heading + '数据'}
              tabIndex={0}
              className="lib-scroll"
            >
              <table>
                <thead>
                  <tr>
                    {section.table[0].map((x, j) => (
                      <th scope="col" key={j}>
                        {x}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {section.table.slice(1).map((row, k) => (
                    <tr key={k}>
                      {row.map((x, j) =>
                        j === 0 ? (
                          <th scope="row" key={j}>
                            {x}
                          </th>
                        ) : (
                          <td key={j}>{x}</td>
                        ),
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </article>
  );
}

function Item({ entry }: { entry: Entry }) {
  return (
    <>
      <div className="lib-overline">
        <span>
          {kinds[entry.kind]} / {'sections' in entry ? '研究文档' : '数据表'}
        </span>
        <a href={entry.source_url} target="_blank" rel="noopener noreferrer">
          {'sections' in entry ? '查看原文档' : '打开原表'}
        </a>
      </div>
      <h2>{entry.title}</h2>
      {'sections' in entry ? (
        <Article doc={entry} />
      ) : (
        <EvidenceTable table={entry} />
      )}
    </>
  );
}

interface ReaderProps {
  library: ResearchLibrary;
  selected: string | null;
  select: (id: string) => void;
  refresh?: () => void;
  refreshing?: boolean;
}

export function LibraryReader({
  library,
  selected,
  select,
  refresh,
  refreshing,
}: ReaderProps) {
  const entries: Entry[] = [...library.documents, ...library.tables];
  const active = entries.find((t) => t.id === selected) ?? entries[0];
  const content = useRef<HTMLDivElement>(null);
  function open(id: string) {
    select(id);
    content.current?.focus({ preventScroll: true });
    content.current?.scrollIntoView?.({ block: 'start' });
  }
  return (
    <section className="library" aria-labelledby="library-heading">
      <header className="lib-header">
        <div>
          <span className="lib-brand">FERTILE</span>
          <h1 id="library-heading">研究与战绩</h1>
        </div>
        <div className="lib-stamp">
          <div>
            资料截至 <time dateTime={library.as_of}>{library.as_of}</time>
            <small>
              快照生成于 {library.published_at.slice(0, 16).replace('T', ' ')}{' '}
              UTC
            </small>
          </div>
          {refresh && (
            <button type="button" disabled={refreshing} onClick={refresh}>
              {refreshing ? '读取中…' : '重新读取'}
            </button>
          )}
        </div>
      </header>
      {!active ? (
        <p role="status">还没有可供阅读的文档或记录。</p>
      ) : (
        <>
          {selected && selected !== active.id && (
            <p role="status">原链接所指资料已不在当前版本中，正在显示首项。</p>
          )}
          <div className="lib-grid">
            <nav aria-label="资料目录" className="lib-desktop">
              {allKinds.map((k) => {
                const options = entries.filter((t) => t.kind === k);
                return (
                  options.length > 0 && (
                    <div key={k}>
                      <strong>{kinds[k]}</strong>
                      {options.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          aria-current={t === active ? 'page' : undefined}
                          onClick={() => open(t.id)}
                        >
                          <span>{t.title}</span>
                          <small>
                            {'sections' in t ? '文章' : t.rows.length + ' 条'}
                          </small>
                        </button>
                      ))}
                    </div>
                  )
                );
              })}
            </nav>
            <div className="lib-mobile">
              <label>
                阅读内容
                <select
                  value={active.id}
                  onChange={(e) => open(e.target.value)}
                >
                  {allKinds.map((k) => (
                    <optgroup key={k} label={kinds[k]}>
                      {entries
                        .filter((t) => t.kind === k)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              </label>
            </div>
            <div className="lib-content" tabIndex={-1} ref={content}>
              <Item
                entry={active}
                key={active.id + '/' + library.published_at}
              />
            </div>
          </div>
        </>
      )}
    </section>
  );
}
