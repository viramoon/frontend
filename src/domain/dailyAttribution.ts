import { sessionDate } from './sessionDate';
import { researchDecimal } from './research/readings';
import {
  BUCKET_ORDER,
  type AttributionBucketKey,
  type DomainAttributionBreakdown,
  type DomainAttributionBucket,
} from './subaccountAttribution';

export type AttributionDay = {
  date: string;
  sub_account_id?: string | null;
  attribution: DomainAttributionBreakdown;
};

function validBucket(
  key: AttributionBucketKey,
  bucket: DomainAttributionBucket,
) {
  if (
    !bucket ||
    bucket.venue_bucket !== key ||
    typeof bucket.counts_toward_realized_pnl !== 'boolean'
  )
    return false;
  const {
    event_count,
    filled_event_count,
    total_filled_shares_abs,
    known_fees,
    net_realized_pnl,
    unknown_reasons,
    completeness_status,
  } = bucket;
  if (
    ![event_count, filled_event_count, total_filled_shares_abs].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    filled_event_count > event_count ||
    bucket.unrealized_pnl != null ||
    ![known_fees, net_realized_pnl].every(
      (x) => x == null || researchDecimal(x),
    ) ||
    (!event_count &&
      (known_fees != null ||
        net_realized_pnl != null ||
        total_filled_shares_abs !== 0)) ||
    !Array.isArray(unknown_reasons) ||
    !unknown_reasons.every(
      (reason) =>
        typeof reason === 'string' && reason.length > 0 && reason.length <= 120,
    )
  )
    return false;
  const signal = key === 'signal_hypothetical';
  if (
    signal &&
    (bucket.counts_toward_realized_pnl ||
      net_realized_pnl != null ||
      filled_event_count ||
      total_filled_shares_abs)
  )
    return false;
  if (completeness_status === 'unknown')
    return unknown_reasons.length > 0 && net_realized_pnl == null;
  if (signal)
    return (
      completeness_status === 'hypothetical' ||
      completeness_status === 'hypothetical_unfilled'
    );
  return (
    !unknown_reasons.length &&
    completeness_status === (event_count ? 'complete' : 'empty')
  );
}

// Each page is ordered by date then alias. A continuation prepends older
// rows, which can include other children on the same UTC date.
export function validDailyAttribution(days: readonly AttributionDay[]) {
  if (!Array.isArray(days)) return false;
  let previous = '';
  for (const day of days) {
    if (
      !day ||
      typeof day.date !== 'string' ||
      !sessionDate(day.date) ||
      !day.attribution
    )
      return false;
    const child = day.sub_account_id;
    if (child != null && !accountAlias(child)) return false;
    const key = day.date + '@' + (child ?? '');
    if (
      key <= previous ||
      !BUCKET_ORDER.every((bucket) =>
        validBucket(bucket, day.attribution[bucket]),
      ) ||
      !BUCKET_ORDER.some((bucket) => day.attribution[bucket].event_count > 0)
    )
      return false;
    previous = key;
  }
  return true;
}

export function accountAlias(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[a-z][a-z0-9_-]{0,30}$/.test(value) &&
    !/^d?u\d+$/.test(value)
  );
}

export function dailyCursor(value: string, child?: string) {
  const parts = value.split('@');
  return (
    parts.length === 2 &&
    !!sessionDate(parts[0]) &&
    (!parts[1] || accountAlias(parts[1])) &&
    (!child || parts[1] === child)
  );
}

export const dailyLimit = 1500;

export function validDailyPage(
  days: readonly AttributionDay[],
  cursor?: string | null,
  after?: string,
  child?: string,
) {
  if (!validDailyAttribution(days) || days.length > dailyLimit) return false;
  const key = (day: AttributionDay) =>
    day.date + '@' + (day.sub_account_id ?? '');
  return (
    (!child || days.every((day) => day.sub_account_id === child)) &&
    (!after || !days.length || key(days[days.length - 1]) < after) &&
    (cursor == null || (days.length === dailyLimit && key(days[0]) === cursor))
  );
}
