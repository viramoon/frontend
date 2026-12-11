import { lazy, Suspense, useState } from 'react';
import { DecisionCalendar } from '../../features/calendar/DecisionCalendar';
import { AdminProductAccess } from './AdminProductAccess';
import { useCalendarView } from './CalendarView';
import { RouteSkeleton } from './RouteSkeleton';

const CalendarReplay = lazy(() => import('./CalendarReplay'));

function LiveCalendarPage() {
  const [from, setFrom] = useState('');
  const data = useCalendarView(undefined, false, from);
  return (
    <DecisionCalendar
      data={data}
      dateRange={
        <label>
          两周起始日（UTC）{' '}
          <input
            type="date"
            value={from}
            onChange={(event) => setFrom(event.currentTarget.value)}
          />
        </label>
      }
    />
  );
}

export function CalendarRoute({ replay }: { replay: boolean }) {
  return replay ? (
    <Suspense fallback={<RouteSkeleton />}>
      <CalendarReplay />
    </Suspense>
  ) : (
    <AdminProductAccess title="事件日历" product="restricted_market_data">
      <LiveCalendarPage />
    </AdminProductAccess>
  );
}
