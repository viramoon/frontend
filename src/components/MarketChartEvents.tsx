import { displayDataTime, type DisplayTimeZone } from './TerminalStates';
import type { ChartBar, ChartTimeEvent } from '../domain/market/chart';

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
  if (!bars.length || !events.length) return null;

  const first = Date.parse(bars[0].time);
  const last = Date.parse(bars[bars.length - 1].time);
  const timeline = events
    .flatMap((event) => {
      const at = Date.parse(event.time);
      if (!Number.isFinite(at) || at < first) return [];
      let target = at <= last ? bars.length - 1 : -1;
      while (target >= 0 && Date.parse(bars[target].time) > at) target -= 1;
      return [{ event, target, at }];
    })
    .sort((left, right) => left.at - right.at);

  if (!timeline.length) return null;
  return (
    <ol className="market-chart-events" aria-label="K 线时间轴事件">
      {timeline.map(({ event, target }) => (
        <li
          key={event.id}
          data-time-state={target >= 0 ? 'covered' : 'outside'}
        >
          {target >= 0 ? (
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
              · 图表时段之后{event.pending && ' · 待核对'}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}
