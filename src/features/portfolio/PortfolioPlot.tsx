import { researchDecimal } from '../../domain/research/readings';
import { useEffect, useRef } from 'react';
import {
  ColorType,
  LineSeries,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { PortfolioEquityPoint } from '../../api/generated/types.gen';
import { useViewportTiers } from '../../hooks/useViewportTiers';

const defaultMono =
  "'IBM Plex Mono', ui-monospace, 'SFMono-Regular', Consolas, monospace";

function readPlotTokens(container: HTMLDivElement) {
  const doc = container.ownerDocument;
  const view = doc.defaultView;
  const rootStyle = view?.getComputedStyle(doc.documentElement);
  const hostStyle = view?.getComputedStyle(container);
  const token = (name: string) =>
    hostStyle?.getPropertyValue(name).trim() ||
    rootStyle?.getPropertyValue(name).trim() ||
    '';
  const pxMatch = /^(\d+(?:\.\d+)?)px$/.exec(rootStyle?.fontSize?.trim() ?? '');
  const rootPx = pxMatch ? Number(pxMatch[1]) : 16;
  const scale = Math.min(Math.max((rootPx || 16) / 16, 0.875), 1.5);
  return {
    fontSize: Math.round(12 * scale),
    fontFamily: token('--mono') || defaultMono,
    textColor: token('--chart-muted-ink') || token('--muted') || '#94a7c4',
    surface: token('--chart-canvas-surface') || '#0b111e',
    gridColor: token('--chart-grid') || '#142036',
    scaleBorder: token('--chart-scale-border') || '#2a3b58',
    lineColor: token('--chart-line-primary') || '#8ad4e6',
  };
}

export default function PortfolioPlot({
  history,
  onHover,
}: {
  history: PortfolioEquityPoint[];
  onHover: (at?: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const viewport = useViewportTiers();
  const dprTier = viewport['data-dpr-tier'];
  const viewportTier = viewport['data-viewport-tier'];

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

    const tokens = readPlotTokens(container);
    const chart = createChart(container, {
      autoSize: true,
      layout: {
        attributionLogo: false,
        textColor: tokens.textColor,
        fontFamily: tokens.fontFamily,
        fontSize: tokens.fontSize,
        background: { type: ColorType.Solid, color: tokens.surface },
      },
      grid: {
        horzLines: { color: tokens.gridColor },
        vertLines: { color: tokens.gridColor },
      },
      rightPriceScale: { visible: false },
      timeScale: { borderColor: tokens.scaleBorder },
      handleScroll: false,
      handleScale: false,
    });
    chartRef.current = chart;
    const series = chart.addSeries(LineSeries, {
      color: tokens.lineColor,
      lineWidth: 2,
      pointMarkersVisible: true,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    seriesRef.current = series;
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
      seriesRef.current = null;
      chartRef.current = null;
      chart.remove();
    };
  }, [history, onHover]);

  useEffect(() => {
    const container = host.current;
    const chart = chartRef.current;
    if (!container || !chart) return;
    const tokens = readPlotTokens(container);
    chart.applyOptions?.({
      layout: {
        textColor: tokens.textColor,
        fontFamily: tokens.fontFamily,
        fontSize: tokens.fontSize,
        background: { type: ColorType.Solid, color: tokens.surface },
      },
      grid: {
        horzLines: { color: tokens.gridColor },
        vertLines: { color: tokens.gridColor },
      },
      timeScale: { borderColor: tokens.scaleBorder },
    });
    seriesRef.current?.applyOptions?.({ color: tokens.lineColor });
    if (container.clientWidth > 0 && container.clientHeight > 0) {
      chart.resize(container.clientWidth, container.clientHeight);
    }
  }, [dprTier, viewportTier]);

  return (
    <div
      {...viewport}
      className="portfolio-chart"
      ref={host}
      aria-hidden="true"
    />
  );
}
