import {
  useQueries,
  type Query,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useMemo } from 'react';
import { requestStatus } from '../../api/adminWeb';
import {
  AnalysisChart,
  AnalysisChartCredits,
} from '../../components/AnalysisChart';
import { BacktestReviewNotice } from '../../components/BacktestReviewNotice';
import {
  researchNetworkMode,
  type ResearchAdapter,
  type RunDetail,
  type RunRequest,
  type RunResult,
  type RunPerformance,
} from '../../domain/research/adapter';
import { signedDecimalDelta } from '../../domain/decimal';
import { decimalDifference, monthlyReturns } from './reviewMath';
import { runReviewQuery } from './runReviewQuery';
import './run-review.css';

const rows = [
  { key: 'cagr', label: 'CAGR（%）', lowerIsBetter: false },
  { key: 'volatility', label: '年化波动率（%）', lowerIsBetter: true },
  { key: 'sharpe', label: 'Sharpe', lowerIsBetter: false },
  { key: 'maxDrawdown', label: '最大回撤（%）', lowerIsBetter: true },
  { key: 'turnover', label: '换手（%）', lowerIsBetter: true },
] as const;

function coverageCell(
  id: string,
  detail: UseQueryResult<RunDetail | null>,
  performance: RunPerformance | undefined,
) {
  if (detail.isPaused) return '离线，等候重新读取';
  if (detail.isPending) return <span role="status">正在读取</span>;
  if (detail.isError) {
    const status = requestStatus(detail.error);
    if (status === 401 || status === 403) return '无权读取该作业';
    return (
      <>
        读取失败{' '}
        <button
          type="button"
          aria-label={`重读作业 ${id}`}
          onClick={() => void detail.refetch()}
        >
          重试
        </button>
      </>
    );
  }
  if (!detail.data) return '未找到作业';
  if (detail.data.status === 'queued' || detail.data.status === 'running')
    return '作业尚未完成';
  if (!performance) return '未提供可比的完整绩效窗';
  return (
    <>
      {performance.start && performance.end
        ? `${performance.start} 至 ${performance.end}`
        : '服务未提供起止日'}
      {performance.riskFree && (
        <small>
          {performance.riskFree === 'rf=0'
            ? '无风险收益率为零'
            : `无风险收益率来源 ${performance.riskFree}`}
        </small>
      )}
    </>
  );
}

type EquityRun = {
  id: string;
  currency: string;
  account: 'cash' | 'margin';
  priceBasis: string;
  equity: RunResult['equity'];
};

export const accountLabels = { cash: '现金账户', margin: '保证金账户' };

function basisLabel({ account, priceBasis, currency }: EquityRun) {
  return `${accountLabels[account]} · ${priceBasis} · ${currency}`;
}

function EquityOverlay({ runs }: { runs: EquityRun[] }) {
  const sessions = [
    ...new Set(
      runs.flatMap(({ equity }) => equity.map(({ session }) => session)),
    ),
  ].sort();
  const series = runs.map(({ id, equity }) => {
    const values = new Map(
      equity.map(({ session, value }) => [session, value]),
    );
    return {
      name: id,
      points: sessions.map((label) => ({
        label,
        value: values.get(label) ?? null,
      })),
    };
  });
  return (
    <AnalysisChart
      title={`多 Run 净值对比 · ${basisLabel(runs[0])}`}
      unit={runs[0].currency}
      points={series[0].points}
      seriesName={series[0].name}
      overlays={series.slice(1)}
    />
  );
}

function EquityComparison({ runs }: { runs: readonly EquityRun[] }) {
  const groups = new Map<string, EquityRun[]>();
  for (const run of runs) {
    const key = JSON.stringify([run.account, run.priceBasis, run.currency]);
    const group = groups.get(key) ?? [];
    if (run.equity.some(({ value }) => value !== null)) group.push(run);
    groups.set(key, group);
  }
  const plotted = [...groups.entries()].filter(
    ([, group]) => group.length >= 2,
  );
  return (
    <div className="analysis-result result-section">
      {groups.size > 1 && (
        <p className="job-note">
          所选作业包含不同口径，按账户类型、价格口径和币种查看各组。
        </p>
      )}
      {plotted.length === 0 ? (
        <p className="job-note">
          至少选择两个口径一致且提供逐会话净值的作业，即可叠加曲线。
        </p>
      ) : (
        <>
          {plotted.map(([key, group]) => (
            <EquityOverlay key={key} runs={group} />
          ))}
          <AnalysisChartCredits />
        </>
      )}
    </div>
  );
}

