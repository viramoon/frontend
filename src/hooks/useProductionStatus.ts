import { useQuery } from '@tanstack/react-query';
import type { WebIntegrationsAdapter } from '../api/integrationsWeb';

export function useProductionStatus(
  adapter: WebIntegrationsAdapter,
  enabled = true,
) {
  return useQuery({
    queryKey: ['u4', 'web', 'production'],
    queryFn: ({ signal }) => adapter.production(signal),
    enabled,
    refetchInterval: 30_000,
    retry: false,
    gcTime: 0,
  });
}
