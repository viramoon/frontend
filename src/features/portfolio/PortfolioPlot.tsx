import { researchDecimal } from '../../domain/research/readings';
import { useEffect, useRef } from 'react';
import {
  ColorType,
  LineSeries,
  createChart,
  type IChartApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { PortfolioEquityPoint } from '../../api/generated/types.gen';
import { useViewportTiers } from '../../hooks/useViewportTiers';

export default function PortfolioPlot({
  history,
  onHover,
}: {
  history: PortfolioEquityPoint[];
  onHover: (at?: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const viewport = useViewportTiers();
  const dprTier = viewport['data-dpr-tier'];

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
      if (Number.isFinite(time) && researchDecimal(point.equity))
        points.set(time, point);
    }
    if (points.size === 0) return;

    const chart = createChart(container, {
      autoSize: true,
      layout: {
        attributionLogo: false,
        textColor: '#94a7c4',
        background: { type: ColorType.Solid, color: '#0b111e' },
      },
      grid: {
        horzLines: { color: '#142036' },
        vertLines: { color: '#142036' },
      },
      rightPriceScale: { visible: false },
      timeScale: { borderColor: '#2a3b58' },
      handleScroll: false,
      handleScale: false,
    });
    chartRef.current = chart;
    const series = chart.addSeries(LineSeries, {
      color: '#8ad4e6',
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
    return () => {
      chartRef.current = null;
      chart.remove();
    };
  }, [history, onHover]);

  useEffect(() => {
    const container = host.current;
    const chart = chartRef.current;
    if (
      container &&
      chart &&
      container.clientWidth > 0 &&
      container.clientHeight > 0
    ) {
      chart.resize(container.clientWidth, container.clientHeight);
    }
  }, [dprTier]);

  return (
    <div
      {...viewport}
      className="portfolio-chart"
      ref={host}
      aria-hidden="true"
    />
  );
}
