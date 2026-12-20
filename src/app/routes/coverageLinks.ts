import { routeRegistry, terminalHref } from './registry';

export function cashSymbol(root: string) {
  const aliases: Record<string, string> = {
    SPXW: 'SPX',
    SPXPM: 'SPX',
    SPXQ: 'SPX',
    NDXP: 'NDX',
    VIXW: 'VIX',
    RUTW: 'RUT',
  };
  return aliases[root] ?? root;
}
export function coverageLink(
  search: string,
  replay: boolean,
  symbol?: string,
  day?: string,
  contract?: { expiry: string; strike: string; right: string },
) {
  const dest = new URLSearchParams(terminalHref('', search));
  if (replay) dest.set('market', 'replay');
  if (symbol) dest.set('symbol', contract ? symbol : cashSymbol(symbol));
  if (day) {
    dest.set('end', day);
    dest.set('detail', day);
  }
  if (contract)
    for (const [key, value] of Object.entries(contract)) dest.set(key, value);
  return routeRegistry.coverage.path + (dest.size ? '?' + dest : '');
}
