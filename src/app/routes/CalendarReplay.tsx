import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import {
  DecisionCalendar,
  NextUp,
  type CalendarViewData,
} from '../../features/calendar/DecisionCalendar';
import type { CalendarEvent } from '../../features/calendar/calendarEvents';
import { chartEvents } from './CalendarView';
import { routeRegistry, terminalHref } from './registry';

const replayNow = Date.parse('2026-11-18T12:15:00Z');
const replayEvent = (
  id: string,
  title: string,
  starts_at: string,
  extra: Partial<CalendarEvent> = {},
): CalendarEvent => ({
  id,
  title,
  starts_at,
  kind: 'external',
  scope: 'issuer',
  timezone: 'America/New_York',
  status: 'unverified',
  impact: 'high',
  symbols: ['BTC'],
  source: { name: '合成事件样例' },
  retrieved_at: '2026-11-18T11:00:00Z',
  ...extra,
});

const replayCalendar: CalendarViewData = {
  replay: true,
  watching: ['BTC-USD', 'SPY.ARCA'],
  events: [
    replayEvent('synthetic-past', '合成已发生事件', '2026-11-18T08:00:00Z'),
    replayEvent('synthetic-24', '合成高冲击事件', '2026-11-19T09:15:00Z'),
    replayEvent('synthetic-72', '合成稍后事件', '2026-11-20T15:00:00Z', {
      symbols: ['SPY'],
      status: 'rule_derived',
    }),
    replayEvent('synthetic-medium', '合成中冲击事件', '2026-11-19T10:00:00Z', {
      impact: 'medium',
    }),
    replayEvent(
      'synthetic-unrelated',
      '合成其它标的事件',
      '2026-11-19T11:00:00Z',
      { symbols: ['SYNTH'] },
    ),
  ],
};

const replayChartEvents = (instrument: string) =>
  chartEvents(replayCalendar.events, instrument);

export default function CalendarReplay({
  renderMarket,
}: {
  renderMarket?: (events: typeof replayChartEvents) => ReactNode;
}) {
  const { search } = useLocation();
  const calendarHref = terminalHref(routeRegistry.calendar.path, search);
  return (
    <>
      <NextUp
        data={replayCalendar}
        calendarHref={calendarHref}
        fixedNow={replayNow}
      />
      {renderMarket ? (
        renderMarket(replayChartEvents)
      ) : (
        <DecisionCalendar data={replayCalendar} fixedNow={replayNow} />
      )}
    </>
  );
}
