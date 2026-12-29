import { useQuery } from '@tanstack/react-query';
import { readAccountStrategies } from '../api/subaccountsWeb';
import { OperationError } from '../domain/operations';
import { useAdminSession } from './useAdminProduct';

// The lab and account workspace share one short-lived private projection.
// A failed refresh must not leave yesterday's approvals available to a form.
export function useAccountStrategies(enabled: boolean) {
  const session = useAdminSession();
  const available =
    enabled &&
    !session?.offline &&
    !session?.failed &&
    !session?.signOut &&
    Boolean(session?.products?.includes('portfolio'));
  const query = useQuery({
    queryKey: ['portfolio', 'web', 'account-strategies', session?.generation],
    queryFn: ({ signal }) => readAccountStrategies(signal),
    enabled: available,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: available ? 15_000 : false,
  });

  async function readCatalog(signal: AbortSignal) {
    signal.throwIfAborted();
    if (!available) throw new OperationError('forbidden');
    const checked = await query.refetch({
      cancelRefetch: false,
      throwOnError: true,
    });
    signal.throwIfAborted();
    if (!checked.isSuccess || checked.isPaused)
      throw new OperationError('unavailable');
    return checked.data;
  }
  return {
    available,
    readCatalog,
    catalog:
      available && query.isSuccess && !query.isPaused ? query.data : undefined,
    failed: query.isError || query.isPaused,
    asOf: query.dataUpdatedAt,
    refresh: () => {
      if (available) void query.refetch({ cancelRefetch: false });
    },
  };
}
