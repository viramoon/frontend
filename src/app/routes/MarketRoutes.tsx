import { lazy, Suspense, type ComponentProps } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { coverageLink } from './coverageLinks';
import type { MarketTerminal } from '../../features/market/MarketTerminal';
import { useAdminProduct } from '../../hooks/useAdminProduct';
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
  | 'initialBacktestJob'
  | 'initialTradingChart'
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

function QuietDashboardMarket({
  view,
  calendarHref,
  replayHref,
}: {
  view: MarketView;
  calendarHref: string;
  replayHref: string;
}) {
  const access = useAdminProduct('restricted_market_data');
  if (!access.signOut && access.isSuccess && access.data) {
    return <AuthorizedMarket view={view} calendarHref={calendarHref} />;
  }
  return (
    <section className="market-quiet-gate" aria-label="受限行情工作区状态">
      <span className="market-quiet-gate-text">
        {access.isSuccess && !access.data
          ? '解锁上方态势舱的受限行情权限后，将在此加载实时 K 线、基准条带与自选行情。'
          : '待核对受限行情会话权限…'}
      </span>
      <Link
        className="deck-inline-link"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          minHeight: 'var(--touch-target-height)',
        }}
        to={replayHref}
      >
        查看合成回放终端 ↗
      </Link>
    </section>
  );
}

export function MarketRoute({
  replay,
  trading,
  quietAccess = false,
  renderPanels,
}: {
  replay: boolean;
  trading?: boolean;
  quietAccess?: boolean;
  renderPanels?: MarketView['renderPanels'];
}) {
  const [search, setSearch] = useSearchParams();
  const instrument = search.get('instrument') ?? undefined;
  const initialBacktestJob = search.get('backtest_job')?.trim() || undefined;
  const initialTradingChart = search.get('chart') === '1';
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
  const props: MarketView = {
    trading,
    instrument,
    clearInstrument,
    renderPanels,
    coverage,
    initialBacktestJob,
    initialTradingChart,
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
  const calendarHref = terminalHref(
    routeRegistry.calendar.path,
    search.toString(),
  );
  if (quietAccess) {
    const nextReplay = new URLSearchParams(search);
    nextReplay.set('market', 'replay');
    return (
      <QuietDashboardMarket
        view={props}
        calendarHref={calendarHref}
        replayHref={`${routeRegistry.dashboard.path}?${nextReplay.toString()}`}
      />
    );
  }
  return (
    <AdminProductAccess
      title={renderPanels ? '行情工作台权限' : '行情权限'}
      heading="h2"
      product="restricted_market_data"
    >
      <AuthorizedMarket view={props} calendarHref={calendarHref} />
    </AdminProductAccess>
  );
}
