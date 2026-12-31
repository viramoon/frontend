import { marketTrades } from '../generated/sdk.gen';
import type { WalRecord } from '../generated/types.gen';
import {
  checkView,
  coverageText,
  matches,
  tradeRows,
  u64,
  type Track,
} from '../marketWebModel';
import {
  indexedCoverage,
  midnightNanos,
  readPartitionRecords,
} from './partitions';
import { http } from './request';
import { historyLimit, offset, scannedPageEnd, viewWindow } from './wal';

type HistoryDates = { from?: string; until?: string };

export async function readTrades(
  track: Track,
  dates: HistoryDates,
  signal: AbortSignal,
) {
  const fromNs = midnightNanos(dates.from);
  const untilNs = midnightNanos(dates.until);
  if (track.indexed) {
    const page = await readPartitionRecords(track, signal, {
      from_ns: fromNs,
      until_ns: untilNs,
    });
    return {
      rows: tradeRows(page.records, track),
      coverage: indexedCoverage(
        page.records.length,
        page.through,
        page.next_before != null,
      ),
    };
  }
  if (!dates.from && !dates.until) {
    const { data } = await marketTrades({
      ...http(signal),
      query: viewWindow(track),
    });
    checkView(data, track);
    return {
      rows: tradeRows(data.records, track),
      coverage: coverageText(data.coverage),
    };
  }

  // WAL positions, unlike event timestamps, form a complete ordered cursor.
  // Bound the range using all matching positions from the pinned product WAL.
  const from = fromNs === undefined ? undefined : BigInt(fromNs);
  const until = untilNs === undefined ? undefined : BigInt(untilNs);
  let first: string | undefined;
  let last: string | undefined;
  const records = new Map<bigint, WalRecord>();
  for (const record of track.window.records) {
    const { event } = record;
    if (
      !matches(event, track) ||
      (event.kind !== 'trade' &&
        !(
          event.kind === 'correction' &&
          event.payload.replacement.kind === 'trade'
        ))
    )
      continue;
    const time = u64(event.exchange_ts ?? event.receive_ts);
    if (
      (from !== undefined && time < from) ||
      (until !== undefined && time >= until)
    )
      continue;
    first ??= record.position;
    last = record.position;
    // The bounded trade query only matches exchange clocks. Include the
    // checked WAL's receive-clock matches before merging the returned pages.
    if (event.exchange_ts === null) records.set(u64(record.position), record);
  }
  if (first === undefined || last === undefined)
    return {
      rows: [],
      coverage: `授权 WAL 已核对至位置 ${track.window.durable} · 区间无逐笔`,
    };

  const start = offset(first, 1);
  const through = last;
  const cutoff = u64(through);
  let after = start;
  let scanned = 0;
  while (u64(after) < cutoff) {
    const { data } = await marketTrades({
      ...http(signal),
      query: {
        ...track.partition,
        ...dates,
        limit: historyLimit,
        after,
        through,
      },
    });
    checkView(data, track);
    const coverage = data.coverage;
    const position = u64(after);
    const end = scannedPageEnd(
      position,
      cutoff,
      historyLimit,
      coverage.scanned_records,
      coverage.next_after ?? null,
    );
    if (
      end === undefined ||
      coverage.after !== after ||
      coverage.through !== through ||
      u64(coverage.durable_through) < cutoff ||
      data.records.some(
        (record) =>
          u64(record.position) <= position || u64(record.position) > end,
      )
    )
      throw new Error('Incomplete trade page');
    scanned += coverage.scanned_records;
    for (const record of data.records)
      records.set(u64(record.position), record);
    after = String(end);
  }
  const ordered = [...records]
    .sort(([a], [b]) => (a === b ? 0 : a < b ? -1 : 1))
    .map(([, record]) => record);
  return {
    rows: tradeRows(ordered, track),
    coverage: coverageText({
      after: start,
      through,
      durable_through: track.window.durable,
      scanned_records: scanned,
    }),
  };
}
