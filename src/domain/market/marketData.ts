import type { ChartBar, ChartIndicator } from './chart';
import type { ChartStudyRequest, StudyDefinition } from './chartStudies';
import type { DetailDateRange } from './detailRange';
import type { BookEvent, BookState, Level } from './orderBook';
import type { StrategyWatchlist } from './watchlist';
import type { WatchlistRadarSeries } from './watchlistRadar';
export type { Level } from './orderBook';

export const periods = [
  { id: '1m', label: '1 分钟', short: '1m' },
  { id: '5m', label: '5 分钟', short: '5m' },
  { id: '15m', label: '15 分钟', short: '15m' },
  { id: '1h', label: '1 小时', short: '1h' },
  { id: '4h', label: '4 小时', short: '4h' },
  { id: '1d', label: '日线', short: '1D' },
  { id: '1w', label: '周线', short: '1W' },
] as const;

export type MarketPeriod = (typeof periods)[number]['id'];

// Finance v1 publishes intraday and single-session daily bars only.
export function supportsChartProjection(period: MarketPeriod) {
  return period !== '1w';
}
export const projectedPeriods = periods.filter(({ id }) =>
  supportsChartProjection(id),
);

export const cryptoMarkets = [
  { id: 'hyperliquid-perp', venue: 'Hyperliquid', product: '永续' },
  { id: 'binance-spot', venue: 'Binance', product: '现货' },
  { id: 'binance-perp', venue: 'Binance', product: '永续' },
] as const;

export type CryptoMarket = (typeof cryptoMarkets)[number]['id'];

export type MarketInstrument = {
  id: string;
  name: string;
  product: string;
  kind: 'crypto' | 'nasdaq' | 'l1-only' | 'diagnostic';
  currency: string;
  quantityUnit: string;
  timeZone: 'America/New_York' | 'UTC';
};

export type MarketQuote = {
  price: string;
  change: string;
  direction: '上涨' | '下跌' | '持平';
  bid: Level;
  ask: Level;
};

type DisplayQuote = Partial<MarketQuote>;

export type MarketDataType = 1 | 2 | 3 | 4;

export const marketDataTypes: Record<MarketDataType, string> = {
  1: '实时',
  2: '冻结',
  3: '延迟',
  4: '延迟冻结',
};

export type Trade = Level & { id: string; time: string };

export type BookSource = {
  instrument: string;
  venue: string;
  timeliness: '实时' | '延迟' | '回放' | '已采集';
  availableFrom?: string;
  coverage?: string;
  // Live sources deliver an already validated state. Replays feed raw events.
  subscribe(receive: (event: BookEvent | BookState) => void): () => void;
  replay?: readonly BookEvent[];
};

export type MarketReading =
  | {
      availability: 'ready' | 'stale';
      instrument: string;
      currency: string;
      venue: string;
      product: string;
      source: string;
      asOf: string;
      freshnessUnknown?: boolean;
      streaming?: boolean;
      fixture?: boolean;
      replay?: boolean;
      delay?: string;
      marketDataType?: MarketDataType;
      quote?: DisplayQuote;
      book?: BookSource;
      trades?: readonly Trade[];
      tradesAvailableFrom?: string;
      tradesCoverage?: string;
      tradesUnavailable?: boolean;
      derivatives?: { mark: string; fundingRate: string; openInterest: string };
    }
  | {
      availability:
        | 'denied'
        | 'empty'
        | 'loading'
        | 'unavailable'
        | 'disabled_by_profile'
        | 'region_restricted';
    };

export function hasReading(
  reading: MarketReading,
): reading is Extract<MarketReading, { availability: 'ready' | 'stale' }> {
  return reading.availability === 'ready' || reading.availability === 'stale';
}

export type MarketChartCoverageDetail = {
  closedBars: number;
  returnedClosedBars: number;
  historyComplete: boolean;
  firstClosedOpenTs: string | null;
  lastClosedEndTs: string | null;
  returnedProvisional: boolean;
};

export type MarketHistory = {
  bars: readonly ChartBar[];
  indicators: readonly ChartIndicator[];
  source: string;
  adjustment: string;
  coverage: string;
  aggregation?: MarketPeriod;
  projected?: boolean;
  /** Series, venue and display-policy identity of a published page. */
  projectionKey?: string;
  nextStart?: string | null;
  delayTier?: 'realtime' | 'delayed' | 'replay';
  chartCoverage?: MarketChartCoverageDetail;
};

