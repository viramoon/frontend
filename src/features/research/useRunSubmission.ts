import { WebRequestError } from '../../api';
import { adminWriteSignal } from '../../api/adminWeb';
import type {
  ResearchAdapter,
  RunRequest,
} from '../../domain/research/adapter';
import { usePendingJob, type PendingJob } from '../../hooks/usePendingJob';

export type PendingRun = PendingJob<RunRequest>;
export const pendingRunKey = 'fertile.pending-strategy-run.v1';

export function useRunSubmission(
  adapter: ResearchAdapter,
  accepted: (id: string) => void,
  view?: string,
) {
  const job = usePendingJob<RunRequest, undefined>({
    storageKey:
      adapter.source === 'web' ? pendingRunKey + '.web' : pendingRunKey,
    view,
    signal: adapter.source === 'web' ? adminWriteSignal() : undefined,
    accepted,
    valid: (request) =>
      [
        request?.datasetId,
        request?.start,
        request?.end,
        request?.revision?.id,
        request?.revision?.version,
        request?.revision?.contentSha256,
      ].every((field) => typeof field === 'string' && field.length > 0),
    submit: (request, key) => adapter.submit(request, key),
    async byKey(key) {
      const result = await adapter.byKey(key);
      return result.kind === 'found' ? result.id : null;
    },
    lookupError: (error) =>
      error instanceof WebRequestError &&
      error.code === 'finance_contract_pending'
        ? '作业查询待接入 · finance_contract_pending'
        : '暂时无法查询原提交。请稍后使用同一作业键查询。',
  });
  return {
    ...job,
    create: (request: RunRequest) => job.create(request, undefined),
    recover: (retry = false) => job.recover(undefined, retry),
  };
}

export type RunSubmission = ReturnType<typeof useRunSubmission>;
