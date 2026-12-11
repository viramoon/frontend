import type { ChartBar } from '../domain/market/chart';
import { sessionDate } from '../utils/sessionDate';
import { privateOptions, requestStatus } from './adminWeb';
import { marketBars, marketProducts } from './generated/sdk.gen';
import type { ProductPolicy, WalRecord } from './generated/types.gen';
import {
  barRows,
  checkPolicy,
  u64,
  wireTime,
  type Track,
} from './marketWebModel';

const nanosPerSecond = 1_000_000_000n;
const dayMs = 86_400_000;
const lookbackDays = 7;
const maxPages = 8;
const barsByPeriod = { '1h': 3600n, '4h': 14_400n } as const;
type Period = keyof typeof barsByPeriod;

export type FillContext = {
  instrument: string;
  session: string;
  nanos?: string;
};

export function canReadFillContext({ instrument, session }: FillContext) {
  return (
    /^[A-Z0-9][A-Z0-9_.-]*\.[A-Z0-9][A-Z0-9_-]*$/.test(instrument) &&
    sessionDate(session) !== undefined
  );
}

export function fillTime(value?: string) {
  if (value === undefined) return undefined;
  try {
    return wireTime(value);
  } catch {
    return undefined;
  }
}

function barStart(time: string) {
  return (
    BigInt(Date.parse(time.slice(0, 19) + 'Z')) * 1_000_000n +
    BigInt(time.slice(20, 29))
  );
}

type Match = {
  kind: 'match';
  bars: ChartBar[];
  period: Period;
  source: string;
  asOf: string;
};
type Result = Match | { kind: 'missing' | 'incomplete' | 'denied' };

function localBars(data: {
  instrument: string;
  session: string;
  nanos?: string;
  policy: ProductPolicy;
  records: WalRecord[];
  asOf: string;
  durable: string;
}): Match | undefined {
  const { records, instrument, policy } = data;
  const channels = new Set(records.map(({ event }) => event.channel));
  const fill = fillTime(data.nanos) && data.nanos ? u64(data.nanos) : undefined;
  const day = sessionDate(data.session)?.getTime();
  for (const period of Object.keys(barsByPeriod) as Period[]) {
    for (const channel of channels) {
      if (!channel.split(/[-_.]/).includes(period)) continue;
      const track: Track = {
        kind: 'bar_closed',
        partition: {
          source: policy.source,
          product: policy.product,
          instrument_id: instrument,
          channel,
        },
        window: {
          policy,
          records,
          durable: data.durable,
          observedAt: data.asOf,
        },
      };
      const bars = barRows(records, track);
      const matched = bars
        .filter(({ time }) => {
          if (fill === undefined)
            return day === Date.parse(time.slice(0, 10) + 'T00:00:00Z');
          const start = barStart(time);
          // The simulated engine fills on a close. At a shared boundary, retain the closing bar.
          return (
            start < fill &&
            fill <= start + barsByPeriod[period] * nanosPerSecond
          );
        })
        .at(-1);
      if (matched)
        return {
          kind: 'match',
          bars: bars.slice(0, bars.indexOf(matched) + 1),
          period,
          source: `${policy.source} · ${policy.product}`,
          asOf: data.asOf,
        };
    }
  }
}

export async function readFillMarketContext(
  context: FillContext,
  signal: AbortSignal,
): Promise<Result> {
  const date = sessionDate(context.session);
  if (!date || !canReadFillContext(context)) return { kind: 'missing' };
  const time = fillTime(context.nanos);
  const targetMs = time ? Date.parse(time) : date.getTime();
  const from = new Date(targetMs - lookbackDays * dayMs).toISOString();
  const until = time ?? new Date(targetMs + dayMs).toISOString();
  const options = {
    ...privateOptions,
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  };
  const eligible: ProductPolicy[] = [];
  let offset = 0;
  while (true) {
    const { data } = await marketProducts({
      ...options,
      query: { offset, limit: 128 },
    });
    eligible.push(
      ...data.items.filter(
        ({ display_live, record_local }) => display_live && record_local,
      ),
    );
    if (data.next_offset == null) break;
    if (data.next_offset <= offset)
      throw new Error('Invalid market product cursor');
    offset = data.next_offset;
  }

  async function scan(policy: ProductPolicy): Promise<Result> {
    let through: string | undefined;
    let scanned: WalRecord[] = [];
    for (let page = 0; page < maxPages; page += 1) {
      const { data } = await marketBars({
        ...options,
        query: {
          source: policy.source,
          product: policy.product,
          instrument_id: context.instrument,
          from,
          until,
          through,
          limit: 128,
        },
      });
      checkPolicy(data.access, policy);
      if (
        data.instrument_id !== context.instrument ||
        (through && data.coverage.through !== through) ||
        u64(data.coverage.after) > u64(data.coverage.through) ||
        data.coverage.next_after != null
      ) {
        throw new Error('Invalid fill context coverage');
      }
      scanned = [...data.records, ...scanned];
      const match = localBars({
        ...context,
        policy,
        records: scanned,
        asOf: data.as_of,
        durable: data.coverage.durable_through,
      });
      if (match) return match;
      through = data.coverage.after;
      if (through === '0') return { kind: 'missing' };
    }
    return { kind: 'incomplete' };
  }

  const results = await Promise.allSettled(eligible.map(scan));
  let incomplete = false;
  let forbidden = false;
  for (const result of results) {
    if (result.status === 'fulfilled') {
      if (result.value.kind === 'match') return result.value;
      incomplete ||= result.value.kind === 'incomplete';
    } else {
      const status = requestStatus(result.reason);
      if (status === 401 || status === 403) forbidden = true;
      else if (status !== 404) incomplete = true;
    }
  }
  return { kind: incomplete ? 'incomplete' : forbidden ? 'denied' : 'missing' };
}
