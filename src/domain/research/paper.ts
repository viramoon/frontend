import type { Revision, Version } from './adapter';

export const paperDocumentBytes = 32 * 1024;
export type PaperDocument = { format: 'json' | 'yaml'; content: string };
export type PaperRevision = Revision & {
  title: string;
  instrument: string | null;
  template?: {
    specSha256: string;
    referenceCount: number;
    backtestCount: number;
  };
  asset: 'stock' | 'etf';
  factors: number;
  sleeves: number;
  warmup: number;
  maxShares: number;
  maxPositionUsd: string;
  verifiedAt: number | null;
};

export type PaperVote = {
  atLeast: number;
  rules: {
    factor: string;
    input?: string;
    method: string;
    bars: number;
    op: 'gt' | 'gte' | 'lt' | 'lte' | 'cross_up' | 'cross_down';
    threshold: string;
  }[];
};

export type PaperAsset = 'stock' | 'etf' | 'index';
export type PaperInputs = Record<string, PaperAsset>;
export type PaperAssignment = Record<string, string>;

export type PaperBacktest = {
  id: string;
  kind: 'synthetic' | 'historical';
  partition: 'train' | 'validation' | 'out_of_sample' | 'stress';
  start: string;
  end: string;
  instruments: PaperAssignment;
  dataSha256: string;
  metrics: {
    bars: number;
    fills: number;
    initialCashUsd: string;
    turnoverUsd: string;
    feesUsd: string;
    netReturnBps: string;
    maxDrawdownBps: string;
    sharpe?: string;
    slippageBps?: string;
  };
};

export type PaperResearch = {
  indexRoots?: readonly string[];
  inputs: PaperInputs;
  development: string[];
  backtests: PaperBacktest[];
};

export type PaperPreview = {
  research?: PaperResearch;
  revision: PaperRevision;
  canonical: string;
  sessionEntries: number;
  flattenMinutes: number;
  drawdownBps: number;
  openDelay: number;
  minVolume: string;
  rangeBps: number;
  gapBps: number;
  legs: {
    id: string;
    shares: number;
    entry: PaperVote;
    exit: PaperVote;
    stopBps: number;
    trailBps: number;
    takeBps: number;
    hold: number;
    cooldown: number;
  }[];
};

export type PaperRequest = {
  signal: AbortSignal;
  onDenied: () => void;
};

export interface PaperLibrary {
  list(request: PaperRequest): Promise<PaperRevision[]>;
  // Record ordering at the document request, after any access checks.
  read(
    selection: Version,
    request: PaperRequest,
    onReadStart?: () => void,
  ): Promise<PaperPreview>;
  validate(input: PaperDocument, request: PaperRequest): Promise<PaperPreview>;
  // null means a write was attempted and needs a read-only confirmation.
  register(
    preview: PaperPreview,
    request: PaperRequest,
  ): Promise<PaperRevision | null>;
}

// The cloud receipt can change independently of the immutable document.
export function matchesRevision(
  expected: PaperRevision,
  actual: PaperRevision,
) {
  return (
    expected.id === actual.id &&
    expected.version === actual.version &&
    expected.contentSha256 === actual.contentSha256 &&
    expected.title === actual.title &&
    expected.instrument === actual.instrument &&
    expected.template?.specSha256 === actual.template?.specSha256 &&
    expected.template?.referenceCount === actual.template?.referenceCount &&
    expected.template?.backtestCount === actual.template?.backtestCount &&
    expected.asset === actual.asset &&
    expected.factors === actual.factors &&
    expected.sleeves === actual.sleeves &&
    expected.warmup === actual.warmup &&
    expected.maxShares === actual.maxShares &&
    expected.maxPositionUsd === actual.maxPositionUsd
  );
}
