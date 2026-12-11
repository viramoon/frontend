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
});
