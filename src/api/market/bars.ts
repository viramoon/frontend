import { supportsChartProjection } from '../../domain/market/marketData';
import { sameChartBar, type ChartIndicator } from '../../domain/market/chart';
import type {
  MarketHistory,
  MarketInstrument,
  MarketPeriod,
} from '../../domain/market/marketData';
import {
  aggregateMarketBars,
  finerPeriods,
} from '../../domain/market/marketPeriods';
import { marketBars, marketIndicatorValues } from '../generated/sdk.gen';
import { WebRequestError } from '../index';
import { readProjectedMarketChart } from '../marketChartWeb';
import {
  barRows,
  checkView,
  coverageText,
  decimal,
  matchesPolicy,
  type selectionTracks,
  type Track,
  u64,
} from '../marketWebModel';
import { indexedCoverage, readPartitionRecords } from './partitions';
import { http } from './request';
import { viewWindow } from './wal';

// A chart can come from a native partition, a published series or finer bars.
// Require continuity for all candidate sources, including fallback partitions.
export function sameChartAccess(
  instrument: string,
  previous: readonly Track[],
  next: readonly Track[],
) {
  const forInstrument = (track: Track) =>
    track.partition.instrument_id === instrument;
  const before = previous.filter(forInstrument);
  const after = next.filter(forInstrument);
  return (
    before.length > 0 &&
    before.length === after.length &&
    before.every((track, index) => {
      const current = after[index];
      return (
        track.kind === current.kind &&
        track.partition.source === current.partition.source &&
        track.partition.product === current.partition.product &&
        track.partition.channel === current.partition.channel &&
        matchesPolicy(current.window.policy, track.window.policy) &&
        !!track.indexed === !!current.indexed &&
        u64(track.window.durable) <= u64(current.window.durable)
      );
    })
  );
}

export function refreshHistory(
  previous: MarketHistory | undefined,
  next: MarketHistory | undefined,
) {
  if (
    previous &&
    next &&
    previous.bars.length === next.bars.length &&
    previous.bars.every((bar, index) => sameChartBar(bar, next.bars[index]))
  )
    return { ...next, bars: previous.bars };
  return next;
}

async function readWalChartHistory(
  track: Track,
  indicators: readonly ('close' | 'volume')[],
  signal: AbortSignal,
): Promise<MarketHistory | undefined> {
  const options = http(signal);
  const window = viewWindow(track);
  const { data } = await marketBars({ ...options, query: window });
  checkView(data, track);
  const bars = barRows(data.records, track);
  if (!bars.length) return;
  const values = await Promise.allSettled(
    indicators.map(async (indicator): Promise<ChartIndicator> => {
      const { data: column } = await marketIndicatorValues({
        ...options,
        query: {
          ...window,
          after: data.coverage.after,
          through: data.coverage.through,
          indicator,
        },
      });
      checkView(column, track);
      const points = new Map<string, string>();
      for (const item of column.items) {
        const [barValue] = barRows([item.record], track);
        if (barValue) points.set(barValue.time, decimal(item.value));
      }
      return {
        id: indicator,
        label: indicator === 'close' ? '收盘价' : '成交量',
        pane: indicator === 'close' ? 0 : 2,
        lines: [{ label: indicator, color: '--chart-line-primary' }],
        points: bars.map(({ time }) => {
          const value = points.get(time);
          return value === undefined
            ? { status: 'undefined' as const }
            : { status: 'ready' as const, values: [value] };
        }),
      };
    }),
  );
  return {
    bars,
    source: `${data.access.source} · ${data.access.product}`,
    adjustment: '复权口径未提供',
    coverage: coverageText(data.coverage),
    indicators: values.flatMap((value) =>
      value.status === 'fulfilled' ? [value.value] : [],
    ),
  };
}

