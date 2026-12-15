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

export function usePublishedHistory(
  adapter: MarketDataAdapter,
  id: string,
  cryptoMarket: CryptoMarket,
  period: MarketPeriod,
  enabled: boolean,
  indicators: ChartStudyRequest,
) {
  const query = useMemo(
    () =>
      enabled && id
        ? { adapter, request: { id, cryptoMarket }, period, indicators }
        : undefined,
    [adapter, cryptoMarket, enabled, id, indicators, period],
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
  return query && result?.query === query ? result : undefined;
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
