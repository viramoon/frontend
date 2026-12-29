import {
  AnalysisChart,
  AnalysisChartCredits,
} from '../../components/AnalysisChart';
import { researchDecimal } from '../../domain/research/readings';
import { ReadingTable } from '../../components/ReadingTable';
import { useViewportTiers } from '../../hooks/useViewportTiers';
import { lazy, Suspense, useMemo, useState } from 'react';
import type { PortfolioEquityPoint } from '../../api/generated/types.gen';
import { LightweightChartsAttribution } from '../../components/LightweightChartsAttribution';
import { displayDataTime } from '../../components/TerminalStates';

const PortfolioPlot = lazy(() => import('./PortfolioPlot'));

type Valuation = PortfolioEquityPoint & {
  net_cash_flow?: string | null;
  twr_return_pct?: string | null;
};

export function PortfolioEquity({
  history,
  currency,
}: {
  history: Valuation[];
  currency: string;
}) {
  const viewport = useViewportTiers();
  const [hover, setHover] = useState<string>();
  const [metric, setMetric] = useState<'equity' | 'twr'>('equity');
  const returns = useMemo(
    () =>
      history.map(({ at, twr_return_pct }) => ({
        label: at,
        value: researchDecimal(twr_return_pct) ? twr_return_pct : null,
      })),
    [history],
  );
  const hasReturns = returns.some(({ value }) => value !== null);
  const hasFlow = history.some(({ net_cash_flow }) => net_cash_flow != null);
  const showReturns = metric === 'twr' && hasReturns;
  const invalid = history.some(
    ({ equity, net_cash_flow, twr_return_pct }) =>
      !researchDecimal(equity) ||
      (net_cash_flow != null && !researchDecimal(net_cash_flow)) ||
      (twr_return_pct != null && !researchDecimal(twr_return_pct)),
  );
  const selected =
    history.find((point) => point.at === hover) ?? history.at(-1);
  return (
    <section
      {...viewport}
      data-point-count={history.length}
      data-metric={showReturns ? 'twr_return_pct' : 'equity'}
      className="portfolio-panel"
      aria-labelledby="portfolio-equity-curve"
    >
      <h2 id="portfolio-equity-curve">净权益曲线</h2>
      {invalid ? (
        <p role="alert">无法核验当前估值、净现金流或时间加权收益率。</p>
      ) : selected ? (
        <>
          {hasReturns && (
            <div role="group" aria-label="净权益曲线指标">
              <button
                type="button"
                aria-pressed={!showReturns}
                onClick={() => {
                  setHover(undefined);
                  setMetric('equity');
                }}
              >
                原币净值
              </button>
              <button
                type="button"
                aria-pressed={showReturns}
                onClick={() => setMetric('twr')}
              >
                TWR 收益率
              </button>
            </div>
          )}
          {showReturns ? (
            <>
              <p className="portfolio-note">
                累计时间加权收益率已剔除现金流影响。缺少核验的区间留空。
              </p>
              <AnalysisChart
                title="累计时间加权收益率"
                points={returns}
                unit="%"
              />
              <AnalysisChartCredits />
            </>
          ) : (
            <>
              <p className="portfolio-note">
                <time dateTime={selected.at}>
                  {displayDataTime(selected.at)}
                </time>
                {' · '}
                <span className="portfolio-number">
                  {selected.equity} {currency}
                </span>
              </p>
              <Suspense
                fallback={
                  <div className="portfolio-chart" role="status">
                    正在加载净权益曲线…
                  </div>
                }
              >
                <PortfolioPlot history={history} onHover={setHover} />
              </Suspense>
              <div className="portfolio-note">
                <LightweightChartsAttribution newTab />
              </div>
            </>
          )}
          <details>
            <summary>净权益历史明细</summary>
            <ReadingTable
              label="净权益历史表"
              caption={`金额以 ${currency} 计`}
              tableClass="portfolio-table"
              rows={history}
              columns={[
                {
                  title: '估值时间（UTC）',
                  read: (point) => (
                    <time dateTime={point.at}>{displayDataTime(point.at)}</time>
                  ),
                },
                { title: '净权益', read: (point) => point.equity },
                ...(hasFlow
                  ? [
                      {
                        title: '本期净现金流',
                        read: (point: Valuation) => point.net_cash_flow,
                      },
                    ]
                  : []),
                ...(hasReturns
                  ? [
                      {
                        title: '累计 TWR（%）',
                        read: (point: Valuation) => point.twr_return_pct,
                      },
                    ]
                  : []),
                {
                  title: '当日已实现',
                  read: (point) => point.daily_pnl?.realized,
                },
                {
                  title: '当日未实现',
                  read: (point) => point.daily_pnl?.unrealized,
                },
              ]}
            />
          </details>
        </>
      ) : (
        <p className="portfolio-note">当前快照没有净权益历史。</p>
      )}
    </section>
  );
}
