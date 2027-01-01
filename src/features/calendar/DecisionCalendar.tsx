import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  countdown,
  eventTime,
  impactLabel,
  statusLabel,
  upcoming,
  type CalendarEvent,
} from './calendarEvents';
import './decision-calendar.css';

export type CalendarViewData = {
  events: readonly CalendarEvent[];
  watching: readonly string[];
  loading?: boolean;
  rulesUnavailable?: boolean;
  external?: 'disconnected' | 'empty' | 'ready' | 'stale' | 'unavailable';
  externalBudgetExhausted?: boolean;
  fetchedAt?: string;
  replay?: boolean;
};

function useClock(fixed?: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (fixed !== undefined) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [fixed]);
  return fixed ?? now;
}

function EventRow({
  event,
  now,
  compact,
}: {
  event: CalendarEvent;
  now: number;
  compact?: boolean;
}) {
  const { starts_at: start } = event;
  const source = event.source.url?.startsWith('https://') ? (
    <a href={event.source.url} target="_blank" rel="noreferrer">
      {event.source.name}
    </a>
  ) : (
    event.source.name
  );
  return (
    <li className="calendar-event-row" data-impact={event.impact}>
      <div className="calendar-event-title">
        <strong>{event.title}</strong>
        <span className="calendar-impact" data-impact={event.impact}>
          冲击 {impactLabel[event.impact]}
        </span>
        <span>{statusLabel[event.status]}</span>
      </div>
      <div className="calendar-event-times">
        <span>
          原生 <time dateTime={start}>{eventTime(start, event.timezone)}</time>
        </span>
        <span>
          本地 <time dateTime={start}>{eventTime(start)}</time>
        </span>
        {Date.parse(start) >= now && <span>还有 {countdown(start, now)}</span>}
      </div>
      {!compact && (
        <p className="calendar-source">
          {source}
          {event.retrieved_at && (
            <>
              {' '}
              · 拉取于{' '}
              <time dateTime={event.retrieved_at}>
                {eventTime(event.retrieved_at)}
              </time>
            </>
          )}
        </p>
      )}
    </li>
  );
}

function FeedStatus({ data }: { data: CalendarViewData }) {
  const message = [
    data.replay ? '合成回放' : '',
    data.rulesUnavailable ? '规则日历暂不可用' : '',
    data.external === 'disconnected' ? '外部事件未接入' : '',
    data.external === 'unavailable' ? '外部事件暂不可用' : '',
    data.external === 'stale' ? '外部事件已过期，当前保留上一次结果' : '',
    data.externalBudgetExhausted ? '外部事件月度预算已达上限' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return message ? (
    <p className="calendar-source" role="status">
      {message}
      {data.external === 'stale' && data.fetchedAt && (
        <>
          {' '}
          · 上次拉取{' '}
          <time dateTime={data.fetchedAt}>{eventTime(data.fetchedAt)}</time>
        </>
      )}
    </p>
  ) : null;
}

export function NextUp({
  data,
  calendarHref,
  fixedNow,
}: {
  data: CalendarViewData;
  calendarHref: string;
  fixedNow?: number;
}) {
  const [window, setWindow] = useState<24 | 72>(72);
  const now = useClock(fixedNow);
  const events = upcoming(data.events, data.watching, now, window);
  return (
    <section className="decision-calendar next-up" aria-label="Next Up">
      <div className="calendar-heading">
        <h2>Next Up</h2>
        <label>
          查看范围{' '}
          <select
            value={window}
            onChange={(event) =>
              setWindow(event.currentTarget.value === '24' ? 24 : 72)
            }
          >
            <option value={24}>未来 24 小时</option>
            <option value={72}>未来 72 小时</option>
          </select>
        </label>
        <Link to={calendarHref}>事件日历</Link>
      </div>
      <FeedStatus data={data} />
      {data.loading ? (
        <p role="status">正在读取事件…</p>
      ) : events.length ? (
        <ul className="calendar-events">
          {events.map((event) => (
            <EventRow key={event.id} event={event} now={now} compact />
          ))}
        </ul>
      ) : (
        <p>
          {data.watching.length
            ? '当前范围没有与自选或持仓相关的高冲击事件。'
            : '暂无可用于匹配事件的自选或持仓。'}
        </p>
      )}
    </section>
  );
}

export function DecisionCalendar({
  data,
  fixedNow,
  dateRange,
}: {
  data: CalendarViewData;
  fixedNow?: number;
  dateRange?: ReactNode;
}) {
  const [impact, setImpact] = useState<keyof typeof impactLabel | ''>('');
  const now = useClock(fixedNow);
  const events = [...data.events].sort(
    (a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at),
  );
  const visible = impact
    ? events.filter((event) => event.impact === impact)
    : events;
  const highCount = visible.filter((event) => event.impact === 'high').length;
  return (
    <section className="decision-calendar" aria-label="事件日历">
      <div className="calendar-heading">
        <h1>事件日历</h1>
        {!data.loading && visible.length > 0 && (
          <span className="calendar-summary-pill" aria-hidden="true">
            共 {visible.length} 项 · 高冲击 {highCount}
          </span>
        )}
        {dateRange}
        <label>
          冲击等级{' '}
          <select
            value={impact}
            onChange={(event) =>
              setImpact(event.currentTarget.value as typeof impact)
            }
          >
            <option value="">全部</option>
            {Object.entries(impactLabel).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <FeedStatus data={data} />
      {data.loading ? (
        <>
          <p role="status">正在读取事件…</p>
          <div className="calendar-skeleton" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        </>
      ) : visible.length ? (
        <ol className="calendar-events">
          {visible.map((event, index) => {
            const utcDay = event.starts_at.slice(0, 10);
            const prevDay =
              index > 0 ? visible[index - 1]?.starts_at.slice(0, 10) : '';
            const showDateHeader =
              /^\d{4}-\d{2}-\d{2}$/.test(utcDay) && utcDay !== prevDay;
            return (
              <Fragment key={event.id}>
                {showDateHeader && (
                  <li
                    className="calendar-date-divider"
                    role="presentation"
                    aria-hidden="true"
                  >
                    <span>{utcDay} UTC</span>
                  </li>
                )}
                <EventRow event={event} now={now} />
              </Fragment>
            );
          })}
        </ol>
      ) : (
        <p>当前没有相符的事件。</p>
      )}
    </section>
  );
}
