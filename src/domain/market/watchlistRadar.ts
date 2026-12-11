import type { ChartBar } from './chart';
import { bookDecimal } from './orderBook';

const hour = 60 * 60 * 1000;
export const watchlistRadarLength = 12;

export type WatchlistRadarSeries = {
  bars: readonly ChartBar[];
  freshness: 'current' | 'stale' | 'unknown';
  source: string;
};

type Ratio = { numerator: bigint; denominator: bigint };

export function watchlistRadarMetrics(series: WatchlistRadarSeries) {
  // Each metric uses one partition and never compares across a missing hour.
  const closed = series.bars
    .filter(({ provisional }) => !provisional)
    .slice(-watchlistRadarLength);
  let start = closed.length - 1;
  while (
    start > 0 &&
    Date.parse(closed[start].time) - Date.parse(closed[start - 1].time) === hour
  ) {
    start--;
  }
  const bars = closed.slice(start);
  const latest = bars.at(-1);
  const previous = bars.at(-2);
  if (!latest || !previous || series.freshness !== 'current')
    return { bars, latest };
  const base = bookDecimal(previous.close);
  const volumeBase = bookDecimal(previous.volume);
  const volume = bookDecimal(latest.volume);
  return {
    bars,
    latest,
    change:
      base > 0n
        ? { numerator: bookDecimal(latest.close) - base, denominator: base }
        : undefined,
    volumeRatio:
      volumeBase > 0n && volume >= 0n
        ? { numerator: volume, denominator: volumeBase }
        : undefined,
  };
}

export function compareWatchlistRatios(left?: Ratio, right?: Ratio) {
  if (!left || !right) return left ? -1 : right ? 1 : 0;
  const difference =
    left.numerator * right.denominator - right.numerator * left.denominator;
  return difference > 0n ? -1 : difference < 0n ? 1 : 0;
}

export function formatWatchlistRatio(value: Ratio, percent: boolean) {
  const { numerator, denominator } = value;
  const absolute = numerator < 0n ? -numerator : numerator;
  const sign = numerator < 0n ? '−' : percent && numerator > 0n ? '+' : '';
  const scale = percent ? 10_000n : 100n;
  const rounded = (absolute * scale * 2n + denominator) / (2n * denominator);
  const digits = rounded.toString().padStart(3, '0');
  return `${sign}${digits.slice(0, -2)}.${digits.slice(-2)}${percent ? '%' : '×'}`;
}
