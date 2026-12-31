// @vitest-environment node
import { bench } from 'vitest';
import { aggregateMarketBars } from '../domain/market/marketPeriods';

// Synthetic UTC minutes with alternating decimal scales. Build outside the timer.
const at = (i: number) => new Date(Date.UTC(2000, 0, 3, 0, i)).toISOString();
const bars = Array.from({ length: 12_000 }, (_, i) => ({
  time: at(i),
  end: at(i + 1),
  open: '10',
  high: '10.000000000000000001',
  low: '9.999999999999999999',
  close: '10',
  volume: i % 2 ? '0.000001' : '2',
}));

for (const target of ['5m', '1h'] as const) {
  bench(`Aggregate 12,000 minutes into ${target} bars`, () => {
    aggregateMarketBars(bars, '1m', target, true);
  });
}
