import { useId, useState } from 'react';
import type { InterestWindow } from '../../../api/generated/types.gen';
import { dateProblem, type Selection } from './model';

type Props = {
  query: Selection;
  window: InterestWindow;
  select: (next: Selection) => void;
};

export function Filters({ query, window, select }: Props) {
  const id = useId();
  const [later, setLater] = useState(window.current.session_date);
  const [earlier, setEarlier] = useState(window.previous?.session_date ?? '');
  const {
    underlying_con_id: confirmed,
    underlyings,
    available_expiries: expiries,
    available_dates: days,
    expiry,
    market_date: today,
  } = window;
  const identity = confirmed
    ? { underlying_con_id: confirmed }
    : { symbol: query.symbol };
  const next = {
    ...identity,
    expiry,
    session_date: later || undefined,
    compare_date: earlier || undefined,
  };
  const problem = dateProblem(next, today);
  const auto = !query.expiry && !query.session_date && !query.compare_date;
  const known = underlyings.find((row) => row.con_id === confirmed);
  const unknown =
    query.symbol ?? (confirmed ? 'ConId ' + confirmed : '等待标的');
  const dated = expiry < today ? expiry : today;
  const available = days.slice().reverse();
  return (
    <div className="oi-filters">
      <form
        className="oi-form"
        aria-label="持仓量筛选"
        onSubmit={(e) => {
          e.preventDefault();
          if (!problem) select(next);
        }}
      >
        <label className="option-field">
          底层标的
          <select
            aria-label="底层标的"
            value={confirmed ?? ''}
            onChange={(e) => {
              select({
                underlying_con_id: Number(e.target.value),
                expiry: query.expiry,
                session_date: query.session_date,
                compare_date: query.compare_date,
              });
            }}
          >
            {!known && (
              <option disabled value={confirmed ?? ''}>
                {unknown}
              </option>
            )}
            {underlyings.map((row) => (
              <option key={row.con_id} value={row.con_id}>
                {row.symbol} · {row.con_id}
              </option>
            ))}
          </select>
        </label>
        <label className="option-field">
          到期日
          <select
            aria-label="到期日"
            value={auto ? 'today' : expiry}
            onChange={(e) => {
              const value = e.target.value;
              select(
                value === 'today' ? identity : { ...identity, expiry: value },
              );
            }}
          >
            <option value="today">0DTE · {today.slice(5)}</option>
            {[...new Set([expiry, ...expiries])].sort().map((date) => (
              <option key={date} value={date}>
                {date}
                {date < today ? ' · 已到期' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="option-field">
          观察日
          <input
            type="date"
            aria-label="观察日"
            max={dated}
            list={id}
            value={later}
            onChange={(e) => setLater(e.target.value)}
          />
        </label>
        <label className="option-field">
          对比日
          <input
            type="date"
            aria-label="对比日"
            max={later || dated}
            list={id}
            value={earlier}
            onChange={(e) => setEarlier(e.target.value)}
            aria-invalid={Boolean(problem)}
          />
        </label>
        <datalist id={id}>
          {available.map((d) => (
            <option value={d} key={d} />
          ))}
        </datalist>
        <button
          type="submit"
          className="oi-primary"
          disabled={Boolean(problem)}
        >
          对比两日
        </button>
        <button
          type="button"
          className="oi-reset"
          aria-pressed={auto}
          onClick={() => {
            setLater(today);
            setEarlier('');
            select(identity);
          }}
        >
          今日 0DTE
        </button>
      </form>
      {problem && (
        <p role="alert" className="oi-warning">
          {problem}
        </p>
      )}
      <div className="oi-day-options">
        <label className="oi-day-select">
          有读数的观察日
          <select
            aria-label="有读数的观察日"
            value={
              available.includes(window.current.session_date)
                ? window.current.session_date
                : ''
            }
            onChange={(e) =>
              select({ ...identity, expiry, session_date: e.target.value })
            }
          >
            <option value="" disabled>
              {available.length ? '选择日期' : '暂无'}
            </option>
            {available.map((day) => (
              <option key={day} value={day}>
                {day}
              </option>
            ))}
          </select>
        </label>
        <span className="oi-day-links">
          有读数的观察日
          {available.length
            ? available.map((d) => (
                <button
                  type="button"
                  key={d}
                  aria-pressed={d === window.current.session_date}
                  onClick={() =>
                    select({ ...identity, expiry, session_date: d })
                  }
                >
                  {d}
                </button>
              ))
            : '暂无'}
        </span>
        <span>对比日留空，自动选取此前最近有读数的一天。</span>
      </div>
    </div>
  );
}
