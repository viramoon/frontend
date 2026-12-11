import { useState } from 'react';
import { Chain } from './web/Chain';
import { Exposure } from './web/Exposure';
import { Flow } from './web/Flow';
import { VenueDepth } from './web/VenueDepth';
import './options.css';

export function WebOptions({
  page,
  embedded = false,
}: {
  page: 'flow' | 'exposure';
  embedded?: boolean;
}) {
  const [contractId, setContractId] = useState('');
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
      <Chain onSelect={page === 'flow' ? selectContract : undefined} />
      {page === 'flow' ? (
        <Flow
          key={flowFormKey}
          contractId={contractId}
          onContractChange={setContractId}
        />
      ) : (
        <>
          <Exposure />
          <VenueDepth />
        </>
      )}
    </section>
  );
}
