import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { privateOptions } from '../../../api/adminWeb';
import {
  optionsFlowObservations,
  optionsFlowVerification,
} from '../../../api/generated/sdk.gen';
import { DataClassLabel } from '../../../components/PanelDataClass';
import { displayDataTime } from '../../../components/TerminalStates';
import { FlowFilters } from './FlowFilters';
import { FlowPresets } from './FlowPresets';
import { LiveFlow, ObservationRows, VerificationRows } from './FlowRows';
import { ReadState } from './ReadComponents';
import {
  emptyFlowWindow,
  readFlowWindow,
  type FlowWindow,
} from './flowWindows';

type FlowQuery = { con_id: number; start: string; end: string };

type FlowPage = { offset: number; snapshot?: string; changed?: boolean };

export function Flow({
  contractId,
  contractSummary,
  onContractChange,
}: {
  contractId: string;
  contractSummary?: string;
  onContractChange: (value: string) => void;
}) {
  const [subscription, setSubscription] = useState<number>();
  const [request, setRequest] = useState<FlowQuery>();
  const [page, setPage] = useState<FlowPage>({ offset: 0 });
  const { offset } = page;
  const [filters, setFilters] = useState(emptyFlowWindow);
  const { verified } = filters;
  const [invalid, setInvalid] = useState(false);
  const read = useQuery({
    queryKey: ['options-web', 'flow', request, verified, offset, page.snapshot],
    enabled: Boolean(request),
    gcTime: 0,
    staleTime: 0,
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
  const snapshot =
    result && ('as_of' in result ? result.as_of : result.verified_at);
  // Discard a continuation from a different publication before rendering it.
  if (result && offset > 0 && snapshot !== page.snapshot) {
    setPage({ offset: 0, changed: true });
  }
  const mode = verified ? '核验流水' : '观察流水';
  const con_id = Number(contractId);
  const validContract =
    Number.isInteger(con_id) && con_id >= 1 && con_id <= 2147483647;
  function load(window: FlowWindow) {
    const range = readFlowWindow(window);
    if (!range || !validContract) {
      setRequest(undefined);
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setPage({ offset: 0 });
    const query = { con_id, ...range };
    if (
      offset === 0 &&
      verified === window.verified &&
      request?.con_id === con_id &&
      request.start === query.start &&
      request.end === query.end
    )
      void read.refetch();
    setRequest(query);
  }

  function applyPreset(window: FlowWindow) {
    setFilters(window);
    if (validContract) load(window);
    else {
      setRequest(undefined);
      setPage({ offset: 0 });
      setInvalid(false);
    }
  }

  return (
    <section
      className="option-panel option-flow-panel"
      aria-labelledby="live-option-flow"
    >
      <h2 id="live-option-flow">观察与历史核验</h2>
      <DataClassLabel kind="detail" />
      {validContract && (
        <p className="option-selected-banner">
          当前已选流水合约：
          <strong>{contractSummary ?? `ConId #${contractId}`}</strong>
        </p>
      )}
      <FlowPresets filters={filters} onApply={applyPreset} />
      <FlowFilters
        contractId={contractId}
        filters={filters}
        subscribed={subscription !== undefined}
        validContract={validContract}
        onSubmit={(event) => {
          event.preventDefault();
          load(filters);
        }}
        onContractChange={(value) => {
          onContractChange(value);
          setSubscription(undefined);
        }}
        onVerificationChange={(value) => {
          const next = { ...filters, verified: value };
          setFilters(next);
          if (request) load(next);
          else setInvalid(false);
        }}
        onWindowChange={setFilters}
        onSubscribe={() => setSubscription(con_id)}
        onUnsubscribe={() => setSubscription(undefined)}
      />
      {invalid && (
        <p role="alert">
          请输入递增的 UTC 时间区间和有效合约号。
          {verified && '核验请按已发布报告填写同一美东日期内的整秒区间。'}
        </p>
      )}
      {request && page.changed && (
        <p role="status">流水快照已更新，已返回首页。</p>
      )}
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
              <button type="button" onClick={() => setPage({ offset: 0 })}>
                流水首页
              </button>
            )}
            {result.next_offset !== null && (
              <button
                type="button"
                onClick={() =>
                  setPage({ offset: result.next_offset ?? 0, snapshot })
                }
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
