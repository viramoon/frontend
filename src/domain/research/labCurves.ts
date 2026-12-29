import { compareDecimals } from '../decimal';
import { utcNanos } from '../gapSpans';
import { sessionDate } from '../sessionDate';
import { readingDecimal } from './readings';
import type { LabPoint, LabRun } from './strategyLab';

export type LabWindow = {
  start: string;
  end: string;
  validation_start: string;
  frequency: string;
  start_at?: string;
  end_at?: string;
  validation_start_at?: string;
  first_signal?: string | null;
  observations_only?: boolean;
};

type TrialResult = Pick<
  LabRun,
  | 'metrics'
  | 'validation_start'
  | 'equity_curve'
  | 'training_periods'
  | 'validation_periods'
>;
export type CurveTrial = {
  label: string;
  result: TrialResult;
  curve: readonly LabPoint[];
  curve_digest?: string;
  holding_bars?: number;
  missing_signals?: number;
  missing_labels?: number;
  replayable: boolean;
  funnel: { periods: number; passed_gates: number; funded: number };
  segments: readonly {
    start: string;
    end: string;
    start_at?: string;
    end_at?: string;
    trades: number;
    total_return: string;
  }[];
};
export type CurveRound = {
  number: number;
  digest: string;
  verdict: string;
  data: LabWindow;
  trials: readonly CurveTrial[];
  projection_digest?: string;
  plan_digests?: readonly string[];
  transfer_requests?: readonly string[];
};

