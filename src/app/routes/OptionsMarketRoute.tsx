import { lazy } from 'react';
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
  if (replay) return <OptionsReplay page={page} />;
  return (
    <AdminProductAccess
      title={page === 'flow' ? '期权流水' : '期权敞口'}
      product="restricted_market_data"
    >
      <WebOptions page={page} />
    </AdminProductAccess>
  );
}
