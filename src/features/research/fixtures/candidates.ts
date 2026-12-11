import type {
  StrategyCandidateReading,
  Version,
} from '../../../domain/research/adapter';
import { legacyStrategies } from '../legacyStrategyLinks';

// These are fixed replay scenarios using existing synthetic market instruments.
export function replayCandidates({
  id,
  version,
}: Version): StrategyCandidateReading {
  const { topFive, momentum } = legacyStrategies;
  if (id === topFive.id && version === topFive.version) {
    return {
      state: 'published',
      asOf: '2026-11-18T12:00:00Z',
      freshness: 'current',
      candidates: [
        {
          instrument: 'AAPL.XNAS',
          signal: 'entry',
          score: '0.123456789012345678',
          targetWeight: '0.200000000000000000',
        },
        {
          instrument: 'MSFT.XNAS',
          signal: 'hold',
          score: '0.098000000000000000',
          targetWeight: '0.200000000000000000',
        },
        {
          instrument: 'GOOGL.XNAS',
          signal: 'entry',
          score: '0.076000000000000000',
          targetWeight: '0.200000000000000000',
        },
      ],
    };
  }
  if (id === momentum.id && version === momentum.version) {
    return {
      state: 'published',
      asOf: '2026-11-17T12:00:00Z',
      freshness: 'stale',
      candidates: [
        {
          instrument: 'AAPL.XNAS',
          signal: 'hold',
          score: null,
          targetWeight: null,
        },
      ],
    };
  }
  return { state: 'unpublished' };
}
