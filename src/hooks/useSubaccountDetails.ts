import { useQueries } from '@tanstack/react-query';
import {
  readSubaccountEntityDetail,
  type TimedEntityDetail,
} from '../api/subaccountsWeb';

export function useSubaccountDetails(
  page: string,
  ids: string[],
  snapshot?: number,
) {
  const queries = useQueries({
    queries: ids.map((id) => ({
      queryKey: [page, 'web', 'subaccounts-detail', id, snapshot],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        readSubaccountEntityDetail(id, signal),
      staleTime: 0,
      gcTime: 0,
      retry: false,
    })),
  });
  const details: Record<string, TimedEntityDetail | undefined> = {};
  const failures: Record<string, () => void> = {};
  ids.forEach((id, i) => {
    const query = queries[i];
    if (query.isError) failures[id] = () => void query.refetch();
    else if (!query.isFetching) details[id] = query.data;
  });
  return { details, failures };
}
