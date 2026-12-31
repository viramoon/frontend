// @vitest-environment node
// Synthetic WAL ticks use a fixed clock, constant price and no external data.
import { bench } from 'vitest';
import { tradeRows, type Track } from '../api/marketWebModel';
import type { WalRecord } from '../api/generated/types.gen';

const partition = {
  source: 'synthetic',
  product: 'synthetic-trades',
  instrument_id: 'SYNTH.XNAS',
  channel: 'trades',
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

for (const group of [1, 8]) {
  const records = Array.from({ length: 12_000 }, (_, index): WalRecord => {
    const position = String(index + 1);
    const time = String(
      946684800000000000n + BigInt(Math.floor(index / group)) * 1_000_000n,
    );
    return {
      position,
      generation: '1',
      event: {
        ...partition,
        kind: 'trade',
        schema_version: '1.0',
        venue: 'XNAS',
        asset_kind: 'stock',
        license: policy.license,
        epoch: '1',
        seq: position,
        cursor: position,
        revision: '0',
        exchange_ts: time,
        receive_ts: time,
        first_available_ts: time,
        payload: { price: '10.0100', quantity: '1', side: 'unknown' },
      },
    };
  });
  const track: Track = {
    kind: 'trade',
    partition,
    window: {
      policy,
      records,
      durable: String(records.length),
      observedAt: '2000-01-01T00:00:12Z',
    },
  };
  bench(
    `Decode 12,000 trades, ${group} per timestamp`,
    () => {
      tradeRows(records, track);
    },
    { time: 1800 },
  );
}
