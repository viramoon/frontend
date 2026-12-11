import { queryOptions } from '@tanstack/react-query';
import { readBacktestReview } from '../../api/backtestReview';

export const runReviewReadOptions = {
  networkMode: 'online',
  gcTime: 0,
  retry: false,
} as const;

export function runReviewQuery(id: string, enabled: boolean) {
  return queryOptions({
    ...runReviewReadOptions,
    enabled,
    queryKey: ['research', 'web', 'backtest-review', id],
    queryFn: ({ signal }) => readBacktestReview(id, signal),
  });
}
