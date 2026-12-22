import { useRef, useState, useMemo } from 'react';
import type {
  LibraryDocument,
  LibraryTable,
  LibraryKind,
  ResearchLibrary,
} from '../../api/generated/types.gen';
import { EvidenceTable } from './EvidenceTable';
import { choiceLabels } from './tableValues';
import { Article } from './LibraryArticle';
import { ResearchCard, Source, roles } from './ResearchCards';
import { sameCard, type CardRef } from '../../api/studyCards';
import './library.css';

type Entry = LibraryDocument | LibraryTable;
const kinds = { strategy: '策略研究', kol: 'KOL 战绩' } as const;
const allKinds: LibraryKind[] = ['strategy', 'kol'];

function Item({
  entry,
  library,
  open,
  linked,
}: {
  entry: Entry;
  library: ResearchLibrary;
  open: (id: string) => void;
  linked?: CardRef;
}) {
  const source = library.sources?.find((s) => s.entry_id === entry.id);
  const cards = library.cards
    ?.filter(
      (c) => c.documents.includes(entry.id) || c.tables.includes(entry.id),
    )
    .sort((a, b) =>
      linked ? Number(sameCard(b, linked)) - Number(sameCard(a, linked)) : 0,
    );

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
      {source && <Source source={source} url={entry.source_url} />}
      {cards?.length ? (
        <div className="lib-links">
          {cards.map((c) => (
            <button
              key={c.research_id}
              type="button"
              onClick={() => {
                const section = document.getElementById(
                  'card-' + c.research_id,
                );
                section?.focus({ preventScroll: true });
                section?.scrollIntoView?.({ block: 'start' });
              }}
            >
              跳到研究卡 · {c.research_id} · v{c.version}
            </button>
          ))}
        </div>
      ) : null}
      {'sections' in entry ? (
        <Article doc={entry} />
      ) : (
        <EvidenceTable table={entry} source={source} />
      )}
      {cards?.map((c) => (
        <div
          tabIndex={-1}
          className="lib-card-anchor"
          key={c.card_digest}
          id={'card-' + c.research_id}
        >
          <ResearchCard
            card={c}
            library={library}
            active={entry.id}
            open={open}
          />
        </div>
      ))}
    </>
  );
}

interface ReaderProps {
  library: ResearchLibrary;
  selected: string | null;
  linked?: CardRef;
  select: (id: string) => void;
  refresh?: () => void;
  refreshing?: boolean;
}

export function LibraryReader({
  library,
  selected,
  linked,
  select,
  refresh,
  refreshing,
}: ReaderProps) {
  const [filter, setFilter] = useState('');
  const [role, setRole] = useState('');
  const entries = useMemo(() => {
    const terms = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return [...library.documents, ...library.tables].filter((t) => {
      const source = library.sources?.find((s) => s.entry_id === t.id);
      if (role && source?.role !== role) return false;
      if (!terms.length) return true;
      const cards = library.cards?.filter(
        (c) => c.documents.includes(t.id) || c.tables.includes(t.id),
      );
      const content = JSON.stringify([
        t.title,
        source?.locator,
        source?.columns,
        cards,
        'sections' in t ? t.sections : [t.description, t.columns, t.rows],
      ]).toLowerCase();
      return terms.every((x) => content.includes(x));
    });
  }, [library, filter, role]);

  const active = entries.find((t) => t.id === selected) ?? entries[0];
  const titles = useMemo(() => {
    const labels = choiceLabels(
      entries.map((t) => t.title),
      '条目',
    );
    return new Map(entries.map((t, i) => [t.id, labels[i]]));
  }, [entries]);
  const content = useRef<HTMLDivElement>(null);
  function open(id: string) {
    setFilter('');
    setRole('');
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
      {library.stale_reason && (
        <p role="alert" className="lib-note">
          最近刷新失败（{library.stale_reason}
          ），正在阅读上次获准的快照。已暂停创建研究计划。
        </p>
      )}
      {library.version === 2 && (
        <div className="lib-tools lib-index">
          <label className="lib-search">
            检索全部资料
            <input
              type="search"
              autoComplete="off"
              maxLength={120}
              placeholder="文档、原表、研究卡或缺口"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </label>
          <label>
            阅读区域
            <select value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="">全部</option>
              {Object.entries(roles).map(([key, name]) => (
                <option value={key} key={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => {
              setFilter('');
              setRole('');
            }}
          >
            清空筛选
          </button>
          <span role="status">{entries.length} 个条目</span>
        </div>
      )}
      {!active ? (
        <p role="status">
          {filter || role ? '没有匹配的资料。' : '还没有可供阅读的文档或记录。'}
        </p>
      ) : (
        <>
          {!role && !filter && selected && selected !== active.id && (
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
                          <span>
                            {titles.get(t.id)}
                            {library.version === 2 && (
                              <small>
                                {
                                  library.sources?.find(
                                    (s) => s.entry_id === t.id,
                                  )?.locator
                                }
                              </small>
                            )}
                          </span>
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
                            {titles.get(t.id)}{' '}
                            {
                              library.sources?.find((s) => s.entry_id === t.id)
                                ?.locator
                            }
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
                library={library}
                open={open}
                linked={linked}
                key={active.id}
              />
            </div>
          </div>
        </>
      )}
    </section>
  );
}
