import type {
  InterestChange,
  InterestDay,
  InterestPoint,
  InterestWindow,
  OptionsOpenInterestData,
  ProductPolicy,
} from '../../../api/generated/types.gen';
import { scaledDecimal } from '../decimal';

export type Selection = NonNullable<OptionsOpenInterestData['query']>;
export type GammaReading = {
  spot: string | null;
  spotAt: string;
  exclusions?: string;
  absolute?: string | null;
  wall?: string | null;
  valid: number;
  candidates: number;
  partial: boolean;
  asOf: string;
  model: string;
};
export type InterestReading = {
  window: InterestWindow;
  access?: ProductPolicy;
  fixtureGamma?: GammaReading;
  fixtureSeed?: string;
};

const time = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
export function eastern(value: string, full = false) {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return '—';
  const dateTime = time.format(date);
  return full ? dateTime : dateTime.slice(-8);
}

export function clock(minute: number) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return pad(Math.floor(minute / 60)) + ':' + pad(minute % 60);
}

type Sides = Pick<InterestChange, 'calls' | 'puts'>;
export type Metric = 'total' | 'calls' | 'puts' | 'change';
export const metricNames: Record<Metric, string> = {
  total: '合计',
  calls: 'Call',
  puts: 'Put',
  change: '同合约差值',
};

// Totals are always for observed contracts. A missing side stays unknown.
export function total(row?: Sides | null) {
  if (row?.calls == null && row?.puts == null) return null;
  return BigInt(row?.calls ?? 0) + BigInt(row?.puts ?? 0);
}

export function valueAt(point: InterestPoint | undefined, metric: Metric) {
  if (metric === 'change') return total(point?.change);
  if (metric === 'total') return total(point);
  const value = point?.[metric];
  return value == null ? null : BigInt(value);
}

export function formatCount(value?: bigint | string | null, signed = false) {
  if (value == null) return '—';
  const n = BigInt(value);
  return (signed && n > 0n ? '+' : '') + n.toLocaleString('en-US');
}

export function direction(value?: bigint | string | null) {
  if (value == null || BigInt(value) === 0n) return '';
  return BigInt(value) > 0n ? 'oi-up' : 'oi-down';
}

export function complete(day: InterestDay) {
  return (
    day.discovery_complete &&
    !day.truncated &&
    day.points.at(-1)?.observed_contracts === day.candidate_contracts
  );
}

export function ratio(day: InterestDay) {
  const last = day.points.at(-1);
  if (
    !complete(day) ||
    last?.calls == null ||
    last.puts == null ||
    BigInt(last.calls) === 0n
  )
    return null;
  const calls = BigInt(last.calls);
  return scaledDecimal((BigInt(last.puts) * 1000n + calls / 2n) / calls, 3);
}

// Ratios must use the same matched population as the signed change, even
// when one session discovered many more contracts than the other.
export function matchedRate({
  contracts,
  latest_change,
}: Pick<InterestWindow, 'contracts' | 'latest_change'>) {
  const delta = total(latest_change);
  if (delta == null || !latest_change) return null;
  let before = 0n,
    after = 0n,
    matched = 0;
  for (const row of contracts) {
    if (row.current && row.previous) {
      matched++;
      before += BigInt(row.previous.value);
      after += BigInt(row.current.value);
    }
  }
  if (matched !== latest_change.matched_contracts || after - before !== delta)
    return null;
  if (before === 0n) return '基数为零';
  const magnitude = delta < 0n ? -delta : delta;
  const bp = (magnitude * 10_000n + before / 2n) / before;
  if (!bp && delta) return delta > 0n ? '增幅 <0.01%' : '降幅 <0.01%';
  return (
    (delta > 0n ? '+' : delta < 0n ? '-' : '') + scaledDecimal(bp, 2) + '%'
  );
}

export function compare(a: bigint, b: bigint) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Only dimensionless drawing coordinates may be converted to floating point.
export function fraction(a: bigint, b: bigint) {
  return b === 0n ? 0 : Number((a * 1_000_000n) / b) / 1_000_000;
}

export function aligned(window: InterestWindow) {
  const current = new Map(
    window.current.points.map((point) => [point.minute, point]),
  );
  const previous = new Map(
    window.previous?.points.map((point) => [point.minute, point]),
  );
  const minutes = [...new Set([...current.keys(), ...previous.keys()])].sort(
    (a, b) => a - b,
  );
  return minutes.map((minute) => ({
    minute,
    current: current.get(minute),
    previous: previous.get(minute),
  }));
}
export type AlignedRow = ReturnType<typeof aligned>[number];

export function dateProblem(query: Selection, today?: string) {
  const { expiry, session_date: later, compare_date: earlier } = query;
  for (const value of [expiry, later, earlier]) {
    if (value === undefined) continue;
    if (
      !/^\d{4}-\d{2}-\d{2}$/u.test(value) ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value
    )
      return '请输入有效日期。';
  }
  if (later && expiry && later > expiry) return '观察日不能晚于到期日。';
  if (later && today && later > today) return '观察日不能晚于美东今日。';
  const limit =
    later ?? (today && expiry && today < expiry ? today : (expiry ?? today));
  if (earlier && limit && earlier >= limit) return '对比日必须早于观察日。';
  return null;
}
