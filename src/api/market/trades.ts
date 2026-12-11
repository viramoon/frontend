import { marketTrades } from '../generated/sdk.gen';
import type { WalRecord } from '../generated/types.gen';
import {
  checkView,
  coverageText,
  matches,
  tradeRows,
  tradeTime,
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
  if (track.indexed) {
    const page = await readPartitionRecords(track, signal, {
      from_ns: midnightNanos(dates.from),
      until_ns: midnightNanos(dates.until),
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
  const matching = track.window.records.filter(({ event }) => {
    if (
      !matches(event, track) ||
      (event.kind !== 'trade' &&
        !(
          event.kind === 'correction' &&
          event.payload.replacement.kind === 'trade'
        ))
    )
      return false;
    const time = tradeTime(event);
    return (
      (!dates.from || dates.from <= time) &&
      (!dates.until || time < dates.until)
    );
  });
  if (!matching.length)
    return {
      rows: [],
      coverage: `授权 WAL 已核对至位置 ${track.window.durable} · 区间无逐笔`,
    };

  const start = offset(matching[0].position, 1);
  const through = matching[matching.length - 1].position;
  let after = start;
  let scanned = 0;
  // W2a's bounded trade query only matches exchange timestamps. The checked
  // WAL supplies rows that match the same interval on their receive clock.
  const records = new Map<bigint, WalRecord>();
  for (const record of matching) {
    if (record.event.exchange_ts === null)
      records.set(u64(record.position), record);
  }
  while (u64(after) < u64(through)) {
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
      u64(through),
      historyLimit,
      coverage.scanned_records,
      coverage.next_after ?? null,
    );
    if (
      end === undefined ||
      coverage.after !== after ||
      coverage.through !== through ||
      u64(coverage.durable_through) < u64(through) ||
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
