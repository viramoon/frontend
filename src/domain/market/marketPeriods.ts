import { fixedText } from '../decimal';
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

// All supported periods use whole minutes. Date.parse truncates the fraction
// after milliseconds, including for timestamps with an explicit UTC offset.
function boundary(value: string) {
  return /\.\d*[1-9]/.test(value) ? NaN : Date.parse(value);
}

function completeBucket(
  bucket: ReadonlyMap<number, ChartBar>,
  start: number,
  step: number,
): ChartBar {
  // Distinct aligned starts fill the entire bucket. Visit in time order so
  // equal prices retain the first spelling, even if the input was unordered.
  const first = bucket.get(start)!;
  const end = start + step * bucket.size;
  let high = first.high;
  let low = first.low;
  let highUnits = bookDecimal(high);
  let lowUnits = bookDecimal(low);
  let units = 0n;
  let places = 0;
  for (let time = start; time < end; time += step) {
    const bar = bucket.get(time)!;
    if (time !== start) {
      const upper = bookDecimal(bar.high);
      const lower = bookDecimal(bar.low);
      if (upper > highUnits) {
        highUnits = upper;
        high = bar.high;
      }
      if (lower < lowUnits) {
        lowUnits = lower;
        low = bar.low;
      }
    }
    const { volume } = bar;
    const dot = volume.indexOf('.');
    const scale = dot === -1 ? 0 : volume.length - dot - 1;
    if (scale > places) {
      units *= 10n ** BigInt(scale - places);
      places = scale;
    }
    units += bookDecimal(volume, places);
  }
  return {
    time: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    open: first.open,
    high,
    low,
    close: bucket.get(end - step)!.close,
    volume: fixedText({ units, places }),
  };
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
    if (bar.provisional) continue;
    const time = boundary(bar.time);
    if (
      !Number.isFinite(time) ||
      time !== bucketStart(time, source) ||
      (bar.end !== undefined && boundary(bar.end) !== time + step)
    )
      continue;
    const start = bucketStart(time, target);
    let bucket = buckets.get(start);
    if (!bucket) {
      bucket = new Map();
      buckets.set(start, bucket);
    }
    bucket.set(time, bar);
  }
  const result: ChartBar[] = [];
  for (const start of [...buckets.keys()].sort((a, b) => a - b)) {
    const bucket = buckets.get(start)!;
    if (bucket.size === count) result.push(completeBucket(bucket, start, step));
  }
  return result;
}
