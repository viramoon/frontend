import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { requestStatus } from '../../api/adminWeb';
import { readResearchLibrarySummary } from '../../api/researchLineageWeb';
import { ResearchLineageView } from '../../components/ResearchLineageView';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import {
  objectRefHref,
  parseObjectRefParams,
} from '../../domain/research/lineage';
import { useResearchLineage } from '../../hooks/useResearchLineage';

function replayHref(path: string, search: string) {
  const active = extractReplayParams(search);
  if (!active.size) return path;
  const [beforeHash, hash] = path.split('#', 2);
  const [pathname, query] = beforeHash.split('?', 2);
  const params = new URLSearchParams(query);
  for (const [key, value] of active) params.set(key, value);
  return `${pathname}?${params}${hash !== undefined ? `#${hash}` : ''}`;
}

export function LibrarySummaryPanel({
  onOpenEntry,
}: {
  onOpenEntry: (id: string) => void;
}) {
  const [search] = useSearchParams();
  const rawSearch = search.toString();
  const hasUrlRef = parseObjectRefParams(search) !== null;
  const [summaryOpen, setSummaryOpen] = useState(
    () => search.get('summary') === '1',
  );
  const [readyOnly, setReadyOnly] = useState(false);
  const [cardQuery, setCardQuery] = useState('');
  const lineage = useResearchLineage({
    currentPage: 'library',
    category: 'library',
    enabled: true,
  });

  const summaryQuery = useQuery({
    queryKey: ['research', 'web', 'library-summary'],
    queryFn: ({ signal }) => readResearchLibrarySummary({}, signal),
    enabled: summaryOpen || hasUrlRef,
    gcTime: 0,
    retry: false,
  });
  const status = requestStatus(summaryQuery.error);
  const denied = status === 401 || status === 403;
  const needle = cardQuery.trim().toLowerCase();
  const filteredCards = (summaryQuery.data?.cards ?? []).filter(
    (card) =>
      (!readyOnly || card.studyReady) &&
      (!needle ||
        card.researchId.toLowerCase().includes(needle) ||
        card.hypothesis.toLowerCase().includes(needle) ||
        card.template.toLowerCase().includes(needle)),
  );

  return (
    <div className="library" style={{ paddingTop: 0 }}>
      <section
        className="backtest-panel lineage-shell"
        aria-label="研究资料结构化摘要"
      >
        <div className="lineage-header">
          <div>
            <h3>研究资料结构化目录摘要</h3>
            <small>
              核对文档、原表、研究卡与原件坐标修订，不重复下载全量正文。
            </small>
          </div>
          <div className="lineage-links">
            {hasUrlRef && (
              <a href="#research-lineage-panel">定位全血缘面板 ↓</a>
            )}
            <button
              type="button"
              aria-expanded={summaryOpen}
              onClick={() => setSummaryOpen((prev) => !prev)}
            >
              {summaryOpen ? '收起结构化摘要' : '查看结构化摘要'}
            </button>
          </div>
        </div>
        {summaryOpen && (
          <>
            {summaryQuery.isPending && (
              <p role="status">正在读取研究资料摘要…</p>
            )}
            {summaryQuery.isError && (
              <div role="alert" className="job-message">
                <p>
                  {denied
                    ? '当前会话无权读取研究资料摘要。'
                    : '研究资料摘要读取失败。'}
                </p>
                {!denied && (
                  <button
                    type="button"
                    onClick={() => void summaryQuery.refetch()}
                  >
                    重试摘要读取
                  </button>
                )}
              </div>
            )}
            {summaryQuery.data && (
              <>
                {summaryQuery.data.staleReason && (
                  <p role="status" className="job-note lineage-warn">
                    摘要刷新提示：{summaryQuery.data.staleReason}
                  </p>
                )}
                <dl className="lineage-dl">
                  <div>
                    <dt>快照版本 / 资料截至</dt>
                    <dd>
                      v{summaryQuery.data.version} · {summaryQuery.data.asOf}
                    </dd>
                  </div>
                  <div>
                    <dt>发布时点 / 有效期</dt>
                    <dd>
                      {summaryQuery.data.publishedAt}
                      {summaryQuery.data.validUntil
                        ? ` · 有效至 ${summaryQuery.data.validUntil}`
                        : ''}
                    </dd>
                  </div>
                  <div>
                    <dt>文档 / 原表计数</dt>
                    <dd>
                      {summaryQuery.data.documentCount} 篇文档 ·{' '}
                      {summaryQuery.data.tableCount} 张原表
                    </dd>
                  </div>
                  <div>
                    <dt>研究卡 / 原件源计数</dt>
                    <dd>
                      {summaryQuery.data.cardCount} 张研究卡 ·{' '}
                      {summaryQuery.data.sourceCount} 个原件源
                    </dd>
                  </div>
                </dl>

                {(summaryQuery.data.documents.length > 0 ||
                  summaryQuery.data.tables.length > 0) && (
                  <details
                    className="lineage-card"
                    style={{ marginBottom: '0.75rem' }}
                  >
                    <summary>
                      已登记原件文档与原表速览（
                      {summaryQuery.data.documents.length} 篇文档 /{' '}
                      {summaryQuery.data.tables.length} 张原表）
                    </summary>
                    <div className="lineage-grid">
                      {summaryQuery.data.documents.map((doc) => (
                        <div key={doc.id} className="lineage-card">
                          <strong>{doc.title}</strong>
                          <p className="job-note">
                            <code>{doc.id}</code> · {doc.kind} ·{' '}
                            {doc.sectionCount} 个分节
                          </p>
                          <div className="lineage-links">
                            <button
                              type="button"
                              onClick={() => onOpenEntry(doc.id)}
                            >
                              阅读文档 {doc.id}
                            </button>
                          </div>
                        </div>
                      ))}
                      {summaryQuery.data.tables.map((table) => (
                        <div key={table.id} className="lineage-card">
                          <strong>{table.title}</strong>
                          <p className="job-note">
                            <code>{table.id}</code> · {table.rowCount} 行
                            {table.columns.length > 0
                              ? ` · 列 ${table.columns.slice(0, 6).join(', ')}${table.columns.length > 6 ? '…' : ''}`
                              : ''}
                          </p>
                          {table.description && (
                            <p className="job-note">{table.description}</p>
                          )}
                          <div className="lineage-links">
                            <button
                              type="button"
                              onClick={() => onOpenEntry(table.id)}
                            >
                              查看原表 {table.id}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </details>
                )}

                {summaryQuery.data.cards.length > 0 && (
                  <>
                    {(() => {
                      const totalCards = summaryQuery.data.cards.length;
                      const readyCards = summaryQuery.data.cards.filter(
                        (c) => c.studyReady,
                      ).length;
                      const reviewOnly = totalCards - readyCards;
                      return (
                        <div
                          className="library-readiness-strip"
                          aria-hidden="true"
                        >
                          <span>
                            研究卡就绪度 · 可发起研究 <b>{readyCards}</b> /{' '}
                            {totalCards}
                          </span>
                          <span className="library-readiness-bar">
                            {readyCards > 0 && (
                              <i
                                data-ready="true"
                                style={{ flexGrow: readyCards }}
                              />
                            )}
                            {reviewOnly > 0 && (
                              <i
                                data-ready="false"
                                style={{ flexGrow: reviewOnly }}
                              />
                            )}
                          </span>
                        </div>
                      );
                    })()}
                    <div
                      className="lineage-toolbar"
                      style={{ marginBottom: '0.5rem' }}
                    >
                      <input
                        type="search"
                        aria-label="筛选结构化研究卡"
                        value={cardQuery}
                        onChange={(e) => setCardQuery(e.target.value)}
                        placeholder="按研究卡代号、模板或假设筛选…"
                      />
                      <button
                        type="button"
                        aria-pressed={readyOnly}
                        onClick={() => setReadyOnly((prev) => !prev)}
                      >
                        {readyOnly ? '显示全部研究卡' : '仅看可发起研究'}
                      </button>
                    </div>
                    {filteredCards.length === 0 ? (
                      <p className="job-note">当前筛选条件下无匹配研究卡。</p>
                    ) : (
                      <div className="lineage-grid">
                        {filteredCards.map((card) => {
                          const cardRef = {
                            kind: 'library_card',
                            id: card.researchId,
                            version: String(card.version),
                            digest: card.cardDigest.startsWith('sha256:')
                              ? card.cardDigest
                              : `sha256:${card.cardDigest}`,
                          };
                          const studyPlanHref = replayHref(
                            objectRefHref(
                              {
                                kind: 'study_plan',
                                id: card.researchId,
                                version: `v${card.version}`,
                                digest: '',
                              },
                              'strategies',
                            ),
                            rawSearch,
                          );
                          return (
                            <article
                              key={card.cardDigest}
                              className="lineage-card"
                            >
                              <h4>
                                研究卡 · {card.researchId} · v{card.version}（
                                {card.studyReady ? '可发起研究' : '仅阅读核对'}
                                ）
                              </h4>
                              <p>{card.hypothesis}</p>
                              <p className="lineage-code">
                                模板 {card.template} · 摘要 {card.cardDigest}
                              </p>
                              <div className="lineage-links">
                                {[...card.documents, ...card.tables].map(
                                  (entryId) => (
                                    <button
                                      key={entryId}
                                      type="button"
                                      onClick={() => onOpenEntry(entryId)}
                                    >
                                      定位条目 {entryId}
                                    </button>
                                  ),
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    lineage.onSelectRef(cardRef);
                                    if (!lineage.open) lineage.onToggle(true);
                                  }}
                                >
                                  查看卡片血缘
                                </button>
                                <Link to={studyPlanHref}>跳至研究计划 ↗</Link>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </>
        )}
      </section>
      <ResearchLineageView {...lineage} />
    </div>
  );
}
