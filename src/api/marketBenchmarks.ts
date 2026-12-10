import type { InstrumentStatus } from './generated/types.gen';
import { decimal, historyRows, tradeTime, type Track } from './marketWebModel';
import { bookDecimal } from '../domain/market/orderBook';
import {
  benchmarkSymbols,
  type Benchmark,
  type BenchmarkReading,
} from '../domain/market/benchmarkData';

const instruments: Record<Benchmark, readonly string[]> = {
  SPX: ['SPX.CBOE'],
  NDX: ['NDX.XNAS', 'NDX.NASDAQ'],
  VIX: ['VIX.CBOE'],
  US10Y: [],
  DXY: ['DXY.ICE'],
  BTC: ['BTC-USDT.BINANCE', 'BTCUSDT.BINANCE', 'BTC-USD-PERP.HYPERLIQUID'],
  ETH: ['ETH-USDT.BINANCE', 'ETHUSDT.BINANCE', 'ETH-USD-PERP.HYPERLIQUID'],
};

function decimalChange(latest: string, previous: string) {
  const places = Math.max(
    latest.split('.')[1]?.length ?? 0,
    previous.split('.')[1]?.length ?? 0,
  );
  const change = bookDecimal(latest, places) - bookDecimal(previous, places);
  const sign = change < 0n ? '-' : change > 0n ? '+' : '';
  const digits = String(change < 0n ? -change : change).padStart(
    places + 1,
    '0',
  );
  return places
    ? `${sign}${digits.slice(0, -places)}.${digits.slice(-places)}`
    : sign + digits;
}

function sampleForTrack(track: Track) {
  if (track.kind !== 'trade' && track.kind !== 'bar_closed') return;
  try {
    const rows = new Map<string, string>();
    for (const event of historyRows(
      track.window.records,
      track,
      track.kind,
    ).values()) {
      if (event.kind === 'trade')
        rows.set(tradeTime(event), decimal(event.payload.price));
      if (event.kind === 'bar_closed')
        rows.set(tradeTime(event), decimal(event.payload.close));
    }
    const [[asOf, price] = [], [, previous] = []] = [...rows].sort(
      ([left], [right]) => right.localeCompare(left),
    );
    if (asOf === undefined || price === undefined) return;
    return {
      price,
      asOf,
      change:
        previous === undefined ? undefined : decimalChange(price, previous),
      changeBasis: track.kind === 'trade' ? '较前笔' : '较同周期前收',
      source: `${track.partition.source} · ${track.partition.product} · ${track.kind === 'trade' ? '成交' : '收盘'}`,
    };
  } catch {
    return undefined;
  }
}

export function readMarketBenchmarks(
  tracks: readonly Track[],
  statuses: ReadonlyMap<string, InstrumentStatus>,
  incomplete: boolean,
) {
  const readings = new Map<Benchmark, BenchmarkReading>();
  for (const symbol of benchmarkSymbols) {
    const ids = instruments[symbol];
    const candidates = ids.map((id) => ({
      id,
      tracks: tracks.filter((track) => track.partition.instrument_id === id),
    }));
    const available = candidates.flatMap(({ id, tracks }) => {
      const samples = tracks.flatMap((track) => sampleForTrack(track) ?? []);
      const sample = samples.sort((left, right) =>
        right.asOf.localeCompare(left.asOf),
      )[0];
      return sample ? [{ id, sample }] : [];
    });
    const reading =
      available.find(({ id }) => statuses.get(id)?.stale === false) ??
      available[0];
    if (!reading) {
      const connected = candidates.some(
        ({ id, tracks }) => tracks.length || statuses.has(id),
      );
      readings.set(symbol, {
        status: incomplete
          ? 'unavailable'
          : connected
            ? 'empty'
            : 'unconnected',
      });
      continue;
    }
    const { id, sample } = reading;
    const status = statuses.get(id);
    readings.set(symbol, {
      status: status?.stale ? 'stale' : status ? 'ready' : 'unknown',
      sample: {
        ...sample,
        instrument: id,
        currency:
          symbol === 'BTC' || symbol === 'ETH'
            ? id.includes('USDT')
              ? 'USDT'
              : 'USD'
            : '点',
      },
    });
  }
  return readings;
}
