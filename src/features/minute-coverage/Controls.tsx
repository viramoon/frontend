import { useState, type FormEvent } from 'react';
import {
  type Change,
  lastSession,
  type DateLimits,
  type Query,
  first,
  period,
  range,
  selectedDay,
  shift,
  validate,
} from './model';

export function Controls({
  query: q,
  change,
  limits,
}: {
  query: Query;
  change: Change;
  limits: DateLimits;
}) {
  const [option, setOption] = useState(!!q.expiry);
  const [symbol, setSymbol] = useState(q.symbol);
  const until = lastSession(limits, q.symbol);
  const maxDate = option
    ? limits.regular
    : lastSession(limits, symbol.trim().toUpperCase());
  const [issue, setIssue] = useState('');
  const previous = period(q, -1, until);
  const next = period(q, 1, until);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (k: string) => String(data.get(k) ?? '').trim();
    const start = value('start'),
      end = value('end');
    const candidate: Query = {
      symbol: value('symbol').toUpperCase(),
      start,
      end,
      detail: q.detail >= start && q.detail <= end ? q.detail : end,
      ...(option
        ? {
            expiry: value('expiry'),
            strike: value('strike'),
            right: value('right'),
          }
        : value('product') === 'mini'
          ? { product: 'mini' }
          : {}),
    };
    const message = validate(candidate, lastSession(limits, candidate.symbol));
    setIssue(message);
    if (!message) {
      if (start !== q.start || end !== q.end)
        candidate.detail = selectedDay(start, end);
      change(candidate);
    }
  }
  return (
    <div className="mc-controls">
      <form onSubmit={submit} noValidate>
        <div className="mc-switch" role="group" aria-label="行情类型">
          <button
            type="button"
            aria-pressed={!option}
            onClick={() => {
              setOption(false);
              setIssue('');
            }}
          >
            底层
          </button>
          <button
            type="button"
            aria-pressed={option}
            onClick={() => {
              setOption(true);
              setIssue('');
            }}
          >
            期权
          </button>
        </div>
        {!option && (
          <label>
            底层来源
            <select name="product" defaultValue={q.product ?? 'ib'}>
              <option value="ib">IBKR</option>
              <option value="mini">EQUS.MINI</option>
            </select>
          </label>
        )}
        <label>
          {option ? '期权根' : '标的代码'}
          <input
            name="symbol"
            autoComplete="off"
            spellCheck={false}
            value={symbol}
            onChange={(e) => setSymbol(e.target.value)}
            maxLength={24}
          />
        </label>
        {option && (
          <>
            <label>
              到期日
              <input
                name="expiry"
                type="date"
                min={first}
                defaultValue={q.expiry ?? q.end}
              />
            </label>
            <label>
              行权价
              <input
                name="strike"
                inputMode="decimal"
                placeholder="0.001"
                autoComplete="off"
                defaultValue={q.strike}
                maxLength={29}
              />
            </label>
            <label>
              方向
              <select name="right" defaultValue={q.right ?? 'C'}>
                <option value="C">Call</option>
                <option value="P">Put</option>
              </select>
            </label>
          </>
        )}
        <label>
          开始日期
          <input
            name="start"
            type="date"
            min={first}
            max={maxDate}
            defaultValue={q.start}
          />
        </label>
        <label>
          结束日期
          <input
            name="end"
            type="date"
            min={first}
            max={maxDate}
            defaultValue={q.end}
          />
        </label>
        <button className="mc-primary" type="submit">
          查询覆盖
        </button>
      </form>
      {issue && <p role="alert">{issue}</p>}
      <div className="mc-period">
        <div>
          <button
            type="button"
            disabled={!previous}
            onClick={() => previous && change(previous)}
          >
            ← 前一区间
          </button>
          <button
            type="button"
            disabled={!next}
            onClick={() => next && change(next)}
          >
            后一区间 →
          </button>
        </div>
        <div>
          {[14, 31, 90].map((n) => {
            const from = shift(until, 1 - n);
            return (
              <button
                type="button"
                key={n}
                aria-pressed={q.end === until && q.start === from}
                onClick={() => change(range(q, from, until))}
              >
                近 {n} 天
              </button>
            );
          })}
        </div>
        <span className="mc-period-meta">
          <em
            className="mc-ledger-chip"
            data-ledger={
              q.expiry ? 'options' : q.product === 'mini' ? 'mini' : 'ib'
            }
            aria-hidden="true"
          >
            {q.expiry
              ? 'ThetaData 期权账本'
              : q.product === 'mini'
                ? 'Databento EQUS.MINI 独立账本'
                : 'IBKR 常驻账本'}
          </em>{' '}
          最多 93 天 · 纽约时间 ET
        </span>
      </div>
    </div>
  );
}
