import { useQuery, useQueryClient } from '@tanstack/react-query';
import { WebRequestError } from '../api';
import { InvalidStudyResponse } from '../api/studiesWeb';
import { OperationError } from '../domain/operations';
import type {
  StudyFilters,
  StudyIndexEntry,
  StudyLibrary,
  StudyPage,
} from '../domain/research/studies';

export const studyKey = ['research', 'web', 'studies'] as const;
export function deniedStudyRead(error: unknown) {
  return (
    (error instanceof OperationError && error.code === 'forbidden') ||
    (error instanceof WebRequestError &&
      (error.status === 401 || error.status === 403))
  );
}

type History = StudyPage & { cursors: string[] };
type Snapshot = StudyIndexEntry[] | History;
function append(earlier: History, page: StudyPage): History {
  const cursor = earlier.nextCursor;
  const keys = [...earlier.keys, ...page.keys];
  const cursors = [...earlier.cursors];
  if (!cursor || cursors.includes(cursor) || new Set(keys).size !== keys.length)
    throw new InvalidStudyResponse();
  cursors.push(cursor);
  if (page.nextCursor && cursors.includes(page.nextCursor))
    throw new InvalidStudyResponse();
  return {
    keys,
    cursors,
    entries: [...earlier.entries, ...page.entries],
    nextCursor: page.nextCursor,
  };
}

export function useStudyIndex(
  library: StudyLibrary,
  filters: StudyFilters,
  revoke: () => void,
) {
  const client = useQueryClient();
  const key = Object.keys(filters).length ? [...studyKey, filters] : studyKey;
  const read = async (signal: AbortSignal, after?: string) => {
    try {
      return await library.list(signal, { ...filters, after });
    } catch (error) {
      if (!signal.aborted && deniedStudyRead(error)) revoke();
      throw error;
    }
  };
  const index = useQuery<Snapshot>({
    queryKey: key,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchInterval: (q) => (q.state.status === 'error' ? false : 30000),
    queryFn: async ({ signal }) => {
      const prior = client.getQueryData<Snapshot>(key);
      const depth = prior && !Array.isArray(prior) ? prior.cursors.length : 0;
      const first = await read(signal);
      // A complete single page keeps the original, minimal read-only cache.
      if (!first.nextCursor) return first.entries;
      let verified: History = { ...first, cursors: [] };
      // Refresh the same number of pages with newly issued cursors. Mixing
      // stale cursors with a fresh first page can skip or duplicate a plan.
      for (let i = 0; i < depth && verified.nextCursor; i++) {
        verified = append(verified, await read(signal, verified.nextCursor));
      }
      return verified;
    },
  });
  const loaded = index.isSuccess && index.isFetchedAfterMount;
  const current = loaded ? index.data : undefined;
  const history = Array.isArray(current) ? undefined : current;
  const continuation = useQuery({
    queryKey: [...key, 'after', history?.nextCursor, index.dataUpdatedAt],
    enabled: false,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      if (!history?.nextCursor) throw new InvalidStudyResponse();
      return append(history, await read(signal, history.nextCursor));
    },
  });
  const error = continuation.error;
  const expired =
    error instanceof InvalidStudyResponse ||
    (error instanceof WebRequestError && error.status === 409);
  const more = async () => {
    const next = await continuation.refetch({ cancelRefetch: false });
    if (next.isSuccess && client.getQueryData(key) === history)
      client.setQueryData(key, next.data);
  };
  return {
    index,
    loaded,
    entries: Array.isArray(current) ? current : (history?.entries ?? []),
    hasNext: !!history?.nextCursor,
    more,
    expired,
    error,
    busy: index.isFetching || continuation.isFetching,
  };
}
