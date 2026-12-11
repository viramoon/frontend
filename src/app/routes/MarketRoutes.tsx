import { lazy, Suspense, type ComponentProps } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DataState } from '../../components/TerminalStates';
import type { MarketDataAdapter } from '../../domain/market/marketData';
import { NextUp } from '../../features/calendar/DecisionCalendar';
import { BenchmarkStrip } from '../../features/market/BenchmarkStrip';
import { MarketTerminal } from '../../features/market/MarketTerminal';
import { AdminProductAccess } from './AdminProductAccess';
import {
  chartEvents,
  useCalendarView,
  useCalendarWatchlist,
} from './CalendarView';
import { useAuthorizedMarket } from './MarketSession';
import { routeRegistry, terminalHref } from './registry';
import { RouteSkeleton } from './RouteSkeleton';

const MarketReplay = lazy(() => import('./MarketReplay'));
const CalendarReplay = lazy(() => import('./CalendarReplay'));

export type MarketView = Pick<
  ComponentProps<typeof MarketTerminal>,
  'trading' | 'instrument' | 'clearInstrument' | 'calendarEvents'
>;

function DashboardCalendar({
  adapter,
  view,
  calendarHref,
}: {
  adapter: MarketDataAdapter;
  view: MarketView;
  calendarHref: string;
}) {
  const watchlist = useCalendarWatchlist(adapter.web);
  const data = useCalendarView(watchlist);
  return (
    <>
      <NextUp data={data} calendarHref={calendarHref} />
      <MarketTerminal
        adapter={adapter}
        {...view}
        calendarEvents={(instrument) => chartEvents(data.events, instrument)}
      />
    </>
  );
}

function LiveMarket({
  view,
  calendarHref,
}: {
  view: MarketView;
  calendarHref: string;
}) {
  const adapter = useAuthorizedMarket();
  return (
    <>
      {!view.trading && <BenchmarkStrip read={adapter.benchmark} />}
      {adapter.web?.catalog === 'loading' ? (
        <DataState kind="loading" title="正在读取 web 行情目录" />
      ) : view.trading || adapter.web?.catalog === 'denied' ? (
        <MarketTerminal adapter={adapter} {...view} />
      ) : (
        <DashboardCalendar
          adapter={adapter}
          view={view}
          calendarHref={calendarHref}
        />
      )}
    </>
  );
}

export function MarketRoute({
  replay,
  trading,
}: {
  replay: boolean;
  trading?: boolean;
}) {
  const [search, setSearch] = useSearchParams();
  const instrument = search.get('instrument') ?? undefined;
  function clearInstrument() {
    if (instrument === undefined) return;
    const next = new URLSearchParams(search);
    next.delete('instrument');
    setSearch(next, { replace: true, preventScrollReset: true });
  }
  const props = { trading, instrument, clearInstrument };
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
      title="行情权限"
      heading="h2"
      product="restricted_market_data"
    >
      <LiveMarket
        view={props}
        calendarHref={terminalHref(
          routeRegistry.calendar.path,
          search.toString(),
        )}
      />
    </AdminProductAccess>
  );
}
