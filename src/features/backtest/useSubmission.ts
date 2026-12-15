import { bearerAuth, WebRequestError, type JobRequest } from '../../api';
import { lookupBacktest, submitBacktest } from '../../api/backtestsWeb';
import { usePendingJob } from '../../hooks/usePendingJob';

export function useSubmission(accepted: (id: string) => void, view?: string) {
  const { missing, ...state } = usePendingJob<JobRequest, string>({
    storageKey: 'fertile.pending-backtest',
    view,
    accepted,
    valid: (request) => Boolean(request?.instrument),
    submit: (request, key, token) =>
      submitBacktest(request, key, undefined, bearerAuth(token)),
    async byKey(key, token) {
      try {
        return (await lookupBacktest(key, bearerAuth(token))).id;
      } catch (error) {
        if (
          error instanceof WebRequestError &&
          error.status === 404 &&
          error.code === 'job_not_found'
        )
          return null;
        throw error;
      }
    },
    confirmed: (id) => '已确认作业 #' + id + '。',
    lookupError: (error) =>
      error instanceof WebRequestError && [401, 403].includes(error.status ?? 0)
        ? '无法确认原提交。请重新验证回测提交令牌。'
        : '无法确认原提交。网络恢复后再次查询。',
  });
  return { ...state, absent: missing };
}
