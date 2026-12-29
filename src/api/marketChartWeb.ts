import { marketChart, marketChartIndicators } from './generated/sdk.gen';
import type { ChartValue } from './generated/types.gen';
import { privateOptions } from './adminWeb';
import { WebRequestError } from './index';
import { decimal, matches, wireTime, type Track } from './marketWebModel';
import { periodMilliseconds } from '../domain/market/marketPeriods';
import type { MarketHistory, MarketPeriod } from '../domain/market/marketData';
import type { ChartIndicator, IndicatorPoint } from '../domain/market/chart';
import {
  alignChartStudyPoints,
  chartPresets,
  maxChartStudies,
  type ChartStudy,
  type ChartStudyRequest,
  type StudyDefinition,
} from '../domain/market/chartStudies';

export async function readMarketChartIndicators(
  signal: AbortSignal,
): Promise<readonly StudyDefinition[]> {
  const { data } = await marketChartIndicators({ ...privateOptions, signal });
  return data.definitions;
}

function point(
  value: ChartValue | undefined,
  indicator: ChartStudy,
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
  if (track.indexed) return track.indexed.lastAvailable;
  const { records, observedAt } = track.window;
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const { event } = records[index];
    if (matches(event, track))
      return wireTime(event.exchange_ts ?? event.receive_ts);
  }
  return observedAt;
}

const adjustmentLabels: Record<string, string> = {
  raw: '未复权',
  split: '拆股复权',
  total_return: '全收益复权',
};

export type ProjectedChartQueryOptions = {
  adjustment?: string;
  nextStart?: string;
  beforeTime?: string;
};

export async function readProjectedMarketChart(
  track: Track,
  period: MarketPeriod,
  includeIndicators: ChartStudyRequest,
  signal: AbortSignal,
  chartOptions?: ProjectedChartQueryOptions,
): Promise<MarketHistory | undefined> {
  const { instrument_id, source, product } = track.partition;
  const size = periodMilliseconds[period];
  const observed = Date.parse(projectedWindowTime(track));
  if (!Number.isFinite(observed)) return;
  const adjustment = chartOptions?.adjustment?.trim() || 'raw';

  let start = new Date(observed - size * 750).toISOString();
  let end = new Date(observed + size).toISOString();
  const cursor = chartOptions?.nextStart;
  if (chartOptions?.beforeTime) {
    const before = Date.parse(chartOptions.beforeTime);
    if (!Number.isFinite(before)) throw new Error('Invalid chart boundary');
    // Finance paginates forward within [start, end). A later cursor belongs
    // to the current window, never the window to its left.
    end = chartOptions.beforeTime;
    start =
      cursor && Date.parse(cursor) < before
        ? cursor
        : new Date(before - size * 750).toISOString();
  } else if (cursor) {
    start = cursor;
  }

  const definitions =
    includeIndicators === true ? chartPresets : includeIndicators || [];
  if (definitions.length > maxChartStudies)
    throw new RangeError('Too many chart indicators');
  try {
    const { data } = await marketChart({
      ...privateOptions,
      signal,
      query: {
        instrument_id,
        source,
        product,
        timeframe: period,
        adjustment,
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
      data.series.adjustment !== adjustment ||
      data.provenance.license !== track.window.policy.license ||
      data.provenance.display !== 'authorized_display'
    )
      throw new Error('Market chart provenance changed');

    const rows = data.rows;
    if (!rows.length) {
      // A window can consist entirely of a closure. Walk left without gaps,
      // never revisiting a window or walking past the published coverage.
      const first = Date.parse(data.coverage.first_closed_open_ts ?? '');
      if (
        chartOptions?.beforeTime &&
        first < Date.parse(start) &&
        Date.parse(start) < Date.parse(end)
      ) {
        signal.throwIfAborted();
        return readProjectedMarketChart(
          track,
          period,
          includeIndicators,
          signal,
          {
            adjustment,
            beforeTime: start,
          },
        );
      }
      return;
    }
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

    const provisional = new Set(
      rows.flatMap((row, i) => (row.provisional ? [i] : [])),
    );
    const mapped: ChartIndicator[] = definitions.map((indicator, index) => {
      const rawPoints = rows.map((row) =>
        point(row.indicator_values[index], indicator),
      );
      return {
        id: indicator.id,
        label: indicator.label,
        pane: indicator.pane,
        lines: indicator.lines,
        rawPoints,
        points: alignChartStudyPoints(rawPoints, indicator.lines, provisional),
      };
    });
    return {
      bars,
      indicators: mapped,
      source: `${source} · ${product} · 发布 K 线`,
      adjustment: adjustmentLabels[adjustment] ?? adjustment,
      coverage: `${data.provenance.calendar_id} · ${data.provenance.market_timezone}`,
      projected: true,
      projectionKey: JSON.stringify([
        instrument_id,
        source,
        product,
        period,
        adjustment,
        data.provenance.license,
        data.provenance.calendar_id,
        data.provenance.market_timezone,
      ]),
      nextStart: data.next_start ?? null,
      delayTier: data.provenance.delay_tier,
      chartCoverage: {
        closedBars: data.coverage.closed_bars,
        returnedClosedBars: data.coverage.returned_closed_bars,
        historyComplete: data.coverage.history_complete,
        firstClosedOpenTs: data.coverage.first_closed_open_ts ?? null,
        lastClosedEndTs: data.coverage.last_closed_end_ts ?? null,
        returnedProvisional: data.coverage.returned_provisional,
      },
    };
  } catch (error) {
    if (error instanceof WebRequestError && error.status === 404) return;
    throw error;
  }
}
