import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import {
  marketReadSignal,
  privateOptions,
  requestStatus,
} from '../../../api/adminWeb';
import {
  marketRadarHeatmap,
  marketRadarPrints,
  marketRadarReconciliation,
} from '../../../api/generated/sdk.gen';
import type {
  OptionHeatmap,
  OptionPrintPage,
  OptionReconciliation,
} from '../../../api/generated/types.gen';
import type { MatrixQuery, PrintQuery, AuditQuery } from './model';
export type Mode = { replay: boolean; auto: boolean; deny: () => void };

function useEvidence<T>(
  name: string,
  query: object,
  { replay, auto, deny }: Mode,
  get: (s: AbortSignal) => Promise<T>,
  interval: number,
) {
  const refresh = (q: { state: { error: unknown } }) =>
    !replay &&
    auto &&
    ![400, 401, 403, 429].includes(requestStatus(q.state.error) ?? 0);
  return useQuery<T, unknown>({
    queryKey: [
      'options-web',
      'heatmap',
      replay ? 'replay' : 'live',
      name,
      query,
    ],
    queryFn: async ({ signal }) => {
      try {
        return await get(signal);
      } catch (error) {
        if (
          !replay &&
          !signal.aborted &&
          [401, 403].includes(requestStatus(error) ?? 0)
        )
          deny();
        throw error;
      }
    },
    networkMode: replay ? 'always' : 'online',
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: refresh,
    refetchOnReconnect: refresh,
    refetchInterval: (q) =>
      refresh(q) ? (q.state.error ? 60_000 : interval) : false,
  });
}
export function useMatrix(query: MatrixQuery, mode: Mode) {
  return useEvidence<OptionHeatmap>(
    'matrix',
    query,
    mode,
    async (signal) =>
      mode.replay
        ? (await import('./fixture')).matrixSample(query)
        : (
            await marketRadarHeatmap({
              ...privateOptions,
              query,
              signal: marketReadSignal(signal),
            })
          ).data,
    15_000,
  );
}
export function usePrints(query: PrintQuery, mode: Mode) {
  return useEvidence<OptionPrintPage>(
    'prints',
    query,
    { ...mode, auto: mode.auto && !query.before },
    async (signal) =>
      mode.replay
        ? (await import('./fixture')).printsSample(query)
        : (
            await marketRadarPrints({
              ...privateOptions,
              query,
              signal: marketReadSignal(signal),
            })
          ).data,
    15_000,
  );
}
export function useAudit(query: AuditQuery, mode: Mode) {
  return useEvidence<OptionReconciliation>(
    'audit',
    query,
    mode,
    async (signal) =>
      mode.replay
        ? (await import('./fixture')).auditSample(query)
        : (
            await marketRadarReconciliation({
              ...privateOptions,
              query,
              signal: marketReadSignal(signal),
            })
          ).data,
    60_000,
  );
}
export function data<T>(read: UseQueryResult<T, unknown>) {
  return read.isPaused || read.isError ? undefined : read.data;
}
export function ReadState({
  read,
  label,
}: {
  read: UseQueryResult<unknown, unknown>;
  label: string;
}) {
  if (read.isPaused)
    return (
      <p role="status" className="hm-note">
        已离线，联网后重新读取{label}。
      </p>
    );
  if (read.isPending)
    return (
      <p role="status" className="hm-note">
        正在读取{label}…
      </p>
    );
  if (!read.isError) return null;
  const status = requestStatus(read.error);
  const message =
    status === 401 || status === 403
      ? '需要管理员会话及 ThetaData 展示权限。'
      : status === 400
        ? '请检查代码、日期及行权价。'
        : status === 429
          ? '请求受限，自动刷新已暂停。'
          : '数据暂不可用，请检查私有研究库、授权与采集任务。';
  return (
    <div role="alert" className="hm-note hm-flex">
      <span>
        {label}读取失败。{message}
      </span>
      {status !== 401 && status !== 403 && (
        <button type="button" onClick={() => void read.refetch()}>
          重试
        </button>
      )}
    </div>
  );
}
