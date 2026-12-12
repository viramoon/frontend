import { useEffect, useRef } from 'react';
import {
  ColorType,
  LineSeries,
  createChart,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { PortfolioEquityPoint } from '../../api/generated/types.gen';

export default function PortfolioPlot({
  history,
  onHover,
}: {
  history: PortfolioEquityPoint[];
  onHover: (at?: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);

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
      onHover(typeof time === 'number' ? points.get(time)?.at : undefined);
    });
    return () => chart.remove();
  }, [history, onHover]);

  return <div className="portfolio-chart" ref={host} aria-hidden="true" />;
}
