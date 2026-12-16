import type { InterestPoint } from '../../../api/generated/types.gen';
import {
  compare,
  fraction,
  valueAt,
  type AlignedRow,
  type Metric,
} from './model';

export type Track = 'current' | 'previous';

function scale(values: bigint[], signed: boolean) {
  let min = values.reduce((a, b) => (a < b ? a : b));
  let max = values.reduce((a, b) => (a > b ? a : b));
  if (signed) {
    if (min > 0n) min = 0n;
    if (max < 0n) max = 0n;
  }
  if (min === max) {
    min = signed || min > 1n ? min - 2n : 0n;
    max += 2n;
  }
  const rough = (max - min + 3n) / 4n;
  const base = 10n ** BigInt(rough.toString().length - 1);
  const step =
    ([1n, 2n, 3n, 5n, 10n].find((n) => n * base >= rough) ?? 10n) * base;
  const bottom = (min / step - (min % step < 0n ? 1n : 0n)) * step;
  const top = (max / step + (max % step > 0n ? 1n : 0n)) * step;
  const ticks: bigint[] = [];
  for (let tick = bottom; tick <= top; tick += step) ticks.push(tick);
  return { ticks, y: (value: bigint) => fraction(top - value, top - bottom) };
}

export function chartModel(
  rows: AlignedRow[],
  metric: Metric,
  split: boolean,
  interval: number,
) {
  if (!rows.length) return null;
  const delta = metric === 'change';
  const tracks: Track[] = delta ? ['current'] : ['previous', 'current'];
  const values = rows
    .flatMap((row) => tracks.map((side) => valueAt(row[side], metric)))
    .filter((v): v is bigint => v != null);
  if (!values.length) return null;
  const axis = scale(values, delta);
  const first = rows[0].minute;
  const last = rows[rows.length - 1].minute;
  const separate = !delta && split;
  const x = (minute: number, track: Track) => {
    const rel = first === last ? 0.5 : (minute - first) / (last - first);
    return separate ? rel * 0.45 + (track === 'current' ? 0.55 : 0) : rel;
  };
  const ticks =
    first === last
      ? [first]
      : Array.from(
          new Set(
            Array.from(
              { length: separate ? 3 : 5 },
              (_, i) =>
                first +
                interval *
                  Math.round(
                    (i * (last - first)) / (interval * (separate ? 2 : 4)),
                  ),
            ),
          ),
        );
  const labels = (separate ? tracks : (['current'] as const)).flatMap((side) =>
    ticks.map((minute) => ({ minute, x: x(minute, side) })),
  );
  const paths = tracks.map((side) => {
    let line = '';
    let dots = '';
    let lastPoint: InterestPoint | undefined;
    for (const row of rows) {
      const point = row[side];
      const value = valueAt(point, metric);
      if (!point || value == null) continue;
      const continuous =
        lastPoint &&
        lastPoint.minute + interval === point.minute &&
        (delta
          ? lastPoint.change?.matched_contracts ===
            point.change?.matched_contracts
          : lastPoint.observed_contracts === point.observed_contracts);
      const pos =
        (x(row.minute, side) * 1000).toFixed(3) +
        ' ' +
        (axis.y(value) * 220).toFixed(3);
      line += (continuous ? 'L' : 'M') + pos;
      dots += 'M' + pos + 'l0 0.01';
      lastPoint = point;
    }
    return { side, line, dots };
  });
  const cursors = rows
    .flatMap(({ minute, current, previous }, index) => {
      if (separate)
        return tracks.flatMap((side) =>
          valueAt(rows[index][side], metric) != null
            ? [{ index, minute, side, pos: x(minute, side) }]
            : [],
        );
      const now = valueAt(current, metric);
      if (now == null && (delta || valueAt(previous, metric) == null))
        return [];
      const side: Track = now == null ? 'previous' : 'current';
      return [{ index, minute, side, pos: x(minute, side) }];
    })
    .sort((a, b) => a.pos - b.pos);
  const sorted = values.slice().sort(compare);
  return {
    axis,
    x,
    paths,
    labels,
    cursors,
    tracks,
    separate,
    low: sorted[0],
    high: sorted[sorted.length - 1],
  };
}
