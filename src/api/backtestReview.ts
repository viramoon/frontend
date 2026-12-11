import type { UseQueryResult } from '@tanstack/react-query';
import type { ReviewMarketState } from '../domain/backtestReview';
import { privateOptions, requestStatus } from './adminWeb';
import { reviewBar, reviewBlocked, reviewFill } from './backtestReviewModel';
import { isJobId } from './backtestsWeb';
import {
  backtestReview,
  backtestReviewBars,
  backtestReviewBlocked,
  backtestReviewFills,
} from './generated/sdk.gen';
import type {
  BacktestReview,
  BacktestReviewBarsData,
  BacktestReviewBlockedData,
  BacktestReviewFillsData,
} from './generated/types.gen';

export const backtestReviewSchema = 'fertile.finance/backtest-review/v1';

type FillsQuery = NonNullable<BacktestReviewFillsData['query']>;
type BlockedQuery = NonNullable<BacktestReviewBlockedData['query']>;
type BarsQuery = BacktestReviewBarsData['query'];
type ReviewPage<Item> = Pick<BacktestReview, 'state' | 'reason'> & {
  items: Item[];
  next_cursor?: number | null;
};

function options(id: string, signal: AbortSignal) {
  if (!isJobId(id)) throw new Error('Invalid web job ID');
  return {
    ...privateOptions,
    // The generated SDK serializes the int64 path argument as text.
    path: { id: id as unknown as number },
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  };
}

export async function readBacktestReview(id: string, signal: AbortSignal) {
  const { data } = await backtestReview(options(id, signal));
  return data;
}

export function backtestReviewSeries(data: BacktestReview) {
  return {
    equity: data.equity.map(({ session, net_equity }) => ({
      session,
      value: net_equity ?? null,
    })),
    drawdown: data.equity.map(({ session, drawdown_pct }) => ({
      session,
      value: drawdown_pct ?? null,
    })),
    benchmark: data.benchmark_title
      ? {
          title: data.benchmark_title,
          equity: data.equity.map(({ session, benchmark_equity }) => ({
            session,
            value: benchmark_equity ?? null,
          })),
        }
      : undefined,
  };
}

export async function readBacktestReviewFills(
  id: string,
  query: FillsQuery,
  signal: AbortSignal,
) {
  const { data } = await backtestReviewFills({ ...options(id, signal), query });
  assertNextCursor(data.next_cursor, query.cursor);
  return {
    ...data,
    items: data.items.map((row, index) =>
      reviewFill(row, (query.cursor ?? 0) + index),
    ),
  };
}

export async function readBacktestReviewBlocked(
  id: string,
  query: BlockedQuery,
  signal: AbortSignal,
) {
  const { data } = await backtestReviewBlocked({
    ...options(id, signal),
    query,
  });
  assertNextCursor(data.next_cursor, query.cursor);
  return {
    ...data,
    items: data.items.map((row, index) =>
      reviewBlocked(row, (query.cursor ?? 0) + index),
    ),
  };
}

function assertNextCursor(next?: number | null, cursor = 0) {
  if (next != null && (!Number.isSafeInteger(next) || next <= cursor))
    throw new Error('Invalid review pagination cursor');
}

async function readAllReviewPages<Item>(
  read: (query: { cursor: number; limit: number }) => Promise<ReviewPage<Item>>,
) {
  const limit = 500;
  const first = await read({ cursor: 0, limit });
  if (first.state !== 'available') return first;
  const items = [...first.items];
  let next = first.next_cursor;
  while (next != null) {
    const page = await read({ cursor: next, limit });
    if (page.state !== 'available') return page;
    items.push(...page.items);
    next = page.next_cursor;
  }
  return { ...first, items, next_cursor: null };
}

export function readAllBacktestReviewFills(
  id: string,
  filters: Omit<FillsQuery, 'cursor' | 'limit'>,
  signal: AbortSignal,
) {
  return readAllReviewPages((page) =>
    readBacktestReviewFills(id, { ...filters, ...page }, signal),
  );
}

export function readAllBacktestReviewBlocked(
  id: string,
  filters: Omit<BlockedQuery, 'cursor' | 'limit'>,
  signal: AbortSignal,
) {
  return readAllReviewPages((page) =>
    readBacktestReviewBlocked(id, { ...filters, ...page }, signal),
  );
}

export async function readBacktestReviewBars(
  id: string,
  query: BarsQuery,
  signal: AbortSignal,
) {
  const { data } = await backtestReviewBars({ ...options(id, signal), query });
  if (data.instrument_id !== query.instrument_id)
    throw new Error('Unexpected review bar instrument');
  return { ...data, bars: data.bars.map(reviewBar) };
}

type BarsResponse = Awaited<ReturnType<typeof readBacktestReviewBars>>;

export function readReviewMarketState({
  isPaused,
  isPending,
  isError,
  error,
  data,
}: UseQueryResult<BarsResponse>): ReviewMarketState {
  if (isPaused) return { kind: 'offline' };
  if (isPending) return { kind: 'loading' };
  if (isError) {
    const status = requestStatus(error);
    return { kind: status === 401 || status === 403 ? 'denied' : 'error' };
  }
  if (data.reason === 'legacy_job') return { kind: 'legacy' };
  if (data.reason === 'source_not_allowed') return { kind: 'source_denied' };
  return data.state === 'available' && data.bars.length
    ? { kind: 'ready', bars: data.bars }
    : { kind: 'missing' };
}
