import type { ChartBar, ChartTimeEvent } from './chart';

export function normalizeMarkerTime(value: string) {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z$/.exec(
    value,
  );
  if (!match) return;
  const [, seconds, fraction = ''] = match;
  const timestamp = Date.parse(seconds + 'Z');
  if (
    Number.isNaN(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 19) !== seconds
  )
    return;
  if (fraction.length === 9) return value;
  return `${seconds}.${fraction.padEnd(9, '0')}Z`;
}

// Calendar times may also carry an offset. Shift only whole seconds so the
// fraction survives both timezone conversion and comparisons at bar edges.
function chartTime(value: string) {
  // Match the chart's UTC midnight convention for date-only daily bars.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value))
    return normalizeMarkerTime(value + 'T00:00:00Z');
  const offset = /[+-]\d{2}:\d{2}$/.exec(value);
  if (!offset) return normalizeMarkerTime(value);
  const local = normalizeMarkerTime(value.slice(0, offset.index) + 'Z');
  if (!local) return;
  const timestamp = Date.parse(local.slice(0, 19) + offset[0]);
  if (!Number.isFinite(timestamp)) return;
  const utc = new Date(timestamp).toISOString();
  if (utc.length === 24) return utc.slice(0, 19) + local.slice(19);
}

type EventLocation =
  | { state: 'covered'; target: number }
  | { state: 'gap' | 'outside'; target?: never };

export function chartTimeline(
  bars: readonly ChartBar[],
  events: readonly ChartTimeEvent[],
) {
  if (!bars.length || !events.length) return [];
  const opens = new Map<number, string>();

  // Bars are ordered. Find the last open at or before the event, normalizing
  // only the timestamps actually visited by the searches.
  function locate(at: string): EventLocation | undefined {
    let left = 0;
    let right = bars.length;
    while (left < right) {
      const mid = Math.floor((left + right) / 2);
      let open = opens.get(mid);
      if (!open) {
        open = chartTime(bars[mid].time);
        if (!open) return;
        opens.set(mid, open);
      }
      if (open <= at) left = mid + 1;
      else right = mid;
    }
    if (!left) return;
    const target = left - 1;
    const last = left === bars.length;
    const end = bars[target].end;
    // Without an explicit end, the last bar only covers its exact open.
    if (end === undefined) {
      if (!last || at === opens.get(target))
        return { target, state: 'covered' };
    } else {
      const until = chartTime(end);
      if (until && at < until) return { target, state: 'covered' };
    }
    return { state: last ? 'outside' : 'gap' };
  }

  return events
    .flatMap((event) => {
      const at = chartTime(event.time);
      if (!at) return [];
      const match = locate(at);
      return match ? [{ event, at, ...match }] : [];
    })
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}
