import type { useStopOrders } from '../hooks/useStopOrders';

export function StopOrderNotices({
  control: { entries, error, verify, retry },
  className,
}: {
  control: ReturnType<typeof useStopOrders>;
  className: string;
}) {
  return (
    <>
      {error && (
        <div className={className} role="alert">
          {error}
        </div>
      )}
      {entries.map((entry) => {
        const { body, state } = entry;
        return (
          <div key={entry.key} className={className} role="alert">
            <strong>
              {body.action === 'trigger' ? '停单' : '解除围栏'} ·{' '}
              {body.account_id ?? '全局'} {body.sub_account_id ?? ''} ·{' '}
              {state === 'sending' ? '提交中…' : '待核实'}
            </strong>
            <p>
              {body.allow_close_only ? '允许减仓平仓' : '禁止一切新单'} ·{' '}
              {body.reason}
            </p>
            {state !== 'sending' && (
              <>
                <p>{entry.message}</p>
                <p>
                  原幂等键：<code>{entry.key}</code>
                </p>
                <button
                  type="button"
                  disabled={state === 'checking'}
                  onClick={() => void verify(entry)}
                >
                  {state === 'checking'
                    ? '回读核实中…'
                    : '1. 先回读核实当前状态'}
                </button>
                <button
                  type="button"
                  disabled={state !== 'verified'}
                  onClick={() => retry(entry)}
                >
                  2. 以原幂等键对账重试
                </button>
              </>
            )}
          </div>
        );
      })}
    </>
  );
}
