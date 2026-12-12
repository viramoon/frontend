import type { DetailDateRange } from '../../domain/market/detailRange';
import type {
  MarketInstrument,
  MarketPeriod,
} from '../../domain/market/marketData';
import type { InstrumentStatus } from '../generated/types.gen';
import { WebRequestError } from '../index';
import type { selectionTracks } from '../marketWebModel';
import { readChartHistory } from './bars';
import {
  readBook,
  readDerivatives,
  readIndexedBook,
  readQuote,
} from './quotes';
import { http } from './request';
import { readTrades } from './trades';

function fromDay(day: string) {
  const iso = day + 'T00:00:00.000000000Z';
  const time = Date.parse(iso);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !Number.isFinite(time) ||
    !new Date(time).toISOString().startsWith(day)
  )
    throw new Error('Invalid date');
  return iso;
}

function windowDates(range: DetailDateRange) {
  try {
    const from = range.start ? fromDay(range.start) : undefined;
    const until = range.end ? fromDay(range.end) : undefined;
    if (from && until && from >= until) return;
    return { from, until };
  } catch {
    return;
  }
}

export async function readSelection(
  instrument: MarketInstrument,
  status: InstrumentStatus | undefined,
  tracks: ReturnType<typeof selectionTracks>,
  period: MarketPeriod | null,
  range: DetailDateRange,
  indicators: readonly ('close' | 'volume')[],
  signal: AbortSignal,
) {
  const options = http(signal);
  const dates = windowDates(range);
  const { quote, book, trade, derivative, bar } = tracks;
  const allowBook =
    !!book?.availableFrom &&
    dates &&
    (!range.end || range.end > book.availableFrom);
  const allowTrades =
    !!trade?.availableFrom &&
    dates &&
    (!range.end || range.end > trade.availableFrom);
  const until = dates?.until;
  const asOf = until
    ? new Date(Date.parse(until) - 1000)
        .toISOString()
        .replace('.000Z', '.999999999Z')
    : undefined;
  // Only the same indexed partition without a depth cutoff has identical queries.
  const sharedBook =
    book?.indexed && allowBook && book === quote && !until
      ? readIndexedBook(book, undefined, signal)
      : undefined;
  const results = await Promise.allSettled([
    quote && readQuote(quote, options, sharedBook),
    sharedBook ??
      (book && allowBook ? readBook(book, until, asOf, signal) : undefined),
    trade && allowTrades ? readTrades(trade, dates, signal) : undefined,
    period
      ? readChartHistory(instrument, tracks, period, indicators, signal)
      : undefined,
    derivative && readDerivatives(derivative, options),
  ] as const);

  for (const result of results) {
    if (
      result.status === 'rejected' &&
      result.reason instanceof WebRequestError &&
      result.reason.status === 401
    )
      throw result.reason;
  }
  function value<T>(result: PromiseSettledResult<T>) {
    return result.status === 'fulfilled' ? result.value : undefined;
  }
  const [quoteResult, bookResult, tradeResult, barsResult, derivativeResult] =
    results;
  const quoteValue = value(quoteResult);
  const bookValue = value(bookResult);
  const tradesValue = value(tradeResult);
  const barsValue = value(barsResult);
  const derivativeValue = value(derivativeResult);
  return {
    quoteValue,
    bookValue,
    tradesValue,
    barsValue,
    derivativeValue,
    status,
    unavailable: results.some((result) => result.status === 'rejected'),
    bookDenied:
      bookResult.status === 'rejected' &&
      bookResult.reason instanceof WebRequestError &&
      bookResult.reason.status === 403,
    tradesDenied:
      tradeResult.status === 'rejected' &&
      tradeResult.reason instanceof WebRequestError &&
      tradeResult.reason.status === 403,
    tradesUnavailable: tradeResult.status === 'rejected',
    source: quote ?? book ?? trade ?? bar ?? derivative ?? tracks.anyBar,
    instrument,
  };
}
