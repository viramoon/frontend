import type { InstrumentStatus } from './generated/types.gen';
import {
  decimal,
  historyRows,
  wireTime,
  u64,
  type Track,
} from './marketWebModel';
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

const benchmarkInstruments = new Set(Object.values(instruments).flat());

export function isBenchmarkTrack(track: Track) {
  return (
    (track.kind === 'trade' || track.kind === 'bar_closed') &&
    benchmarkInstruments.has(track.partition.instrument_id)
  );
}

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

function newestTradeFirst(left: string, right: string) {
  const [leftEpoch, leftSequence] = left.split('/').map(u64);
  const [rightEpoch, rightSequence] = right.split('/').map(u64);
  if (leftEpoch !== rightEpoch) return leftEpoch > rightEpoch ? -1 : 1;
  return leftSequence === rightSequence
    ? 0
    : leftSequence > rightSequence
      ? -1
      : 1;
}

type Sample = { id: string; time: bigint; price: string };

function newer(a: Sample, b: Sample, trade: boolean) {
  return (
    a.time > b.time ||
    (trade && a.time === b.time && newestTradeFirst(a.id, b.id) < 0)
  );
}

function sampleForTrack(track: Track) {
  if (track.kind !== 'trade' && track.kind !== 'bar_closed') return;
  try {
    const trade = track.kind === 'trade';
    let latest: Sample | undefined;
    let previous: Sample | undefined;
    for (const [id, event] of historyRows(
      track.window.records,
      track,
      track.kind,
    )) {
      if (event.kind !== 'trade' && event.kind !== 'bar_closed') continue;
      const current = {
        id,
        time: u64(event.exchange_ts ?? event.receive_ts),
        price: decimal(
          event.kind === 'trade' ? event.payload.price : event.payload.close,
        ),
      };
      // Equal bar times represent the same close. Equal trade times can
      // represent distinct observations, ordered by their F1 position.
      if (!latest || newer(current, latest, trade)) {
        previous = latest;
        latest = current;
      } else if (!trade && current.time === latest.time) {
        latest = current;
      } else if (
        !previous ||
        newer(current, previous, trade) ||
        (!trade && current.time === previous.time)
      ) {
        previous = current;
      }
    }
    if (!latest) return;
    const { price } = latest;
    return {
      price,
      asOf: wireTime(latest.time.toString()),
      change: previous ? decimalChange(price, previous.price) : undefined,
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
