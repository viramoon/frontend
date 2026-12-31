import { useMemo } from 'react';
import { displayDataTime, type DisplayTimeZone } from './TerminalStates';
import type { ChartBar, ChartTimeEvent } from '../domain/market/chart';
import { chartTimeline } from '../domain/market/chartTime';

export function MarketChartEvents({
  bars,
  events,
  timeZone,
  onSelect,
}: {
  bars: readonly ChartBar[];
  events: readonly ChartTimeEvent[];
  timeZone: DisplayTimeZone;
  onSelect: (target: number) => void;
}) {
  const timeline = useMemo(() => chartTimeline(bars, events), [bars, events]);

  if (!timeline.length) return null;
  return (
    <ol className="market-chart-events" aria-label="K 线时间轴事件">
      {timeline.map(({ event, target, state }) => (
        <li key={event.id} data-time-state={state}>
          {state === 'covered' ? (
            <button type="button" onClick={() => onSelect(target)}>
              {event.label} ·{' '}
              <time dateTime={event.time}>
                {displayDataTime(event.time, timeZone)}
              </time>
              {event.pending && ' · 待核对'}
            </button>
          ) : (
            <span>
              {event.label} ·{' '}
              <time dateTime={event.time}>
                {displayDataTime(event.time, timeZone)}
              </time>{' '}
              · {state === 'gap' ? '图表时段缺口' : '图表时段之后'}
              {event.pending && ' · 待核对'}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}
