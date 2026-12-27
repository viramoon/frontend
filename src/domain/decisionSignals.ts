export type DecisionAccessView = {
  license: string;
  recordLocal: boolean;
  deriveNonDisplay: boolean;
  redistribute: boolean;
};

export type SmaDecisionSignalView = {
  kind: 'sma_crossover';
  instrumentId: string;
  targetShares: string;
  decisionTs: string;
  exchangeTs: string;
  firstAvailableTs: string;
  replayOffset: string;
  epoch: string;
  seq: string;
  source: string;
  product: string;
  channel: string;
  license: string;
  cursor: string;
};

export type BundleDecisionSignalView = {
  kind: 'strategy_bundle';
  instrumentId: string;
  targetShares: string;
  signalTs: string;
  replayOffset: string;
  session: string;
  recipe: string;
  reason: string | null;
};

export type DecisionSignalEntryView =
  | SmaDecisionSignalView
  | BundleDecisionSignalView;

export type DecisionSignalsPageView = {
  planSha256: string;
  schemaVersion: number;
  access: DecisionAccessView;
  items: readonly DecisionSignalEntryView[];
  nextCursor: string | null;
};

export type DecisionSignalsReading =
  | { state: 'unpublished' }
  | { state: 'cursor_expired'; message: string }
  | { state: 'published'; page: DecisionSignalsPageView };