export function RunComparison({
  adapter,
  ids,
  remove,
}: {
  adapter: ResearchAdapter;
  ids: string[];
  remove: (id: string) => void;
}) {
  const details = useQueries({
    queries: ids.map((id) => ({
      networkMode: researchNetworkMode(adapter.source),
      gcTime: adapter.source === 'web' ? 0 : undefined,
      queryKey: ['research', adapter.source, 'run', id],
      queryFn: () => adapter.run(id),
      refetchInterval: ({ state }: Query<RunDetail | null>) =>
        state.data?.status === 'queued' || state.data?.status === 'running'
          ? 1000
          : false,
    })),
  });
  const reviews = useQueries({
    queries: ids.map((id, index) => {
      const run = details[index].data;
      return runReviewQuery(
        id,
        run?.status === 'succeeded' && run.result?.reviewAvailable === true,
      );
    }),
  });
  const equityRuns: EquityRun[] = [];
  const basis = new Map<string, string>();
  for (const [index, detail] of details.entries()) {
    const id = ids[index];
    const result =
      detail.isSuccess &&
      !detail.isPaused &&
      detail.data?.status === 'succeeded'
        ? detail.data.result
        : undefined;
    if (!result) continue;
    const review = reviews[index];
    const published =
      review.data?.state === 'available' ? review.data : undefined;
    const account = published?.account_kind ?? result.manifest.accountKind;
    const priceBasis = published?.price_basis ?? result.manifest.priceBasis;
    const equity =
      published?.equity.map(({ session, net_equity }) => ({
        session,
        value: net_equity ?? null,
      })) ?? (result.reviewAvailable ? [] : result.equity);
    if (!account || !priceBasis || priceBasis === '未提供') continue;
    const run = { id, currency: result.currency, account, priceBasis, equity };
    basis.set(id, basisLabel(run));
    equityRuns.push(run);
  }
  const columns = details.map((detail, index) => ({
    id: ids[index],
    detail,
    review:
      detail.isSuccess &&
      detail.data?.status === 'succeeded' &&
      detail.data.result?.reviewAvailable
        ? reviews[index]
        : undefined,
    request:
      detail.isSuccess && !detail.isPaused ? detail.data?.request : undefined,
    performance:
      detail.isSuccess &&
      !detail.isPaused &&
      detail.data?.status === 'succeeded'
        ? detail.data.result?.performance
        : undefined,
  }));
  return (
    <section
      className="backtest-panel research-stack"
      aria-labelledby="run-comparison-heading"
    >
      <h2 id="run-comparison-heading">已有作业比较</h2>
      {ids.length === 0 ? (
        <p className="job-note">在配置作业列表勾选要比较的作业。</p>
      ) : (
        <>
          <div
            className="result-table-wrap"
            role="region"
            aria-label="已有作业绩效表"
            tabIndex={0}
          >
            <table className="result-table run-comparison">
              <thead>
                <tr>
                  <th scope="col">读数</th>
                  {columns.map(({ id }) => (
                    <th scope="col" key={id}>
                      <code>{id}</code>
                      <button
                        type="button"
                        aria-label={`移除比较 ${id}`}
                        onClick={() => remove(id)}
                      >
                        移除
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">策略版本</th>
                  {columns.map(({ id, request }) => (
                    <td key={id}>
                      {request ? (
                        <code>
                          {request.revision.id}@{request.revision.version}
                        </code>
                      ) : (
                        '不可用'
                      )}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">数据集</th>
                  {columns.map(({ id, request }) => (
                    <td key={id}>{request?.datasetId ?? '不可用'}</td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">请求时间窗（结束日不含）</th>
                  {columns.map(({ id, request }) => (
                    <td key={id}>
                      {request
                        ? `${request.start} 至 ${request.end}`
                        : '不可用'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">数据覆盖</th>
                  {columns.map(({ id, detail, performance }) => (
                    <td key={id}>{coverageCell(id, detail, performance)}</td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">净值口径</th>
                  {columns.map(({ id, review }) => (
                    <td key={id}>
                      {basis.get(id) ?? '不可用'}
                      {review && (
                        <BacktestReviewNotice
                          query={review}
                          label={`作业 ${id} 的逐会话净值`}
                          status={requestStatus(review.error)}
                        />
                      )}
                    </td>
                  ))}
                </tr>
                {rows.map(({ key, label, lowerIsBetter }) => {
                  const baseVal = columns[0]?.performance?.[key] ?? null;
                  return (
                    <tr key={key}>
                      <th scope="row">{label}</th>
                      {columns.map(({ id, performance }, idx) => {
                        const val = performance?.[key] ?? null;
                        const delta =
                          idx > 0 && val !== null && baseVal !== null
                            ? signedDecimalDelta(val, baseVal)
                            : null;
                        const effectiveTone =
                          delta === null || delta.sign === 0
                            ? 'flat'
                            : (lowerIsBetter ? delta.sign < 0 : delta.sign > 0)
                              ? 'up'
                              : 'down';
                        return (
                          <td key={id}>
                            <span>{val ?? '不可用'}</span>
                            {delta && (
                              <small
                                className="run-comp-delta"
                                data-tone={effectiveTone}
                                aria-hidden="true"
                              >
                                Δ {delta.text}
                              </small>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <EquityComparison runs={equityRuns} />
        </>
      )}
    </section>
  );
}

export function RunRelativeBenchmark({
  result,
  hasSessionBenchmark = false,
}: {
  result: RunResult;
  hasSessionBenchmark?: boolean;
}) {
  const difference = result.benchmark
    ? decimalDifference(result.finalEquity, result.benchmark.finalEquity)
    : null;
  return (
    <section
      className="result-section"
      aria-labelledby="review-benchmark-heading"
    >
      <h3 id="review-benchmark-heading">相对基准</h3>
      {difference !== null && (
        <p>
          期末权益差（策略减基准）{' '}
          <strong className="review-number">
            {difference} {result.currency}
          </strong>
        </p>
      )}
      <p className="job-note">
        {hasSessionBenchmark
          ? '逐会话基准净值已叠加在净值曲线中。'
          : result.benchmark
            ? '已提供期末基准权益。逐会话基准净值不可用。'
            : '此作业未提供基准权益或逐会话基准序列。'}
      </p>
    </section>
  );
}

const monthNumbers = Array.from({ length: 12 }, (_, index) =>
  String(index + 1).padStart(2, '0'),
);

function heatLevel(value: string | null | undefined) {
  if (value == null) return;
  const magnitude = BigInt(value.replace(/[-.]/g, ''));
  return magnitude >= 1_000_000_000n
    ? 'high'
    : magnitude >= 300_000_000n
      ? 'middle'
      : 'low';
}

export function MonthlyHeatmap({
  result,
  request,
}: {
  result: RunResult;
  request: RunRequest;
}) {
  const months = useMemo(
    () => monthlyReturns(result.equity, request),
    [result.equity, request],
  );
  const years = [...new Set(months.map(({ month }) => month.slice(0, 4)))];
  const byMonth = new Map(months.map((month) => [month.month, month]));
  return (
    <section
      className="result-section"
      aria-labelledby="monthly-review-heading"
    >
      <h3 id="monthly-review-heading">月度收益热图</h3>
      {months.length === 0 ? (
        <p className="job-note">此作业未提供可用于统计月度收益的逐会话净值。</p>
      ) : (
        <>
          <p className="job-note">
            {months.filter(({ value }) => value !== null).length} /{' '}
            {months.length}{' '}
            个月可计算。以相邻完整月的最后一个会话净值为基准。结果四舍五入至 8
            位小数。
          </p>
          <div
            className="result-table-wrap"
            role="region"
            aria-label="月度收益读数"
            tabIndex={0}
          >
            <table className="result-table review-heatmap">
              <thead>
                <tr>
                  <th scope="col">年份</th>
                  {monthNumbers.map((month, index) => (
                    <th scope="col" key={month}>
                      {index + 1} 月
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {years.map((year) => (
                  <tr key={year}>
                    <th scope="row">{year}</th>
                    {monthNumbers.map((month) => {
                      const cell = byMonth.get(`${year}-${month}`);
                      const value = cell?.value;
                      const tone =
                        value == null
                          ? undefined
                          : value.startsWith('-')
                            ? 'down'
                            : value === '0.00000000'
                              ? 'flat'
                              : 'up';
                      return (
                        <td
                          key={month}
                          data-tone={tone}
                          data-heat={heatLevel(value)}
                          title={cell?.reason}
                        >
                          {value != null ? `${value}%` : cell ? '不可用' : '—'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
