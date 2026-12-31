import { describe, expect, it } from 'vitest';
import {
  aggregateMarketBars,
  periodMilliseconds,
} from '../domain/market/marketPeriods';
import type { ChartBar } from '../domain/market/chart';

function at(time: string): ChartBar {
  return {
    time,
    open: '19.999999999999999999',
    high: '20.000000000000000002',
    low: '19.999999999999999998',
    close: '20.000000000000000001',
    volume: '9007199254740993.000001',
  };
}

describe('K 线周期聚合', () => {
  it('keeps exact extrema, boundaries and volume from a complete 5-minute bucket', () => {
    const start = Date.parse('2026-11-18T12:00:00Z');
    const minutes = Array.from({ length: 5 }, (_, index) =>
      at(new Date(start + index * periodMilliseconds['1m']).toISOString()),
    );
    minutes[2].high = '20.000000000000000004';
    minutes[3].low = '19.999999999999999997';
    expect(aggregateMarketBars(minutes, '1m', '5m', false)).toEqual([
      {
        time: '2026-11-18T12:00:00.000Z',
        end: '2026-11-18T12:05:00.000Z',
        open: minutes[0].open,
        high: minutes[2].high,
        low: minutes[3].low,
        close: minutes[4].close,
        volume: '45035996273704965.000005',
      },
    ]);
    expect(aggregateMarketBars(minutes.slice(1), '1m', '5m', true)).toEqual([]);
    minutes[4].provisional = true;
    expect(aggregateMarketBars(minutes, '1m', '5m', true)).toEqual([]);
    minutes[4].provisional = false;
    minutes[4].end = '2026-11-18T12:04:30Z';
    expect(aggregateMarketBars(minutes, '1m', '5m', true)).toEqual([]);
  });

  it('requires seven continuous daily closes for a UTC Monday week', () => {
    const monday = Date.parse('2026-11-16T00:00:00Z');
    const days = Array.from({ length: 7 }, (_, index) =>
      at(new Date(monday + index * periodMilliseconds['1d']).toISOString()),
    );
    expect(aggregateMarketBars(days, '1d', '1w', false)).toEqual([]);
    expect(aggregateMarketBars(days.slice(0, 6), '1d', '1w', true)).toEqual([]);
    expect(aggregateMarketBars(days, '1d', '1w', true)).toEqual([
      expect.objectContaining({
        time: '2026-11-16T00:00:00.000Z',
        end: '2026-11-23T00:00:00.000Z',
      }),
    ]);
  });

  it.each([
    ['time', '2000-01-03T00:04:00.000000001Z'],
    ['time', '2000-01-03T08:04:00.000000001+08:00'],
    ['end', '2000-01-03T00:05:00.000000001Z'],
    ['end', '2000-01-02T19:05:00.000000001-05:00'],
  ])(
    'rejects an off-grid %s at %s without dropping adjacent buckets',
    (field, value) => {
      const minutes = Array.from({ length: 10 }, (_, i) =>
        at(new Date(Date.UTC(2000, 0, 3, 0, i)).toISOString()),
      );
      minutes[4] = { ...minutes[4], [field]: value };
      expect(aggregateMarketBars(minutes, '1m', '5m', true)).toEqual([
        expect.objectContaining({ time: '2000-01-03T00:05:00.000Z' }),
      ]);
    },
  );

  it('preserves UTC intervals, chronological extrema and mixed volume scales', () => {
    const minutes = Array.from({ length: 5 }, (_, i) => ({
      ...at(`2000-01-03T08:0${i}:00.000000000+08:00`),
      end: `2000-01-02T19:0${i + 1}:00.000000000-05:00`,
      volume: [
        '9007199254740993',
        '2.00',
        '0.001',
        '1',
        '0.000000000000000001',
      ][i],
    }));
    minutes[0].high = '21.0';
    minutes[2].high = '21.000';
    minutes[1].low = '19.000';
    minutes[4].low = '19';
    minutes[4].close = '20';
    const reversed = [...minutes].reverse();
    expect(aggregateMarketBars(reversed, '1m', '5m', true)).toEqual([
      {
        time: '2000-01-03T00:00:00.000Z',
        end: '2000-01-03T00:05:00.000Z',
        open: minutes[0].open,
        high: '21.0',
        low: '19.000',
        close: '20',
        volume: '9007199254740996.001000000000000001',
      },
    ]);
    // A duplicate of another minute cannot fill a missing slot.
    reversed[2] = minutes[1];
    expect(aggregateMarketBars(reversed, '1m', '5m', true)).toEqual([]);
  });
});
