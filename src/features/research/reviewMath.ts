import { returnPercentage } from '../../domain/decimal';
import { sessionDate } from '../../utils/sessionDate';
import type { RunRequest, RunResult } from '../../domain/research/adapter';

export { compareDecimals, decimalDifference } from '../../domain/decimal';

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
