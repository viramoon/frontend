import { lazy, Suspense, type ComponentProps } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { coverageLink } from './coverageLinks';
import type { MarketTerminal } from '../../features/market/MarketTerminal';
import { AdminProductAccess } from './AdminProductAccess';
import { useAuthorizedMarket } from './MarketSession';
import { routeRegistry, terminalHref } from './registry';
import { RouteSkeleton } from './RouteSkeleton';

const LiveMarket = lazy(() => import('./LiveMarket'));
const MarketReplay = lazy(() => import('./MarketReplay'));
const CalendarReplay = lazy(() => import('./CalendarReplay'));

export type MarketView = Pick<
  ComponentProps<typeof MarketTerminal>,
  | 'trading'
  | 'instrument'
  | 'clearInstrument'
  | 'calendarEvents'
  | 'renderPanels'
  | 'coverage'
>;

// Subscribe as soon as access is granted, in parallel with loading the chart.
function AuthorizedMarket({
  view,
  calendarHref,
}: {
  view: MarketView;
  calendarHref: string;
}) {
  const adapter = useAuthorizedMarket();
  return (
    <Suspense fallback={<RouteSkeleton />}>
      <LiveMarket adapter={adapter} view={view} calendarHref={calendarHref} />
    </Suspense>
  );
}

export function MarketRoute({
  replay,
  trading,
  renderPanels,
}: {
  replay: boolean;
  trading?: boolean;
  renderPanels?: MarketView['renderPanels'];
}) {
  const [search, setSearch] = useSearchParams();
  const instrument = search.get('instrument') ?? undefined;
  function clearInstrument() {
    if (instrument === undefined) return;
    const next = new URLSearchParams(search);
    next.delete('instrument');
    setSearch(next, { replace: true, preventScrollReset: true });
  }
  function coverage(id: string) {
    const dot = id.lastIndexOf('.');
    const symbol = dot < 1 ? id : id.slice(0, dot);
    return (
      <Link
        className="market-minute-link"
        to={coverageLink(search.toString(), replay, symbol)}
      >
        {symbol} 分钟空洞图 ↗
      </Link>
    );
  }
  const props = {
    trading,
    instrument,
    clearInstrument,
    renderPanels,
    coverage,
  };
  if (replay)
    return (
      <Suspense fallback={<RouteSkeleton />}>
        {!trading && search.get('calendar') === 'replay' ? (
          <CalendarReplay
            renderMarket={(events) => (
              <MarketReplay {...props} calendarEvents={events} />
            )}
          />
        ) : (
          <MarketReplay {...props} />
        )}
      </Suspense>
    );
  return (
    <AdminProductAccess
      title={renderPanels ? '行情工作台权限' : '行情权限'}
      heading="h2"
      product="restricted_market_data"
    >
      <AuthorizedMarket
        view={props}
        calendarHref={terminalHref(
          routeRegistry.calendar.path,
          search.toString(),
        )}
      />
    </AdminProductAccess>
  );
}
