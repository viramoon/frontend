import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  TickMarkType,
  type AutoscaleInfoProvider,
  type ISeriesMarkersPluginApi,
  type IPriceLine,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { displayDataTime, type DisplayTimeZone } from './TerminalStates';
import {
  sameChartBar,
  type ChartBar,
  type ChartComparison,
  type ChartIndicator,
  type ChartMarker,
  type ChartPriceLevel,
  type IndicatorPoint,
} from '../domain/market/chart';

const background = '#0b111e';
const defaultMono =
  "'IBM Plex Mono', ui-monospace, 'SFMono-Regular', Consolas, monospace";
const colors = { up: '#5fd4b3', down: '#e87d88', flat: '#9aaac2' };
export const comparisonColor = '#d6b56e';

export function isChartLineToken(color: string) {
  return color.startsWith('--chart-line-');
}

export function candleDirection(open: string, close: string) {
  const [openInteger, openFraction = ''] = open.split('.');
  const [closeInteger, closeFraction = ''] = close.split('.');
  const scale = Math.max(openFraction.length, closeFraction.length);
  const scaledOpen = BigInt(openInteger + openFraction.padEnd(scale, '0'));
  const scaledClose = BigInt(closeInteger + closeFraction.padEnd(scale, '0'));
  if (scaledClose > scaledOpen) return 'up';
  if (scaledClose < scaledOpen) return 'down';
  return 'flat';
}

