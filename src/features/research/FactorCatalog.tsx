import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  AnalysisChart,
  AnalysisChartCredits,
} from '../../components/AnalysisChart';
import { ObjectRefCapsule } from '../../components/EntityPopover';
import { ResearchLineageView } from '../../components/ResearchLineageView';
import {
  researchNetworkMode,
  type Factor,
  type FactorReport,
  type ResearchAdapter,
} from '../../domain/research/adapter';
import { requestedObjectRef } from '../../domain/research/lineage';
import { useResearchLineage } from '../../hooks/useResearchLineage';
import { FixtureNotice, LoadFailure } from './ResearchStates';
import { FactorScreener, FactorVersion, factorKey } from './FactorScreener';
import { useStudyLink } from '../../hooks/useStudyLink';
import { decimalDifference } from './reviewMath';
import './research.css';

const stateLabel = {
  research_only: '研究专用 · 只读',
  research: '研究中',
  out_of_sample_validation: '样本外验证',
  observe_only: '仅观察',
  backtest_selectable: '可用于配置回测',
};
const phaseLabel = {
  train: '训练',
  validation: '验证',
  out_of_sample: '样本外',
};
const digits = (value: string | null) => value ?? '不可用';

export function FactorCatalog({ adapter }: { adapter: ResearchAdapter }) {
  const [search] = useSearchParams();
  const { state } = useLocation();
  // Manual corrections belong only to this reference. React also retires
  // the previous evaluation observer when a same-page link changes target.
  return (
    <FactorContext
      key={JSON.stringify({
        ref: requestedObjectRef(search),
        link: state?.researchLink,
      })}
      adapter={adapter}
    />
  );
}

