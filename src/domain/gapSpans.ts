import { sessionDate } from './sessionDate';

export const gapReasonLabels = {
  market_closed: '市场休市',
  settled_sparse: '已结算稀疏时段',
  pending_backfill: '待补采',
  not_subscribed: '未订阅',
};

export type GapSpan = {
  start: string;
  end: string;
  reason: keyof typeof gapReasonLabels;
};

// Date.parse truncates fractions to milliseconds. Keep the original
// subsecond digits for ordering adjacent half-open intervals.
export function utcNanos(value: unknown) {
  if (typeof value !== 'string') return null;
  const m =
    /^(\d{4}-\d{2}-\d{2})T((?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)(?:\.(\d{1,9}))?(?:Z|\+00:00)$/.exec(
      value,
    );
  if (!m || !sessionDate(m[1])) return null;
  const ms = Date.parse(m[1] + 'T' + m[2] + 'Z');
  const ns = BigInt(ms) * 1_000_000n + BigInt((m[3] ?? '').padEnd(9, '0'));
  return ns < 0n || ns > 9223372036854775807n ? null : ns;
}

export function validGapSpans(
  spans: readonly GapSpan[],
  limit: number,
  asOf?: string,
) {
  if (!Array.isArray(spans) || spans.length > limit) return false;
  const last = asOf === undefined ? undefined : utcNanos(asOf);
  if (last === null) return false;
  let previousEnd = 0n;
  for (const span of spans) {
    if (
      !span ||
      typeof span.reason !== 'string' ||
      !Object.hasOwn(gapReasonLabels, span.reason)
    )
      return false;
    const start = utcNanos(span.start);
    const end = utcNanos(span.end);
    if (
      start === null ||
      end === null ||
      start < previousEnd ||
      start >= end ||
      (last !== undefined && end > last)
    )
      return false;
    previousEnd = end;
  }
  return true;
}
