import { useSearchParams } from 'react-router-dom';
import { DataState } from '../../components/TerminalStates';
import type { MarketDataAdapter } from '../../domain/market/marketData';
import { NextUp } from '../../features/calendar/DecisionCalendar';
import { BenchmarkStrip } from '../../features/market/BenchmarkStrip';
import { MarketTerminal } from '../../features/market/MarketTerminal';
import {
  chartEvents,
  useCalendarView,
  useCalendarWatchlist,
} from './CalendarView';
import type { MarketView } from './MarketRoutes';
import type { useAuthorizedMarket } from './MarketSession';

function DashboardCalendar({
  adapter,
  view,
  calendarHref,
}: {
  adapter: MarketDataAdapter;
  view: MarketView;
  calendarHref: string;
}) {
  const watchlist = useCalendarWatchlist(
    view.renderPanels ? undefined : adapter.web,
  );
  const data = useCalendarView(watchlist, !view.renderPanels);
  return (
    <>
      {!view.renderPanels && <NextUp data={data} calendarHref={calendarHref} />}
      <MarketTerminal
        adapter={adapter}
        {...view}
        calendarEvents={(instrument) => chartEvents(data.events, instrument)}
      />
    </>
  );
}

export default function LiveMarket({
  adapter,
  view,
  calendarHref,
}: {
  adapter: ReturnType<typeof useAuthorizedMarket>;
  view: MarketView;
  calendarHref: string;
}) {
  const [search, setSearch] = useSearchParams();
  return (
    <>
      {!view.trading && !view.renderPanels && (
        <BenchmarkStrip
          read={adapter.benchmark}
          activeInstrument={view.instrument}
          canSelectInstrument={(id) =>
            adapter.instruments.some((inst) => inst.id === id)
          }
          onSelectInstrument={(id) => {
            const next = new URLSearchParams(search);
            next.set('instrument', id);
            setSearch(next, { preventScrollReset: true });
          }}
        />
      )}
      {adapter.web?.catalog === 'loading' && !view.renderPanels ? (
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
