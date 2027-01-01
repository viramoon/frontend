import { useId, useState } from 'react';
import type { AccountSummary } from '../../api/generated/types.gen';
import { compareDecimals } from '../../domain/decimal';
import { Amount, Indicator, Toggle, Stamp } from './AccountUI';
import {
  calendarDays,
  compact,
  dayMs,
  drawdowns,
  svgPoints,
  signed,
  type MoneyValue,
} from './accountMath';

function paths(values: MoneyValue[], gaps: boolean[]) {
  const chart = svgPoints(values);
  const segments: string[][] = [];
  chart.points.forEach((p, i) => {
    if (!p) return;
    if (!i || !chart.points[i - 1] || gaps[i]) segments.push([]);
    segments.at(-1)!.push(p.x + ',' + p.y);
  });
  return { ...chart, segments };
}

export function Spark({ account }: { account: AccountSummary }) {
  const recent = account.history.slice(-30);
  if (recent.length < 2) return <span className="ac-muted">待采样</span>;
  const { segments } = paths(
    recent.map((v) => v.equity),
    recent.map((v) => v.gap),
  );
  return (
    <svg
      viewBox="0 0 1000 100"
      preserveAspectRatio="none"
      className="ac-spark"
      aria-hidden="true"
    >
      {segments.map((points, i) => (
        <polyline
          key={i}
          points={points.join(' ')}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

const curves = { equity: '净权益', adjusted: '累计损益', drawdown: '回撤' };
type Curve = keyof typeof curves;
function Trend({ account }: { account: AccountSummary }) {
  const [curve, setCurve] = useState<Curve>('equity');
  const [range, setRange] = useState('30');
  const [hover, setHover] = useState<number>();
  const fillId = useId();
  const history = account.history;
  const last = history.at(-1);
  const start = last
    ? Date.parse(last.day + 'T00:00:00Z') - (Number(range) - 1) * dayMs
    : 0;
  const { rows, worst, complete } = drawdowns(
    range === 'all' ? history : history.filter((p) => p.at_ms >= start),
  );
  const unit = curve === 'drawdown' ? '%' : account.currency;
  const { low, high, points, segments } = paths(
    rows.map((p) => p[curve]),
    rows.map((p) => p.gap),
  );
  const index = rows.length - 1;
  const active = Math.min(hover ?? index, index);
  const selected = rows[active];
  const cursor = points[active];
  const pnl = rows.at(-1)?.adjusted;
  const usable = rows.length > 1 && points.filter(Boolean).length > 1;
  return (
    <section className="ac-panel ac-trend" aria-label="权益与回撤">
      <div className="ac-row">
        <Toggle
          label="走势口径"
          options={curves}
          value={curve}
          onChange={(v) => setCurve(v as Curve)}
        />
        <Toggle
          label="走势区间"
          options={{ '7': '7天', '30': '30天', '90': '90天', all: '全部' }}
          value={range}
          onChange={(v) => {
            setRange(v);
            setHover(undefined);
          }}
        />
      </div>
      <div className="ac-chart-value">
        <Amount
          value={selected?.[curve]}
          unit={unit}
          tone={curve !== 'equity'}
          places={4}
        />
        {selected && <Stamp at={selected.at_ms} />}
      </div>
      {usable ? (
        <div className="ac-chart">
          <div className="ac-grid-values">
            <span>{high != null ? compact(high) : ''}</span>
            <span>{low != null ? compact(low) : ''}</span>
          </div>
          <div
            className="ac-chart-canvas"
            onPointerLeave={() => setHover(undefined)}
            onPointerMove={(e) => {
              const b = e.currentTarget.getBoundingClientRect();
              setHover(
                Math.max(
                  0,
                  Math.min(
                    index,
                    Math.round(((e.clientX - b.left) / b.width) * index),
                  ),
                ),
              );
            }}
          >
            <svg
              viewBox="0 0 1000 100"
              className={'ac-line ac-' + curve}
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor="currentColor"
                    stopOpacity=".26"
                  />
                  <stop
                    offset="100%"
                    stopColor="currentColor"
                    stopOpacity=".01"
                  />
                </linearGradient>
              </defs>
              {[4, 27, 50, 73, 96].map((y) => (
                <line
                  x1="0"
                  x2="1000"
                  y1={y}
                  y2={y}
                  key={y}
                  stroke="var(--line)"
                  strokeDasharray="3 6"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              {segments.map((s, i) => (
                <g key={i}>
                  {s.length > 1 && (
                    <polygon
                      points={[
                        s[0].split(',')[0] + ',100',
                        ...s,
                        s.at(-1)!.split(',')[0] + ',100',
                      ].join(' ')}
                      fill={'url(#' + fillId + ')'}
                    />
                  )}
                  <polyline
                    points={s.join(' ')}
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              ))}
              {cursor && (
                <line
                  x1={cursor.x}
                  x2={cursor.x}
                  y1={0}
                  y2={100}
                  stroke="var(--muted)"
                  strokeDasharray="3 3"
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </svg>
            {points.map(
              (p, i) =>
                p &&
                (i === active ||
                  ((!points[i - 1] || rows[i].gap) &&
                    (!points[i + 1] || rows[i + 1]?.gap))) && (
                  <span
                    key={i}
                    className="ac-dot"
                    style={{ left: p.x / 10 + '%', top: p.y + '%' }}
                  />
                ),
            )}
            <input
              type="range"
              aria-label="选择估值采样点"
              aria-valuetext={
                selected.day + ' ' + (selected[curve] ?? '不可用') + ' ' + unit
              }
              min={0}
              max={index}
              value={active}
              onChange={(e) => setHover(Number(e.currentTarget.value))}
            />
          </div>
          <div className="ac-row ac-chart-dates">
            <span>{rows[0].day}</span>
            <span>{last?.day}</span>
          </div>
        </div>
      ) : (
        <p className="ac-note">至少需要两个可核实的估值点。</p>
      )}
      <dl className="ac-strip">
        <Indicator name="区间损益">
          <Amount value={complete ? pnl : null} tone />
        </Indicator>
        <Indicator name="最大回撤">
          <Amount value={worst} unit="%" tone />
        </Indicator>
        <Indicator name="采样点">{rows.length}</Indicator>
      </dl>
      <p className="ac-muted">
        UTC · 累计损益和回撤扣除净转入，以区间首个估值点为基准。
        {!complete && '区间不足或有缺口，无法计算完整收益。'}
      </p>
      {rows.length > 0 && (
        <details>
          <summary>历史估值与现金变动</summary>
          <div
            className="ac-scroll"
            tabIndex={0}
            role="region"
            aria-label="账户历史估值"
          >
            <table>
              <thead>
                <tr>
                  {[
                    '估值时间 UTC',
                    '净权益',
                    '净转入',
                    '损益',
                    '已实现',
                    '未实现变动',
                    '回撤',
                  ].map((v) => (
                    <th scope="col" key={v}>
                      {v}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...rows].reverse().map((r) => (
                  <tr key={r.at_ms}>
                    <th scope="row">
                      <Stamp at={r.at_ms} />
                      {r.gap && ' · 跨日缺口'}
                    </th>
                    {[
                      r.equity,
                      r.external,
                      r.pnl,
                      r.realized,
                      r.unrealized,
                    ].map((v, i) => (
                      <td key={i}>
                        <Amount value={v} tone={i > 1} exact />
                      </td>
                    ))}
                    <td>
                      <Amount value={r.drawdown} exact unit="%" tone />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}

function Calendar({
  account,
  onDay,
}: {
  account: AccountSummary;
  onDay: (day: string) => void;
}) {
  const byDay = new Map(account.history.map((point) => [point.day, point]));
  const months = [...new Set(account.history.map((p) => p.day.slice(0, 7)))];
  const [chosen, setChosen] = useState('');
  const month = months.includes(chosen) ? chosen : months.at(-1);
  const current = months.indexOf(month ?? '');
  const [hover, setHover] = useState<string>();
  const focused = hover ? byDay.get(hover) : undefined;
  const shown = focused?.day.startsWith(month ?? '')
    ? focused
    : [...byDay.values()].filter((r) => r.day.startsWith(month ?? '')).at(-1);
  return (
    <section className="ac-panel" aria-label="账户损益日历">
      <div className="ac-row">
        <h3>
          损益日历 <small>{account.currency}</small>
        </h3>
        <div className="ac-row ac-month">
          <button
            type="button"
            aria-label="上一个有数据的月份"
            disabled={current <= 0}
            onClick={() => setChosen(months[current - 1])}
          >
            ‹
          </button>
          <strong>{month ?? '—'}</strong>
          <button
            type="button"
            aria-label="下一个有数据的月份"
            disabled={current < 0 || current >= months.length - 1}
            onClick={() => setChosen(months[current + 1])}
          >
            ›
          </button>
        </div>
      </div>
      {month ? (
        <div className="ac-calendar">
          {'一二三四五六日'.split('').map((d) => (
            <span key={d}>{d}</span>
          ))}
          {calendarDays(month).map((day, i) => {
            if (!day) return <span key={'blank' + i} />;
            const record = byDay.get(day);
            const v = record && !record.gap ? record.pnl : null;
            const text =
              day +
              ' ' +
              (v != null
                ? signed(v, 4) + ' ' + account.currency
                : '无单日损益');
            return (
              <button
                type="button"
                key={day}
                aria-label={text}
                title={text}
                data-sign={v != null ? compareDecimals(v, '0') : undefined}
                onPointerEnter={() => setHover(day)}
                onFocus={() => setHover(day)}
                disabled={!record}
                onClick={() => onDay(day)}
              >
                <span>{Number(day.slice(-2))}</span>
                <span>{record ? signed(v, 2) : ''}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="ac-muted">等待首个估值点</p>
      )}
      <div className="ac-row ac-day-readout">
        {shown ? (
          <time dateTime={shown.day}>{shown.day}</time>
        ) : (
          <span className="ac-muted">—</span>
        )}
        <Amount value={!shown?.gap ? shown?.pnl : null} exact tone />
        <Amount value={!shown?.gap ? shown?.return_pct : null} unit="%" tone />
      </div>
      <p className="ac-muted">
        按 UTC 日末采样。选中日期查看平仓明细，跨缺口损益留空。
      </p>
    </section>
  );
}

export function AccountHistory({
  account,
  onDay,
}: {
  account: AccountSummary;
  onDay: (day: string) => void;
}) {
  return (
    <div className="ac-split">
      <Trend account={account} />
      <Calendar account={account} onDay={onDay} />
    </div>
  );
}