export function labDigest(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

function stamp(date: string, at: string | undefined, minute: boolean) {
  if (typeof date !== 'string' || !sessionDate(date)) return null;
  if (!minute) return at === undefined ? date : null;
  if (
    typeof at !== 'string' ||
    at.length !== 30 ||
    !at.startsWith(date + 'T') ||
    !at.endsWith('Z') ||
    utcNanos(at) === null
  )
    return null;
  return at;
}

export function labWindow(data: LabWindow, aborted = false) {
  const minute =
    data.frequency === '1m' && (!aborted || data.start_at !== undefined);
  const start = stamp(data.start, data.start_at, minute);
  const end = stamp(data.end, data.end_at, minute);
  const validation = stamp(
    data.validation_start,
    data.validation_start_at,
    minute,
  );
  if (
    !start ||
    !end ||
    !validation ||
    start > validation ||
    validation > end ||
    (minute && data.first_signal != null)
  )
    return null;
  return {
    minute,
    start,
    end,
    validation,
    observationsOnly: data.observations_only,
  };
}

function values(point: LabPoint) {
  return (
    readingDecimal(point.total_return) &&
    compareDecimals(point.total_return, '-1') !== -1 &&
    readingDecimal(point.drawdown) &&
    compareDecimals(point.drawdown, '0') !== -1 &&
    compareDecimals(point.drawdown, '1') !== 1 &&
    (point.benchmark_return === undefined ||
      (readingDecimal(point.benchmark_return) &&
        compareDecimals(point.benchmark_return, '-1') === 1))
  );
}

export function samePoint(a: LabPoint, b: LabPoint) {
  return (
    !!a &&
    !!b &&
    a.date === b.date &&
    a.at === b.at &&
    a.total_return === b.total_return &&
    a.drawdown === b.drawdown &&
    a.benchmark_return === b.benchmark_return
  );
}

export function originalPoints(result: TrialResult) {
  const { training_periods: training, validation_periods: validation } = result;
  if (
    training === undefined ||
    validation === undefined ||
    !Number.isSafeInteger(training) ||
    !Number.isSafeInteger(validation) ||
    training < 1 ||
    validation < 1 ||
    training > 500_000 ||
    validation > 500_000
  )
    return null;
  return training + validation + 1;
}

// Training and validation are counts of settlement periods. The opening
// observation precedes both, and the first validation settlement must survive.
export function validEquityCurve(
  points: readonly LabPoint[],
  result: TrialResult,
  sample?: LabWindow,
  shortened = false,
) {
  const original = originalPoints(result);
  if (
    !original ||
    !Array.isArray(points) ||
    points.length < 3 ||
    !result.validation_start
  )
    return false;
  const limit = Math.min(1500, original);
  if (shortened ? points.length >= limit : points.length !== limit)
    return false;
  const window = sample ? labWindow(sample) : undefined;
  if (
    sample &&
    (!window || sample.validation_start !== result.validation_start)
  )
    return false;
  const boundary = window?.validation ?? result.validation_start;
  let previous = '';
  let split = -1;
  for (const [i, point] of points.entries()) {
    if (!point || !values(point)) return false;
    const time = stamp(point.date, point.at, window?.minute ?? false);
    if (!time || time <= previous) return false;
    if (
      i === 0 &&
      ((window && window.start !== time) ||
        compareDecimals(point.total_return, '0') !== 0 ||
        compareDecimals(point.drawdown, '0') !== 0 ||
        (point.benchmark_return !== undefined &&
          compareDecimals(point.benchmark_return, '0') !== 0))
    )
      return false;
    if (time === boundary) split = i;
    previous = time;
  }
  return (
    (!window || previous === window.end) &&
    split >= 2 &&
    split - 1 <= (result.training_periods ?? 0) &&
    points.length - split <= (result.validation_periods ?? 0) &&
    (!sample?.first_signal || points[split - 1].date === sample.first_signal) &&
    points.at(-1)?.total_return === result.metrics.total_return
  );
}

export function validTrialPath(t: CurveTrial, sample: LabWindow) {
  const window = labWindow(sample);
  const points = t.curve;
  if (
    !window ||
    !Array.isArray(points) ||
    !Array.isArray(t.segments) ||
    t.segments.length > 3
  )
    return false;
  const { minute, start, end, validation } = window;
  const full = t.result.validation_start !== undefined;
  if (!full) {
    if (
      minute ||
      t.curve_digest !== undefined ||
      t.result.equity_curve !== undefined ||
      points.length > 120 ||
      !points.every(
        (p, i) =>
          p &&
          values(p) &&
          stamp(p.date, p.at, false) &&
          p.benchmark_return === undefined &&
          p.date >= validation &&
          p.date <= end &&
          (!i || points[i - 1].date < p.date),
      )
    )
      return false;
  } else {
    const nested = t.result.equity_curve;
    if (
      start === end ||
      (t.curve_digest !== undefined && !labDigest(t.curve_digest)) ||
      !validEquityCurve(
        points,
        t.result,
        sample,
        t.curve_digest !== undefined,
      ) ||
      (nested !== undefined &&
        (!Array.isArray(nested) ||
          nested.length !== points.length ||
          !nested.every((p, i) => samePoint(p, points[i]))))
    )
      return false;
  }
  let previous = '';
  let trades = 0;
  for (const segment of t.segments) {
    if (
      !segment ||
      !readingDecimal(segment.total_return) ||
      !Number.isSafeInteger(segment.trades) ||
      segment.trades < 0 ||
      segment.trades > t.funnel.funded
    )
      return false;
    const from = stamp(segment.start, segment.start_at, minute);
    const to = stamp(segment.end, segment.end_at, minute);
    if (
      !from ||
      !to ||
      from < validation ||
      from > to ||
      to > end ||
      from <= previous ||
      (full && !previous && from !== validation)
    )
      return false;
    previous = to;
    trades += segment.trades;
  }
  return (!full || previous === end) && trades === t.funnel.funded;
}

export function trialCoverage(t: CurveTrial, sample: LabWindow) {
  const {
    holding_bars: holding = 1,
    missing_signals: missing = 0,
    missing_labels: labels = 0,
  } = t;
  if (
    !Number.isSafeInteger(holding) ||
    holding < 1 ||
    holding > 100000 ||
    !Number.isSafeInteger(missing) ||
    !Number.isSafeInteger(labels) ||
    labels < 0 ||
    labels > missing ||
    missing > t.funnel.periods ||
    t.funnel.periods > 500000 ||
    t.funnel.passed_gates > t.funnel.periods - missing ||
    (t.replayable &&
      (sample.frequency === '1m' || missing > 0 || holding !== 1))
  )
    return null;
  return { missing, labels };
}
