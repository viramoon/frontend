import type { WalRecord } from '../generated/types.gen';
import { isBenchmarkTrack } from '../marketBenchmarks';
import { type Track, u64 } from '../marketWebModel';
import { readPartitionRecords } from './partitions';

type Sample = {
  license: string;
  through: string;
  position: string;
  records: WalRecord[];
};

export async function readMarketSamples(
  tracks: readonly Track[],
  watchlist: ReadonlySet<string>,
  cache: Map<string, Sample>,
  signal: AbortSignal,
) {
  const targets: { key: string; track: Track }[] = [];
  const selected = new Set<string>();
  const indexed = tracks.filter((track) => track.indexed);
  for (const track of [...indexed.filter(isBenchmarkTrack), ...indexed]) {
    const { source, product, instrument_id, channel } = track.partition;
    const hourly =
      track.kind === 'bar_closed' &&
      watchlist.has(instrument_id) &&
      channel.toLowerCase().split(/[-_.]/).includes('1h');
    if (!hourly && !isBenchmarkTrack(track)) continue;
    const unique = hourly
      ? instrument_id
      : JSON.stringify([source, product, instrument_id, track.kind]);
    if (selected.has(unique)) continue;
    selected.add(unique);
    targets.push({ key: JSON.stringify(track.partition), track });
    if (targets.length === 24) break;
  }

  const fetched = new Map<Track, WalRecord[]>();
  const errors: unknown[] = [];
  for (let index = 0; index < targets.length; index += 4) {
    const batch = targets.slice(index, index + 4);
    const settled = await Promise.allSettled(
      batch.map(async ({ key, track }) => {
        const { through, latestPosition } = track.indexed!;
        const { license } = track.window.policy;
        const previous = cache.get(key);
        if (
          previous?.license === license &&
          previous.position === latestPosition &&
          u64(previous.through) <= u64(through)
        )
          return previous.records;
        const page = await readPartitionRecords(track, signal, { limit: 24 });
        signal.throwIfAborted();
        cache.set(key, {
          license,
          through,
          position: latestPosition,
          records: page.records,
        });
        return page.records;
      }),
    );
    settled.forEach((result, i) => {
      if (result.status === 'fulfilled')
        fetched.set(batch[i].track, result.value);
      else errors.push(result.reason);
    });
    if (signal.aborted) break;
  }

  if (!signal.aborted) {
    const keep = new Set(targets.map(({ key }) => key));
    for (const key of cache.keys()) if (!keep.has(key)) cache.delete(key);
  }
  return {
    tracks: tracks.map((track) => {
      const records = fetched.get(track);
      return records
        ? { ...track, window: { ...track.window, records } }
        : track;
    }),
    errors,
  };
}
