import {
  AnalysisChart,
  AnalysisChartCredits,
} from '../../components/AnalysisChart';
import { decimalSign, formatCurrency } from '../../domain/decimal';
import { researchDecimal } from '../../domain/research/readings';
import { ReadingTable } from '../../components/ReadingTable';
import { useViewportTiers } from '../../hooks/useViewportTiers';
import { lazy, Suspense, useMemo, useState } from 'react';
import type { PortfolioEquityPoint } from '../../api/generated/types.gen';
import { LightweightChartsAttribution } from '../../components/LightweightChartsAttribution';
import { displayDataTime } from '../../components/TerminalStates';

const PortfolioPlot = lazy(() => import('./PortfolioPlot'));

export function PortfolioEquity({
  history,
  currency,
}: {
  history: PortfolioEquityPoint[];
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
  const cashflowEvents = useMemo(
    () =>
      history.filter(
        ({ net_cash_flow }) =>
          net_cash_flow != null &&
          researchDecimal(net_cash_flow) &&
          decimalSign(net_cash_flow) !== 0,
      ),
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
      <div className="portfolio-panel-head">
        <h2 id="portfolio-equity-curve">净权益曲线</h2>
        {!invalid && selected && hasReturns && (
          <div
            className="portfolio-metric-switch"
            role="group"
            aria-label="净权益曲线指标"
          >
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
      </div>
      {invalid ? (
        <p role="alert">无法核验当前估值、净现金流或时间加权收益率。</p>
      ) : selected ? (
        <>
          {showReturns ? (
            <>
              <p className="portfolio-note">
                累计时间加权收益率已剔除现金流影响。缺少核验的区间留空。
              </p>
              <AnalysisChart
                title="累计时间加权收益率"
                points={returns}
                unit="%"
                zeroLine
              />
              <AnalysisChartCredits />
            </>
          ) : (
            <>
              <p className="portfolio-note portfolio-equity-readout">
                <time dateTime={selected.at}>
                  {displayDataTime(selected.at)}
                </time>
                {' · '}
                <span className="portfolio-number">
                  {selected.equity} {currency}
                </span>
                {formatCurrency(selected.equity, currency) !==
                  `${selected.equity} ${currency}` && (
                  <span className="portfolio-human-badge" aria-hidden="true">
                    ≈ {formatCurrency(selected.equity, currency)}
                  </span>
                )}
              </p>
              {cashflowEvents.length > 0 && (
                <div className="equity-cashflow-strip" aria-hidden="true">
                  <span className="equity-cashflow-label">出入金锚点</span>
                  {cashflowEvents.slice(-6).map((pt) => {
                    const sign = decimalSign(pt.net_cash_flow);
                    return (
                      <span
                        key={pt.at}
                        className="equity-cashflow-pill"
                        data-flow={sign === 1 ? 'in' : 'out'}
                        title={`${displayDataTime(pt.at)} · 原始净现金流 ${pt.net_cash_flow} ${currency}`}
                      >
                        {pt.at.slice(5, 10)}{' '}
                        {formatCurrency(pt.net_cash_flow!, currency, {
                          signed: true,
                        })}
                      </span>
                    );
                  })}
                  {cashflowEvents.length > 6 && (
                    <span className="equity-cashflow-more">
                      +{cashflowEvents.length - 6} 笔更早出入金见下表
                    </span>
                  )}
                </div>
              )}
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
                        read: (point: PortfolioEquityPoint) =>
                          point.net_cash_flow,
                      },
                    ]
                  : []),
                ...(hasReturns
                  ? [
                      {
                        title: '累计 TWR（%）',
                        read: (point: PortfolioEquityPoint) =>
                          point.twr_return_pct,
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
