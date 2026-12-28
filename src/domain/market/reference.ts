import { sessionDate } from '../sessionDate';

// Match the individually dated families accepted by Finance. A root alone
// remains a symbol, never a request for the current front month.
const futures = /^(VX|VXM|ES|NQ|RTY|SOFR|6E|YM|ZN|ZB|GC|CL)-/u;

export function futureExpiry(symbol: string) {
  const family = futures.exec(symbol);
  if (!family) return;
  const date = symbol.slice(family[0].length);
  if (!/^\d{8}$/u.test(date)) return;
  const iso = date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6);
  return sessionDate(iso) ? iso : undefined;
}

export function validMarketRoot(symbol: string) {
  if (futures.test(symbol)) return futureExpiry(symbol) !== undefined;
  return /^(?!D?U\d+$)(?!.*\.\.)[A-Z][A-Z0-9.-]{0,23}$/u.test(symbol);
}

export function marketStatistic(symbol: string) {
  return /^(AD|VOL|TICK|TRIN)-(NYSE|NASD)$/u.test(symbol);
}

export function isOptionRoot(symbol: string) {
  return (
    validMarketRoot(symbol) && !futureExpiry(symbol) && !marketStatistic(symbol)
  );
}

export function gapSamples(
  values: readonly string[] | null | undefined,
  ib: boolean,
) {
  return [
    ...new Set(
      (values ?? []).filter(
        (symbol) =>
          typeof symbol === 'string' &&
          validMarketRoot(symbol) &&
          !/[.-]$/u.test(symbol) &&
          (ib || !futureExpiry(symbol)),
      ),
    ),
  ];
}
