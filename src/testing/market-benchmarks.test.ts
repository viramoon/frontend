import { expect, it } from 'vitest';
import { readMarketBenchmarks } from '../api/marketBenchmarks';
import type { InstrumentStatus, WalRecord } from '../api/generated/types.gen';
import type { Track } from '../api/marketWebModel';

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

function trade(position: string, price: string, seconds: string): WalRecord {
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
