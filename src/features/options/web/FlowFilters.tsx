import type { FormEvent } from 'react';

export function FlowFilters({
  contractId,
  verified,
  subscribed,
  validContract,
  onSubmit,
  onContractChange,
  onVerificationChange,
  onSubscribe,
  onUnsubscribe,
}: {
  contractId: string;
  verified: boolean;
  subscribed: boolean;
  validContract: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onContractChange: (value: string) => void;
  onVerificationChange: (verified: boolean) => void;
  onSubscribe: () => void;
  onUnsubscribe: () => void;
}) {
  return (
    <form className="option-filters" onSubmit={onSubmit}>
      <label className="option-field">
        流水合约 IBKR ConId
        <input
          name="contract"
          type="number"
          value={contractId}
          onChange={(event) => onContractChange(event.target.value)}
          required
          min={1}
          max={2147483647}
        />
      </label>
      <label className="option-field">
        开始时间（UTC）
        <input name="start" type="datetime-local" required />
      </label>
      <label className="option-field">
        结束时间（UTC，不含）
        <input name="end" type="datetime-local" required />
      </label>
      <label className="option-field">
        流水类型
        <select
          value={verified ? 'verified' : 'observed'}
          onChange={(event) =>
            onVerificationChange(event.target.value === 'verified')
          }
        >
          <option value="observed">观察线索</option>
          <option value="verified">历史核验</option>
        </select>
      </label>
      <div className="backtest-actions">
        <button className="refresh" type="submit">
          读取流水
        </button>
        {!subscribed ? (
          <button type="button" disabled={!validContract} onClick={onSubscribe}>
            订阅实时观察
          </button>
        ) : (
          <button type="button" onClick={onUnsubscribe}>
            停止实时观察
          </button>
        )}
      </div>
    </form>
  );
}
