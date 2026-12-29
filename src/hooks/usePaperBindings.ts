import { useQuery } from '@tanstack/react-query';
import { privateOptions } from '../api/adminWeb';
import { paperStrategyVersions } from '../api/generated/sdk.gen';

export function usePaperBindings(enabled: boolean) {
  return useQuery({
    queryKey: ['portfolio', 'web', 'bindable-paper-strategies'],
    queryFn: async ({ signal }) => {
      const { data } = await paperStrategyVersions({
        ...privateOptions,
        signal,
      });
      return data.items;
    },
    enabled,
    staleTime: 30_000,
    gcTime: 0,
    retry: false,
  });
}
