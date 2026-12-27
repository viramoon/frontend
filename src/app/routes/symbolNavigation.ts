import {
  buildSymbolDestinationHref,
  type SymbolDestination,
  type SymbolHint,
} from '../../domain/market/symbolNavigation';

export function instrumentHref(
  destination: SymbolDestination,
  instrument: string,
  search: string,
  hint: SymbolHint = {},
) {
  return buildSymbolDestinationHref(destination, instrument, search, hint);
}
