import { useState, type FormEvent } from 'react';
import {
  OperationError,
  type ManualSilenceActions,
  type SilenceAuditView,
} from '../../domain/operations';
import { UtcTime, type useOperation } from '../../components/OperationsStates';

export function SilenceStatus({
  until,
  audit,
  targetId,
  loadAudit,
}: {
  until: string | null;
  audit?: SilenceAuditView | null;
  targetId?: string;
  loadAudit?: (id: string) => Promise<SilenceAuditView | null>;
}) {
  const [fetched, setFetched] = useState<{
    until: string;
    audit: SilenceAuditView | null;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  if (!until) return '未静默';
  const effectiveAudit =
    audit ?? (fetched?.until === until ? fetched.audit : null);

  return (
    <>
      静默至 <UtcTime value={until} />
      {effectiveAudit ? (
        <span>
          {' '}
          · 原因：{effectiveAudit.reason}（由 {effectiveAudit.startedBy} 于{' '}
          <UtcTime value={effectiveAudit.startedAt} /> 设置）
        </span>
      ) : (
        targetId &&
        loadAudit && (
          <>
            {' '}
            <button
              type="button"
              className="refresh"
              disabled={loading}
              onClick={() => {
                setLoading(true);
                setFailed(false);
                void loadAudit(targetId)
                  .then((res) => setFetched({ until, audit: res }))
                  .catch(() => setFailed(true))
                  .finally(() => setLoading(false));
              }}
            >
              {loading ? '正在读取审计…' : '查看静默审计'}
            </button>
            {failed && <span role="alert"> 静默审计读取失败</span>}
          </>
        )
      )}
    </>
  );
}

export function ManualSilence({
  actions,
  id,
  until,
  pending,
  run,
}: {
  actions: ManualSilenceActions;
  id: string;
  until: string | null;
} & Pick<ReturnType<typeof useOperation>, 'pending' | 'run'>) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const deadline = new Date(String(fields.get('until')));
    const reason = String(fields.get('reason')).trim();
    void run(async () => {
      if (
        !(deadline.getTime() > Date.now()) ||
        !reason ||
        [...reason].length > 256
      )
        throw new OperationError('invalid');
      await actions.silence(id, deadline.toISOString(), reason);
    }, '已设置静默。');
  }

  if (until) {
    return (
      <button
        type="button"
        className="refresh"
        disabled={pending}
        onClick={() => void run(() => actions.unsilence(id), '已解除静默。')}
      >
        解除静默
      </button>
    );
  }

  return (
    <form onSubmit={submit} autoComplete="off">
      <fieldset className="operations-actions" disabled={pending}>
        <label>
          静默截止（本地时间）
          <input type="datetime-local" name="until" required />
        </label>
        <label>
          静默原因
          <input type="text" name="reason" required />
        </label>
        <button type="submit" className="refresh">
          设置静默
        </button>
      </fieldset>
    </form>
  );
}
