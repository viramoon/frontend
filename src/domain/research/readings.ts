import { compareDecimals } from '../decimal';

export type HistogramBin = { lower: string; upper: string; count: number };
export type EpochLoss = {
  epoch: number;
  train_loss: string;
  validation_loss?: string | null;
};

export function readingDecimal(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 320 &&
    /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)
  );
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

// Round only the display width. The panel keeps the original counts.
export function meterPercent(used: number, total: number) {
  if (!count(used) || !count(total) || !total) return null;
  const base = BigInt(total);
  return used >= total ? 100n : (100n * BigInt(used) + base / 2n) / base;
}

export function elapsedSeconds(start?: number, end?: number) {
  if (!count(start) || !count(end) || end < start) return null;
  return BigInt(end) - BigInt(start);
}

// Legacy snapshots can contain fewer than 24 bins. Equal edges represent
// a constant distribution only when there is a single bin.
export function histogramCount(bins: readonly HistogramBin[]) {
  if (!Array.isArray(bins) || !bins.length || bins.length > 64) return null;
  let observations = 0n;
  let previous: string | undefined;
  for (const bin of bins) {
    if (
      !bin ||
      !readingDecimal(bin.lower) ||
      !readingDecimal(bin.upper) ||
      !count(bin.count) ||
      bin.count > 0xffffffff
    )
      return null;
    const order = compareDecimals(bin.lower, bin.upper);
    if (
      order === 1 ||
      (order === 0 && bins.length !== 1) ||
      (previous !== undefined && compareDecimals(previous, bin.lower) !== 0)
    )
      return null;
    previous = bin.upper;
    observations += BigInt(bin.count);
  }
  return observations || null;
}

export function validLossCurve(points: readonly EpochLoss[]) {
  if (!Array.isArray(points) || points.length > 1500) return false;
  const loss = (v: unknown) =>
    readingDecimal(v) && compareDecimals(v, '0') !== -1;
  return points.every(
    (point, index) =>
      point &&
      count(point.epoch) &&
      point.epoch > (points[index - 1]?.epoch ?? 0) &&
      loss(point.train_loss) &&
      (point.validation_loss == null || loss(point.validation_loss)),
  );
}