async function readIndexedChartHistory(
  track: Track,
  indicators: readonly ('close' | 'volume')[],
  signal: AbortSignal,
): Promise<MarketHistory | undefined> {
  const page = await readPartitionRecords(track, signal);
  const bars = barRows(page.records, track);
  if (!bars.length) return;
  return {
    bars,
    source: `${page.access.source} · ${page.access.product}`,
    adjustment: '复权口径未提供',
    coverage: indexedCoverage(
      page.records.length,
      page.through,
      page.next_before != null,
    ),
    indicators: indicators.map((id) => ({
      id,
      label: id === 'close' ? '收盘价' : '成交量',
      pane: id === 'close' ? 0 : 2,
      lines: [{ label: id, color: '--chart-line-primary' }],
      points: bars.map((bar) => ({ status: 'ready', values: [bar[id]] })),
    })),
  };
}

export function projectionTrack(tracks: ReturnType<typeof selectionTracks>) {
  return (
    tracks.bar ??
    tracks.finerBars[0]?.track ??
    tracks.anyBar ??
    tracks.quote ??
    tracks.trade
  );
}

function chartAccessError(error: unknown, signal: AbortSignal) {
  return (
    signal.aborted ||
    (error instanceof WebRequestError &&
      (error.status === 401 || error.status === 403))
  );
}

export async function readChartHistory(
  instrument: MarketInstrument,
  tracks: ReturnType<typeof selectionTracks>,
  period: MarketPeriod,
  indicators: readonly ('close' | 'volume')[],
  signal: AbortSignal,
  mode: 'primary' | 'comparison' = 'primary',
): Promise<MarketHistory | undefined> {
  if (tracks.bar && !tracks.bar.indexed) {
    try {
      const native = await readWalChartHistory(tracks.bar, indicators, signal);
      if (native) return native;
    } catch (error) {
      if (
        chartAccessError(error, signal) ||
        (mode === 'comparison' &&
          !(error instanceof WebRequestError && error.status === 404))
      )
        throw error;
    }
  }
  const track = projectionTrack(tracks);
  // Comparisons already checked this period before consulting raw partitions.
  if (track && mode === 'primary' && supportsChartProjection(period)) {
    try {
      const published = await readProjectedMarketChart(
        track,
        period,
        false,
        http(signal).signal,
      );
      if (published) return published;
    } catch (error) {
      if (chartAccessError(error, signal)) throw error;
    }
  }
  if (tracks.bar?.indexed) {
    const native = await readIndexedChartHistory(
      tracks.bar,
      indicators,
      signal,
    );
    if (native) return native;
  }
  for (const { track, period: source } of tracks.finerBars) {
    const indexed = track.indexed
      ? await readIndexedChartHistory(track, [], signal)
      : undefined;
    const bars = aggregateMarketBars(
      indexed?.bars ?? barRows(track.window.records, track),
      source,
      period,
      instrument.kind === 'crypto',
    );
    if (bars.length) {
      return {
        bars,
        indicators: [],
        source: `${track.partition.source} · ${track.partition.product}`,
        adjustment: '复权口径未提供',
        coverage: indexed
          ? `${indexed.coverage} · ${bars.length} 个完整时间桶`
          : `在已验证 WAL 内返回 ${bars.length} 个完整时间桶`,
        aggregation: source,
      };
    }
  }
  // Some licensed periods are published as chart snapshots without a WAL
  // partition at the same frequency. Reuse their explicit close boundaries.
  if (
    track &&
    (instrument.kind === 'crypto' || (period !== '1d' && period !== '1w'))
  ) {
    const publishedSignal = http(signal).signal;
    try {
      for (const source of finerPeriods(period)) {
        publishedSignal.throwIfAborted();
        const published = await readProjectedMarketChart(
          track,
          source,
          false,
          publishedSignal,
        );
        if (!published) continue;
        const bars = aggregateMarketBars(
          published.bars,
          source,
          period,
          instrument.kind === 'crypto',
        );
        if (!bars.length) continue;
        return {
          bars,
          source: published.source,
          adjustment: published.adjustment,
          coverage: `在授权发布序列内返回 ${bars.length} 个完整时间桶`,
          indicators: [],
          aggregation: source,
        };
      }
    } catch (error) {
      if (mode === 'comparison' || chartAccessError(error, signal)) throw error;
    }
  }
}
