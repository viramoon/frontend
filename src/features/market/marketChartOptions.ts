import { useEffect, useMemo, useState } from 'react';
import { readBacktestChartMarkers } from '../../api/marketChartMarkers';
import type { ChartBar } from '../../domain/market/chart';
import type { ChartStudyRequest } from '../../domain/market/chartStudies';
import type {
  CryptoMarket,
  MarketDataAdapter,
  MarketHistory,
  MarketPeriod,
} from '../../domain/market/marketData';
import { alignMarkers, markerWindow } from './markerAlignment';

export function mergeMarketHistories(
  older: MarketHistory,
  newer: MarketHistory,
): MarketHistory {
  const byTime = new Map<
    string,
    { bar: ChartBar; source: 'older' | 'newer'; index: number }
  >();
  older.bars.forEach((bar, index) => {
    byTime.set(bar.time, { bar, source: 'older', index });
  });
  newer.bars.forEach((bar, index) => {
    byTime.set(bar.time, { bar, source: 'newer', index });
  });
  const ordered = [...byTime.values()].sort(
    (left, right) => Date.parse(left.bar.time) - Date.parse(right.bar.time),
  );
  const indicators = newer.indicators.map((indicator, indIdx) => {
    const olderIndicator = older.indicators[indIdx];
    return {
      ...indicator,
      points: ordered.map((item) => {
        const pts =
          item.source === 'older' ? olderIndicator?.points : indicator.points;
        return pts?.[item.index] ?? { status: 'undefined' as const };
      }),
    };
  });
  return {
    ...newer,
    bars: ordered.map((item) => item.bar),
    indicators,
    nextStart: older.nextStart ?? null,
    chartCoverage: older.chartCoverage ?? newer.chartCoverage,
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
    loadingOlder?: boolean;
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

  async function loadOlder(baseHistory?: MarketHistory) {
    const targetHistory = activeResult?.history ?? baseHistory;
    if (!id || !adapter.publishedHistory || !targetHistory?.bars.length) return;
    const earliest = targetHistory.bars[0].time;
    const nextStart = targetHistory.nextStart ?? undefined;
    const currentQuery = query ?? {
      adapter,
      request: { id, cryptoMarket },
      period,
      indicators,
      adjustment,
    };
    setResult({
      query: currentQuery,
      history: targetHistory,
      loadingOlder: true,
    });
    try {
      const older = await adapter.publishedHistory(
        { id, cryptoMarket },
        period,
        {
          indicators,
          adjustment,
          nextStart,
          beforeTime: earliest,
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (older && older.bars.length > 0) {
        setResult({
          query: currentQuery,
          history: mergeMarketHistories(older, targetHistory),
        });
      } else {
        setResult({
          query: currentQuery,
          history: { ...targetHistory, nextStart: null },
        });
      }
    } catch {
      setResult({
        query: currentQuery,
        history: targetHistory,
      });
    }
  }

  return activeResult
    ? { ...activeResult, loaded: true, loadOlder }
    : undefined;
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