function chartTimes(timeZone: DisplayTimeZone) {
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-GB', { ...options, timeZone });
  const formatters = {
    [TickMarkType.Year]: format({ year: 'numeric' }),
    [TickMarkType.Month]: format({ month: 'short' }),
    [TickMarkType.DayOfMonth]: format({ day: '2-digit' }),
    [TickMarkType.Time]: format({ hour: '2-digit', minute: '2-digit' }),
    [TickMarkType.TimeWithSeconds]: format({
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
  };
  return (value: Time, type: TickMarkType) =>
    typeof value === 'number' ? formatters[type].format(value * 1000) : null;
}

export function canvasTime(time: string) {
  return (Date.parse(time) / 1000) as UTCTimestamp;
}

function canvasBar(bar: ChartBar, surface = background) {
  // Numeric conversion is restricted to canvas coordinates.
  const { time, volume, open, high, low, close } = bar;
  const direction = candleDirection(open, close);
  const color = colors[direction];
  return {
    candle: {
      time: canvasTime(time),
      open: Number(open),
      high: Number(high),
      low: Number(low),
      close: Number(close),
      color: direction === 'down' ? surface : color,
      borderColor: color,
      wickColor: color,
    },
    volume: {
      time: canvasTime(time),
      value: Number(volume),
      color: `${color}a0`,
    },
  };
}

type Snapshot = {
  initial: number;
  bars: readonly ChartBar[];
  indicators: readonly ChartIndicator[];
};

function equalPoint(previous?: IndicatorPoint, next?: IndicatorPoint) {
  if (previous === next) return true;
  if (previous?.status !== next?.status) return false;
  if (previous?.status !== 'ready' || next?.status !== 'ready') return true;
  return (
    previous.values.length === next.values.length &&
    previous.values.every((value, column) => value === next.values[column])
  );
}

function equalRow(previous: Snapshot, next: Snapshot, index: number) {
  return (
    sameChartBar(previous.bars[index], next.bars[index]) &&
    next.indicators.every((indicator, column) =>
      equalPoint(
        previous.indicators[column]?.points[index],
        indicator.points[index],
      ),
    )
  );
}

function refreshKind(previous: Snapshot | undefined, next: Snapshot) {
  if (!previous?.bars.length) return 'reset';
  const last = next.bars.length - 1;
  const oldLast = previous.bars.at(-1)!;
  const appended = previous.bars.length === last;
  if (
    appended
      ? !(canvasTime(next.bars[last].time) > canvasTime(oldLast.time))
      : previous.bars.length !== next.bars.length ||
        next.bars[last].time !== oldLast.time
  )
    return 'reset';
  for (let index = 0; index < last; index += 1) {
    if (!equalRow(previous, next, index)) return 'reset';
  }
  return appended || !equalRow(previous, next, last) ? 'tail' : 'unchanged';
}

function chartIndicatorPoint(
  time: UTCTimestamp,
  point: IndicatorPoint | undefined,
  column: number,
) {
  const value = point?.status === 'ready' ? point.values[column] : null;
  return value == null ? { time } : { time, value: Number(value) };
}

function readCanvasTokens(container: HTMLDivElement) {
  const doc = container.ownerDocument;
  const view = doc.defaultView;
  const rootStyle = view?.getComputedStyle(doc.documentElement);
  const theme =
    view?.getComputedStyle(container) ?? getComputedStyle(container);
  const token = (name: string) =>
    theme.getPropertyValue(name).trim() ||
    rootStyle?.getPropertyValue(name).trim() ||
    '';
  const rootPx = Number.parseFloat(rootStyle?.fontSize ?? '16') || 16;
  const scale = Math.min(Math.max(rootPx / 16, 0.875), 1.5);
  const fontSize = Math.round(12 * scale);
  const fontFamily = token('--mono') || defaultMono;
  const surface =
    token('--chart-canvas-surface') || token('--paper') || background;
  const textColor = token('--chart-muted-ink') || token('--muted') || '#b4c3d9';
  const rawLine = token('--line');
  const separatorColor = rawLine || '#22324d';
  const scaleBorder = rawLine || '#2a3b58';
  const gridColor = rawLine
    ? /^#[0-9a-fA-F]{6}$/.test(rawLine)
      ? `${rawLine}88`
      : rawLine
    : token('--chart-grid') || '#142036';
  return {
    theme,
    fontSize,
    fontFamily,
    surface,
    textColor,
    separatorColor,
    scaleBorder,
    gridColor,
  };
}

export function createMarketCanvas(
  container: HTMLDivElement,
  timeZone: DisplayTimeZone,
  indicators: readonly ChartIndicator[],
  comparison: ChartComparison | undefined,
  onSelect: (bars: readonly ChartBar[], index: number) => void,
) {
  let tokens = readCanvasTokens(container);
  const chart = createChart(container, {
    autoSize: true,
    layout: {
      attributionLogo: false,
      background: { type: ColorType.Solid, color: tokens.surface },
      textColor: tokens.textColor,
      fontFamily: tokens.fontFamily,
      fontSize: tokens.fontSize,
      panes: { separatorColor: tokens.separatorColor },
    },
    grid: {
      horzLines: { color: tokens.gridColor },
      vertLines: { color: tokens.gridColor },
    },
    crosshair: { mode: CrosshairMode.Magnet },
    leftPriceScale: {
      visible: Boolean(comparison),
      borderColor: tokens.scaleBorder,
    },
    rightPriceScale: { borderColor: tokens.scaleBorder },
    localization: {
      timeFormatter: (time: Time) =>
        typeof time === 'number'
          ? displayDataTime(new Date(time * 1000).toISOString(), timeZone)
          : String(time),
    },
    timeScale: {
      borderColor: tokens.scaleBorder,
      timeVisible: true,
      tickMarkFormatter: chartTimes(timeZone),
    },
    handleScroll: { vertTouchDrag: false },
  });

  try {
    const seriesOptions = { priceLineVisible: false, lastValueVisible: false };
    const candles = chart.addSeries(CandlestickSeries, seriesOptions);
    const volume = chart.addSeries(
      HistogramSeries,
      { ...seriesOptions, priceFormat: { type: 'volume' } },
      1,
    );
    candles.getPane().setStretchFactor(3);
    volume.getPane().setStretchFactor(1);

    // Keep oscillator panes adjacent when only the second oscillator is enabled.
    const panes = [...new Set(indicators.map(({ pane }) => pane))]
      .filter((pane) => pane >= 2)
      .sort((a, b) => a - b);
    const { theme } = tokens;
    const overlays = [...indicators.entries()]
      .sort(([, a], [, b]) => a.pane - b.pane)
      .flatMap(([indicatorIndex, indicator]) =>
        indicator.lines.map(({ color, histogram }, column) => {
          const pane =
            indicator.pane < 2
              ? indicator.pane
              : panes.indexOf(indicator.pane) + 2;
          const options = {
            ...seriesOptions,
            color: isChartLineToken(color)
              ? theme.getPropertyValue(color).trim()
              : color,
          };
          const series = histogram
            ? chart.addSeries(HistogramSeries, options, pane)
            : chart.addSeries(LineSeries, { ...options, lineWidth: 1 }, pane);
          if (pane >= 2) series.getPane().setStretchFactor(1);
          return { series, indicatorIndex, column };
        }),
      );
    const benchmark =
      comparison &&
      chart.addSeries(LineSeries, {
        ...seriesOptions,
        color: comparisonColor,
        lineWidth: 2,
        priceScaleId: 'left',
      });

    const timescale = chart.timeScale();
    let snapshot: Snapshot | undefined;
    let benchmarkBars: readonly ChartBar[] | undefined;
    let positions = new Map<number, number>();
    let markerPlugin: ISeriesMarkersPluginApi<Time> | undefined;
    let previousMarkers: readonly ChartMarker[] | undefined;
    let previousLevels: readonly ChartPriceLevel[] | undefined;
    let priceLines: IPriceLine[] = [];
    let selected: number | undefined;
    let pointer: { clientX: number; clientY: number } | undefined;

    let positioning = false;
    function position(index: number) {
      const bar = snapshot?.bars[index];
      if (!bar || positioning) return;
      positioning = true;
      try {
        const time = canvasTime(bar.time);
        const range = timescale.getVisibleLogicalRange();
        if (range) {
          // A comparison can add timestamps outside the primary series.
          const logical = timescale.timeToIndex(time);
          if (
            logical !== null &&
            (logical < range.from || logical > range.to)
          ) {
            const width = range.to - range.from;
            const from = Math.max(0, logical - width / 2);
            timescale.setVisibleLogicalRange({ from, to: from + width });
          }
        }
        chart.setCrosshairPosition(Number(bar.close), time, candles);
      } finally {
        positioning = false;
      }
    }

    chart.subscribeCrosshairMove(({ time, point, sourceEvent }) => {
      if (sourceEvent) {
        if (
          sourceEvent.clientX !== pointer?.clientX ||
          sourceEvent.clientY !== pointer?.clientY
        )
          selected = undefined;
        pointer = {
          clientX: sourceEvent.clientX,
          clientY: sourceEvent.clientY,
        };
      } else if (!point && time === undefined) pointer = undefined;

      // The chart reuses the old pixel on resize. Keep an explicit selection
      // at its bar until the user actually moves the pointer.
      if (selected !== undefined) {
        if (typeof time !== 'number' || positions.get(time) !== selected)
          position(selected);
        return;
      }
      if (typeof time !== 'number') return;
      const index = positions.get(time);
      if (index !== undefined && snapshot) onSelect(snapshot.bars, index);
    });

    // Wheel zoom and a drag can recalculate the scale before a pointer move.
    function releaseSelection() {
      selected = undefined;
    }
    container.addEventListener('wheel', releaseSelection, {
      capture: true,
      passive: true,
    });
    container.addEventListener('pointerdown', releaseSelection, true);

    return {
      setData(
        next: Snapshot,
        nextComparison?: ChartComparison,
        markers?: readonly ChartMarker[],
        levels?: readonly ChartPriceLevel[],
      ) {
        const refresh = refreshKind(snapshot, next);
        const appended =
          refresh === 'tail' && next.bars.length !== snapshot?.bars.length;
        const follow =
          selected !== undefined &&
          snapshot &&
          selected === snapshot.bars.length - 1 &&
          snapshot.bars !== next.bars;
        if (refresh === 'reset' && selected !== undefined) {
          selected = undefined;
          chart.clearCrosshairPosition();
        } else if (follow) selected = next.initial;
        snapshot = next;
        if (refresh === 'tail') {
          const index = next.bars.length - 1;
          const row = canvasBar(next.bars[index], tokens.surface);
          positions.set(row.candle.time, index);
          candles.update(row.candle);
          volume.update(row.volume);
          for (const { series, indicatorIndex, column } of overlays)
            series.update(
              chartIndicatorPoint(
                row.candle.time,
                next.indicators[indicatorIndex].points[index],
                column,
              ),
            );
        } else if (refresh === 'reset') {
          const data = next.bars.map((bar) => canvasBar(bar, tokens.surface));
          positions = new Map(
            data.map(({ candle }, index) => [candle.time, index]),
          );
          candles.setData(data.map(({ candle }) => candle));
          volume.setData(data.map((row) => row.volume));
          for (const { series, indicatorIndex, column } of overlays)
            series.setData(
              data.map(({ candle }, index) =>
                chartIndicatorPoint(
                  candle.time,
                  next.indicators[indicatorIndex].points[index],
                  column,
                ),
              ),
            );
        }
        if (
          benchmark &&
          nextComparison &&
          benchmarkBars !== nextComparison.bars
        ) {
          benchmarkBars = nextComparison.bars;
          benchmark.setData(
            benchmarkBars.map(({ time, close }) => ({
              time: canvasTime(time),
              value: Number(close),
            })),
          );
        }
        if (previousMarkers !== markers || refresh === 'reset' || appended) {
          previousMarkers = markers;
          if (markers?.length) markerPlugin ??= createSeriesMarkers(candles);
          markerPlugin?.setMarkers(
            (markers ?? [])
              .filter(({ barTime }) => positions.has(canvasTime(barTime)))
              .map<SeriesMarker<UTCTimestamp>>(
                ({ barTime, side, label, highlighted }) => ({
                  time: canvasTime(barTime),
                  position: side === 'buy' ? 'belowBar' : 'aboveBar',
                  shape:
                    side === 'buy'
                      ? 'arrowUp'
                      : side === 'sell'
                        ? 'arrowDown'
                        : 'circle',
                  color: highlighted
                    ? comparisonColor
                    : side === 'buy'
                      ? colors.up
                      : side === 'sell'
                        ? colors.down
                        : comparisonColor,
                  text: label,
                  size: highlighted ? 2 : undefined,
                }),
              )
              .sort((a, b) => a.time - b.time),
          );
        }
        if (previousLevels !== levels) {
          previousLevels = levels;
          for (const line of priceLines) candles.removePriceLine(line);
          const coordinates = (levels ?? [])
            .map(({ price, tone }) => ({ price: Number(price), tone }))
            .filter(({ price }) => Number.isFinite(price) && price > 0);
          priceLines = coordinates.map(({ price, tone }) =>
            candles.createPriceLine({
              price,
              color: tone === 'neutral' ? comparisonColor : colors[tone],
              lineStyle: LineStyle.Dashed,
              lineWidth: 1,
              axisLabelVisible: false,
            }),
          );
          const prices = coordinates.map(({ price }) => price);
          const autoscaleInfoProvider: AutoscaleInfoProvider | null =
            prices.length > 0
              ? (original) => {
                  const base = original();
                  if (!base?.priceRange) return base;
                  return {
                    ...base,
                    priceRange: {
                      minValue: Math.min(base.priceRange.minValue, ...prices),
                      maxValue: Math.max(base.priceRange.maxValue, ...prices),
                    },
                  };
                }
              : null;
          candles.applyOptions({ autoscaleInfoProvider });
        }
        if (refresh === 'reset') timescale.fitContent();
        else if (follow && selected !== undefined) position(selected);
        return refresh;
      },
      moveCrosshair(index: number) {
        if (!snapshot?.bars[index]) return;
        selected = index;
        position(index);
      },
      resize() {
        tokens = readCanvasTokens(container);
        chart.applyOptions?.({
          layout: {
            background: { type: ColorType.Solid, color: tokens.surface },
            textColor: tokens.textColor,
            fontFamily: tokens.fontFamily,
            fontSize: tokens.fontSize,
            panes: { separatorColor: tokens.separatorColor },
          },
          grid: {
            horzLines: { color: tokens.gridColor },
            vertLines: { color: tokens.gridColor },
          },
          leftPriceScale: { borderColor: tokens.scaleBorder },
          rightPriceScale: { borderColor: tokens.scaleBorder },
          timeScale: { borderColor: tokens.scaleBorder },
        });
        if (container.clientWidth > 0 && container.clientHeight > 0) {
          chart.resize(container.clientWidth, container.clientHeight);
        }
      },
      remove() {
        container.removeEventListener('wheel', releaseSelection, true);
        container.removeEventListener('pointerdown', releaseSelection, true);
        chart.remove();
      },
    };
  } catch (error) {
    chart.remove();
    throw error;
  }
}
