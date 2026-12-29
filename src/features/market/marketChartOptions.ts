import { useEffect, useMemo, useState } from 'react';
import { readBacktestChartMarkers } from '../../api/marketChartMarkers';
import type { ChartBar } from '../../domain/market/chart';
import {
  alignChartStudyPoints,
  type ChartStudyRequest,
} from '../../domain/market/chartStudies';
import type {
  CryptoMarket,
  MarketDataAdapter,
  MarketHistory,
  MarketPeriod,
} from '../../domain/market/marketData';
import { alignMarkers, markerWindow } from './markerAlignment';

export function hasEarlierHistory(history: MarketHistory) {
  if (!history.projected || !history.bars.length) return false;
  const earliest = Date.parse(history.bars[0].time);
  // history_complete describes the available prefix, not the size of this page.
  return [history.chartCoverage?.firstClosedOpenTs, history.nextStart].some(
    (time) => time != null && Date.parse(time) < earliest,
  );
}

export function mergeMarketHistories(
  older: MarketHistory,
  newer: MarketHistory,
): MarketHistory {
  if (
    !older.projected ||
    !newer.projected ||
    older.projectionKey !== newer.projectionKey ||
    older.source !== newer.source ||
    older.adjustment !== newer.adjustment ||
    older.aggregation !== newer.aggregation ||
    older.delayTier !== newer.delayTier ||
    older.indicators.length !== newer.indicators.length ||
    older.indicators.some(
      (indicator, index) => indicator.id !== newer.indicators[index].id,
    )
  )
    throw new Error('Market history provenance changed');
  const byTime = new Map<
    number,
    { bar: ChartBar; source: 'older' | 'newer'; index: number }
  >();
  older.bars.forEach((bar, index) => {
    byTime.set(Date.parse(bar.time), { bar, source: 'older', index });
  });
  newer.bars.forEach((bar, index) => {
    byTime.set(Date.parse(bar.time), { bar, source: 'newer', index });
  });
  const ordered = [...byTime.values()].sort(
    (left, right) => Date.parse(left.bar.time) - Date.parse(right.bar.time),
  );
  const bars = ordered.map((item) => item.bar);
  const provisional = new Set(
    bars.flatMap((bar, i) => (bar.provisional ? [i] : [])),
  );
  const indicators = newer.indicators.map((indicator, indIdx) => {
    const olderIndicator = older.indicators[indIdx];
    const rawPoints = ordered.map((item) => {
      const series = item.source === 'older' ? olderIndicator : indicator;
      return (
        (series.rawPoints ?? series.points)[item.index] ?? {
          status: 'undefined' as const,
        }
      );
    });
    return {
      ...indicator,
      rawPoints,
      points: alignChartStudyPoints(rawPoints, indicator.lines, provisional),
    };
  });
  const coverage = newer.chartCoverage;
  return {
    ...newer,
    bars,
    indicators,
    nextStart: older.nextStart ?? null,
    chartCoverage: coverage && {
      ...coverage,
      returnedClosedBars: bars.filter((bar) => !bar.provisional).length,
      returnedProvisional: bars.some((bar) => bar.provisional),
    },
  };
}

export function usePublishedHistory(
  adapter: MarketDataAdapter,
  id: string,
  cryptoMarket: CryptoMarket,
  period: MarketPeriod,
  enabled: boolean,
  indicators: ChartStudyRequest,
  adjustment = 'raw',
) {
  const query = useMemo(
    () =>
      enabled && id
        ? {
            adapter,
            request: { id, cryptoMarket },
            period,
            indicators,
            adjustment,
          }
        : undefined,
    [adapter, adjustment, cryptoMarket, enabled, id, indicators, period],
  );
  const [result, setResult] = useState<{
    query: typeof query;
    history?: MarketHistory;
    failed?: boolean;
  }>();
  useEffect(() => {
    if (!query?.adapter.publishedHistory) return;
    const controller = new AbortController();
    void query.adapter
      .publishedHistory(query.request, query.period, {
        indicators: query.indicators,
        adjustment: query.adjustment,
        signal: controller.signal,
      })
      .then(
        (history) => {
          if (!controller.signal.aborted) setResult({ query, history });
        },
        () => {
          if (!controller.signal.aborted) setResult({ query, failed: true });
        },
      );
    return () => controller.abort();
  }, [query]);

  const activeResult = query && result?.query === query ? result : undefined;

  return activeResult ? { ...activeResult, loaded: true } : undefined;
}

