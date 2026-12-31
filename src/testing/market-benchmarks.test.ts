import { expect, it } from 'vitest';
import { readMarketBenchmarks } from '../api/marketBenchmarks';
import type { InstrumentStatus, WalRecord } from '../api/generated/types.gen';
import { tradeRows, type Track } from '../api/marketWebModel';

const partition = {
  instrument_id: 'BTC-USD-PERP.HYPERLIQUID',
  source: 'synthetic',
  product: 'synthetic-perpetual',
  channel: 'trade',
};
const policy = {
  source: partition.source,
  product: partition.product,
  license: 'synthetic',
  display_live: true,
  record_local: true,
  derive_non_display: false,
  backup_personal_drive: false,
};

type TradeRecord = WalRecord & {
  event: Extract<WalRecord['event'], { kind: 'trade' }>;
};

function trade(position: string, price: string, seconds: string): TradeRecord {
  const time = seconds + '000000000';
  return {
    position,
    generation: '1',
    event: {
      ...partition,
      kind: 'trade',
      schema_version: '1.0',
      venue: 'HYPERLIQUID',
      asset_kind: 'perpetual',
      license: policy.license,
      epoch: '1',
      seq: position,
      cursor: `synthetic-${position}`,
      revision: '0',
      exchange_ts: time,
      receive_ts: time,
      first_available_ts: time,
      payload: { price, quantity: '1', side: 'unknown' },
    },
  };
}

it('shows only authorized samples and compares same-partition trades exactly', () => {
  const prior = trade('1', '9007199254740993.000000000001', '1770000000');
  const last = trade('2', '9007199254740993.000000000002', '1770000001');
  const tracks: Track[] = [
    {
      kind: 'trade',
      partition,
      window: {
        policy,
        records: [prior, last],
        durable: '2',
        observedAt: '2026-02-02T02:40:01Z',
      },
    },
  ];
  const statuses = new Map<string, InstrumentStatus>([
    [
      partition.instrument_id,
      { instrument: partition.instrument_id, stale: true },
    ],
  ]);
  const observed = readMarketBenchmarks(tracks, statuses, false);
  expect(observed.get('BTC')).toMatchObject({
    status: 'stale',
    sample: {
      price: '9007199254740993.000000000002',
      change: '+0.000000000001',
      changeBasis: '较前笔',
      instrument: partition.instrument_id,
    },
  });
  expect(observed.get('ETH')).toEqual({ status: 'unconnected' });
  const missing = readMarketBenchmarks([], statuses, false);
  expect(missing.get('BTC')).toEqual({ status: 'empty' });
  expect(readMarketBenchmarks([], statuses, true).get('BTC')).toEqual({
    status: 'unavailable',
  });
});

it('orders same-nanosecond trades by their exact sequence and applies corrections in place', () => {
  const before = trade('9007199254740991', '100', '1770000000');
  const prior = trade('9007199254740999', '110', '1770000001');
  const last = trade('9007199254741000', '105', '1770000001');
  const track: Track = {
    kind: 'trade',
    partition,
    window: {
      policy,
      records: [before, prior, last],
      durable: last.position,
      observedAt: '2026-02-02T02:40:01Z',
    },
  };
  expect(
    readMarketBenchmarks([track], new Map(), false).get('BTC'),
  ).toMatchObject({
    sample: { price: '105', change: '-5', changeBasis: '较前笔' },
  });

  const correction: WalRecord = {
    ...last,
    position: '9007199254741001',
    event: {
      ...last.event,
      seq: '9007199254741001',
      kind: 'correction',
      revision: '1',
      payload: {
        target_epoch: prior.event.epoch,
        target_seq: prior.event.seq,
        replacement: {
          kind: 'trade',
          payload: { ...prior.event.payload, price: '111' },
        },
      },
    },
  };
  const corrected = {
    ...track,
    window: {
      ...track.window,
      records: [...track.window.records, correction],
      durable: correction.position,
    },
  };
  expect(
    readMarketBenchmarks([corrected], new Map(), false).get('BTC'),
  ).toMatchObject({
    sample: { price: '105', change: '-6' },
  });
  // The tape must agree with the benchmark, even when a correction arrives
  // later than both trades or the original is outside the page.
  for (const records of [
    corrected.window.records,
    [last, correction, before],
  ]) {
    expect(tradeRows(records, corrected).map(({ price }) => price)).toEqual([
      '105',
      '111',
      '100',
    ]);
  }
});

