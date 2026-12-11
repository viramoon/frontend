import type { WatchlistRadarSeries } from '../../domain/market/watchlistRadar';
import { watchlistRadarLength } from '../../domain/market/watchlistRadar';
import type { InstrumentStatus, WalRecord } from '../generated/types.gen';
import {
  barRows,
  type Partition,
  type ProductWindow,
  type Track,
} from '../marketWebModel';

function key({ instrument_id, source, product, channel }: Partition) {
  return JSON.stringify([instrument_id, source, product, channel]);
}

export function readMarketWatchlistRadar(
  tracks: readonly Track[],
  statuses: ReadonlyMap<string, InstrumentStatus>,
) {
  // Select the same native one-hour partition as the primary chart. Reuse the
  // already verified WAL and scan each product window only once.
  const instruments = new Set<string>();
  const windows = new Map<
    ProductWindow,
    Map<string, { track: Track; records: WalRecord[] }>
  >();
  for (const track of tracks) {
    const { channel, instrument_id } = track.partition;
    if (
      track.kind !== 'bar_closed' ||
      !channel.toLowerCase().split(/[-_.]/).includes('1h') ||
      instruments.has(instrument_id)
    )
      continue;
    instruments.add(instrument_id);
    const partitions = windows.get(track.window) ?? new Map();
    partitions.set(key(track.partition), { track, records: [] });
    windows.set(track.window, partitions);
  }
  const result = new Map<string, WatchlistRadarSeries>();
  for (const [window, partitions] of windows) {
    for (const record of window.records) {
      if (
        record.event.kind === 'bar_closed' ||
        record.event.kind === 'correction'
      )
        partitions.get(key(record.event))?.records.push(record);
    }
    for (const { track, records } of partitions.values()) {
      const { instrument_id, source, product } = track.partition;
      try {
        const bars = barRows(records, track).slice(-watchlistRadarLength);
        if (!bars.length) continue;
        const status = statuses.get(instrument_id);
        result.set(instrument_id, {
          bars,
          freshness: status?.stale ? 'stale' : status ? 'current' : 'unknown',
          source: `${source} · ${product}`,
        });
      } catch {
        // An invalid read leaves this row's metrics unavailable.
      }
    }
  }
  return result;
}
