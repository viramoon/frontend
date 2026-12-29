export const watchlistLimit = 64;

export function localPreferenceNotice(target: '自选' | '焦点' | '分组') {
  return `${target}已保存，采集范围未改变。请在生产机配置中管理订阅。`;
}

export function isInstrumentId(id: string) {
  return /^(?=[A-Z0-9_.-]{1,96}\.[A-Z0-9][A-Z0-9_-]{0,31}(?![\s\S]))[A-Z0-9][A-Z0-9_-]*(?:\.[A-Z0-9][A-Z0-9_-]*)+$/u.test(
    id,
  );
}

export function isReplayInstrumentId(id: string) {
  return isInstrumentId(id) || /^[A-Z0-9]{1,24}-USD(?![\s\S])/u.test(id);
}

export type StrategyWatchlist = { id: `strategy-${string}`; label: string };

export function isStrategyWatchlist(id: string): id is StrategyWatchlist['id'] {
  return /^strategy-[a-z0-9_-]{1,55}(?![\s\S])/u.test(id);
}

export function watchlistMembers(
  ids: readonly string[],
  valid = isInstrumentId,
) {
  const unique = [...new Set(ids)];
  if (unique.some((id) => !valid(id)))
    throw new Error('此操作需要有效的完整行情标的 ID。');
  if (unique.length > watchlistLimit)
    throw new Error('每组最多保存 64 个标的。未更改自选。');
  return unique;
}

const cashRootAliases: Readonly<Record<string, string>> = {
  SPXW: 'SPX',
  SPXPM: 'SPX',
  SPXQ: 'SPX',
  NDXP: 'NDX',
  VIXW: 'VIX',
  RUTW: 'RUT',
};

const knownVenueByTicker: Readonly<Record<string, string>> = {
  SPY: 'ARCA',
  IVV: 'ARCA',
  VOO: 'ARCA',
  IWM: 'ARCA',
  DIA: 'ARCA',
  GLD: 'ARCA',
  TLT: 'XNAS',
  QQQ: 'XNAS',
  AAPL: 'XNAS',
  MSFT: 'XNAS',
  NVDA: 'XNAS',
  AMZN: 'XNAS',
  GOOGL: 'XNAS',
  GOOG: 'XNAS',
  META: 'XNAS',
  TSLA: 'XNAS',
  AMD: 'XNAS',
  NFLX: 'XNAS',
  AVGO: 'XNAS',
  COST: 'XNAS',
  INTC: 'XNAS',
  SMCI: 'XNAS',
};

const knownReplayCryptoRoots = new Set(['BTC', 'ETH', 'SOL']);

export function isBareSymbol(value: string) {
  const trimmed = value.trim();
  return /^[A-Z0-9][A-Z0-9_-]{0,31}(?![\s\S])$/u.test(trimmed);
}

export function isNavigableSymbol(value: string, replay = false) {
  return (
    (replay ? isReplayInstrumentId(value) : isInstrumentId(value)) ||
    isReplayInstrumentId(value) ||
    isBareSymbol(value)
  );
}

// A class share (BRK.B) is also syntactically a valid InstrumentId.
// Only remove a venue we recognize, keeping ambiguous symbols intact.
const knownVenueSuffixes = new Set([
  ...Object.values(knownVenueByTicker),
  'XNYS',
  'NYSE',
  'NASDAQ',
  'ARCX',
  'AMEX',
  'XASE',
  'BATS',
  'INDEX',
  'CBOE',
  'CFE',
  'CME',
  'ICE',
  'CBOT',
  'NYMEX',
  'COMEX',
  'XCME',
  'XCBT',
  'XCBO',
  'SMART',
  'IBKR',
  'BINANCE',
  'HYPERLIQUID',
  'SYNTHETIC',
  'TEST',
]);

export function extractTickerRoot(instrumentOrSymbol: string) {
  const trimmed = instrumentOrSymbol.trim().toUpperCase();
  if (!trimmed) return '';
  if (/^[A-Z0-9]{1,24}-USD(?![\s\S])/u.test(trimmed)) {
    return trimmed.slice(0, -4);
  }
  const dot = trimmed.lastIndexOf('.');
  return dot > 0 && knownVenueSuffixes.has(trimmed.slice(dot + 1))
    ? trimmed.slice(0, dot)
    : trimmed;
}

export function cashUnderlyingSymbol(root: string) {
  const normalized = root.trim().toUpperCase();
  return cashRootAliases[normalized] ?? normalized;
}

export function resolveCanonicalInstrument(
  symbolOrId: string,
  replay = false,
): string {
  const trimmed = symbolOrId.trim().toUpperCase();
  if (!trimmed) return '';
  if (replay ? isReplayInstrumentId(trimmed) : isInstrumentId(trimmed)) {
    return trimmed;
  }
  if (isReplayInstrumentId(trimmed)) {
    return trimmed;
  }
  if (replay && knownReplayCryptoRoots.has(trimmed)) {
    return `${trimmed}-USD`;
  }
  const venue = knownVenueByTicker[trimmed];
  if (venue) {
    return `${trimmed}.${venue}`;
  }
  return trimmed;
}
