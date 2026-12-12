import type { WatchlistRadarSeries } from '../../domain/market/watchlistRadar';
import { watchlistRadarLength } from '../../domain/market/watchlistRadar';
import type { InstrumentStatus } from '../generated/types.gen';
import { barRows, type Track } from '../marketWebModel';

export function readMarketWatchlistRadar(
  tracks: readonly Track[],
  statuses: ReadonlyMap<string, InstrumentStatus>,
) {
  // Keep the same first native hourly partition as the primary chart.
  const instruments = new Set<string>();
  const result = new Map<string, WatchlistRadarSeries>();
  for (const track of tracks) {
    const { channel, instrument_id, source, product } = track.partition;
    if (
      track.kind !== 'bar_closed' ||
      !channel.toLowerCase().split(/[-_.]/).includes('1h') ||
      instruments.has(instrument_id)
    )
      continue;
    instruments.add(instrument_id);
    try {
      const bars = barRows(track.window.records, track, watchlistRadarLength);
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
  return result;
}
