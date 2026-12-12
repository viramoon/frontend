import { describe, expect, it } from 'vitest';
import {
  applyBookEvent,
  bookDecimal,
  waitingForBook,
  type BookEvent,
  type Level,
} from '../domain/market/orderBook';

// Synthetic depth batches use seed 9173 and no provider observations.
const epoch = 3n;
const seq = 9_007_199_254_740_993n;
const asOf = '2026-11-18T12:00:00Z';
const snapshot = {
  kind: 'snapshot',
  epoch,
  seq,
  asOf,
  bids: [
    { price: '9007199254740993.01', quantity: '2.0000' },
    { price: '9007199254740993.00', quantity: '1.0000' },
  ],
  asks: [{ price: '9007199254740993.03', quantity: '4.0000' }],
} satisfies BookEvent;
const delta = {
  kind: 'delta',
  epoch,
  seq: seq + 1n,
  asOf,
  updates: [
    { side: 'bid', price: '9007199254740993.010', quantity: '0.000' },
    { side: 'bid', price: '9007199254740993.005', quantity: '3.1000' },
    { side: 'bid', price: '9007199254740993.000', quantity: '1.1110' },
    { side: 'ask', price: '9007199254740993.02', quantity: '6.0000' },
  ],
} satisfies BookEvent;

describe('场所订单簿', () => {
  it.each([
    ['-0.000001', 9, -1000n],
    ['-12', 2, -1200n],
    ['0.00', 28, 0n],
    ['5', 0, 5n],
    ['9007199254740993.000000000001', 12, 9007199254740993000000000001n],
    ['1.020', 5, 102000n],
  ] as const)('scales %s exactly to %i places', (text, places, expected) => {
    expect(bookDecimal(text, places)).toBe(expected);
  });

  it.each([
    ['increasing bids', { bids: [...snapshot.bids].reverse() }],
    ['decreasing asks', { asks: snapshot.bids }],
    [
      'equal prices with different scales',
      {
        asks: [
          ...snapshot.asks,
          { price: '9007199254740993.030', quantity: '5' },
        ],
      },
    ],
    ['zero size', { bids: [{ price: '-1.1', quantity: '0.000' }] }],
    ['negative size', { asks: [{ price: '4', quantity: '-0.1' }] }],
  ] as const)(
    'rejects a snapshot containing %s until a newer valid snapshot',
    (_, levels) => {
      const valid = applyBookEvent(waitingForBook, snapshot);
      const invalid = applyBookEvent(valid, {
        ...snapshot,
        ...levels,
        seq: seq + 1n,
      });
      expect(invalid).toMatchObject({
        kind: 'waiting',
        position: { epoch, seq: seq + 1n },
      });
      expect(invalid).not.toHaveProperty('bids');
      expect(applyBookEvent(invalid, snapshot)).toBe(invalid);
      expect(applyBookEvent(invalid, { ...snapshot, seq: seq + 2n }).kind).toBe(
        'current',
      );
    },
  );

  it('reuses untouched sides and never mutates a retained view', () => {
    const current = applyBookEvent(waitingForBook, snapshot);
    if (current.kind !== 'current') throw new Error('expected valid fixture');
    const next = applyBookEvent(current, {
      ...delta,
      updates: [{ side: 'bid', price: '9007199254740993.0100', quantity: '0' }],
    });
    if (next.kind !== 'current') throw new Error('expected updated view');
    expect(next.asks).toBe(current.asks);
    expect(next.bids).toEqual([snapshot.bids[1]]);
    expect(current.bids).toHaveLength(2);
    const empty = applyBookEvent(next, {
      ...delta,
      seq: next.seq + 1n,
      updates: [],
    });
    if (empty.kind !== 'current') throw new Error('expected unchanged levels');
    expect(empty.bids).toBe(next.bids);
    expect(empty.asks).toBe(next.asks);
    expect(empty.seq).toBe(next.seq + 1n);
  });

  it('agrees with a fixed-point reference for mixed batches, repeated keys and deletions', () => {
    let state = applyBookEvent(waitingForBook, {
      ...snapshot,
      bids: [],
      asks: [],
    });
    const reference = {
      bid: new Map<bigint, Level>(),
      ask: new Map<bigint, Level>(),
    };
    let seed = 9173;
    function pick(n: number) {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    }
    for (let batch = 1; batch <= 80; batch++) {
      const updates = Array.from(
        { length: batch % 4 === 0 ? 120 : batch % 4 },
        () => ({
          side: pick(2) ? ('ask' as const) : ('bid' as const),
          price: String(pick(65) - 32) + (pick(2) ? '.0100' : '.01'),
          quantity: String(pick(5)) + '.000',
        }),
      );
      for (const { side, price, quantity } of updates) {
        const key = bookDecimal(price);
        if (bookDecimal(quantity) === 0n) reference[side].delete(key);
        else reference[side].set(key, { price, quantity });
      }
      state = applyBookEvent(state, {
        ...delta,
        seq: seq + BigInt(batch),
        updates,
      });
      if (state.kind !== 'current') throw new Error('unexpected sequence gap');
      for (const side of ['bid', 'ask'] as const) {
        const expected = [...reference[side]].sort(([a], [b]) =>
          a === b ? 0 : a < b === (side === 'ask') ? -1 : 1,
        );
        expect(side === 'ask' ? state.asks : state.bids).toEqual(
          expected.map(([, row]) => row),
        );
      }
    }
  });

  it('applies contiguous bigint positions and exact price updates without merging close levels', () => {
    const current = applyBookEvent(waitingForBook, snapshot);
    expect(applyBookEvent(current, delta)).toEqual({
      kind: 'current',
      epoch,
      seq: seq + 1n,
      asOf,
      bids: [
        { price: '9007199254740993.005', quantity: '3.1000' },
        { price: '9007199254740993.000', quantity: '1.1110' },
      ],
      asks: [
        { price: '9007199254740993.02', quantity: '6.0000' },
        { price: '9007199254740993.03', quantity: '4.0000' },
      ],
    });
  });

  it.each([
    ['missing sequence', { ...delta, seq: seq + 2n }],
    ['duplicate sequence', { ...delta, seq }],
    ['new epoch without a snapshot', { ...delta, epoch: epoch + 1n, seq: 1n }],
    ['explicit reset', { kind: 'reset', epoch: epoch + 1n, seq: 0n }],
    ['stale source', { kind: 'unavailable', reason: '盘口陈旧' }],
    ['revoked display access', { kind: 'unavailable', reason: '权限失效' }],
  ] as const)(
    'clears rows on %s and ignores the prior snapshot',
    (_, event) => {
      const current = applyBookEvent(waitingForBook, snapshot);
      const invalid = applyBookEvent(current, event);
      expect(invalid).toMatchObject({ kind: 'waiting' });
      expect(invalid).not.toHaveProperty('bids');
      expect(applyBookEvent(invalid, snapshot)).toBe(invalid);
      const fresh = {
        ...snapshot,
        epoch: epoch + 1n,
        seq: 2n,
        bids: [],
        asks: [],
      };
      expect(applyBookEvent(invalid, fresh)).toMatchObject({
        kind: 'current',
        bids: [],
        asks: [],
      });
    },
  );
});
