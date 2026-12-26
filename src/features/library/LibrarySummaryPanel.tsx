import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { requestStatus } from '../../api/adminWeb';
import { readResearchLibrarySummary } from '../../api/researchLineageWeb';
import { ResearchLineageView } from '../../components/ResearchLineageView';
import {
  objectRefHref,
  parseObjectRefParams,
} from '../../domain/research/lineage';
import { useResearchLineage } from '../../hooks/useResearchLineage';

export function LibrarySummaryPanel({
  onOpenEntry,
}: {
  onOpenEntry: (id: string) => void;
}) {
  const [search] = useSearchParams();
  const hasUrlRef = parseObjectRefParams(search) !== null;
  const [summaryOpen, setSummaryOpen] = useState(
    () => search.get('summary') === '1',
  );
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
          <button
            type="button"
            aria-expanded={summaryOpen}
            onClick={() => setSummaryOpen((prev) => !prev)}
          >
            {summaryOpen ? '收起结构化摘要' : '查看结构化摘要'}
          </button>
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
                <dl className="lineage-dl">
                  <div>
                    <dt>快照版本 / 资料截至</dt>
                    <dd>
                      v{summaryQuery.data.version} · {summaryQuery.data.asOf}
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
                {summaryQuery.data.cards.length > 0 && (
                  <div className="lineage-grid">
                    {summaryQuery.data.cards.map((card) => {
                      const cardRef = {
                        kind: 'library_card',
                        id: card.researchId,
                        version: String(card.version),
                        digest: card.cardDigest.startsWith('sha256:')
                          ? card.cardDigest
                          : `sha256:${card.cardDigest}`,
                      };
                      const studyPlanHref = objectRefHref(
                        {
                          kind: 'study_plan',
                          id: card.researchId,
                          version: `v${card.version}`,
                          digest: '',
                        },
                        'strategies',
                      );
                      return (
                        <article key={card.cardDigest} className="lineage-card">
                          <h4>
                            研究卡 · {card.researchId} · v{card.version}（
                            {card.studyReady ? '可发起研究' : '仅阅读核对'}）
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
      </section>
      <ResearchLineageView {...lineage} />
    </div>
  );
}
