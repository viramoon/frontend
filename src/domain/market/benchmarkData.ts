import { hasReading, type MarketDataAdapter } from './marketData';

export const benchmarkSymbols = [
  'SPX',
  'NDX',
  'VIX',
  'US10Y',
  'DXY',
  'BTC',
  'ETH',
] as const;

export type Benchmark = (typeof benchmarkSymbols)[number];

export type BenchmarkReading = {
  status:
    | 'loading'
    | 'unconnected'
    | 'empty'
    | 'unavailable'
    | 'unknown'
    | 'ready'
    | 'stale';
  sample?: {
    price: string;
    currency: string;
    change?: string;
    changeBasis?: string;
    source: string;
    instrument: string;
    asOf: string;
    delay?: string;
    replay?: boolean;
  };
};

export function replayBenchmark(
  adapter: MarketDataAdapter,
  symbol: Benchmark,
): BenchmarkReading {
  if (symbol !== 'BTC' && symbol !== 'ETH') return { status: 'unconnected' };
  const reading = adapter.read({
    id: `${symbol}-USD`,
    cryptoMarket: 'hyperliquid-perp',
  });
  if (!hasReading(reading) || reading.quote?.price === undefined)
    return { status: 'empty' };
  return {
    status: reading.availability,
    sample: {
      price: reading.quote.price,
      currency: reading.currency,
      change: reading.quote.change,
      changeBasis: '回放快照涨跌',
      source: `${reading.venue} · ${reading.product}`,
      instrument: reading.instrument,
      asOf: reading.asOf,
      delay: reading.delay,
      replay: true,
    },
  };
}