it('sorts by exact nanoseconds, then numeric epoch and sequence, across second boundaries', () => {
  const record = (epoch: string, seq: string, time: string) => {
    const row = trade(seq, '1', '1770000000');
    row.event.epoch = epoch;
    row.event.exchange_ts = time;
    return row;
  };
  const earlier = '1770000000999999999';
  const at = '1770000001000000000';
  const records = [
    record('9', '99', at),
    record('9', '100', at),
    record('10', '1', at),
    record('10', '2', earlier),
    record('10', '3', '1770000001000000001'),
  ];
  const track: Track = {
    kind: 'trade',
    partition,
    window: {
      policy,
      records,
      durable: '5',
      observedAt: '2026-02-02T02:40:02Z',
    },
  };
  const expected = [
    ['10/3', '2026-02-02T02:40:01.000000001Z'],
    ['10/1', '2026-02-02T02:40:01.000000000Z'],
    ['9/100', '2026-02-02T02:40:01.000000000Z'],
    ['9/99', '2026-02-02T02:40:01.000000000Z'],
    ['10/2', '2026-02-02T02:40:00.999999999Z'],
  ];
  for (const page of [records, [...records].reverse()]) {
    expect(tradeRows(page, track).map(({ id, time }) => [id, time])).toEqual(
      expected,
    );
  }
});

it('keeps the highest trade revision and its clock across page boundaries and WAL redelivery', () => {
  const original = trade('1', '100', '1770000000');
  const correction = (
    seq: string,
    revision: string,
    price: string,
  ): WalRecord => ({
    position: seq,
    generation: '1',
    event: {
      ...trade(seq, price, '1770000001').event,
      kind: 'correction',
      revision,
      receive_ts: '1770000002000000000',
      payload: {
        target_epoch: original.event.epoch,
        target_seq: original.event.seq,
        replacement: {
          kind: 'trade',
          payload: { ...original.event.payload, price },
        },
      },
    },
  });
  const first = correction('2', '9007199254740992', '105');
  const latest = correction('3', '9007199254740993', '110');
  const track: Track = {
    kind: 'trade',
    partition,
    window: {
      policy,
      records: [],
      durable: '5',
      observedAt: '2026-02-02T02:40:02Z',
    },
  };
  for (const records of [
    [latest],
    [original, first, latest],
    [
      original,
      latest,
      { ...original, position: '4' },
      { ...first, position: '5' },
    ],
  ]) {
    expect(tradeRows(records, track)).toEqual([
      {
        id: '1/1',
        price: '110',
        quantity: '1',
        time: '2026-02-02T02:40:01.000000000Z',
      },
    ]);
  }
  expect(
    tradeRows(
      [original, { ...latest, event: { ...latest.event, exchange_ts: null } }],
      track,
    )[0].time,
  ).toBe('2026-02-02T02:40:02.000000000Z');
});

it('uses the two newest distinct bar times after out-of-order and repeated closes', () => {
  const bar = (seq: string, seconds: string, close: string): WalRecord => {
    const record = trade(seq, close, seconds);
    return {
      ...record,
      event: {
        ...record.event,
        kind: 'bar_closed',
        payload: {
          open_ts: ((BigInt(seconds) - 60n) * 1000000000n).toString(),
          open: close,
          close,
          high: close,
          low: close,
          volume: '2',
        },
      },
    };
  };
  const records = [
    bar('1', '1770000120', '110'),
    bar('2', '1770000000', '91'),
    bar('3', '1770000060', '100'),
    bar('4', '1770000120', '105'),
    bar('5', '1770000060', '101'),
    bar('6', '1769999940', '92'),
  ];
  const track: Track = {
    kind: 'bar_closed',
    partition,
    window: {
      policy,
      records,
      durable: '6',
      observedAt: '2026-02-02T02:42:00Z',
    },
  };
  expect(
    readMarketBenchmarks([track], new Map(), false).get('BTC'),
  ).toMatchObject({
    sample: { price: '105', change: '+4', changeBasis: '较同周期前收' },
  });
});
