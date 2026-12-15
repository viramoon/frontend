import { sessionDate } from '../sessionDate';
import type { DateWindow } from './adapter';

export const firstRunDay = '1970-01-01';
export const lastRunEnd = '2101-01-01';

// Date.parse normalizes impossible calendar days and truncates sub-ms
// precision. Check both before interpreting the offset of a wire timestamp.
const stamp =
  /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:00(?:\.0+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i;

function utcDay(value: string) {
  if (typeof value !== 'string') return;
  if (sessionDate(value)) return value;
  const match = stamp.exec(value);
  if (!match || !sessionDate(match[1])) return;
  // Use the ECMAScript date-time form even for fractional wire precision.
  const instant = Date.parse(value.toUpperCase().replace(/\.0+/, ''));
  if (!Number.isFinite(instant) || instant % 86_400_000 !== 0) return;
  return new Date(instant).toISOString().slice(0, 10);
}

// The upper bound is an exclusive UTC endpoint. Never shift it by a day.
export function runWindow(input: DateWindow): DateWindow | undefined {
  const start = utcDay(input.start),
    end = utcDay(input.end);
  if (start && end && firstRunDay <= start && start < end && end <= lastRunEnd)
    return { start, end };
}
