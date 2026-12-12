import type { BookEvent } from '../../domain/market/orderBook';
import {
  marketBook,
  marketDerivatives,
  marketQuotes,
} from '../generated/sdk.gen';
import {
  bookState,
  checkView,
  coverageText,
  decimal,
  foldBook,
  historyRows,
  level,
  matches,
  u64,
  wireTime,
  type Track,
} from '../marketWebModel';
import {
  indexedCoverage,
  midnightNanos,
  readPartitionRecords,
} from './partitions';
import { http } from './request';
import { historyLimit, offset, viewWindow } from './wal';

function bookWindow(track: Track) {
  const range = viewWindow(track);
  const seed = track.snapshot && u64(track.snapshot.position);
  const through = range.through ?? track.window.durable;
  if (
    !seed ||
    u64(through) - seed >= BigInt(historyLimit) ||
    u64(through) < seed
  )
    return range;
  return { ...range, after: (seed - 1n).toString(), through };
}

export function readQuote(
  track: Track,
  options: ReturnType<typeof http>,
  sharedBook?: ReturnType<typeof readIndexedBook>,
) {
  if (track.indexed) {
    return (
      sharedBook ?? readIndexedBook(track, undefined, options.signal)
    ).then(({ event, asOf }) => ({
      bid: event?.bids[0],
      ask: event?.asks[0],
      time: event?.asOf ?? asOf,
      state: event ? ('observed' as const) : ('unknown' as const),
      event,
    }));
  }
  return marketQuotes({ ...options, query: bookWindow(track) }).then(
    ({ data }) => {
      checkView(data, track);
      const bid = data.bid ? level(data.bid) : undefined;
      const ask = data.ask ? level(data.ask) : undefined;
      const observation = data.observation;
      const time = observation
        ? wireTime(observation.exchange_ts ?? observation.receive_ts)
        : data.as_of;
      const event: BookEvent | undefined =
        observation && data.state === 'observed'
          ? {
              kind: 'snapshot',
              epoch: u64(observation.epoch),
              seq: u64(observation.seq),
              asOf: time,
              bids: bid ? [bid] : [],
              asks: ask ? [ask] : [],
            }
          : undefined;
      return { bid, ask, time, state: data.state, event };
    },
  );
}

export async function readIndexedBook(
  track: Track,
  until: string | undefined,
  signal: AbortSignal,
) {
  const until_available_ns = midnightNanos(until);
  let page = await readPartitionRecords(track, signal, { until_available_ns });
  const eligible = ({ event }: (typeof page.records)[number]) =>
    matches(event, track) &&
    (!until || wireTime(event.first_available_ts) < until);
  const records = page.records.filter(eligible);
  // A book always needs a verified snapshot. Read a bounded prefix of older pages.
  for (
    let pages = 1;
    pages < 4 &&
    page.next_before &&
    !records.some(({ event }) => event.kind === 'snapshot');
    pages++
  ) {
    page = await readPartitionRecords(track, signal, {
      before: page.next_before,
      until_available_ns,
    });
    records.unshift(...page.records.filter(eligible));
  }
  const folded = foldBook(records);
  return {
    event: folded?.kind === 'snapshot' ? folded : undefined,
    coverage: indexedCoverage(
      records.length,
      page.through,
      !folded && page.next_before != null,
    ),
    asOf: page.as_of,
  };
}

export async function readBook(
  track: Track,
  until: string | undefined,
  asOf: string | undefined,
  signal: AbortSignal,
) {
  if (track.indexed) return readIndexedBook(track, until, signal);
  const recorded = track.window.records.filter(
    ({ event }) =>
      matches(event, track) &&
      (!until || wireTime(event.first_available_ts) < until),
  );
  const seed = recorded.map(({ event }) => event.kind).lastIndexOf('snapshot');
  const last = recorded.at(-1);
  if (seed === -1 || !last)
    return {
      event: undefined,
      coverage: `授权 WAL 已核对至位置 ${track.window.durable} · 区间无盘口快照`,
    };
  const first = recorded[seed].position;
  if (u64(last.position) - u64(first) >= BigInt(historyLimit)) {
    // The book REST view only folds one page. Carry the verified baseline
    // through the committed sequence when the selected state spans pages.
    return {
      event: foldBook(recorded.slice(seed)),
      coverage: `授权 WAL 已核对至位置 ${track.window.durable} · 盘口位置 [${first}, ${last.position}]`,
    };
  }
  const { data } = await marketBook({
    ...http(signal),
    query: {
      ...track.partition,
      after: offset(first, 1),
      through: last.position,
      limit: historyLimit,
      as_of: asOf,
    },
  });
  return {
    event: bookState(data, track),
    coverage: coverageText(data.coverage),
  };
}

export async function readDerivatives(
  track: Track,
  options: ReturnType<typeof http>,
) {
  const data = track.indexed
    ? await readPartitionRecords(track, options.signal)
    : await marketDerivatives({ ...options, query: viewWindow(track) }).then(
        ({ data }) => {
          checkView(data, track);
          return data;
        },
      );
  const event = [
    ...historyRows(data.records, track, 'perpetual_context').values(),
  ].at(-1);
  if (event?.kind !== 'perpetual_context') return;
  return {
    mark: decimal(event.payload.mark_price),
    fundingRate: decimal(event.payload.funding_rate),
    openInterest: decimal(event.payload.open_interest),
  };
}
