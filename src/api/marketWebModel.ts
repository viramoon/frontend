import type {
  BookLevel,
  Event,
  MarketBook,
  Message,
  MarketViewMetadata,
  ProductPolicy,
  WalCoverage,
  WalRecord,
} from './generated/types.gen';
import type { ChartBar } from '../domain/market/chart';
import type {
  MarketInstrument,
  MarketPeriod,
  Trade,
} from '../domain/market/marketData';
import { finerPeriods } from '../domain/market/marketPeriods';
import {
  applyBookEvent,
  isZeroQuantity,
  waitingForBook,
  type BookEvent,
  type BookState,
} from '../domain/market/orderBook';

export type Partition = {
  source: string;
  product: string;
  instrument_id: string;
  channel: string;
};

export type ProductWindow = {
  policy: ProductPolicy;
  records: readonly WalRecord[];
  durable: string;
  observedAt: string;
};

export function u64(value: unknown): bigint {
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,19})$/.test(value))
    throw new Error('Invalid WAL position');
  const number = BigInt(value);
  if (number > 18_446_744_073_709_551_615n)
    throw new Error('Invalid WAL position');
  return number;
}

export function wireTime(value: string) {
  return formatNanos(u64(value));
}

function formatNanos(
  nanos: bigint,
  cache?: { second: bigint; prefix: string },
) {
  const second = nanos / 1_000_000_000n;
  const fraction = (nanos % 1_000_000_000n).toString().padStart(9, '0');
  if (cache?.second === second) return cache.prefix + fraction + 'Z';
  const prefix = new Date(Number(second) * 1000).toISOString().slice(0, 20);
  if (cache) {
    cache.second = second;
    cache.prefix = prefix;
  }
  return prefix + fraction + 'Z';
}

export function decimal(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^-?(0|[1-9]\d*)(\.\d+)?$/.test(value) ||
    value.replace(/[-.]/g, '').length > 28
  )
    throw new Error('Invalid decimal');
  return value;
}

function updateLevel(value: BookLevel) {
  const quantity = decimal(value.quantity);
  if (quantity.startsWith('-')) throw new Error('Negative level quantity');
  return { price: decimal(value.price), quantity };
}

export function level(value: BookLevel) {
  const result = updateLevel(value);
  if (isZeroQuantity(result.quantity))
    throw new Error('Empty level outside a delta');
  return result;
}

export function matchesPolicy(access: ProductPolicy, policy: ProductPolicy) {
  return (
    access.display_live === true &&
    access.record_local === true &&
    !!access.license &&
    access.source === policy.source &&
    access.product === policy.product &&
    access.license === policy.license
  );
}

export function checkPolicy(access: ProductPolicy, policy: ProductPolicy) {
  if (!matchesPolicy(access, policy)) throw new Error('Market policy changed');
}

function matchesVenue(event: Event) {
  const separator = event.instrument_id.lastIndexOf('.');
  return (
    separator > 0 &&
    !!event.venue &&
    event.instrument_id.slice(separator + 1) === event.venue
  );
}

// A product WAL can contain several partitions and v2 control events.
// Validate its provenance before exposing a checkpoint or building a track.
export function checkRecord(record: WalRecord, policy: ProductPolicy) {
  const { event } = record;
  const context =
    event.kind === 'perpetual_context' ||
    event.kind === 'funding_rate' ||
    event.kind === 'open_interest';
  const control =
    event.kind === 'gap' ||
    event.kind === 'reset' ||
    event.kind === 'heartbeat' ||
    event.kind === 'status';
  const validVersion =
    event.schema_version === '1.0'
      ? control ||
        event.kind === 'snapshot' ||
        event.kind === 'delta' ||
        event.kind === 'trade' ||
        event.kind === 'bar_closed' ||
        event.kind === 'correction'
      : event.schema_version === '2.0' &&
        event.asset_kind === 'perpetual' &&
        (context || control);
  const epoch = u64(event.epoch);
  const seq = u64(event.seq);
  if (
    !validVersion ||
    event.source !== policy.source ||
    event.product !== policy.product ||
    event.license !== policy.license ||
    !matchesVenue(event) ||
    !event.channel ||
    u64(record.generation) === 0n ||
    epoch === 0n ||
    (event.kind === 'reset' && seq !== 0n)
  )
    throw new Error('Inconsistent WAL record');
  if (event.kind === 'correction') {
    const targetEpoch = u64(event.payload.target_epoch);
    const targetSeq = u64(event.payload.target_seq);
    if (
      u64(event.revision) === 0n ||
      targetEpoch === 0n ||
      targetEpoch > epoch ||
      (targetEpoch === epoch && targetSeq >= seq)
    )
      throw new Error('Invalid WAL correction target');
  } else if (event.revision !== '0') {
    throw new Error('Only corrections can change a revision');
  }
  u64(event.receive_ts);
  if (event.exchange_ts !== null) u64(event.exchange_ts);
  u64(event.first_available_ts);
}

