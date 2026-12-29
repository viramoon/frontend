import { useQuery } from '@tanstack/react-query';
import { OperationError } from '../domain/operations';
import { requestStatus } from '../api/adminWeb';
import {
  researchNetworkMode,
  type ResearchAdapter,
} from '../domain/research/adapter';
import {
  correlationGrid,
  matrixUri,
  type CorrelationReader,
  type MatrixWindow,
} from '../domain/research/correlations';
import type { ObjectRefView } from '../domain/research/lineage';
import { useAdminSession } from './useAdminProduct';

export function useFactorCorrelations(
  reference: ObjectRefView,
  window: MatrixWindow | null,
  read: CorrelationReader,
  source: ResearchAdapter['source'],
) {
  const uri = matrixUri(reference);
  const session = useAdminSession();
  const blocked =
    source === 'web' &&
    !!session &&
    (session.offline ||
      session.failed ||
      !!session.signOut ||
      !session.products?.includes('strategy_research'));
  const query = useQuery({
    queryKey: [
      'research',
      source,
      'correlations',
      session?.generation,
      blocked,
      uri,
      window,
    ],
    enabled: !blocked && !!uri && !!window,
    queryFn: async ({ signal }) => {
      if (!uri || !window) throw new Error('缺少固定版本矩阵引用。');
      const page = await read(uri, window, signal);
      signal.throwIfAborted();
      const grid = correlationGrid(reference, window, page);
      if (!grid) throw new Error('相关性矩阵与引用或坐标不符。');
      return grid;
    },
    retry: false,
    networkMode: researchNetworkMode(source),
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const status = requestStatus(query.error);
  return {
    uri,
    grid: !blocked && query.isSuccess ? query.data : undefined,
    denied:
      blocked ||
      status === 401 ||
      status === 403 ||
      (query.error instanceof OperationError &&
        query.error.code === 'forbidden'),
    missing: status === 404 || status === 409,
    failed: query.isError,
    retry: () => void query.refetch(),
  };
}
