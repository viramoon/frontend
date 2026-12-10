import { privateOptions } from './adminWeb';
import { externalCalendar, marketCalendar } from './generated/sdk.gen';
import { readPortfolio } from './portfolioWeb';

export function eventDateQuery(now: Date, start?: string) {
  const day = 86_400_000;
  const picked = start ? Date.parse(`${start}T00:00:00Z`) : NaN;
  const custom = Number.isFinite(picked);
  const from = new Date(custom ? picked : now.valueOf() - 7 * day)
    .toISOString()
    .slice(0, 10);
  const until = new Date(custom ? picked + 14 * day : now.valueOf() + 4 * day)
    .toISOString()
    .slice(0, 10);
  return { from, until };
}

export async function readRulesCalendar(
  signal: AbortSignal,
  query: ReturnType<typeof eventDateQuery>,
) {
  const { data } = await marketCalendar({
    ...privateOptions,
    signal,
    query,
  });
  return data;
}

export async function readExternalCalendar(signal: AbortSignal) {
  const { data } = await externalCalendar({ ...privateOptions, signal });
  return data;
}

export async function portfolioSymbols(signal: AbortSignal) {
  const data = await readPortfolio(signal);
  return data.state === 'available'
    ? data.snapshot.positions.map((position) => position.instrument_id)
    : [];
}
