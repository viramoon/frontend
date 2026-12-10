export type DetailDateRange = { start: string; end: string };

function isUtcDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(date.valueOf()) && date.toISOString().startsWith(value)
  );
}

// Dates and adapter timestamps are normalized to UTC before comparison.
export function includesDetailTime(
  { start, end }: DetailDateRange,
  time: string,
  availableFrom: string,
) {
  const day = time.slice(0, 10);
  return (
    availableFrom <= day && (!start || start <= day) && (!end || day < end)
  );
}

export function detailRangeCoverage(
  { start, end }: DetailDateRange,
  availableFrom: string,
) {
  if (
    (start && !isUtcDate(start)) ||
    (end && !isUtcDate(end)) ||
    (start && end && start >= end)
  )
    return 'invalid';
  if (end && end <= availableFrom) return 'before';
  // A blank start is unbounded if an end was set. Two blanks clear the filter.
  return (start ? start < availableFrom : !!end) ? 'partial' : 'covered';
}