export function checkView(view: MarketViewMetadata, track: Track) {
  checkPolicy(view.access, track.window.policy);
  if (view.instrument_id !== track.partition.instrument_id)
    throw new Error('Unexpected instrument');
}

export function matches(event: Event, track: Track) {
  const { partition, window } = track;
  return (
    event.source === partition.source &&
    event.product === partition.product &&
    event.channel === partition.channel &&
    event.instrument_id === partition.instrument_id &&
    event.license === window.policy.license &&
    event.schema_version ===
      (event.kind === 'perpetual_context' ? '2.0' : '1.0') &&
    matchesVenue(event)
  );
}

export function coverageText(coverage: WalCoverage) {
  const end = coverage.next_after ?? coverage.through;
  return `WAL 已扫描 ${coverage.scanned_records} 条 · 位置 (${coverage.after}, ${end}]`;
}

type Kind = 'quote' | 'book' | 'trade' | 'bar_closed' | 'perpetual_context';

export type Track = {
  kind: Kind;
  partition: Partition;
  window: ProductWindow;
  availableFrom?: string;
  snapshot?: WalRecord;
  indexed?: {
    through: string;
    latestPosition: string;
    latestSnapshotPosition?: string;
    lastAvailable: string;
  };
};

export function bookKind(channel: string) {
  return /(^|[-_.])(l1|quote|quotes|bbo)([-_.]|$)/.test(channel)
    ? 'quote'
    : 'book';
}

export function marketInstrument(
  id: string,
  asset: Event['asset_kind'],
  product: string,
): MarketInstrument | undefined {
  if (
    asset === 'option' ||
    !/^[A-Z0-9][A-Z0-9_.-]*\.[A-Z0-9][A-Z0-9_-]*$/.test(id)
  )
    return;
  const crypto = asset === 'spot' || asset === 'perpetual';
  return {
    id,
    name: id.split('.').at(-1)!,
    product,
    kind: crypto ? 'crypto' : id === 'SPY.ARCA' ? 'l1-only' : 'nasdaq',
    currency: /-USDT(?:[.-])/.test(id) ? 'USDT' : 'USD',
    quantityUnit: crypto ? id.split(/[-.]/)[0] : '股',
    timeZone: crypto ? 'UTC' : 'America/New_York',
  };
}

type PartitionRows = {
  records: WalRecord[];
  track?: Track;
  first?: bigint;
};

export function marketTracks(windows: readonly ProductWindow[]) {
  const instruments = new Map<string, MarketInstrument>();
  const tracks: Track[] = [];
  for (const window of windows) {
    // Controls and corrections can precede the first displayable record.
    // Keep their original WAL order and share record objects with the cache.
    const partitions = new Map<string, Map<string, PartitionRows>>();
    for (const record of window.records) {
      const { event } = record;
      const { instrument_id, asset_kind, kind, channel } = event;
      if (asset_kind === 'option') continue;
      let channels = partitions.get(instrument_id);
      if (!channels) {
        const instrument = marketInstrument(
          instrument_id,
          asset_kind,
          window.policy.product,
        );
        if (!instrument) continue;
        if (!instruments.has(instrument_id))
          instruments.set(instrument_id, instrument);
        channels = new Map();
        partitions.set(instrument_id, channels);
      }
      let group = channels.get(channel);
      if (!group) {
        group = { records: [] };
        channels.set(channel, group);
      }
      group.records.push(record);
      if (
        kind !== 'snapshot' &&
        kind !== 'trade' &&
        kind !== 'bar_closed' &&
        kind !== 'perpetual_context'
      )
        continue;
      if (!group.track) {
        group.track = {
          kind: kind === 'snapshot' ? bookKind(channel) : kind,
          partition: {
            source: window.policy.source,
            product: window.policy.product,
            instrument_id,
            channel,
          },
          window: { ...window, records: group.records },
        };
        tracks.push(group.track);
      }
      const available = u64(event.first_available_ts);
      if (group.first === undefined || available < group.first) {
        group.first = available;
        group.track.availableFrom = wireTime(event.first_available_ts).slice(
          0,
          10,
        );
      }
      if (kind === 'snapshot') group.track.snapshot = record;
    }
  }
  return { instruments, tracks };
}

