import {
  useQueries,
  type Query,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useMemo } from 'react';
import { requestStatus } from '../../api/adminWeb';
import {
  researchNetworkMode,
  type ResearchAdapter,
  type RunDetail,
  type RunRequest,
  type RunResult,
  type RunPerformance,
} from '../../domain/research/adapter';
import { decimalDifference, monthlyReturns } from './reviewMath';
import './run-review.css';

const rows = [
  { key: 'sharpe', label: 'Sharpe' },
  { key: 'maxDrawdown', label: '最大回撤（%）' },
  { key: 'turnover', label: '换手（%）' },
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
  const columns = details.map((detail, index) => ({
    id: ids[index],
    detail,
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
                    {request ? `${request.start} 至 ${request.end}` : '不可用'}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">数据覆盖</th>
                {columns.map(({ id, detail, performance }) => (
                  <td key={id}>{coverageCell(id, detail, performance)}</td>
                ))}
              </tr>
              {rows.map(({ key, label }) => (
                <tr key={key}>
                  <th scope="row">{label}</th>
                  {columns.map(({ id, performance }) => (
                    <td key={id}>{performance?.[key] ?? '不可用'}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function RunRelativeBenchmark({ result }: { result: RunResult }) {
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
        {result.benchmark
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