export type MarketRequest = { id: string; cryptoMarket: CryptoMarket };

export const watchlistGroups = [
  { id: 'default', label: '默认自选' },
  { id: 'us-stocks', label: '美股观察' },
  { id: 'crypto-perps', label: '加密永续' },
  { id: 'option-anomalies', label: '期权异动' },
] as const;

export type WatchlistGroup =
  | (typeof watchlistGroups)[number]['id']
  | StrategyWatchlist['id'];
export type NamedWatchlistGroup = Exclude<WatchlistGroup, 'default'>;
export type WatchlistGroupRead =
  | { state: 'loading' | 'denied' | 'unavailable' }
  | { state: 'ready'; instruments: readonly string[] };

export type BrokerLineBudget = {
  stocks: number;
  hotOptions: number;
  rotating: number;
  reserve: number;
  total: number;
  phase?: 'starting' | 'online' | 'reconnecting' | 'stopped';
  discoveryComplete?: boolean;
  confirmedOptions?: number;
  observedOptions?: number;
  asOf?: string;
};

export type ReplaySubscriptionBudget = BrokerLineBudget & {
  pinnedDepth: number;
  followingDepth: number;
};

export type SubscriptionCoverageProbeView = {
  conId: number;
  license: string;
  lastObservedAt: string | null;
  covered: readonly { start: string; end: string }[];
  uncovered: readonly { start: string; end: string }[];
  unknown: readonly { start: string; end: string }[];
};

export type ProjectedEventProbeView = {
  asOf: string;
  projectedThrough: string;
  license: string;
  epoch: string;
  seq: string;
  eventKind: string;
  instrumentId: string;
  channel: string;
};

export type WebMarketControls = {
  catalog: 'loading' | 'ready' | 'denied' | 'unavailable';
  saved?: readonly string[];
  focus?: string | null;
  quota?: { active: number; available: number; limit: number };
  brokerBudget?: BrokerLineBudget | 'unavailable';
  baseIndicators?: readonly { id: string; sourceKind: string }[];
  busy: boolean;
  message?: string;
  group?(id: NamedWatchlistGroup): WatchlistGroupRead;
  readGroup?(id: NamedWatchlistGroup): Promise<void>;
  groupMessage?(id: NamedWatchlistGroup): string | undefined;
  readSubscriptionCoverage?(
    query: { conId: number; start: string; end: string },
    signal?: AbortSignal,
  ): Promise<SubscriptionCoverageProbeView>;
  readLatestProjectedEvent?(
    query: {
      source: string;
      product: string;
      channel: string;
      instrumentId: string;
      epoch: string;
      seq: string;
    },
    signal?: AbortSignal,
  ): Promise<ProjectedEventProbeView>;
  save(instrumentIds: readonly string[], group?: WatchlistGroup): Promise<void>;
  setFocus(instrumentId: string | null): Promise<void>;
  refresh(): void;
};

// In-memory view of one adapter. An HTTP/stream implementation can populate
// this view asynchronously and notify React through subscribe.
export interface MarketDataAdapter {
  instruments: readonly MarketInstrument[];
  searchInstruments?: readonly MarketInstrument[];
  fixture?: { seed: string; replayTime: string };
  web?: WebMarketControls;
  replayBudget?: ReplaySubscriptionBudget;
  subscribe(listener: () => void): () => void;
  revision(): number;
  watchlistRadar?(request: MarketRequest): WatchlistRadarSeries | undefined;
  watch?(
    request: MarketRequest,
    options: {
      period: MarketPeriod | null;
      pinned: readonly string[];
      follow: string | null;
      detailRange?: DetailDateRange;
    },
  ): () => void;
  read(request: MarketRequest): MarketReading;
  history(
    request: MarketRequest,
    period: MarketPeriod,
  ): MarketHistory | undefined;
  readIndicatorCatalog?(
    signal: AbortSignal,
  ): Promise<readonly StudyDefinition[]>;
  publishedHistory?(
    request: MarketRequest,
    period: MarketPeriod,
    options: {
      indicators: ChartStudyRequest;
      signal: AbortSignal;
      adjustment?: string;
      nextStart?: string;
      beforeTime?: string;
    },
  ): Promise<MarketHistory | undefined>;
}
