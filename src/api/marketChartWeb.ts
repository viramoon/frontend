import { marketChart } from './generated/sdk.gen';
import type { ChartValue } from './generated/types.gen';
import { privateOptions } from './adminWeb';
import { WebRequestError } from './index';
import { decimal, matches, wireTime, type Track } from './marketWebModel';
import { periodMilliseconds } from '../domain/market/marketPeriods';
import type { MarketHistory, MarketPeriod } from '../domain/market/marketData';
import type { ChartIndicator, IndicatorPoint } from '../domain/market/chart';

const indicators = [
  {
    id: 'sma20',
    use: 'indicator.sma@1.0.0',
    params: { period: 20 },
    label: 'SMA (20)',
    pane: 0,
    lines: [{ field: 'value', label: 'SMA 20', color: '#edcb87' }],
  },
  {
    id: 'sma50',
    use: 'indicator.sma@1.0.0',
    params: { period: 50 },
    label: 'SMA (50)',
    pane: 0,
    lines: [{ field: 'value', label: 'SMA 50', color: '#b99aee' }],
  },
  {
    id: 'ema20',
    use: 'indicator.ema@1.0.0',
    params: { period: 20 },
    label: 'EMA (20)',
    pane: 0,
    lines: [{ field: 'value', label: 'EMA 20', color: '--chart-line-primary' }],
  },
  {
    id: 'bollinger20',
    use: 'indicator.bollinger@1.0.0',
    params: { period: 20 },
    label: '布林带 (20)',
    pane: 0,
    lines: [
      { field: 'upper', label: '上轨', color: '#bea5e0' },
      { field: 'middle', label: '中轨', color: '#8984bc' },
      { field: 'lower', label: '下轨', color: '#bea5e0' },
    ],
  },
  {
    id: 'vwap',
    use: 'indicator.vwap@1.0.0',
    params: {},
    label: 'VWAP',
    pane: 0,
    lines: [{ field: 'value', label: 'VWAP', color: '#e9bcdf' }],
  },
  {
    id: 'rsi14',
    use: 'indicator.rsi_wilder@1.0.0',
    params: { period: 14, field: 'close' },
    label: 'Wilder RSI (14)',
    pane: 2,
    lines: [{ field: 'value', label: 'RSI', color: '#edcb87' }],
  },
  {
    id: 'macd',
    use: 'indicator.macd@1.0.0',
    params: { fast_period: 12, slow_period: 26, signal_period: 9 },
    label: 'MACD (12, 26, 9)',
    pane: 3,
    lines: [
      { field: 'macd', label: 'MACD', color: '#e9bcdf' },
      { field: 'signal', label: '信号线', color: '--chart-line-primary' },
      { field: 'histogram', label: '柱值', color: '#83d8bd', histogram: true },
    ],
  },
] as const;

function point(
  value: ChartValue | undefined,
  indicator: (typeof indicators)[number],
): IndicatorPoint {
  if (value?.status === 'warmup') return { status: 'warmup' };
  if (value?.status !== 'ready') return { status: 'undefined' };
  try {
    return {
      status: 'ready',
      values: indicator.lines.map(({ field }) => decimal(value.values[field])),
    };
  } catch {
    return { status: 'undefined' };
  }
}

function projectedWindowTime(track: Track) {
  const { records, observedAt } = track.window;
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const { event } = records[index];
    if (matches(event, track))
      return wireTime(event.exchange_ts ?? event.receive_ts);
  }
  return observedAt;
}

export async function readProjectedMarketChart(
  track: Track,
  period: MarketPeriod,
  includeIndicators: boolean,
  signal: AbortSignal,
): Promise<MarketHistory | undefined> {
  if (period === '1w') return;
  const { instrument_id, source, product } = track.partition;
  const size = periodMilliseconds[period];
  const observed = Date.parse(projectedWindowTime(track));
  if (!Number.isFinite(observed)) return;
  const end = new Date(observed + size).toISOString();
  const start = new Date(observed - size * 750).toISOString();
  const definitions = includeIndicators ? indicators : [];
  try {
    const { data } = await marketChart({
      ...privateOptions,
      signal,
      query: {
        instrument_id,
        source,
        product,
        timeframe: period,
        adjustment: 'raw',
        start,
        end,
        limit: 1000,
        include_provisional: true,
        indicators: definitions.length
          ? JSON.stringify(
              definitions.map(({ use, params }) => ({ use, params })),
            )
          : undefined,
      },
    });
    if (
      data.series.instrument_id !== instrument_id ||
      data.series.source !== source ||
      data.series.product !== product ||
      data.series.timeframe !== period ||
      data.series.adjustment !== 'raw' ||
      data.provenance.license !== track.window.policy.license ||
      data.provenance.display !== 'authorized_display'
    )
      throw new Error('Market chart provenance changed');

    const rows = data.rows;
    if (!rows.length) return;
    const bars = rows.map(({ bar, provisional }) => ({
      time: bar.open_ts,
      end: bar.end_ts,
      open: decimal(bar.open),
      high: decimal(bar.high),
      low: decimal(bar.low),
      close: decimal(bar.close),
      volume: decimal(bar.volume),
      provisional,
    }));
    if (
      bars.some(
        ({ time, end }, index) =>
          !Number.isFinite(Date.parse(time)) ||
          !Number.isFinite(Date.parse(end)) ||
          Date.parse(end) <= Date.parse(time) ||
          (index > 0 && Date.parse(time) <= Date.parse(bars[index - 1].time)),
      )
    )
      throw new Error('Invalid market chart timestamps');
    if (
      data.indicators.length !== definitions.length ||
      data.indicators.some(({ use, params }, index) => {
        const expected = definitions[index];
        const pairs = Object.entries(expected.params);
        return (
          expected.use !== use ||
          Object.keys(params).length !== pairs.length ||
          pairs.some(([key, value]) => params[key] !== value)
        );
      })
    )
      throw new Error('Unexpected market chart indicators');

    const mapped: ChartIndicator[] = definitions.map((indicator, index) => ({
      id: indicator.id,
      label: indicator.label,
      pane: indicator.pane,
      lines: indicator.lines,
      points: rows.map((row) => point(row.indicator_values[index], indicator)),
    }));
    return {
      bars,
      indicators: mapped,
      source: `${source} · ${product} · 发布 K 线`,
      adjustment: '未复权',
      coverage: `已返回 ${data.coverage.returned_closed_bars} 根闭合 K 线${data.coverage.returned_provisional ? '及未闭合预览' : ''} · ${data.provenance.calendar_id} · ${data.provenance.market_timezone}`,
      projected: true,
    };
  } catch (error) {
    if (error instanceof WebRequestError && error.status === 404) return;
    throw error;
  }
}
