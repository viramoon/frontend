import { sessionDate } from '../../utils/sessionDate';
import type { RunRequest, RunResult } from '../../domain/research/adapter';

function alignedDecimals(left: string, right: string) {
  if (![left, right].every((value) => /^-?\d+(?:\.\d+)?$/.test(value))) return;
  const parts = [left.split('.'), right.split('.')];
  const scale = Math.max(...parts.map((part) => part[1]?.length ?? 0));
  return {
    values: parts.map(([integer, fraction = '']) =>
      BigInt(integer + fraction.padEnd(scale, '0')),
    ),
    scale,
  };
}

function fixedText(value: bigint, places: number) {
  if (places === 0) return value.toString();
  const negative = value < 0n;
  const digits = (negative ? -value : value)
    .toString()
    .padStart(places + 1, '0');
  return `${negative ? '-' : ''}${digits.slice(0, -places)}.${digits.slice(-places)}`;
}

export function compareDecimals(left: string, right: string) {
  const aligned = alignedDecimals(left, right);
  if (!aligned) return null;
  const [a, b] = aligned.values;
  return a === b ? 0 : a < b ? -1 : 1;
}

export function decimalDifference(left: string, right: string, shift = 0) {
  const aligned = alignedDecimals(left, right);
  if (!aligned) return null;
  const {
    values: [a, b],
    scale,
  } = aligned;
  return fixedText(
    (a - b) * 10n ** BigInt(Math.max(0, shift - scale)),
    Math.max(0, scale - shift),
  );
}

function returnPercentage(last: string, prior: string) {
  const aligned = alignedDecimals(last, prior);
  if (!aligned) return null;
  const [value, base] = aligned.values;
  if (base <= 0n) return null;
  const delta = value - base;
  const units =
    ((delta < 0n ? -delta : delta) * 10_000_000_000n + base / 2n) / base;
  return fixedText(delta < 0n ? -units : units, 8);
}

function monthFloor(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function nextMonth(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
}

type MonthReturn = { month: string; value: string | null; reason?: string };

export function monthlyReturns(
  equity: RunResult['equity'],
  request: Pick<RunRequest, 'start' | 'end'>,
): MonthReturn[] {
  const start = sessionDate(request.start.slice(0, 10));
  const end = sessionDate(request.end.slice(0, 10));
  if (
    !start ||
    !end ||
    start >= end ||
    equity.length === 0 ||
    start.getUTCFullYear() < 1970 ||
    end.getUTCFullYear() > 2101
  )
    return [];
  const observed = new Map<string, RunResult['equity'][number][]>();
  for (const point of equity) {
    const month = point.session.slice(0, 7);
    const points = observed.get(month) ?? [];
    points.push(point);
    observed.set(month, points);
  }
  const months: MonthReturn[] = [];
  let prior: string | null = null;
  for (let date = monthFloor(start); date < end; date = nextMonth(date)) {
    const month = date.toISOString().slice(0, 7);
    const points = observed.get(month);
    const full = start <= date && nextMonth(date) <= end;
    const closing =
      full && points?.every(({ value }) => value !== null)
        ? (points.at(-1)?.value ?? null)
        : null;
    const value =
      closing !== null && prior !== null
        ? returnPercentage(closing, prior)
        : null;
    const reason = !full
      ? '作业未覆盖整月'
      : closing === null
        ? '该月缺少净值'
        : '缺少可用的上月月末净值';
    months.push(value === null ? { month, value, reason } : { month, value });
    prior = closing;
  }
  return months;
}
