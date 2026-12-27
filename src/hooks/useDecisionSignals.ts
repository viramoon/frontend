import {
  QueryClient,
  QueryClientContext,
  useQuery,
} from '@tanstack/react-query';
import { useContext, useState } from 'react';
import { checkAdminSession } from '../api/adminWeb';
import { readDecisionSignals } from '../api/decisionSignalsWeb';
import type { DecisionSignalsReading } from '../domain/decisionSignals';
import { useAdminSession } from './useAdminProduct';

const detachedClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

export type DecisionSignalsController = {
  available: boolean;
  replay: boolean;
  open: boolean;
  granted: boolean;
  checkingAccess: boolean;
  loading: boolean;
  errorMessage: string | null;
  reading: DecisionSignalsReading | null;
  cursorDepth: number;
  limit: number;
  onToggle: (next: boolean) => void;
  onSetLimit: (limit: number) => void;
  onNextPage: (cursor: string) => void;
  onResetFirstPage: () => void;
  onRefresh: () => void;
};

export function useDecisionSignals(options?: {
  replay?: boolean;
}): DecisionSignalsController {
  const replay = Boolean(options?.replay);
  const queryClient = useContext(QueryClientContext);
  const session = useAdminSession();
  const [open, setOpen] = useState(false);
  const [cursors, setCursors] = useState<string[]>([]);
  const [limit, setLimit] = useState(20);

  const hasQueryClient = Boolean(queryClient);
  const activeClient = queryClient ?? detachedClient;
  const needCapabilityCheck =
    hasQueryClient &&
    open &&
    !replay &&
    !session?.signOut &&
    session?.products === undefined;

  const capQuery = useQuery(
    {
      queryKey: ['u4', 'web', 'decision-signals-check'],
      queryFn: ({ signal }) => checkAdminSession(signal),
      enabled: needCapabilityCheck,
      staleTime: 0,
      gcTime: 0,
      retry: false,
    },
    activeClient,
  );

  const resolvedProducts = session
    ? session.products
    : capQuery.isError
      ? undefined
      : capQuery.data;
  const granted = Boolean(
    !replay &&
      !session?.signOut &&
      !session?.failed &&
      !session?.offline &&
      resolvedProducts &&
      resolvedProducts.length > 0,
  );

  const after = cursors[cursors.length - 1];
  const signalsQuery = useQuery(
    {
      queryKey: ['u4', 'web', 'decision-signals', limit, after ?? null],
      queryFn: ({ signal }) => readDecisionSignals({ after, limit }, signal),
      enabled: hasQueryClient && open && !replay && granted,
      staleTime: 5_000,
      gcTime: 0,
      retry: false,
    },
    activeClient,
  );

  return {
    available: hasQueryClient,
    replay,
    open,
    granted,
    checkingAccess: needCapabilityCheck && capQuery.isPending,
    loading: signalsQuery.isPending || signalsQuery.isFetching,
    errorMessage: signalsQuery.isError
      ? signalsQuery.error instanceof Error
        ? signalsQuery.error.message
        : '无法读取决策信号流水'
      : null,
    reading:
      granted && open && !signalsQuery.isError
        ? (signalsQuery.data ?? null)
        : null,
    cursorDepth: cursors.length,
    limit,
    onToggle: (next) => {
      setOpen(next);
    },
    onSetLimit: (nextLimit) => {
      setLimit(nextLimit);
      setCursors([]);
    },
    onNextPage: (cursor) => {
      setCursors((prev) => [...prev, cursor]);
    },
    onResetFirstPage: () => {
      setCursors([]);
    },
    onRefresh: () => {
      if (hasQueryClient && open && !replay && granted) {
        void signalsQuery.refetch();
      }
    },
  };
}
