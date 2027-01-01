import { useViewportTiers } from '../../hooks/useViewportTiers';
import {
  findFactorVersion,
  normalizeFactorId,
} from '../../domain/research/adapter';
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
  decimalBarPercent,
  decimalSign,
  formatStat,
  maxDecimalMagnitude,
  signedDecimalDelta,
} from '../../domain/decimal';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import {
  researchNetworkMode,
  type Factor,
  type FactorReport,
  type FactorStateKind,
  type ResearchAdapter,
} from '../../domain/research/adapter';
import {
  objectRefHref,
  lineageDigest,
  matchesReference,
  pinnedObject,
  type ObjectRefView,
  requestedObjectRef,
} from '../../domain/research/lineage';
import { useResearchLineage } from '../../hooks/useResearchLineage';
import { FixtureNotice, LoadFailure } from './ResearchStates';
import { FactorCorrelations } from './FactorCorrelations';
import { FactorSeries } from './FactorSeries';
import { FactorScreener, FactorVersion, factorKey } from './FactorScreener';
import { useStudyLink } from '../../hooks/useStudyLink';
import { decimalDifference } from './reviewMath';
import './research.css';

function replayHref(path: string, search: string) {
  const active = extractReplayParams(search);
  if (!active.size) return path;
  const [beforeHash, hash] = path.split('#', 2);
  const [pathname, query] = beforeHash.split('?', 2);
  const params = new URLSearchParams(query);
  for (const [key, value] of active) params.set(key, value);
  return `${pathname}?${params}${hash !== undefined ? `#${hash}` : ''}`;
}

