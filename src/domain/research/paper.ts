import type { Revision, Version } from './adapter';

export const paperDocumentBytes = 32 * 1024;
export type PaperDocument = { format: 'json' | 'yaml'; content: string };
export type PaperRevision = Revision & {
  title: string;
  instrument: string;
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
    method: string;
    bars: number;
    op: 'gt' | 'gte' | 'lt' | 'lte' | 'cross_up' | 'cross_down';
    threshold: string;
  }[];
};

export type PaperPreview = {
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

export interface PaperLibrary {
  list(signal: AbortSignal): Promise<PaperRevision[]>;
  // Record ordering at the document request, after any access checks.
  read(
    selection: Version,
    signal: AbortSignal,
    onReadStart?: () => void,
  ): Promise<PaperPreview>;
  validate(input: PaperDocument, signal: AbortSignal): Promise<PaperPreview>;
  // null means a write was attempted and needs a read-only confirmation.
  register(
    preview: PaperPreview,
    signal: AbortSignal,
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
    expected.asset === actual.asset &&
    expected.factors === actual.factors &&
    expected.sleeves === actual.sleeves &&
    expected.warmup === actual.warmup &&
    expected.maxShares === actual.maxShares &&
    expected.maxPositionUsd === actual.maxPositionUsd
  );
}
