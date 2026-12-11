import {
  marketPartitionList,
  marketPartitionRecords,
} from '../generated/sdk.gen';
import type {
  MarketPartitionCursor,
  MarketPartitionRecordsData,
  ProductPolicy,
} from '../generated/types.gen';
import type { MarketInstrument } from '../../domain/market/marketData';
import {
  bookKind,
  checkPolicy,
  marketInstrument,
  type Track,
  u64,
  wireTime,
} from '../marketWebModel';
import { http } from './request';
import { historyLimit } from './wal';

export async function readPartitionCatalog(
  policy: ProductPolicy,
  signal: AbortSignal,
) {
  const instruments = new Map<string, MarketInstrument>();
  const tracks: Track[] = [];
  const { source, product } = policy;
  let after: MarketPartitionCursor | undefined;
  let previousThrough = 0n;
  while (true) {
    const { data } = await marketPartitionList({
      ...http(signal),
      query: {
        source,
        product,
        after_instrument_id: after?.instrument_id,
        after_channel: after?.channel,
        limit: 100,
      },
    });
    checkPolicy(data.access, policy);
    const through = data.projected_through;
    const position = u64(through);
    if (position < previousThrough)
      throw new Error('Market projection regressed');
    previousThrough = position;
    const window = {
      policy,
      records: [],
      durable: through,
      observedAt: data.as_of,
    };
    for (const item of data.items) {
      const { instrument_id, asset_kind, channel, kinds, venue } = item;
      if (
        after &&
        (instrument_id < after.instrument_id ||
          (instrument_id === after.instrument_id && channel <= after.channel))
      )
        throw new Error('Invalid market partition cursor');
      after = { instrument_id, channel };
      const instrument = marketInstrument(instrument_id, asset_kind, product);
      const kind = kinds.includes('snapshot')
        ? bookKind(channel)
        : (['trade', 'bar_closed', 'perpetual_context'] as const).find((kind) =>
            kinds.includes(kind),
          );
      if (!instrument || !kind || venue !== instrument.name) continue;
      instruments.set(instrument_id, instrument);
      tracks.push({
        kind,
        partition: { source, product, instrument_id, channel },
        availableFrom: wireTime(item.first_available_ts).slice(0, 10),
        window,
        indexed: {
          through,
          latestPosition: item.latest_position,
          latestSnapshotPosition: item.latest_snapshot_position ?? undefined,
          lastAvailable: wireTime(item.last_available_ts),
        },
      });
    }
    if (!data.next_after) return { instruments, tracks };
    if (
      !data.items.length ||
      !after ||
      data.next_after.instrument_id !== after.instrument_id ||
      data.next_after.channel !== after.channel
    )
      throw new Error('Invalid market partition cursor');
  }
}

type RecordBounds = Partial<
  Pick<
    NonNullable<MarketPartitionRecordsData['query']>,
    'before' | 'from_ns' | 'until_ns' | 'until_available_ns' | 'limit'
  >
>;

export async function readPartitionRecords(
  track: Track,
  signal: AbortSignal,
  bounds: RecordBounds = {},
) {
  const through = track.indexed?.through;
  if (through === undefined) throw new Error('Market partition is not indexed');
  const { data } = await marketPartitionRecords({
    ...http(signal),
    query: {
      ...track.partition,
      through,
      ...bounds,
      limit: bounds.limit ?? historyLimit,
    },
  });
  checkPolicy(data.access, track.window.policy);
  if (data.through !== through || u64(data.projected_through) < u64(through))
    throw new Error('Unexpected market partition cutoff');
  return data;
}

export function indexedCoverage(count: number, through: string, older = false) {
  return `投影位置 ${through} · ${count} 条记录${older ? ' · 还有更早记录' : ''}`;
}

export function midnightNanos(value: string | undefined) {
  return value === undefined
    ? undefined
    : (BigInt(Math.max(0, Date.parse(value))) * 1_000_000n).toString();
}
