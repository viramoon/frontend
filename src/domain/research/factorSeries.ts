import { compareDecimals } from '../decimal';
import { sessionDate } from '../sessionDate';
import type { FactorReport } from './adapter';
import { factorDecimal } from './readings';

type Window = FactorReport['windows'][number];
type DateRow = { date: string; values: Partial<Record<number, string>> };

// One observation per (date, horizon) or (date, quantile). The union of
// dates can be longer than any individual series when observations are sparse.
function align(window: Window, kind: 'ic' | 'equity') {
  const points =
    kind === 'ic' ? window.rollingIcSeries : window.quantileEquitySeries;
  const rows: DateRow[] = [];
  const counts = new Map<number, number>();
  const horizons = new Set(window.decay.map(({ sessions }) => sessions));
  let previous = 0;
  if (points !== undefined && !Array.isArray(points)) return null;
  for (const point of points ?? []) {
    if (!point || typeof point !== 'object') return null;
    let axis: number;
    let value: string;
    if (kind === 'ic' && 'horizon' in point) {
      axis = point.horizon;
      value = point.ic;
      if (
        !horizons.has(axis) ||
        !factorDecimal(value) ||
        compareDecimals(value, '-1') === -1 ||
        compareDecimals(value, '1') === 1
      )
        return null;
    } else if (kind === 'equity' && 'quantile' in point) {
      axis = point.quantile;
      value = point.equity;
      if (
        axis > window.quantiles.length ||
        !factorDecimal(value) ||
        value.startsWith('-')
      )
        return null;
    } else return null;
    const { date } = point;
    if (
      !Number.isSafeInteger(axis) ||
      axis < 1 ||
      axis > 0xffffffff ||
      typeof date !== 'string'
    )
      return null;
    const last = rows.at(-1);
    if (last?.date === date) {
      if (axis <= previous) return null;
      last.values[axis] = value;
    } else {
      if (
        !sessionDate(date) ||
        date < window.start ||
        date > window.end ||
        (last && last.date > date)
      )
        return null;
      rows.push({ date, values: { [axis]: value } });
    }
    previous = axis;
    const count = (counts.get(axis) ?? 0) + 1;
    if (count > 1500) return null;
    counts.set(axis, count);
  }
  const axes = [...counts].sort(([a], [b]) => a - b);
  return { rows, axes };
}

export function factorSeries(window: Window) {
  const ic = align(window, 'ic');
  const equity = align(window, 'equity');
  if (!ic || !equity) return null;
  if (!ic.rows.length && !equity.rows.length)
    return window.seriesTruncated === undefined ? undefined : null;
  if (
    window.phase === 'out_of_sample' ||
    !sessionDate(window.start) ||
    !sessionDate(window.end) ||
    window.start >= window.end ||
    (window.seriesTruncated !== undefined &&
      typeof window.seriesTruncated !== 'boolean') ||
    (window.seriesTruncated &&
      ![...ic.axes, ...equity.axes].some(([, count]) => count === 1500))
  )
    return null;
  return { ic, equity };
}
