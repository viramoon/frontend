import {
  normalizeMarkerTime,
  type MarketChartMarker,
} from '../../api/marketChartMarkers';
import type { ChartBar, ChartMarker } from '../../domain/market/chart';
import type { MarketPeriod } from '../../domain/market/marketData';
import { periodMilliseconds } from '../../domain/market/marketPeriods';

function inferredClose(start: string, period: MarketPeriod) {
  if (period === '1d' || period === '1w') return;
  // Intraday periods are whole minutes. Shift the seconds, preserving the full fraction.
  const shifted = new Date(
    Date.parse(start.slice(0, 19) + 'Z') + periodMilliseconds[period],
  ).toISOString();
  if (shifted.length === 24) return shifted.slice(0, 19) + start.slice(19);
}

function interval({ time, end: close }: ChartBar, period: MarketPeriod) {
  const start = normalizeMarkerTime(time);
  if (!start) return;
  const end =
    close === undefined
      ? inferredClose(start, period)
      : normalizeMarkerTime(close);
  if (end && start < end) return { time, start, end };
}

export function markerWindow(bars: readonly ChartBar[], period: MarketPeriod) {
  let previous: string | undefined;
  let ordered = true;
  let from: string | undefined;
  let until: string | undefined;
  for (const [index, bar] of bars.entries()) {
    const span = interval(bar, period);
    if (!span) {
      if (
        index === bars.length - 1 ||
        (index === 0 && !normalizeMarkerTime(bar.time))
      )
        return;
      continue;
    }
    if (previous && span.start < previous) ordered = false;
    previous = span.start;
    if (!from || span.start < from) from = span.start;
    if (!until || span.end > until) until = span.end;
  }
  if (from && until) return { from, until, ordered };
}

function firstAtOrAfter(events: readonly MarketChartMarker[], time: string) {
  let left = 0;
  let right = events.length;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    if (events[mid].time < time) left = mid + 1;
    else right = mid;
  }
  return left;
}

export function alignMarkers(
  bars: readonly ChartBar[],
  period: MarketPeriod,
  ordered: boolean,
  events: readonly MarketChartMarker[],
): ChartMarker[] {
  const matches: (ChartMarker | undefined)[] = [];
  let cursor = 0;
  // The API sorts fills by UTC time. On ordered bars, no later bar can fill an earlier gap.
  for (const bar of bars) {
    if (ordered && cursor === events.length) break;
    const span = interval(bar, period);
    if (!span) continue;
    if (!ordered) cursor = firstAtOrAfter(events, span.start);
    while (cursor < events.length && events[cursor].time < span.start) cursor++;
    while (cursor < events.length && events[cursor].time < span.end) {
      const event = events[cursor];
      // Keep the first covering input bar even when out-of-order intervals overlap.
      matches[cursor] ??= {
        ...event,
        barTime: span.time,
        label: event.side === 'buy' ? '模拟买入' : '模拟卖出',
      };
      cursor++;
    }
  }
  return matches.filter((marker) => marker !== undefined);
}