export function selectionTracks(
  tracks: readonly Track[],
  id: string,
  period: MarketPeriod | null,
) {
  const candidates = tracks.filter(
    (track) => track.partition.instrument_id === id,
  );
  const find = (kind: Kind) => candidates.find((track) => track.kind === kind);
  const book = find('book');
  const findBar = (period: MarketPeriod) =>
    candidates.find(
      (track) =>
        track.kind === 'bar_closed' &&
        track.partition.channel.toLowerCase().split(/[-_.]/).includes(period),
    );
  const bar = period ? findBar(period) : undefined;
  const finerBars = period
    ? finerPeriods(period).flatMap((period) => {
        const track = findBar(period);
        return track ? [{ period, track }] : [];
      })
    : [];
  return {
    quote: find('quote') ?? book,
    book: id === 'SPY.ARCA' ? undefined : book,
    trade: id === 'SPY.ARCA' ? undefined : find('trade'),
    derivative: find('perpetual_context'),
    bar,
    finerBars,
    anyBar: find('bar_closed'),
  };
}

export function historyRows(
  records: readonly WalRecord[],
  track: Track,
  kind: 'trade' | 'bar_closed' | 'perpetual_context',
) {
  type Row = Message & {
    exchange_ts: Event['exchange_ts'];
    receive_ts: string;
    revision: string;
  };
  const rows = new Map<string, Row>();
  for (const { event } of records) {
    if (!matches(event, track)) continue;
    if (event.kind === kind) {
      const id = event.epoch + '/' + event.seq;
      if (!rows.has(id)) rows.set(id, event);
    }
    if (
      event.kind === 'correction' &&
      event.payload.replacement.kind === kind
    ) {
      const id = event.payload.target_epoch + '/' + event.payload.target_seq;
      if (u64(event.revision) <= u64(rows.get(id)?.revision ?? '0')) continue;
      // The target identifies the row, but its revised clocks belong to this envelope.
      rows.set(id, { ...event, ...event.payload.replacement });
    }
  }
  return rows;
}