const stateLabel: Record<FactorStateKind, string> = {
  research_only: '研究专用 · 只读',
  research: '研究中',
  out_of_sample_validation: '样本外验证',
  observe_only: '仅观察',
  backtest_selectable: '可用于配置回测',
};
const governanceStepLabel: Record<FactorStateKind, string> = {
  research_only: '研究专用档',
  research: '立项研究档',
  out_of_sample_validation: '样本外核验档',
  observe_only: '观察期档',
  backtest_selectable: '回测准入档',
};
const governanceLadder: readonly {
  state: FactorStateKind;
  short: string;
}[] = [
  { state: 'research', short: '1. 候选研究' },
  { state: 'out_of_sample_validation', short: '2. 样本外验证' },
  { state: 'backtest_selectable', short: '3. 晋级准入' },
  { state: 'observe_only', short: '4. 观察降级' },
  { state: 'research_only', short: '5. 研究只读' },
];
const phaseLabel = {
  train: '训练',
  validation: '验证',
  out_of_sample: '样本外',
};
const phaseSeriesLabel = {
  train: '训练期',
  validation: '验证期',
  out_of_sample: '样本外期',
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
  const viewport = useViewportTiers();
  const { target, follow, lost } = useStudyLink();
  const { state, search: rawSearch } = useLocation();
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
  const matrix =
    urlObjectRef?.kind === 'factor_corr_matrix' && adapter.factorCorrelations;
  const catalog = useQuery({
    enabled: !matrix,
    networkMode: researchNetworkMode(adapter.source),
    gcTime: adapter.source === 'web' ? 0 : undefined,
    queryKey: ['research', adapter.source, 'factors'],
    queryFn: ({ signal }) => adapter.listFactors(signal),
  });
  if (matrix && urlObjectRef) {
    return (
      <section {...viewport} className="research-page" aria-label="因子工作台">
        <header className="research-heading">
          <h1>因子</h1>
          <Link
            to={replayHref(
              adapter.source === 'fixture'
                ? '/factors?research=replay'
                : '/factors',
              rawSearch,
            )}
          >
            返回因子目录
          </Link>
        </header>
        <FactorCorrelations
          reference={urlObjectRef}
          read={matrix}
          source={adapter.source}
        />
        {adapter.source === 'web' && <ResearchLineageView {...lineage} />}
      </section>
    );
  }
  const link =
    target?.page === 'factor' && adapter.source === 'web' && !choice
      ? target
      : undefined;
  const linkState =
    link || (lost && !choice) ? { researchLink: state?.researchLink } : null;
  const requestedEvaluation =
    urlObjectRef?.kind === 'study_run'
      ? { ...urlObjectRef, digest: lineageDigest(urlObjectRef.digest) }
      : undefined;
  const evaluation =
    requestedEvaluation &&
    pinnedObject(requestedEvaluation) &&
    requestedEvaluation.id.includes('/')
      ? requestedEvaluation
      : undefined;
  const definition =
    urlObjectRef &&
    (urlObjectRef.kind === 'factor_definition' ||
      urlObjectRef.kind === 'factor' ||
      urlObjectRef.kind === 'factor_panel')
      ? findFactorVersion(catalog.data ?? [], urlObjectRef, (item) => item)
      : undefined;
  const urlMatchedFactor = evaluation
    ? catalog.data?.find(
        (item) =>
          item.id === evaluation.id.slice(0, evaluation.id.lastIndexOf('/')) &&
          item.version === evaluation.version,
      )
    : definition?.objectRef &&
        urlObjectRef?.kind === 'factor_definition' &&
        urlObjectRef.digest &&
        !matchesReference(urlObjectRef, definition.objectRef)
      ? undefined
      : definition;
  const publication =
    screening &&
    adapter.source === 'web' &&
    !choice &&
    !link &&
    !lost &&
    (urlObjectRef?.kind === 'factor_panel' ||
      (!catalog.data?.length && urlObjectRef?.kind === 'factor_definition')) &&
    urlObjectRef.digest
      ? { ...urlObjectRef, digest: lineageDigest(urlObjectRef.digest) }
      : undefined;
  const selected = publication
    ? undefined
    : link
      ? catalog.data?.find(
          (f) =>
            factorKey(f) === link.factor &&
            f.studyReports?.includes(link.report),
        )
      : choice
        ? catalog.data?.find((factor) => factorKey(factor) === choice)
        : lost
          ? undefined
          : urlObjectRef !== undefined
            ? urlMatchedFactor
            : catalog.data?.[0];

  const sharpeEntries = Object.entries(selected?.historicalComparisons ?? {});
  const maxSharpeMag =
    sharpeEntries.length > 0
      ? maxDecimalMagnitude(
          sharpeEntries.flatMap(([, comp]) => [
            comp.mainSharpe,
            comp.staticSharpe,
          ]),
        )
      : '0';

  return (
    <section {...viewport} className="research-page" aria-label="因子工作台">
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
        {adapter.source === 'web' && urlObjectRef && (
          <a href="#research-lineage-panel" className="factor-lineage-anchor">
            定位全血缘面板 ↓
          </a>
        )}
      </nav>
      {adapter.source === 'web' && <ResearchLineageView {...lineage} />}
      {catalog.isPending && <p role="status">正在读取因子目录…</p>}
      {catalog.isError && (
        <LoadFailure error={catalog.error} retry={() => void catalog.refetch()}>
          因子目录读取失败。
        </LoadFailure>
      )}
      {!screening && catalog.data?.length === 0 && (
        <p className="feedback">暂无因子版本。</p>
      )}
      {(choice || link || lost || urlObjectRef !== undefined) &&
        catalog.isSuccess &&
        !selected &&
        !pinnedObject(publication) && (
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
            publication={
              pinnedObject(publication)
                ? publication
                : !catalog.data.length &&
                    urlObjectRef === undefined &&
                    !choice &&
                    !link &&
                    !lost
                  ? null
                  : undefined
            }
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
            <ol className="factor-stage-stepper" aria-hidden="true">
              {governanceLadder.map((step, idx) => {
                const activeIdx = governanceLadder.findIndex(
                  (item) => item.state === selected.state,
                );
                const status =
                  step.state === selected.state
                    ? 'current'
                    : activeIdx >= 0 && idx < activeIdx && activeIdx <= 2
                      ? 'passed'
                      : 'idle';
                return (
                  <li key={step.state} data-stage-status={status}>
                    <span>{step.short}</span>
                  </li>
                );
              })}
            </ol>
            <FactorVersion
              factors={catalog.data}
              selected={selected}
              choose={setChoice}
            />
            <p>
              <ObjectRefCapsule
                objectRef={
                  selected.objectRef ?? {
                    kind: 'factor_definition',
                    id: selected.id,
                    version: selected.version,
                    digest: '',
                  }
                }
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
              {selected.approvalHorizon !== undefined && (
                <div>
                  <dt>验收期限</dt>
                  <dd>
                    {selected.approvalHorizon === 'default'
                      ? '1 个交易会话（旧版默认）'
                      : selected.approvalHorizon + ' 个交易会话'}
                  </dd>
                </div>
              )}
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
              {selected.assetScope && selected.assetScope.length > 0 && (
                <div>
                  <dt>适用资产范围</dt>
                  <dd>{selected.assetScope.join(' · ')}</dd>
                </div>
              )}
              {selected.unit && (
                <div>
                  <dt>量纲 / 缺失值策略</dt>
                  <dd>
                    <code>{selected.unit}</code>
                    {selected.missingPolicy
                      ? ` · 缺失处理 ${selected.missingPolicy}`
                      : ''}
                  </dd>
                </div>
              )}
              {selected.access && (
                <div>
                  <dt>许可与衍生边界</dt>
                  <dd className="factor-spec-pills">
                    <span className="factor-spec-pill">
                      许可 <code>{selected.access.license}</code>
                    </span>
                    <span className="factor-spec-pill">
                      {selected.access.recordLocal
                        ? '允许本地留存'
                        : '禁本地留存'}
                    </span>
                    <span className="factor-spec-pill">
                      {selected.access.deriveNonDisplay
                        ? '允许非展示衍生'
                        : '禁衍生计算'}
                    </span>
                    <span className="factor-spec-pill">
                      {selected.access.redistribute ? '允许外发' : '禁止重分发'}
                    </span>
                    {selected.selectableForBacktest !== undefined && (
                      <span
                        className="factor-spec-pill"
                        data-tone={
                          selected.selectableForBacktest ? 'good' : 'muted'
                        }
                      >
                        {selected.selectableForBacktest
                          ? '回测准入已开放'
                          : '回测准入未开放'}
                      </span>
                    )}
                  </dd>
                </div>
              )}
              {selected.summaryRef && (
                <div>
                  <dt>历史核验原报告指针</dt>
                  <dd>
                    <code>{selected.summaryRef}</code>
                  </dd>
                </div>
              )}
            </dl>
            {selected.parameters &&
              Object.keys(selected.parameters).length > 0 && (
                <div
                  className="factor-param-strip"
                  role="group"
                  aria-label="因子锁定参数"
                >
                  <span className="factor-param-title">锁定计算参数</span>
                  {Object.entries(selected.parameters).map(([name, param]) => (
                    <span key={name} className="factor-spec-pill">
                      <code>{name}</code> = <code>{String(param.value)}</code>
                      <small>（{param.kind}）</small>
                    </span>
                  ))}
                </div>
              )}
            {selected.governanceHistory &&
              selected.governanceHistory.length > 0 && (
                <div
                  className="factor-governance-box"
                  role="group"
                  aria-label="因子治理演进时间线"
                >
                  <div className="factor-governance-head">
                    <strong>因子治理晋级证据链</strong>
                    <small>
                      共 {selected.governanceHistory.length} 次状态变更记录
                    </small>
                  </div>
                  <ol className="factor-governance-track">
                    {selected.governanceHistory.map((step, idx) => {
                      const studyDigest = step.evidenceRef?.startsWith('study:')
                        ? step.evidenceRef.slice(6)
                        : null;
                      return (
                        <li
                          key={`${step.previous}->${step.current}-${idx}`}
                          className="factor-governance-step"
                        >
                          <div className="factor-governance-transition">
                            <span
                              className="factor-governance-idx"
                              aria-hidden="true"
                            >
                              #{idx + 1}
                            </span>
                            <span>{governanceStepLabel[step.previous]}</span>
                            <span
                              className="factor-governance-arrow"
                              aria-hidden="true"
                            >
                              →
                            </span>
                            <strong>{governanceStepLabel[step.current]}</strong>
                          </div>
                          <p className="factor-governance-reason">
                            {step.reason}
                          </p>
                          {step.evidenceRef && (
                            <div className="factor-governance-ref">
                              <code>{step.evidenceRef}</code>
                              {studyDigest &&
                                /^[0-9a-f]{64}$/.test(studyDigest) && (
                                  <button
                                    type="button"
                                    className="refresh"
                                    onClick={() =>
                                      follow({
                                        page: 'report',
                                        report: studyDigest,
                                      })
                                    }
                                  >
                                    定位证据报告
                                  </button>
                                )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}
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
                      {sharpeEntries.map(([win, comp]) => {
                        const mainSign = decimalSign(comp.mainSharpe);
                        const diffSign = decimalSign(comp.difference);
                        return (
                          <tr key={win}>
                            <th scope="row">{win}</th>
                            <td>
                              <div className="factor-inline-metric">
                                <span>{digits(comp.mainSharpe)}</span>
                                {comp.mainSharpe !== null && (
                                  <span
                                    className="factor-micro-bar"
                                    aria-hidden="true"
                                  >
                                    <span
                                      data-sign={
                                        mainSign === 1
                                          ? 'up'
                                          : mainSign === -1
                                            ? 'down'
                                            : 'flat'
                                      }
                                      style={{
                                        width: `${decimalBarPercent(comp.mainSharpe, maxSharpeMag)}%`,
                                      }}
                                    />
                                  </span>
                                )}
                              </div>
                            </td>
                            <td>
                              <div className="factor-inline-metric">
                                <span>{digits(comp.staticSharpe)}</span>
                                {comp.staticSharpe !== null && (
                                  <span
                                    className="factor-micro-bar"
                                    aria-hidden="true"
                                  >
                                    <span
                                      data-sign="neutral"
                                      style={{
                                        width: `${decimalBarPercent(comp.staticSharpe, maxSharpeMag)}%`,
                                      }}
                                    />
                                  </span>
                                )}
                              </div>
                            </td>
                            <td
                              data-metric-tone={
                                diffSign === 1
                                  ? 'up'
                                  : diffSign === -1
                                    ? 'down'
                                    : undefined
                              }
                            >
                              {digits(comp.difference)}
                            </td>
                            <td>
                              <span
                                className="factor-verdict-chip"
                                data-tone={
                                  comp.outperformance ? 'good' : 'muted'
                                }
                              >
                                {comp.outperformance == null
                                  ? '—'
                                  : comp.outperformance
                                    ? '跑赢'
                                    : '未跑赢'}
                              </span>
                              {' / '}
                              <span
                                className="factor-verdict-chip"
                                data-tone={comp.flip ? 'warn' : 'muted'}
                              >
                                {comp.flip == null
                                  ? '—'
                                  : comp.flip
                                    ? '方向反转'
                                    : '同向'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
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
            evaluation={!choice && !link ? evaluation : undefined}
            allFactors={catalog.data}
            onChooseFactor={setChoice}
          />
        </>
      ) : null}
    </section>
  );
}

function CrossPhaseDecayOverview({
  windows,
}: {
  windows: FactorReport['windows'];
}) {
  if (windows.length < 2) return null;
  const horizons = [
    ...new Set(windows.flatMap((w) => w.decay.map((d) => d.sessions))),
  ].sort((a, b) => a - b);
  if (horizons.length === 0) return null;
  const hasAny = windows.some((w) => w.decay.some((d) => d.rankIc !== null));
  if (!hasAny) return null;

  const [primary, ...rest] = windows;
  const toPoints = (win: FactorReport['windows'][number]) => {
    const bySession = new Map(win.decay.map((d) => [d.sessions, d.rankIc]));
    return horizons.map((h) => ({
      label: `${h} 会话`,
      horizon: h,
      value: bySession.get(h) ?? null,
    }));
  };

  return (
    <div className="research-window">
      <div className="panel-heading">
        <div>
          <h3>跨阶段 Rank IC 衰减叠加</h3>
          <p className="job-note">
            同一期限横轴对比训练、验证与样本外 IC 衰减斜率及零轴穿越
          </p>
        </div>
      </div>
      <AnalysisChart
        title="跨阶段 Rank IC 衰减对比"
        tone="accent"
        zeroLine
        seriesName={phaseSeriesLabel[primary.phase]}
        points={toPoints(primary)}
        overlays={rest.map((w) => ({
          name: phaseSeriesLabel[w.phase],
          points: toPoints(w),
        }))}
      />
    </div>
  );
}

function Evaluation({
  adapter,
  factor,
  allFactors,
  onChooseFactor,
  evaluation,
}: {
  evaluation?: ObjectRefView;
  adapter: ResearchAdapter;
  factor: Factor;
  allFactors: readonly Factor[];
  onChooseFactor: (key: string) => void;
}) {
  const { search: rawSearch } = useLocation();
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
      evaluation,
      factor.objectRef?.digest,
      factor.id,
      factor.version,
      studyDataVersion,
    ],
    queryFn: async ({ signal }) => {
      const answer = await adapter.factorReport(
        {
          id: factor.id,
          version: factor.version,
          studyDataVersion,
          ...(evaluation ? { evaluation } : {}),
        },
        signal,
      );
      if (evaluation && !matchesReference(evaluation, answer?.objectRef))
        throw new Error('Mismatched evaluation reference');
      return answer;
    },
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
                <div
                  className="result-table-wrap"
                  role="region"
                  aria-label="历史评估批次明细"
                  tabIndex={0}
                >
                  <table className="result-table">
                    <thead>
                      <tr>
                        <th scope="col">评估批次 ID</th>
                        <th scope="col">数据版本</th>
                        <th scope="col">成本 (bp)</th>
                        <th scope="col">分位数 / 对标因子</th>
                        <th scope="col">
                          窗口 Rank IC 与期限 / 顶分位费后收益
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {historyQuery.data.items.map((round) => (
                        <tr key={round.evaluationId}>
                          <th scope="row">
                            {round.report.objectRef ? (
                              <Link
                                to={objectRefHref(
                                  round.report.objectRef,
                                  'factors',
                                  { replay: adapter.source === 'fixture' },
                                )}
                              >
                                <code>{round.evaluationId}</code>
                              </Link>
                            ) : (
                              <code>{round.evaluationId}</code>
                            )}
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
                            <div className="factor-round-windows">
                              {round.report.windows.map((w) => {
                                const horizons = w.decay.map(
                                  (point) =>
                                    `${point.sessions} 会话 ${digits(point.rankIc)}`,
                                );
                                const topQ =
                                  w.quantiles[w.quantiles.length - 1];
                                return (
                                  <span
                                    key={`${w.phase}-${w.start}`}
                                    className="factor-round-chip"
                                  >
                                    {`${phaseLabel[w.phase]} (${w.start}..${w.end}) · IC ${horizons.join('、') || '不可用'} / ${topQ ? `${topQ.name} ${digits(topQ.netReturn)}` : '—'}`}
                                  </span>
                                );
                              })}
                            </div>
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
          <div className="factor-report-meta">
            {report.data.objectRef && (
              <Link
                to={replayHref(
                  objectRefHref(report.data.objectRef, 'factors', {
                    replay: adapter.source === 'fixture',
                  }),
                  rawSearch,
                )}
              >
                固定此评价版本 ↗
              </Link>
            )}
            <p className="job-note">
              成本 {report.data.costBps} bp · 覆盖率、收益和换手均以比率展示。
              {report.data.evaluationId
                ? ` · 评估批次 ${report.data.evaluationId}`
                : ''}
            </p>
            {report.data.peerFactors && report.data.peerFactors.length > 0 && (
              <div
                className="factor-peer-strip"
                role="group"
                aria-label="对标冗余因子"
              >
                <small>冗余对标因子：</small>
                {report.data.peerFactors.map((peer) => {
                  const key = `${peer.id}@${peer.version}`;
                  const inCatalog = allFactors.find(
                    (f) =>
                      factorKey(f) === key ||
                      (normalizeFactorId(f.id) === normalizeFactorId(peer.id) &&
                        f.version === peer.version),
                  );
                  return inCatalog ? (
                    <button
                      key={key}
                      type="button"
                      className="factor-peer-link"
                      onClick={() => onChooseFactor(factorKey(inCatalog))}
                    >
                      切换至 <code>{key}</code>
                    </button>
                  ) : (
                    <Link
                      key={key}
                      className="factor-peer-link"
                      to={replayHref(
                        objectRefHref(
                          {
                            kind: 'factor_definition',
                            id: peer.id,
                            version: peer.version,
                            digest: '',
                          },
                          'factors',
                          { replay: adapter.source === 'fixture' },
                        ),
                        rawSearch,
                      )}
                    >
                      <code>{key}</code> ↗
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
          <FactorOosKpiStrip windows={report.data.windows} />
          <CrossPhaseDecayOverview windows={report.data.windows} />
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

function FactorOosKpiStrip({ windows }: { windows: FactorReport['windows'] }) {
  const focus =
    windows.find((w) => w.phase === 'out_of_sample') ??
    windows.find((w) => w.phase === 'validation') ??
    windows[0];
  if (!focus) return null;
  const firstDecay = [...focus.decay].sort(
    (a, b) => a.sessions - b.sessions,
  )[0];
  const firstQ = focus.quantiles[0];
  const lastQ = focus.quantiles[focus.quantiles.length - 1];
  const spread =
    firstQ && lastQ && focus.quantiles.length >= 2
      ? signedDecimalDelta(lastQ.netReturn, firstQ.netReturn)
      : null;
  const icSign = decimalSign(firstDecay?.rankIc ?? null);
  const icirSign = decimalSign(firstDecay?.icir ?? null);

  return (
    <div className="factor-oos-strip" aria-hidden="true">
      <div className="factor-oos-card" data-phase={focus.phase}>
        <span>核心评估窗</span>
        <strong>{phaseSeriesLabel[focus.phase]}</strong>
        <small>
          {focus.start} 至 {focus.end}
        </small>
      </div>
      <div className="factor-oos-card">
        <span>
          首期限 Rank IC
          {firstDecay ? ` (${firstDecay.sessions} 会话)` : ''}
        </span>
        <strong
          data-tone={icSign === 1 ? 'up' : icSign === -1 ? 'down' : undefined}
        >
          {firstDecay?.rankIc !== null && firstDecay?.rankIc !== undefined
            ? formatStat(firstDecay.rankIc, 4)
            : '—'}
        </strong>
        <small>
          覆盖率 {focus.coverage ? formatStat(focus.coverage, 4) : '—'}
        </small>
      </div>
      <div className="factor-oos-card">
        <span>首期限 ICIR</span>
        <strong
          data-tone={
            icirSign === 1 ? 'up' : icirSign === -1 ? 'down' : undefined
          }
        >
          {firstDecay?.icir !== null && firstDecay?.icir !== undefined
            ? formatStat(firstDecay.icir, 4)
            : '—'}
        </strong>
        <small>观测 {firstDecay?.observations ?? 0} 期</small>
      </div>
      <div className="factor-oos-card">
        <span>
          多空费后价差
          {firstQ && lastQ && focus.quantiles.length >= 2
            ? ` (${lastQ.name}−${firstQ.name})`
            : ''}
        </span>
        <strong
          data-tone={
            spread
              ? spread.sign > 0
                ? 'up'
                : spread.sign < 0
                  ? 'down'
                  : undefined
              : undefined
          }
        >
          {spread ? formatStat(spread.text, 4) : '—'}
        </strong>
        <small>
          基准{' '}
          {focus.benchmarkNetReturn !== null
            ? formatStat(focus.benchmarkNetReturn, 4)
            : '—'}
        </small>
      </div>
    </div>
  );
}

function QuantileSpreadVisual({
  window,
}: {
  window: FactorReport['windows'][number];
}) {
  if (window.quantiles.length < 2) return null;
  const first = window.quantiles[0];
  const last = window.quantiles[window.quantiles.length - 1];
  const netSpread = signedDecimalDelta(last.netReturn, first.netReturn);
  const grossSpread = signedDecimalDelta(last.grossReturn, first.grossReturn);
  const maxMag = maxDecimalMagnitude([
    ...window.quantiles.flatMap((q) => [q.grossReturn, q.netReturn]),
    window.benchmarkNetReturn,
  ]);
  if (maxMag === '0') return null;

  const benchSign = decimalSign(window.benchmarkNetReturn);
  const benchHalfPct =
    benchSign === null
      ? null
      : decimalBarPercent(window.benchmarkNetReturn, maxMag) / 2;
  const benchLeftPct =
    benchHalfPct === null || benchSign === null
      ? null
      : benchSign >= 0
        ? 50 + benchHalfPct
        : 50 - benchHalfPct;

  return (
    <div
      className="factor-quantile-visual"
      role="group"
      aria-label={`${phaseLabel[window.phase]} 分位单调性与费蚀分布`}
    >
      <div className="factor-quantile-visual-head">
        <strong>分位收益单调性与费蚀损耗</strong>
        <div className="factor-quantile-spreads">
          {netSpread && (
            <span
              className="factor-spread-pill"
              data-sign={
                netSpread.sign > 0 ? 'up' : netSpread.sign < 0 ? 'down' : 'flat'
              }
            >
              顶底费后价差 ({last.name} − {first.name})：
              <code>{netSpread.text}</code>
            </span>
          )}
          {grossSpread && (
            <span className="factor-spread-pill" data-sign="neutral">
              费前价差：<code>{grossSpread.text}</code>
            </span>
          )}
          {window.benchmarkNetReturn !== null && (
            <span className="factor-spread-pill" data-sign="bench">
              ◆ 等权基准刻度
            </span>
          )}
        </div>
      </div>
      <div className="factor-quantile-bars" aria-hidden="true">
        {window.quantiles.map((q) => {
          const netSign = decimalSign(q.netReturn);
          const grossSign = decimalSign(q.grossReturn);
          const feeDrag = signedDecimalDelta(q.netReturn, q.grossReturn);
          const netHalf = decimalBarPercent(q.netReturn, maxMag) / 2;
          const grossHalf = decimalBarPercent(q.grossReturn, maxMag) / 2;
          return (
            <div key={q.name} className="factor-quantile-row">
              <span className="factor-quantile-label">{q.name}</span>
              <div className="factor-q-diverging">
                {grossHalf > 0 && grossSign !== null && (
                  <div
                    className="factor-quantile-bar-gross"
                    data-sign={grossSign >= 0 ? 'up' : 'down'}
                    style={{ width: `${grossHalf}%` }}
                  />
                )}
                {netHalf > 0 && netSign !== null && (
                  <div
                    className="factor-quantile-bar-net"
                    data-sign={
                      netSign === 1 ? 'up' : netSign === -1 ? 'down' : 'flat'
                    }
                    style={{ width: `${netHalf}%` }}
                  />
                )}
                {benchLeftPct !== null && (
                  <i
                    className="factor-q-bench"
                    style={{ left: `${benchLeftPct}%` }}
                  />
                )}
              </div>
              <span className="factor-quantile-drag">
                {feeDrag ? `费蚀 ${feeDrag.text}` : ''}
              </span>
            </div>
          );
        })}
      </div>
    </div>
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
        zeroLine
        points={[...window.decay]
          .sort((left, right) => left.sessions - right.sessions)
          .map(({ sessions, rankIc }) => ({
            label: `${sessions} 会话`,
            horizon: sessions,
            value: rankIc,
          }))}
      />
      <FactorSeries window={window} label={phaseLabel[window.phase]} />
      <QuantileSpreadVisual window={window} />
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
                  {digits(window.grossInformation.ratio)}
                  {window.grossInformation.sampleStd
                    ? ` · 标准差 ${window.grossInformation.sampleStd}`
                    : ''}
                  （观测 {window.grossInformation.count}）
                </dd>
              </div>
            )}
            {window.netInformation && (
              <div>
                <dt>费后信息分布 (Net IR)</dt>
                <dd>
                  均值 {digits(window.netInformation.mean)} · IR{' '}
                  {digits(window.netInformation.ratio)}
                  {window.netInformation.sampleStd
                    ? ` · 标准差 ${window.netInformation.sampleStd}`
                    : ''}
                  （观测 {window.netInformation.count}）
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
                  {dist.sampleStd ? ` · 标准差 ${dist.sampleStd}` : ''}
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
