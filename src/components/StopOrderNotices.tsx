import type { useStopOrders } from '../hooks/useStopOrders';
import './stop-order-notices.css';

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
        <div className={`${className} stop-notice-card`} role="alert">
          {error}
        </div>
      )}
      {entries.map((entry) => {
        const { body, state } = entry;
        return (
          <div
            key={entry.key}
            className={`${className} stop-notice-card`}
            data-stop-state={state}
            role="alert"
          >
            <div className="stop-notice-head">
              <strong>
                {body.action === 'trigger' ? '停单' : '解除围栏'} ·{' '}
                {body.account_id ?? '全局'} {body.sub_account_id ?? ''} ·{' '}
                {state === 'sending' ? '提交中…' : '待核实'}
              </strong>
              <span className="stop-notice-step-pill">
                {state === 'verified'
                  ? '步骤 2/2 · 可对账重试'
                  : state === 'checking'
                    ? '回读核实中'
                    : '步骤 1/2 · 需先回读'}
              </span>
            </div>
            <p>
              {body.allow_close_only ? '允许减仓平仓' : '禁止一切新单'} ·{' '}
              {body.reason}
            </p>
            {state !== 'sending' && (
              <>
                <p>{entry.message}</p>
                <details className="stop-notice-key">
                  <summary>查看追踪编号</summary>
                  <code>{entry.key}</code>
                </details>
                <div className="stop-notice-actions">
                  <button
                    type="button"
                    disabled={state === 'checking'}
                    data-active-step={
                      state !== 'verified' && state !== 'checking'
                        ? 'true'
                        : undefined
                    }
                    onClick={() => void verify(entry)}
                  >
                    {state === 'checking'
                      ? '回读核实中…'
                      : '1. 先回读核实当前状态'}
                  </button>
                  <button
                    type="button"
                    disabled={state !== 'verified'}
                    data-active-step={state === 'verified' ? 'true' : undefined}
                    onClick={() => retry(entry)}
                  >
                    2. 确认未生效后重试
                  </button>
                </div>
              </>
            )}
          </div>
        );
      })}
    </>
  );
}
