import type { ChartBar } from './chart';
import { periods, type MarketPeriod } from './marketData';
import { bookDecimal } from './orderBook';

const minute = 60_000;
export const periodMilliseconds: Record<MarketPeriod, number> = {
  '1m': minute,
  '5m': 5 * minute,
  '15m': 15 * minute,
  '1h': 60 * minute,
  '4h': 240 * minute,
  '1d': 1440 * minute,
  '1w': 10080 * minute,
};

export function finerPeriods(period: MarketPeriod) {
  const size = periodMilliseconds[period];
  return periods
    .filter(
      ({ id }) =>
        periodMilliseconds[id] < size && size % periodMilliseconds[id] === 0,
    )
    .map(({ id }) => id)
    .reverse();
}

function bucketStart(time: number, period: MarketPeriod) {
  const origin = period === '1w' ? Date.UTC(1970, 0, 5) : 0;
  const size = periodMilliseconds[period];
  return Math.floor((time - origin) / size) * size + origin;
}

function exactVolume(rows: readonly ChartBar[]) {
  const places = rows.reduce(
    (maximum, { volume }) =>
      Math.max(maximum, volume.split('.')[1]?.length ?? 0),
    0,
  );
  const sum = rows.reduce(
    (value, { volume }) => value + bookDecimal(volume, places),
    0n,
  );
  if (!places) return sum.toString();
  const digits = sum.toString().padStart(places + 1, '0');
  return `${digits.slice(0, -places)}.${digits.slice(-places)}`;
}

export function aggregateMarketBars(
  bars: readonly ChartBar[],
  source: MarketPeriod,
  target: MarketPeriod,
  continuousSession: boolean,
) {
  if (
    !finerPeriods(target).includes(source) ||
    (!continuousSession && (target === '1d' || target === '1w'))
  )
    return [];

  const step = periodMilliseconds[source];
  const count = periodMilliseconds[target] / step;
  const buckets = new Map<number, Map<number, ChartBar>>();
  for (const bar of bars) {
    const time = Date.parse(bar.time);
    if (
      bar.provisional ||
      !Number.isFinite(time) ||
      time !== bucketStart(time, source) ||
      (bar.end !== undefined && Date.parse(bar.end) !== time + step) ||
      /\.\d*[1-9]\d*Z$/.test(bar.time)
    )
      continue;
    const start = bucketStart(time, target);
    const bucket = buckets.get(start) ?? new Map<number, ChartBar>();
    bucket.set(time, bar);
    buckets.set(start, bucket);
  }
  return [...buckets]
    .sort(([a], [b]) => a - b)
    .flatMap(([time, bucket]) => {
      if (bucket.size !== count) return [];
      const rows = Array.from({ length: count }, (_, index) =>
        bucket.get(time + step * index),
      );
      if (!rows.every((row) => row !== undefined)) return [];
      const closed = rows;
      const first = closed[0];
      const last = closed[count - 1];
      let high = first.high;
      let low = first.low;
      for (const row of closed) {
        if (bookDecimal(row.high) > bookDecimal(high)) high = row.high;
        if (bookDecimal(row.low) < bookDecimal(low)) low = row.low;
      }
      return [
        {
          time: new Date(time).toISOString(),
          end: new Date(time + periodMilliseconds[target]).toISOString(),
          open: first.open,
          high,
          low,
          close: last.close,
          volume: exactVolume(closed),
        },
      ];
    });
}
