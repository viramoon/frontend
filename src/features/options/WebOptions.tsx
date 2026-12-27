import { useState } from 'react';
import { Link } from 'react-router-dom';
import { SymbolBadge } from '../../components/SymbolBadge';
import { InterestLink } from './InterestLink';
import { Chain, type SelectedOptionContract } from './web/Chain';
import { Exposure } from './web/Exposure';
import { Flow } from './web/Flow';
import {
  OptionsFlowSummaryPanel,
  OptionsHistoryBatchPanel,
} from './web/OptionsExtraPanels';
import { VenueDepth } from './web/VenueDepth';
import './options.css';

export function WebOptions({
  page,
  embedded = false,
  instrument,
  initialContractId = '',
}: {
  page: 'flow' | 'exposure';
  embedded?: boolean;
  instrument?: string;
  initialContractId?: string;
}) {
  const [contractId, setContractId] = useState(initialContractId);
  const [selectedMeta, setSelectedMeta] = useState<SelectedOptionContract>();
  const [flowFormKey, setFlowFormKey] = useState(0);

  function selectContract(conId: number, meta?: SelectedOptionContract) {
    const next = String(conId);
    setSelectedMeta(meta);
    if (next === contractId) return;
    setContractId(next);
    // A chain selection starts a fresh flow form for the new contract.
    setFlowFormKey((key) => key + 1);
  }

  return (
    <section className="options-terminal">
      {!embedded && <h1>{page === 'flow' ? '期权流水' : '期权敞口'}</h1>}
      {page === 'flow' && <InterestLink instrument={instrument} />}
      {instrument && (
        <p className="option-note">
          关联标的 <SymbolBadge instrument={instrument} />
          {page === 'flow'
            ? '。可直接从下方期权链点选合约行自动带入，无需手填数字 ConId。'
            : '。点击期权链任意合约行可一键带参核查该合约实时/历史流水。'}
        </p>
      )}
      <Chain
        instrument={instrument}
        selectedContractId={contractId}
        onSelect={selectContract}
      />
      {page === 'exposure' && contractId && (
        <div
          className="option-selected-banner"
          role="status"
          aria-label="已选期权合约快捷导航"
        >
          <span>
            已选期权合约：
            <strong>{selectedMeta?.summary ?? `ConId #${contractId}`}</strong>
          </span>
          <Link
            to={
              `/options/flow?con_id=${encodeURIComponent(contractId)}` +
              (instrument
                ? `&instrument=${encodeURIComponent(instrument)}`
                : '')
            }
          >
            查看该合约期权流水 ↗
          </Link>
        </div>
      )}
      {page === 'flow' ? (
        <>
          <Flow
            key={flowFormKey}
            contractId={contractId}
            contractSummary={
              selectedMeta && String(selectedMeta.conId) === contractId
                ? selectedMeta.summary
                : undefined
            }
            onContractChange={(val) => {
              setContractId(val);
              if (selectedMeta && String(selectedMeta.conId) !== val) {
                setSelectedMeta(undefined);
              }
            }}
          />
          {!embedded && (
            <>
              <OptionsFlowSummaryPanel
                defaultInstrument={instrument ?? 'SPY.ARCA'}
                defaultConId={contractId}
              />
              <OptionsHistoryBatchPanel />
            </>
          )}
        </>
      ) : (
        <>
          <Exposure initialInstrument={instrument} />
          <VenueDepth initialInstrument={instrument} />
          {!embedded && <OptionsHistoryBatchPanel />}
        </>
      )}
    </section>
  );
}
