import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { privateOptions } from '../../../api/adminWeb';
import {
  optionsFlowObservations,
  optionsFlowVerification,
} from '../../../api/generated/sdk.gen';
import { DataClassLabel } from '../../../components/PanelDataClass';
import { displayDataTime } from '../../../components/TerminalStates';
import { FlowFilters } from './FlowFilters';
import { LiveFlow, ObservationRows, VerificationRows } from './FlowRows';
import { ReadState } from './ReadComponents';

type FlowQuery = { con_id: number; start: string; end: string };

export function Flow({
  contractId,
  onContractChange,
}: {
  contractId: string;
  onContractChange: (value: string) => void;
}) {
  const [subscription, setSubscription] = useState<number>();
  const [request, setRequest] = useState<FlowQuery>();
  const [offset, setOffset] = useState(0);
  const [verified, setVerified] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const read = useQuery({
    queryKey: ['options-web', 'flow', request, verified, offset],
    enabled: Boolean(request),
    gcTime: 0,
    queryFn: async ({ signal }) => {
      if (!request) throw new Error('Missing options flow window');
      const query = { ...request, offset, limit: 20 };
      return verified
        ? (await optionsFlowVerification({ ...privateOptions, signal, query }))
            .data
        : (await optionsFlowObservations({ ...privateOptions, signal, query }))
            .data;
    },
  });
  const result = read.isError ? undefined : read.data;
  const mode = verified ? '核验流水' : '观察流水';
  const con_id = Number(contractId);
  const validContract =
    Number.isInteger(con_id) && con_id >= 1 && con_id <= 2147483647;
  function load(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const start = new Date(String(values.get('start')) + 'Z');
    const end = new Date(String(values.get('end')) + 'Z');
    if (!(start < end) || !validContract) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setOffset(0);
    const query = {
      con_id,
      start: start.toISOString(),
      end: end.toISOString(),
    };
    if (
      offset === 0 &&
      request?.con_id === con_id &&
      request.start === query.start &&
      request.end === query.end
    )
      void read.refetch();
    setRequest(query);
  }
  return (
    <section
      className="option-panel option-flow-panel"
      aria-labelledby="live-option-flow"
    >
      <h2 id="live-option-flow">观察与历史核验</h2>
      <DataClassLabel kind="detail" />
      <FlowFilters
        contractId={contractId}
        verified={verified}
        subscribed={subscription !== undefined}
        validContract={validContract}
        onSubmit={load}
        onContractChange={(value) => {
          onContractChange(value);
          setSubscription(undefined);
        }}
        onVerificationChange={(value) => {
          setVerified(value);
          setOffset(0);
        }}
        onSubscribe={() => setSubscription(con_id)}
        onUnsubscribe={() => setSubscription(undefined)}
      />
      {invalid && <p role="alert">请输入递增的 UTC 时间区间和有效合约号。</p>}
      {subscription !== undefined && (
        <LiveFlow key={subscription} conId={subscription} />
      )}
      {request && <ReadState read={read} title={mode} />}
      {result && (
        <>
          <p>
            合约 {result.con_id} · {displayDataTime(result.start)} 至{' '}
            {displayDataTime(result.end)}
          </p>
          {'items' in result ? (
            <ObservationRows page={result} />
          ) : (
            <VerificationRows page={result} />
          )}
          <div className="backtest-actions">
            {offset > 0 && (
              <button type="button" onClick={() => setOffset(0)}>
                流水首页
              </button>
            )}
            {result.next_offset !== null && (
              <button
                type="button"
                onClick={() => setOffset(result.next_offset ?? 0)}
              >
                下一页流水
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
