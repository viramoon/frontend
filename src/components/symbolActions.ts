import { createContext, useContext } from 'react';
import type { StrategyWatchlist } from '../domain/market/watchlist';

export type SymbolDestination =
  | 'chart'
  | 'flow'
  | 'exposure'
  | 'interest'
  | 'backtest';
export type SymbolHint = {
  replay?: boolean;
  contractId?: number;
  underlyingConId?: number;
  expiry?: string;
};

type SymbolActions = {
  href(
    destination: SymbolDestination,
    instrument: string,
    hint?: SymbolHint,
  ): string;
  addToWatchlist(instrumentIds: readonly string[]): Promise<void>;
  syncWatchlist(group: {
    id: string;
    label: string;
    instrumentIds: readonly string[];
  }): Promise<void>;
  strategyGroups: readonly StrategyWatchlist[];
  replayList(id: string): readonly string[] | undefined;
  writeReplayList(id: string, instrumentIds: readonly string[]): void;
};

async function unavailable() {
  throw new Error('当前页面无法更新自选。');
}

export const SymbolActionsContext = createContext<SymbolActions | null>(null);

export function useSymbolActions() {
  const actions = useContext(SymbolActionsContext);
  return {
    available: actions !== null,
    addToWatchlist: actions?.addToWatchlist ?? unavailable,
    syncWatchlist: actions?.syncWatchlist ?? unavailable,
    strategyGroups: actions?.strategyGroups ?? [],
    replayList: actions?.replayList,
    writeReplayList: actions?.writeReplayList,
  };
}
