import type {
  SymbolDestination,
  SymbolHint,
} from '../../components/symbolActions';
import { routeRegistry, terminalHref } from './registry';

export function instrumentHref(
  destination: SymbolDestination,
  instrument: string,
  search: string,
  { replay, contractId, underlyingConId, expiry }: SymbolHint = {},
) {
  const params = new URLSearchParams(
    terminalHref('', search).replace(/^\?/, ''),
  );
  if (instrument) params.set('instrument', instrument);
  if (destination === 'interest') {
    if (underlyingConId)
      params.set('underlying_con_id', String(underlyingConId));
    if (expiry) params.set('expiry', expiry);
  }
  if (replay) params.set('market', 'replay');
  const path = {
    chart: routeRegistry.dashboard.path,
    flow: routeRegistry.optionFlow.path,
    exposure: routeRegistry.optionExposure.path,
    interest: routeRegistry.optionInterest.path,
    backtest: routeRegistry.backtests.path,
  }[destination];
  if (destination === 'flow' && contractId !== undefined)
    params.set('con_id', String(contractId));
  if (destination === 'backtest' && params.get('market') === 'replay') {
    params.set('research', 'replay');
    params.set('view', 'strategy');
  }
  return `${path}?${params}${destination === 'chart' ? '#market-chart' : ''}`;
}
