import { useQuery } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import { hasAdminProduct, type SignOut } from '../api/adminWeb';
import type { Product } from '../api/generated/types.gen';

export const accessKey = ['u4-access'];
export type Session = {
  generation: number;
  // Opaque, in-memory identity shared across view resets for one login.
  loginScope?: object;
  products?: Product[];
  offline: boolean;
  failed?: boolean;
  signOut?: SignOut;
};
export const AdminSessionContext = createContext<Session | undefined>(
  undefined,
);

export function useAdminSession() {
  return useContext(AdminSessionContext);
}

export function useAdminProduct(product: Product, enabled = true) {
  const session = useAdminSession();
  const query = useQuery({
    queryKey: [...accessKey, product],
    queryFn: ({ signal }) => hasAdminProduct(product, signal),
    enabled: enabled && !session?.signOut,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: 30_000,
  });
  const failed = query.isError || !!session?.failed;
  const pending =
    !query.isFetchedAfterMount ||
    query.isPaused ||
    query.isPending ||
    (session !== undefined && !session.products && !failed);
  return {
    generation: session?.generation ?? 0,
    signOut: session?.signOut,
    offline: session?.offline ?? false,
    isPending: pending,
    isError: failed,
    error: query.error,
    isSuccess:
      enabled && query.isSuccess && !failed && !pending && !session?.offline,
    data: session ? session.products?.includes(product) : query.data,
    refetch: query.refetch,
  };
}