export function useEarlierHistory(
  adapter: MarketDataAdapter,
  id: string,
  cryptoMarket: CryptoMarket,
  period: MarketPeriod,
  adjustment: string,
  indicators: ChartStudyRequest,
  base?: MarketHistory,
) {
  const query = useMemo(
    () => ({
      adapter,
      id,
      cryptoMarket,
      period,
      adjustment,
      indicators,
      bars: base?.bars,
      key: base?.projectionKey,
      delay: base?.delayTier,
    }),
    [
      adapter,
      id,
      cryptoMarket,
      period,
      adjustment,
      indicators,
      base?.bars,
      base?.projectionKey,
      base?.delayTier,
    ],
  );
  const [page, setPage] = useState<{
    query: typeof query;
    history: MarketHistory;
    loading?: boolean;
    failed?: boolean;
  }>();
  const current = page?.query === query ? page : undefined;
  const history = current?.history ?? base;
  useEffect(() => {
    if (!current?.loading || !query.adapter.publishedHistory) return;
    const controller = new AbortController();
    const { history } = current;
    const earliest = history.bars[0].time;
    void query.adapter
      .publishedHistory(
        { id: query.id, cryptoMarket: query.cryptoMarket },
        query.period,
        {
          indicators: query.indicators,
          adjustment: query.adjustment,
          nextStart: history.nextStart ?? undefined,
          beforeTime: earliest,
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(15_000),
          ]),
        },
      )
      .then((older) => {
        if (controller.signal.aborted) return;
        if (
          !older?.bars.length ||
          Date.parse(older.bars[0].time) >= Date.parse(earliest)
        )
          throw new Error('Missing earlier bars');
        setPage({ query, history: mergeMarketHistories(older, history) });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setPage({ query, history, failed: true });
      });
    return () => controller.abort();
  }, [current, query]);

  return {
    history,
    loadingOlder: current?.loading,
    olderFailed: current?.failed,
    loadOlder:
      history && adapter.publishedHistory && hasEarlierHistory(history)
        ? () => setPage({ query, history, loading: true })
        : undefined,
  };
}

export function useBacktestMarkers(
  jobId: string,
  instrument: string,
  currency: string,
  bars: readonly ChartBar[] | undefined,
  period: MarketPeriod,
  enabled: boolean,
) {
  const active = Boolean(enabled && jobId && instrument && currency);
  const range = useMemo(
    () => (active && bars?.length ? markerWindow(bars, period) : undefined),
    [active, bars, period],
  );
  const from = range?.from;
  const until = range?.until;
  const request = useMemo(
    () =>
      from && until
        ? { jobId, instrument, currency, period, from, until }
        : undefined,
    [jobId, instrument, currency, period, from, until],
  );
  const [result, setResult] = useState<{
    request: typeof request;
    events: Awaited<ReturnType<typeof readBacktestChartMarkers>>;
    failed?: boolean;
  }>();
  useEffect(() => {
    if (!request) {
      setResult(undefined);
      return;
    }
    const controller = new AbortController();
    void readBacktestChartMarkers({
      ...request,
      signal: controller.signal,
    }).then(
      (events) => {
        if (!controller.signal.aborted) setResult({ request, events });
      },
      () => {
        if (!controller.signal.aborted)
          setResult({ request, events: [], failed: true });
      },
    );
    return () => controller.abort();
  }, [request]);
  const current = request && result?.request === request ? result : undefined;
  const markers = useMemo(
    () =>
      range && bars && current && !current.failed
        ? alignMarkers(bars, period, range.ordered, current.events)
        : undefined,
    [range, bars, period, current],
  );
  if (!enabled || !jobId) return {};
  if (!range) return { status: '当前周期缺少可核验的成交标记范围' };
  if (!current) return { status: '正在读取已有回测成交…' };
  if (current.failed) return { status: '无法读取所选回测的成交' };
  return {
    markers,
    status: markers?.length ? undefined : '所选回测在当前标的和时间范围无成交',
  };
}
