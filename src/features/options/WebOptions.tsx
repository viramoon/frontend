import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { SymbolBadge } from '../../components/SymbolBadge';
import { associatedCash } from '../../domain/market/optionSeries';
import { seriesIdentity } from '../../domain/market/reference';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import { extractTickerRoot } from '../../domain/market/watchlist';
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

function terminalHref(path: string, search: string) {
  const [pathname, query] = path.split('?', 2);
  const replay = new URLSearchParams(query);
  for (const [key, value] of extractReplayParams(search)) {
    replay.set(key, value);
  }
  return replay.size ? `${pathname}?${replay}` : path;
}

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
  const { search } = useLocation();
  const [contractId, setContractId] = useState(initialContractId);
  const [selectedMeta, setSelectedMeta] = useState<SelectedOptionContract>();
  const [flowFormKey, setFlowFormKey] = useState(0);

  const selectedSymbol = selectedMeta?.symbol.trim().toUpperCase();
  const series = selectedSymbol ? seriesIdentity(selectedSymbol) : undefined;
  const associatedInstrument = selectedSymbol
    ? associatedCash(selectedSymbol, instrument)
    : contractId === initialContractId &&
        instrument &&
        seriesIdentity(extractTickerRoot(instrument))?.asset_class !== 'unknown'
      ? instrument
      : undefined;
  const selectionKey = JSON.stringify([
    contractId,
    selectedSymbol,
    selectedMeta?.underlyingConId,
    associatedInstrument,
  ]);

  function selectContract(conId: number, meta?: SelectedOptionContract) {
    const next = String(conId);
    setSelectedMeta(meta);
    if (
      next === contractId &&
      selectedMeta?.symbol === meta?.symbol &&
      selectedMeta?.underlyingConId === meta?.underlyingConId
    )
      return;
    setContractId(next);
    // A chain selection starts a fresh flow form for the new contract.
    setFlowFormKey((key) => key + 1);
  }

  return (
    <section className="options-terminal">
      {!embedded && <h1>{page === 'flow' ? '期权流水' : '期权敞口'}</h1>}
      {page === 'flow' && (!selectedMeta || associatedInstrument) && (
        <InterestLink instrument={associatedInstrument} />
      )}
      {selectedMeta && !associatedInstrument && (
        <p className="option-note" role="status">
          {selectedSymbol} ·{' '}
          {series &&
          series.asset_class !== 'unknown' &&
          series.listing_root !== series.underlying_id
            ? '底层代码 ' + series.underlying_id + '，场所未知'
            : '关联标的未知'}
          。未沿用上一个合约的图表。
        </p>
      )}
      {associatedInstrument && (
        <p className="option-note">
          关联标的 <SymbolBadge instrument={associatedInstrument} />
          {page === 'flow'
            ? '。可直接从下方期权链点选合约行自动带入，无需手填数字 ConId。'
            : '。点击期权链任意合约行可一键带参核查该合约实时/历史流水。'}
        </p>
      )}
      <Chain
        instrument={associatedInstrument}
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
            to={terminalHref(
              `/options/flow?con_id=${encodeURIComponent(contractId)}` +
                (associatedInstrument
                  ? `&instrument=${encodeURIComponent(associatedInstrument)}`
                  : ''),
              search,
            )}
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
                key={selectionKey}
                defaultInstrument={
                  associatedInstrument ?? (contractId ? '' : 'SPY.ARCA')
                }
                defaultConId={contractId}
              />
              <OptionsHistoryBatchPanel />
            </>
          )}
        </>
      ) : (
        <>
          {((!selectedMeta && !contractId && !instrument) ||
            associatedInstrument) && (
            <>
              <Exposure
                key={'exposure' + selectionKey}
                initialInstrument={associatedInstrument}
                contractScope={selectedMeta ? selectionKey : undefined}
              />
              <VenueDepth
                key={'depth' + selectionKey}
                initialInstrument={associatedInstrument}
              />
            </>
          )}
          {!embedded && <OptionsHistoryBatchPanel />}
        </>
      )}
    </section>
  );
}
