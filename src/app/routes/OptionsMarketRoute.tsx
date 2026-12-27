import { lazy } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  isInstrumentId,
  isReplayInstrumentId,
  resolveCanonicalInstrument,
} from '../../domain/market/watchlist';
import { WebOptions } from '../../features/options/WebOptions';
import { AdminProductAccess } from './AdminProductAccess';

const OptionsReplay = lazy(() => import('./OptionsReplay'));

export function OptionsMarketRoute({
  replay,
  page,
}: {
  replay: boolean;
  page: 'flow' | 'exposure';
}) {
  const [search] = useSearchParams();
  const requested = (
    search.get('instrument') ??
    search.get('symbol') ??
    ''
  ).trim();
  const resolved = requested
    ? resolveCanonicalInstrument(requested, replay)
    : '';
  const instrument = (replay ? isReplayInstrumentId : isInstrumentId)(resolved)
    ? resolved
    : undefined;
  const conId = search.get('con_id') ?? '';
  const contractId =
    /^[1-9][0-9]{0,9}$/u.test(conId) && Number(conId) <= 2147483647
      ? conId
      : undefined;
  if (replay)
    return (
      <OptionsReplay key={instrument} page={page} instrument={instrument} />
    );
  return (
    <AdminProductAccess
      title={page === 'flow' ? '期权流水' : '期权敞口'}
      product="restricted_market_data"
    >
      <WebOptions
        key={`${instrument ?? ''}:${contractId ?? ''}`}
        page={page}
        instrument={instrument}
        initialContractId={contractId}
      />
    </AdminProductAccess>
  );
}
