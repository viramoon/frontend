import { useViewportTiers } from '../../hooks/useViewportTiers';
import { lazy, Suspense, useState } from 'react';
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
  const selected =
    history.find((point) => point.at === hover) ?? history.at(-1);
  return (
    <section
      {...viewport}
      data-point-count={history.length}
      className="portfolio-panel"
      aria-labelledby="portfolio-equity-curve"
    >
      <h2 id="portfolio-equity-curve">净权益曲线</h2>
      {selected ? (
        <>
          <p className="portfolio-note">
            <time dateTime={selected.at}>{displayDataTime(selected.at)}</time>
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
          <details>
            <summary>净权益历史明细</summary>
            <div
              className="result-table-wrap"
              role="region"
              aria-label="净权益历史表"
              tabIndex={0}
            >
              <table className="result-table portfolio-table">
                <caption>金额以 {currency} 计</caption>
                <thead>
                  <tr>
                    <th scope="col">估值时间（UTC）</th>
                    <th scope="col">净权益</th>
                    <th scope="col">当日已实现</th>
                    <th scope="col">当日未实现</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((point) => (
                    <tr key={point.at}>
                      <th scope="row">
                        <time dateTime={point.at}>
                          {displayDataTime(point.at)}
                        </time>
                      </th>
                      <td className="portfolio-number">{point.equity}</td>
                      <td className="portfolio-number">
                        {point.daily_pnl?.realized ?? '不可用'}
                      </td>
                      <td className="portfolio-number">
                        {point.daily_pnl?.unrealized ?? '不可用'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      ) : (
        <p className="portfolio-note">当前快照没有净权益历史。</p>
      )}
    </section>
  );
}
