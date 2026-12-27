import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DecisionSignalsDrawer } from '../../components/DecisionSignalsDrawer';
import { useDecisionSignals } from '../../hooks/useDecisionSignals';
import { TradingExecutionPanel } from './TradingExecutionPanel';

export function Trading({ children }: { children: ReactNode }) {
  const [search] = useSearchParams();
  const isReplay = search.get('market') === 'replay';
  const decisionSignals = useDecisionSignals({ replay: isReplay });
  return (
    <>
      <h1 className="terminal-title">交易</h1>
      <TradingExecutionPanel />
      <DecisionSignalsDrawer {...decisionSignals} />
      {children}
    </>
  );
}
