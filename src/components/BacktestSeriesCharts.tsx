import { useId, useMemo, useState } from 'react';
import { AnalysisChart, AnalysisChartCredits } from './AnalysisChart';

export type BacktestSeries = readonly {
  session: string;
  value: string | null;
}[];
type BenchmarkSeries = { title: string; equity: BacktestSeries };
const drawdownPlaces = 8;

function drawdowns(equity: BacktestSeries) {
  const parts = equity.map(({ value }) => value?.split('.'));
  const precision = parts.reduce(
    (max, part) => Math.max(max, part?.[1]?.length ?? 0),
    0,
  );
  const percentScale = 10n ** BigInt(drawdownPlaces + 2);
  let peak = 0n;
  return parts.map((part) => {
    if (part === undefined) return null;
    const [whole, fraction = ''] = part;
    const value = BigInt(whole + fraction.padEnd(precision, '0'));
    if (value > peak) peak = value;
    if (peak === 0n) return null;

    const rounded = ((peak - value) * percentScale + peak / 2n) / peak;
    const digits = rounded.toString().padStart(drawdownPlaces + 1, '0');
    const sign = rounded > 0n ? '-' : '';
    return `${sign}${digits.slice(0, -drawdownPlaces)}.${digits.slice(-drawdownPlaces)}`;
  });
}

export function BacktestSeriesCharts({
  equity,
  currency,
  drawdown,
  benchmark,
}: {
  equity: BacktestSeries;
  currency: string;
  drawdown?: BacktestSeries;
  benchmark?: BenchmarkSeries;
}) {
  const id = useId();
  const heading = `${id}-analysis`;
  const [readoutOpen, setReadoutOpen] = useState(false);
  const hasEquity = equity.some(({ value }) => value !== null);
  const { equityPoints, drawdownPoints, overlays, benchmarkBySession } =
    useMemo(() => {
      const reported =
        drawdown &&
        new Map(drawdown.map(({ session, value }) => [session, value]));
      const derived = reported ? undefined : drawdowns(equity);
      return {
        equityPoints: equity.map(({ session, value }) => ({
          label: session,
          value,
        })),
        drawdownPoints: equity.map(({ session }, index) => ({
          label: session,
          value: reported
            ? (reported.get(session) ?? null)
            : (derived?.[index] ?? null),
        })),
        overlays: benchmark && [
          {
            name: benchmark.title,
            points: benchmark.equity.map(({ session, value }) => ({
              label: session,
              value,
            })),
          },
        ],
        benchmarkBySession:
          benchmark &&
          new Map(
            benchmark.equity.map(({ session, value }) => [session, value]),
          ),
      };
    }, [equity, drawdown, benchmark]);
  return (
    <section
      className="result-section analysis-result"
      aria-labelledby={heading}
    >
      <h3 id={heading}>净值与回撤</h3>
      {hasEquity ? (
        <>
          <AnalysisChart
            title="净值曲线"
            unit={currency}
            points={equityPoints}
            seriesName={benchmark ? '策略' : undefined}
            overlays={overlays}
            linkGroup={id}
          />
          <AnalysisChart
            title="回撤曲线"
            unit="%"
            tone="warning"
            points={drawdownPoints}
            linkGroup={id}
            area
          />
          <details
            className="result-provenance"
            onToggle={({ currentTarget }) => setReadoutOpen(currentTarget.open)}
          >
            <summary>查看逐会话净值与回撤</summary>
            {readoutOpen && (
              <div
                className="result-table-wrap"
                role="region"
                aria-label="逐会话净值与回撤表"
                tabIndex={0}
              >
                <table className="result-table analysis-readouts">
                  <thead>
                    <tr>
                      <th scope="col">会话</th>
                      <th scope="col">净值（{currency}）</th>
                      {benchmark && (
                        <th scope="col">
                          {benchmark.title}（{currency}）
                        </th>
                      )}
                      <th scope="col">回撤（%）</th>
                    </tr>
                  </thead>
                  <tbody>
                    {equity.map(({ session, value }, index) => (
                      <tr key={session}>
                        <th scope="row">{session}</th>
                        <td>{value ?? '不可用'}</td>
                        {benchmarkBySession && (
                          <td>{benchmarkBySession.get(session) ?? '不可用'}</td>
                        )}
                        <td>{drawdownPoints[index].value ?? '不可用'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </details>
          {!drawdown && (
            <p className="job-note">
              以已返回会话的运行峰值计算百分比回撤，从首个正净值开始，保留 8
              位小数。
            </p>
          )}
          <AnalysisChartCredits />
        </>
      ) : (
        <p className="job-note">此作业未提供可用的逐会话净值。</p>
      )}
    </section>
  );
}
