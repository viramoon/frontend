import { sessionDate } from '../sessionDate';
import names from './market-names.json';

const aliases: Readonly<Record<string, string>> = names.series;

export function listingUnderlying(root: string) {
  return Object.hasOwn(aliases, root) ? aliases[root] : root;
}

export function morningSeries(root: string) {
  return names.morning.includes(root);
}

export function historicalIndex(symbol: string) {
  return (
    names.indices.includes(symbol) || names.legacy_indices.includes(symbol)
  );
}

// The requested class only routes a read. The licensed point-in-time
// definition must confirm a stock or ETF. Digits are never stripped.
export function seriesIdentity(root: string) {
  if (!isOptionRoot(root)) return;
  const id = listingUnderlying(root);
  const asset = names.indices.includes(id)
    ? 'index'
    : /[0-9]/u.test(root)
      ? 'unknown'
      : 'equity';
  return { listing_root: root, underlying_id: id, asset_class: asset } as const;
}

// Match the individually dated families accepted by Finance. A root alone
// remains a symbol, never a request for the current front month.
function datedRoot(symbol: string) {
  const i = symbol.indexOf('-');
  return i > 0 && names.dated.includes(symbol.slice(0, i));
}

export function futureExpiry(symbol: string) {
  if (!datedRoot(symbol)) return;
  const date = symbol.slice(symbol.indexOf('-') + 1);
  if (!/^\d{8}$/u.test(date)) return;
  const iso = date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6);
  return sessionDate(iso) ? iso : undefined;
}

export function validMarketRoot(symbol: string) {
  if (datedRoot(symbol) || /-\d{6,8}$/u.test(symbol))
    return futureExpiry(symbol) !== undefined;
  return /^(?!D?U\d+$)(?!.*\.\.)[A-Z][A-Z0-9.-]{0,23}$/u.test(symbol);
}

export function marketStatistic(symbol: string) {
  return names.legacy_indices.includes(symbol) && symbol.includes('-');
}

export function isOptionRoot(symbol: string) {
  return (
    validMarketRoot(symbol) &&
    !futureExpiry(symbol) &&
    !marketStatistic(symbol) &&
    !/[.-]$/u.test(symbol)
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
