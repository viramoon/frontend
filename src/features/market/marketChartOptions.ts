import { useEffect, useMemo, useState } from 'react';
import { readBacktestChartMarkers } from '../../api/marketChartMarkers';
import type { ChartBar, ChartMarker } from '../../domain/market/chart';
import type { ChartStudyRequest } from '../../domain/market/chartStudies';
import type {
  CryptoMarket,
  MarketDataAdapter,
  MarketHistory,
  MarketPeriod,
} from '../../domain/market/marketData';
import { periodMilliseconds } from '../../domain/market/marketPeriods';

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

function candleEnd(bar: ChartBar, period: MarketPeriod) {
  if (bar.end) return bar.end;
  if (period === '1d' || period === '1w') return;
  return new Date(
    Date.parse(bar.time) + periodMilliseconds[period],
  ).toISOString();
}

function nanosecondKey(time: string) {
  const [seconds, fraction = ''] = time.replace(/Z$/, '').split('.');
  return seconds + '.' + fraction.padEnd(9, '0');
}

export function useBacktestMarkers(
  jobId: string,
  instrument: string,
  currency: string,
  bars: readonly ChartBar[] | undefined,
  period: MarketPeriod,
  enabled: boolean,
) {
  const from = bars?.[0]?.time;
  const last = bars?.at(-1);
  const until = last && candleEnd(last, period);
  const scope = `${jobId}/${instrument}/${currency}/${period}/${from}/${until}`;
  const [result, setResult] = useState<{
    scope: string;
    events: Awaited<ReturnType<typeof readBacktestChartMarkers>>;
    failed?: boolean;
  }>();
  useEffect(() => {
    if (!enabled || !jobId || !from || !until || !instrument) return;
    const controller = new AbortController();
    void readBacktestChartMarkers({
      jobId,
      instrument,
      currency,
      from,
      until,
      signal: controller.signal,
    }).then(
      (events) => {
        if (!controller.signal.aborted) setResult({ scope, events });
      },
      () => {
        if (!controller.signal.aborted)
          setResult({ scope, events: [], failed: true });
      },
    );
    return () => controller.abort();
  }, [currency, enabled, from, instrument, jobId, scope, until]);
  if (!enabled || !jobId) return {};
  if (!until || !from) return { status: '当前周期缺少可核验的成交标记范围' };
  if (result?.scope !== scope) return { status: '正在读取已有回测成交…' };
  if (result.failed) return { status: '无法读取所选回测的成交' };
  const markers: ChartMarker[] = result.events.flatMap((event) => {
    const time = nanosecondKey(event.time);
    const bar = bars?.find((row) => {
      const end = candleEnd(row, period);
      return (
        end !== undefined &&
        nanosecondKey(row.time) <= time &&
        time < nanosecondKey(end)
      );
    });
    if (!bar) return [];
    return [
      {
        ...event,
        barTime: bar.time,
        label: event.side === 'buy' ? '模拟买入' : '模拟卖出',
      },
    ];
  });
  return {
    markers,
    status: markers.length ? undefined : '所选回测在当前标的和时间范围无成交',
  };
}
