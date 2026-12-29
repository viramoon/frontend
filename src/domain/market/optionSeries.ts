import { seriesIdentity } from './reference';
import {
  extractTickerRoot,
  isInstrumentId,
  resolveCanonicalInstrument,
} from './watchlist';

// A broker con_id identifies a contract, not the trading venue of the cash
// instrument. Keep a venue only if it belongs to the selected underlying.
export function associatedCash(root: string, initial?: string) {
  const series = seriesIdentity(root.trim().toUpperCase());
  if (!series || series.asset_class === 'unknown') return;
  const id = series.underlying_id;
  if (initial && isInstrumentId(initial) && extractTickerRoot(initial) === id)
    return initial;
  const canonical = resolveCanonicalInstrument(id);
  return canonical !== id && isInstrumentId(canonical) ? canonical : undefined;
}
