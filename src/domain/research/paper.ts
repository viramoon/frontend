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
  read(selection: Version, signal: AbortSignal): Promise<PaperPreview>;
  validate(input: PaperDocument, signal: AbortSignal): Promise<PaperPreview>;
  register(preview: PaperPreview, signal: AbortSignal): Promise<PaperRevision>;
}

export function matchesRevision(expected: Revision, actual: Revision) {
  return (
    expected.id === actual.id &&
    expected.version === actual.version &&
    expected.contentSha256 === actual.contentSha256
  );
}
