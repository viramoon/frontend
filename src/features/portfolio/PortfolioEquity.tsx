import { useEffect, useRef, useState } from 'react';
import {
  ColorType,
  LineSeries,
  createChart,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { PortfolioEquityPoint } from '../../api/generated/types.gen';
import { displayDataTime } from '../../components/TerminalStates';

function useEquityPlot(history: PortfolioEquityPoint[]) {
  const host = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<string>();

  useEffect(() => {
    const container = host.current;
    if (
      !container ||
      typeof ResizeObserver !== 'function' ||
      typeof CanvasRenderingContext2D !== 'function'
    )
      return;

    const points = new Map<UTCTimestamp, PortfolioEquityPoint>();
    for (const point of history) {
      const time = (Date.parse(point.at) / 1000) as UTCTimestamp;
      if (Number.isFinite(time) && Number.isFinite(Number(point.equity)))
        points.set(time, point);
    }
    if (points.size === 0) return;

    const chart = createChart(container, {
      autoSize: true,
      layout: {
        attributionLogo: false,
        textColor: '#beb5d2',
        background: { type: ColorType.Solid, color: '#111022' },
      },
      grid: {
        horzLines: { color: '#302c46' },
        vertLines: { color: '#302c46' },
      },
      rightPriceScale: { visible: false },
      timeScale: { borderColor: '#44405b' },
      handleScroll: false,
      handleScale: false,
    });
    const series = chart.addSeries(LineSeries, {
      color: '#e9bcdf',
      lineWidth: 2,
      pointMarkersVisible: true,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    // The canvas needs approximate coordinates. Readouts use the original strings.
    series.setData(
      [...points]
        .sort(([a], [b]) => a - b)
        .map(([time, point]) => ({ time, value: Number(point.equity) })),
    );
    chart.timeScale().fitContent();
    chart.subscribeCrosshairMove(({ time }) => {
      setHover(typeof time === 'number' ? points.get(time)?.at : undefined);
    });
    return () => chart.remove();
  }, [history]);

  return {
    host,
    selected: history.find((point) => point.at === hover) ?? history.at(-1),
  };
}

export function PortfolioEquity({
  history,
  currency,
}: {
  history: PortfolioEquityPoint[];
  currency: string;
}) {
  const { host, selected } = useEquityPlot(history);
  return (
    <section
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
          <div className="portfolio-chart" ref={host} aria-hidden="true" />
          <a
            className="portfolio-note"
            href="https://www.tradingview.com/"
            target="_blank"
            rel="noreferrer"
          >
            Lightweight Charts™ by TradingView
          </a>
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
