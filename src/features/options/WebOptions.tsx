import { useState } from 'react';
import { SymbolBadge } from '../../components/SymbolBadge';
import { InterestLink } from './InterestLink';
import { Chain } from './web/Chain';
import { Exposure } from './web/Exposure';
import { Flow } from './web/Flow';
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
  const [flowFormKey, setFlowFormKey] = useState(0);

  function selectContract(conId: number) {
    const next = String(conId);
    if (next === contractId) return;
    setContractId(next);
    // A chain selection starts a fresh flow form for the new contract.
    setFlowFormKey((key) => key + 1);
  }

  return (
    <section className="options-terminal">
      {!embedded && <h1>{page === 'flow' ? '期权流水' : '期权敞口'}</h1>}
      {page === 'flow' && <InterestLink instrument={instrument} />}
      {page === 'flow' && instrument && (
        <p className="option-note">
          关联标的 <SymbolBadge instrument={instrument} />
          。流水按期权合约 ConId 读取，请输入已核对的合约，或从期权链选取。
        </p>
      )}
      <Chain onSelect={page === 'flow' ? selectContract : undefined} />
      {page === 'flow' ? (
        <Flow
          key={flowFormKey}
          contractId={contractId}
          onContractChange={setContractId}
        />
      ) : (
        <>
          <Exposure initialInstrument={instrument} />
          <VenueDepth />
        </>
      )}
    </section>
  );
}
