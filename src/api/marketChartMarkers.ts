import { isJobId, readBacktestJob } from './backtestsWeb';
import { decimal, wireTime } from './marketWebModel';

export type MarketChartMarker = {
  id: string;
  kind: 'backtest';
  time: string;
  side: 'buy' | 'sell';
  price: string;
  quantity: string;
};

export function normalizeMarkerTime(value: string) {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z$/.exec(
    value,
  );
  if (!match) return;
  const [, seconds, fraction = ''] = match;
  const timestamp = Date.parse(seconds + 'Z');
  if (
    Number.isNaN(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 19) !== seconds
  )
    return;
  if (fraction.length === 9) return value;
  return `${seconds}.${fraction.padEnd(9, '0')}Z`;
}

function fillTime(value: unknown) {
  if (typeof value !== 'string') return;
  try {
    return wireTime(value);
  } catch {
    return;
  }
}

function fillMarker(
  id: string,
  time: string | undefined,
  side: unknown,
  price: unknown,
  quantity: unknown,
): MarketChartMarker[] {
  if (!time || (side !== 'buy' && side !== 'sell')) return [];
  try {
    return [
      {
        id,
        kind: 'backtest',
        time,
        side,
        price: decimal(price),
        quantity: decimal(quantity),
      },
    ];
  } catch {
    return [];
  }
}

export async function readBacktestChartMarkers({
  jobId,
  instrument,
  currency,
  from,
  until,
  signal,
}: {
  jobId: string;
  instrument: string;
  currency: string;
  from: string;
  until: string;
  signal?: AbortSignal;
}): Promise<MarketChartMarker[]> {
  const start = normalizeMarkerTime(from);
  const end = normalizeMarkerTime(until);
  if (!isJobId(jobId) || !instrument || !start || !end || start >= end)
    return [];

  const job = await readBacktestJob(jobId, signal, true);
  if (
    job.id !== jobId ||
    job.status !== 'succeeded' ||
    job.summary?.currency !== currency
  )
    return [];

  const { summary } = job;
  const fills = summary.strategy_report?.fills;
  const markers = Array.isArray(fills)
    ? fills.flatMap((item: unknown, index) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
        const fill = item as Record<string, unknown>;
        if (fill.instrument_id !== instrument) return [];
        return fillMarker(
          `${jobId}/${index}`,
          fillTime(fill.fill_ts),
          fill.side,
          fill.price,
          fill.quantity,
        );
      })
    : summary.instrument === instrument
      ? (summary.research?.audit.recent_fills ?? []).flatMap((fill, index) =>
          fillMarker(
            `${jobId}/${index}`,
            normalizeMarkerTime(fill.executed_at),
            fill.side,
            fill.price,
            Number.isSafeInteger(fill.shares) ? String(fill.shares) : undefined,
          ),
        )
      : [];
  return markers
    .filter(({ time }) => start <= time && time < end)
    .sort((left, right) => left.time.localeCompare(right.time));
}
