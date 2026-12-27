// Pure symbol & instrument cross-module URL builder supporting both full InstrumentId and bare ticker/option roots.
import {
  cashUnderlyingSymbol,
  extractTickerRoot,
  isInstrumentId,
  isReplayInstrumentId,
  resolveCanonicalInstrument,
} from './watchlist';

export type SymbolDestination =
  | 'chart'
  | 'trading'
  | 'radar'
  | 'coverage'
  | 'flow'
  | 'exposure'
  | 'heatmap'
  | 'interest'
  | 'backtest'
  | 'review';

export type SymbolHint = {
  replay?: boolean;
  contractId?: number;
  underlyingConId?: number;
  expiry?: string;
  backtestJobId?: string;
};

const replayParameterKeys = [
  'market',
  'research',
  'calendar',
  'portfolio',
] as const;

const destinationPaths: Record<SymbolDestination, string> = {
  chart: '/dashboard',
  trading: '/trading',
  radar: '/market/radar',
  coverage: '/market/coverage',
  flow: '/options/flow',
  exposure: '/options/exposure',
  heatmap: '/options/heatmap',
  interest: '/options/interest',
  backtest: '/backtests',
  review: '/review-journal',
};

export function extractReplayParams(search: string) {
  const current = new URLSearchParams(search);
  const replay = new URLSearchParams();
  for (const key of replayParameterKeys) {
    if (current.get(key) === 'replay') replay.set(key, 'replay');
  }
  return replay;
}

export function buildSymbolDestinationHref(
  destination: SymbolDestination,
  instrument: string,
  search: string,
  {
    replay,
    contractId,
    underlyingConId,
    expiry,
    backtestJobId,
  }: SymbolHint = {},
): string {
  const params = extractReplayParams(search);
  const isMarketReplay = Boolean(replay || params.get('market') === 'replay');
  const canonical = instrument
    ? resolveCanonicalInstrument(instrument, isMarketReplay)
    : '';
  const root = extractTickerRoot(instrument);
  const cashRoot = cashUnderlyingSymbol(root);

  if (destination === 'radar' || destination === 'coverage') {
    if (cashRoot) params.set('symbol', cashRoot);
  } else if (destination === 'heatmap') {
    if (root) params.set('root', root);
  } else if (destination === 'interest') {
    if (underlyingConId) {
      params.set('underlying_con_id', String(underlyingConId));
    } else if (
      canonical &&
      (isInstrumentId(canonical) || isReplayInstrumentId(canonical))
    ) {
      params.set('instrument', canonical);
    } else if (cashRoot) {
      params.set('symbol', cashRoot);
    }
    if (expiry) params.set('expiry', expiry);
  } else if (destination === 'review') {
    if (instrument) {
      params.set('kind', 'market');
      params.set('reference', canonical || instrument.trim());
    }
  } else if (canonical) {
    params.set('instrument', canonical);
  }

  if (replay) params.set('market', 'replay');

  if (destination === 'flow' && contractId !== undefined) {
    params.set('con_id', String(contractId));
  }
  if (
    (destination === 'chart' || destination === 'trading') &&
    backtestJobId?.trim()
  ) {
    params.set('backtest_job', backtestJobId.trim());
    if (destination === 'trading') params.set('chart', '1');
  }
  if (destination === 'backtest') {
    if (params.get('market') === 'replay') {
      params.set('research', 'replay');
    }
    params.set('view', 'strategy');
  }

  const path = destinationPaths[destination];
  const query = params.toString();
  const suffix = query ? `?${query}` : '';
  return `${path}${suffix}${destination === 'chart' ? '#market-chart' : ''}`;
}