function FactorContext({ adapter }: { adapter: ResearchAdapter }) {
  const { target, follow, lost } = useStudyLink();
  const { state } = useLocation();
  const [choice, setChoice] = useState('');
  const [search] = useSearchParams();
  const urlObjectRef = requestedObjectRef(search);
  const lineage = useResearchLineage({
    currentPage: 'factors',
    category: 'factors',
    enabled: adapter.source === 'web',
  });
  const screening = search.get('view') === 'screener';
  const evaluationSearch = new URLSearchParams(search);
  evaluationSearch.delete('view');
  const screeningSearch = new URLSearchParams(search);
  screeningSearch.set('view', 'screener');
  const catalog = useQuery({
    networkMode: researchNetworkMode(adapter.source),
    gcTime: adapter.source === 'web' ? 0 : undefined,
    queryKey: ['research', adapter.source, 'factors'],
    queryFn: () => adapter.listFactors(),
  });
  const link =
    target?.page === 'factor' && adapter.source === 'web' && !choice
      ? target
      : undefined;
  const linkState =
    link || (lost && !choice) ? { researchLink: state?.researchLink } : null;
  const urlMatchedFactor =
    urlObjectRef?.kind === 'factor_definition'
      ? catalog.data?.find(
          (factor) =>
            factor.id === urlObjectRef.id &&
            factor.version === urlObjectRef.version,
        )
      : undefined;
  const selected = link
    ? catalog.data?.find(
        (f) =>
          factorKey(f) === link.factor && f.studyReports?.includes(link.report),
      )
    : choice
      ? catalog.data?.find((factor) => factorKey(factor) === choice)
      : lost
        ? undefined
        : urlObjectRef !== undefined
          ? urlMatchedFactor
          : catalog.data?.[0];

  return (
    <section className="research-page">
      <header className="research-heading">
        <div>
          <h1>因子</h1>
          <FixtureNotice
            source={adapter.source}
            detail="可在合成因子目录和评价报告中查看指标与数据覆盖示例。"
          />
        </div>
      </header>
      <nav className="research-nav factor-nav" aria-label="因子视图">
        <Link
          to={{ search: evaluationSearch.toString() }}
          state={linkState}
          aria-current={screening ? undefined : 'page'}
        >
          定义与评价
        </Link>
        <Link
          to={{ search: screeningSearch.toString() }}
          state={linkState}
          aria-current={screening ? 'page' : undefined}
        >
          筛选与排行
        </Link>
      </nav>
      {adapter.source === 'web' && <ResearchLineageView {...lineage} />}
      {catalog.isPending && <p role="status">正在读取因子目录…</p>}
      {catalog.isError && (
        <LoadFailure error={catalog.error} retry={() => void catalog.refetch()}>
          因子目录读取失败。
        </LoadFailure>
      )}
      {catalog.data?.length === 0 && <p className="feedback">暂无因子版本。</p>}
      {(choice || link || lost || urlObjectRef !== undefined) &&
        catalog.isSuccess &&
        !selected && (
          <div className="backtest-panel research-stack">
            <p role="alert">
              {choice
                ? '所选因子版本已不可用。'
                : link || lost
                  ? '未找到同一因子版本与已批准报告。'
                  : '未找到链接中的因子版本。'}
              {catalog.data.length > 0 && '请重新选择因子版本。'}
            </p>
            {!screening && (
              <FactorVersion factors={catalog.data} choose={setChoice} />
            )}
          </div>
        )}
      {adapter.source === 'web' &&
        catalog.isSuccess &&
        selected &&
        !!selected.studyReports?.length && (
          <section
            className="backtest-panel research-stack"
            aria-label="因子审核记录"
          >
            <h2>因子审核记录</h2>
            <p>
              {factorKey(selected)} · {stateLabel[selected.state]} ·
              人工审核引用仅关联已复核的日线报告，仍须独立评价。
            </p>
            {selected.studyReports.map((report) => (
              <div key={report} className="study-factor">
                <code>study:{report}</code>
                <button
                  className="refresh"
                  type="button"
                  onClick={() => follow({ page: 'report', report })}
                >
                  核对日线报告
                </button>
              </div>
            ))}
          </section>
        )}
      {screening ? (
        !catalog.isError &&
        catalog.data && (
          <FactorScreener
            adapter={adapter}
            factors={catalog.data}
            selected={selected}
            choose={setChoice}
          />
        )
      ) : !catalog.isError && catalog.data && selected ? (
        <>
          <section
            className="backtest-panel research-stack"
            aria-labelledby="factor-definition"
          >
            <div className="panel-heading research-panel-heading">
              <h2 id="factor-definition">因子定义</h2>
              <span className="job-status">{stateLabel[selected.state]}</span>
            </div>
            <FactorVersion
              factors={catalog.data}
              selected={selected}
              choose={setChoice}
            />
            <p className="research-entity-row">
              <ObjectRefCapsule
                objectRef={{
                  kind: 'factor_definition',
                  id: selected.id,
                  version: selected.version,
                  digest:
                    urlObjectRef?.id === selected.id &&
                    urlObjectRef.version === selected.version
                      ? urlObjectRef.digest
                      : '',
                }}
                label={factorKey(selected)}
                replay={adapter.source === 'fixture'}
                onInspectLineage={
                  adapter.source === 'web'
                    ? (ref) => {
                        lineage.onSelectRef(ref);
                        if (!lineage.open) lineage.onToggle(true);
                      }
                    : undefined
                }
              />
            </p>
            <p>{selected.definition}</p>
            <dl className="research-facts">
              <div>
                <dt>数据版本</dt>
                <dd>
                  <code>{selected.dataVersion}</code>
                </dd>
              </div>
              <div>
                <dt>点时可用规则</dt>
                <dd>{selected.availability}</dd>
              </div>
              <div>
                <dt>预热</dt>
                <dd>
                  {selected.warmupSessions === null
                    ? '未提供'
                    : `${selected.warmupSessions} 个会话`}
                </dd>
              </div>
            </dl>
            {selected.historicalComparisons && (
              <details className="result-provenance">
                <summary>
                  历史窗口 Sharpe 对比检验
                  {selected.historicalCostBps
                    ? `（成本 ${selected.historicalCostBps} bp · ${selected.historicalPassed ? '通过' : '未通过'}）`
                    : ''}
                </summary>
                <div className="result-table-wrap">
                  <table className="result-table">
                    <thead>
                      <tr>
                        <th scope="col">窗口</th>
                        <th scope="col">主策略 Sharpe</th>
                        <th scope="col">静态基准 Sharpe</th>
                        <th scope="col">差值</th>
                        <th scope="col">跑赢 / 方向反转</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(selected.historicalComparisons).map(
                        ([win, comp]) => (
                          <tr key={win}>
                            <th scope="row">{win}</th>
                            <td>{digits(comp.mainSharpe)}</td>
                            <td>{digits(comp.staticSharpe)}</td>
                            <td>{digits(comp.difference)}</td>
                            <td>
                              {comp.outperformance == null
                                ? '—'
                                : comp.outperformance
                                  ? '跑赢'
                                  : '未跑赢'}
                              {' / '}
                              {comp.flip == null
                                ? '—'
                                : comp.flip
                                  ? '方向反转'
                                  : '同向'}
                            </td>
                          </tr>
                        ),
                      )}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
          </section>
          <Evaluation
            key={`${selected.id}@${selected.version}`}
            adapter={adapter}
            factor={selected}
          />
        </>
      ) : null}
    </section>
  );
}

function Evaluation({
  adapter,
  factor,
}: {
  adapter: ResearchAdapter;
  factor: Factor;
}) {
  const [compareOpen, setCompareOpen] = useState(false);
  const [afterCursor, setAfterCursor] = useState<string | undefined>(undefined);
  const studyDataVersion = factor.studyReports?.length
    ? factor.dataVersion
    : undefined;
  const report = useQuery({
    networkMode: researchNetworkMode(adapter.source),
    gcTime: adapter.source === 'web' ? 0 : undefined,
    queryKey: [
      'research',
      adapter.source,
      'factor-report',
      factor.id,
      factor.version,
      studyDataVersion,
    ],
    queryFn: () =>
      adapter.factorReport({
        id: factor.id,
        version: factor.version,
        studyDataVersion,
      }),
  });
  const historyQuery = useQuery({
    enabled: compareOpen && Boolean(adapter.listFactorEvaluations),
    networkMode: researchNetworkMode(adapter.source),
    gcTime: adapter.source === 'web' ? 0 : undefined,
    queryKey: [
      'research',
      adapter.source,
      'factor-evaluations-history',
      factor.id,
      factor.version,
      studyDataVersion,
      afterCursor ?? 'first',
    ],
    queryFn: ({ signal }) =>
      adapter.listFactorEvaluations!(
        {
          id: factor.id,
          version: factor.version,
          studyDataVersion,
          limit: 10,
          after: afterCursor,
        },
        signal,
      ),
  });
  return (
    <section
      className="backtest-panel research-stack"
      aria-labelledby="factor-evaluation"
    >
      <div className="panel-heading research-panel-heading">
        <h2 id="factor-evaluation">因子评价</h2>
        {adapter.listFactorEvaluations && (
          <button
            type="button"
            className="refresh"
            aria-expanded={compareOpen}
            onClick={() => {
              setCompareOpen((prev) => !prev);
              setAfterCursor(undefined);
            }}
          >
            {compareOpen ? '收起历史多轮评估' : '对比历史多轮评估'}
          </button>
        )}
      </div>
      {compareOpen && adapter.listFactorEvaluations && (
        <section className="research-window" aria-label="历史多轮评估对比">
          <h3>历史多轮评估对比</h3>
          {historyQuery.isPending && <p role="status">正在读取历史多轮评估…</p>}
          {historyQuery.isError && (
            <LoadFailure
              error={historyQuery.error}
              retry={() => void historyQuery.refetch()}
            >
              历史多轮评估读取失败。
            </LoadFailure>
          )}
          {historyQuery.isSuccess &&
            (historyQuery.data.items.length === 0 ? (
              <p className="job-note">当前版本暂无历史评估记录。</p>
            ) : (
              <>
                {historyQuery.data.asOf && (
                  <p className="job-note">
                    评估快照发布时间 {historyQuery.data.asOf}
                  </p>
                )}
                <div className="result-table-wrap">
                  <table className="result-table">
                    <thead>
                      <tr>
                        <th scope="col">评估批次 ID</th>
                        <th scope="col">数据版本</th>
                        <th scope="col">成本 (bp)</th>
                        <th scope="col">分位数 / 对标因子</th>
                        <th scope="col">窗口 1日 Rank IC / 顶分位费后收益</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historyQuery.data.items.map((round) => (
                        <tr key={round.evaluationId}>
                          <th scope="row">
                            <code>{round.evaluationId}</code>
                          </th>
                          <td>
                            <code>{round.dataVersion}</code>
                          </td>
                          <td>{round.costBps}</td>
                          <td>
                            {round.quantileCount} 组
                            {round.peerFactors.length > 0
                              ? ` · 对标 ${round.peerFactors.join(', ')}`
                              : ''}
                          </td>
                          <td>
                            {round.report.windows
                              .map((w) => {
                                const ic1 =
                                  w.decay.find((d) => d.sessions === 1) ??
                                  w.decay[0];
                                const topQ =
                                  w.quantiles[w.quantiles.length - 1];
                                return `${phaseLabel[w.phase]} (${w.start}..${w.end}): IC ${digits(ic1?.rankIc ?? null)} / ${topQ ? `${topQ.name} ${digits(topQ.netReturn)}` : '—'}`;
                              })
                              .join('；')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="backtest-actions">
                  {afterCursor && (
                    <button
                      type="button"
                      onClick={() => setAfterCursor(undefined)}
                    >
                      返回最新评估页
                    </button>
                  )}
                  {historyQuery.data.nextCursor && (
                    <button
                      type="button"
                      onClick={() =>
                        setAfterCursor(
                          historyQuery.data?.nextCursor ?? undefined,
                        )
                      }
                    >
                      下一页评估轮次
                    </button>
                  )}
                </div>
              </>
            ))}
        </section>
      )}
      {report.isPending && <p role="status">正在读取评价报告…</p>}
      {report.isError && (
        <LoadFailure error={report.error} retry={() => void report.refetch()}>
          评价报告读取失败。
        </LoadFailure>
      )}
      {report.data === null && <p className="job-note">该版本暂无评价报告。</p>}
      {!report.isError && report.data && (
        <>
          <p className="job-note">
            成本 {report.data.costBps} bp · 覆盖率、收益和换手均以比率展示。
          </p>
          {report.data.windows.map((window) => (
            <EvaluationWindow
              key={`${window.phase}/${window.start}/${window.end}`}
              window={window}
            />
          ))}
          {report.data.windows.some(({ decay }) =>
            decay.some(({ rankIc }) => rankIc !== null),
          ) && <AnalysisChartCredits />}
        </>
      )}
    </section>
  );
}

function EvaluationWindow({
  window,
}: {
  window: FactorReport['windows'][number];
}) {
  const redundancyEntries = Object.entries(window.redundancy ?? {});
  return (
    <div className="research-window">
      <div className="panel-heading">
        <div>
          <h3>{phaseLabel[window.phase]}</h3>
          <p className="job-note">
            {window.start} 至 {window.end}
          </p>
        </div>
        <p>
          覆盖率 <strong>{digits(window.coverage)}</strong>
          {window.scored !== undefined &&
            ` · ${window.scored} / ${window.eligible}`}
          {window.factorCoverage !== undefined &&
            ` · 因子覆盖率 ${digits(window.factorCoverage)}`}
        </p>
      </div>
      <AnalysisChart
        title={`${phaseLabel[window.phase]} Rank IC 衰减`}
        tone="positive"
        points={[...window.decay]
          .sort((left, right) => left.sessions - right.sessions)
          .map(({ sessions, rankIc }) => ({
            label: `${sessions} 会话`,
            horizon: sessions,
            value: rankIc,
          }))}
      />
      <div className="research-source-grid">
        <div
          className="result-table-wrap"
          role="region"
          aria-label={`${phaseLabel[window.phase]} IC 衰减表`}
          tabIndex={0}
        >
          <table className="result-table analysis-readouts">
            <caption>IC 衰减</caption>
            <thead>
              <tr>
                <th scope="col">期限</th>
                <th scope="col">Rank IC</th>
                <th scope="col">ICIR</th>
                <th scope="col">观测期数</th>
              </tr>
            </thead>
            <tbody>
              {window.decay.map((point) => (
                <tr key={point.sessions}>
                  <th scope="row">{point.sessions} 会话</th>
                  <td>{digits(point.rankIc)}</td>
                  <td>{digits(point.icir)}</td>
                  <td>{point.observations}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div
          className="result-table-wrap"
          role="region"
          aria-label={`${phaseLabel[window.phase]} 分位组合表`}
          tabIndex={0}
        >
          <table className="result-table">
            <caption>分位组合与等权基准</caption>
            <thead>
              <tr>
                <th scope="col">组合</th>
                <th scope="col">费前收益</th>
                <th scope="col">费后收益</th>
                <th scope="col">相对基准（百分点）</th>
                <th scope="col">换手</th>
              </tr>
            </thead>
            <tbody>
              {window.quantiles.map((bucket) => (
                <tr key={bucket.name}>
                  <th scope="row">{bucket.name}</th>
                  <td>{digits(bucket.grossReturn)}</td>
                  <td>{digits(bucket.netReturn)}</td>
                  <td>
                    <code>
                      {digits(
                        bucket.netReturn === null ||
                          window.benchmarkNetReturn === null
                          ? null
                          : decimalDifference(
                              bucket.netReturn,
                              window.benchmarkNetReturn,
                              2,
                            ),
                      )}
                    </code>
                  </td>
                  <td>{digits(bucket.turnover)}</td>
                </tr>
              ))}
              <tr>
                <th scope="row">等权基准</th>
                <td>—</td>
                <td>{digits(window.benchmarkNetReturn)}</td>
                <td>—</td>
                <td>—</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      {(window.grossInformation ||
        window.netInformation ||
        redundancyEntries.length > 0) && (
        <details className="result-provenance">
          <summary>信息比率与截面冗余相关性</summary>
          <dl className="research-facts">
            {window.grossInformation && (
              <div>
                <dt>费前信息分布 (Gross IR)</dt>
                <dd>
                  均值 {digits(window.grossInformation.mean)} · IR{' '}
                  {digits(window.grossInformation.ratio)}（观测{' '}
                  {window.grossInformation.count}）
                </dd>
              </div>
            )}
            {window.netInformation && (
              <div>
                <dt>费后信息分布 (Net IR)</dt>
                <dd>
                  均值 {digits(window.netInformation.mean)} · IR{' '}
                  {digits(window.netInformation.ratio)}（观测{' '}
                  {window.netInformation.count}）
                </dd>
              </div>
            )}
            {redundancyEntries.map(([peer, dist]) => (
              <div key={peer}>
                <dt>
                  冗余相关性 <code>{peer}</code>
                </dt>
                <dd>
                  秩相关均值 {digits(dist.mean)} · 比率 {digits(dist.ratio)}
                  （观测 {dist.count}）
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </div>
  );
}