export function barRows(
  records: readonly WalRecord[],
  track: Track,
  recent?: number,
): ChartBar[] {
  const bars = new Map<bigint, Omit<ChartBar, 'time'>>();
  for (const event of historyRows(records, track, 'bar_closed').values()) {
    if (event.kind !== 'bar_closed') continue;
    const { open_ts, open, high, low, close, volume } = event.payload;
    bars.set(u64(open_ts), {
      open: decimal(open),
      high: decimal(high),
      low: decimal(low),
      close: decimal(close),
      volume: decimal(volume),
    });
  }
  // Validate the full series, formatting only the timestamps actually shown.
  const times = [...bars.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const selected =
    recent === undefined
      ? times
      : times.slice(Math.max(0, times.length - recent));
  return selected.map((time) => ({
    time: formatNanos(time),
    ...bars.get(time)!,
  }));
}

// A correction retains its target's epoch/sequence, not the envelope position.
export function newestTradeFirst(left: string, right: string) {
  const leftSlash = left.indexOf('/');
  const rightSlash = right.indexOf('/');
  const leftEpoch = u64(left.slice(0, leftSlash));
  const rightEpoch = u64(right.slice(0, rightSlash));
  const leftSequence = u64(left.slice(leftSlash + 1));
  const rightSequence = u64(right.slice(rightSlash + 1));
  if (leftEpoch !== rightEpoch) return leftEpoch > rightEpoch ? -1 : 1;
  return leftSequence === rightSequence
    ? 0
    : leftSequence > rightSequence
      ? -1
      : 1;
}

export function tradeRows(records: readonly WalRecord[], track: Track) {
  const trades: Trade[] = [];
  // Reuse just the UTC second prefix within this read, including on busy tapes.
  const cache = { second: -1n, prefix: '' };
  for (const [id, event] of historyRows(records, track, 'trade')) {
    if (event.kind !== 'trade') continue;
    trades.push({
      id,
      time: formatNanos(u64(event.exchange_ts ?? event.receive_ts), cache),
      price: decimal(event.payload.price),
      quantity: decimal(event.payload.quantity),
    });
  }
  // Fixed-width UTC timestamps already sort by their exact nanoseconds.
  return trades.sort((a, b) =>
    a.time === b.time ? newestTradeFirst(a.id, b.id) : a.time > b.time ? -1 : 1,
  );
}

export function bookState(
  view: MarketBook,
  track: Track,
): BookEvent | undefined {
  checkView(view, track);
  const observation = view.observation;
  if (view.state !== 'observed' || !observation || !view.bids || !view.asks)
    return;
  if (
    observation.channel !== track.partition.channel ||
    observation.venue !== track.partition.instrument_id.split('.').at(-1)
  )
    throw new Error('Unexpected book partition');
  return {
    kind: 'snapshot',
    epoch: u64(observation.epoch),
    seq: u64(observation.seq),
    asOf: wireTime(observation.exchange_ts ?? observation.receive_ts),
    bids: view.bids.map(level),
    asks: view.asks.map(level),
  };
}

// Decode the same F1 frames for live delivery and historical reconstruction.
export function bookEvent(
  event: Event,
  state: BookState,
): BookEvent | undefined {
  const epoch = u64(event.epoch);
  const seq = u64(event.seq);
  if (event.kind === 'reset') return { kind: 'reset', epoch, seq };
  if (
    event.kind === 'gap' ||
    event.kind === 'correction' ||
    (event.kind === 'status' && event.payload.state !== 'connected')
  )
    return { kind: 'unavailable', reason: '盘口失同步' };
  if (event.kind === 'snapshot')
    return {
      kind: 'snapshot',
      epoch,
      seq,
      asOf: wireTime(event.exchange_ts ?? event.receive_ts),
      bids: event.payload.bids.map(level),
      asks: event.payload.asks.map(level),
    };
  if (event.kind === 'delta')
    return {
      kind: 'delta',
      epoch,
      seq,
      asOf: wireTime(event.exchange_ts ?? event.receive_ts),
      updates: event.payload.updates.map((update) => {
        if (update.side !== 'bid' && update.side !== 'ask')
          throw new Error('Unknown book side');
        return { ...updateLevel(update), side: update.side };
      }),
    };
  if (state.kind === 'current')
    return { kind: 'delta', epoch, seq, asOf: state.asOf, updates: [] };
}

export function foldBook(records: readonly WalRecord[]): BookEvent | undefined {
  let state: BookState = waitingForBook;
  let previous: Event | undefined;
  for (const { event } of records) {
    if (
      previous &&
      event.epoch === previous.epoch &&
      event.seq === previous.seq
    ) {
      // Only the receive clock can change on redelivery. A conflicting
      // snapshot cannot establish a trustworthy baseline at this position.
      if (
        event.kind !== previous.kind ||
        event.asset_kind !== previous.asset_kind ||
        event.cursor !== previous.cursor ||
        event.revision !== previous.revision ||
        event.exchange_ts !== previous.exchange_ts ||
        event.first_available_ts !== previous.first_available_ts ||
        JSON.stringify(event.payload) !== JSON.stringify(previous.payload)
      )
        state = {
          kind: 'waiting',
          position: { epoch: u64(event.epoch), seq: u64(event.seq) },
          reason: '盘口失同步：同一序号内容冲突',
        };
      continue;
    }
    previous = event;
    const next = bookEvent(event, state);
    if (next) state = applyBookEvent(state, next);
  }
  return state.kind === 'current' ? { ...state, kind: 'snapshot' } : undefined;
}
