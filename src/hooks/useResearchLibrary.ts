import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { readLibrary } from '../api/libraryWeb';

export const libraryKey = ['research', 'web', 'library'];
export function useResearchLibrary(enabled = true) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: libraryKey,
    enabled,
    queryFn: async ({ signal }) => {
      try {
        return await readLibrary(signal);
      } catch (error) {
        // A refetch error normally retains the last successful data.
        if (!signal.aborted) client.setQueryData(libraryKey, null);
        throw error;
      }
    },
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchInterval: 30000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: 'always',
  });
  const deadline = query.data?.valid_until;
  useEffect(() => {
    if (!enabled || !deadline) return;
    let timer: number;
    const check = () => {
      const remaining = Date.parse(deadline) - Date.now();
      if (remaining <= 0) {
        client.setQueryData(libraryKey, null);
        void client.invalidateQueries({ queryKey: libraryKey });
      } else timer = window.setTimeout(check, Math.min(remaining, 2147483647));
    };
    check();
    return () => window.clearTimeout(timer);
  }, [client, enabled, deadline]);
  const data =
    enabled &&
    query.isSuccess &&
    query.isFetchedAfterMount &&
    (!deadline || Date.parse(deadline) > Date.now())
      ? query.data
      : null;
  return { ...query, data };
}
