import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from 'react';
import type {
  CoverageDay,
  MinuteCoverage,
} from '../../api/generated/types.gen';
import {
  minuteLabel,
  priorEvening,
  counts,
  dateLabel,
  dayStateLabel,
  gap,
  group,
  isSettledSparse,
  isUnresolvedGapDay,
  minuteStatus,
  confirmedNoTrade,
  reasons,
  segments,
} from './model';

const colors = [
  ['bar', '已有柱'],
  ['pending', '临时柱'],
  ['zero', '明确零量'],
  ['empty', '未给柱'],
  ['waiting', '等待'],
  ['error', '失败或暂停'],
  ['unknown', '未排程'],
  ['stored', '归档或种子'],
  ['future', '未收完'],
];

export function Strip({
  day,
  width,
  minute,
  offset = 0,
}: {
  day: CoverageDay;
  width: number;
  minute?: number;
  offset?: number;
}) {
  // One path per status keeps long windows inexpensive, even for illiquid series.
  const paths = new Map<string, string>();
  for (const s of segments(day)) {
    const key = group(s.code);
    paths.set(
      key,
      (paths.get(key) ?? '') +
        'M' +
        (s.start - day.start_minute + offset) +
        ' 0h' +
        (s.end - s.start) +
        'v1H' +
        (s.start - day.start_minute + offset) +
        'Z',
    );
  }
  return (
    <span className="mc-strip" aria-hidden="true">
      <svg
        viewBox={`0 0 ${width} 1`}
        preserveAspectRatio="none"
        shapeRendering="crispEdges"
      >
        {[...paths].map(([key, d]) => (
          <path key={key} className={'mc-' + key} d={d} />
        ))}
      </svg>
      {minute !== undefined &&
        minute >= day.start_minute &&
        minute < day.start_minute + day.minutes.length && (
          <i
            style={{
              left:
                ((minute - day.start_minute + offset + 0.5) * 100) / width +
                '%',
            }}
          />
        )}
    </span>
  );
}
export function atMinute(
  event: MouseEvent,
  el: Element,
  day: CoverageDay,
  width: number,
  offset = 0,
) {
  const rect = el.getBoundingClientRect();
  const step = Math.floor(
    ((event.clientX - rect.left) * width) / Math.max(1, rect.width),
  );
  return day.start_minute - offset + Math.max(0, Math.min(width - 1, step));
}

export function Summary({ data }: { data: MinuteCoverage }) {
  const total = counts(data.days);
  const usable = data.days.filter((d) => /[bp]/.test(d.minutes));
  const days = data.days.filter((d) => d.minutes.length > 0);
  const sparseDays = data.days.filter(isSettledSparse).length;
  const confirmed = days.reduce(
    (n, d) =>
      n +
      Array.from(d.minutes).filter((code) => confirmedNoTrade(d, code)).length,
    0,
  );
  const stats = [
    [
      '已收分钟柱',
      total.bars,
      '其中 ' + total.provisional + ' 根临时柱',
      'bar',
    ],
    [
      '已查未给柱',
      total.empty,
      total.empty ? '无法确认是否有成交' : '无待确认分钟',
      'empty',
    ],
    ['待采或异常', total.open, '未排程、等待或异常', 'error'],
    ['明确零成交', total.zero, '零量零笔，不补价格', 'zero'],
  ] as const;
  const partTotal = total.bars + total.zero + total.empty + total.open;
  return (
    <section className="mc-summary" aria-label="所选区间统计">
      <div className="mc-facts">
        {stats.map(([name, n, note, c]) => (
          <div key={name}>
            <span>
              <i className={'mc-dot mc-' + c} />
              {name}
            </span>
            <strong>{n.toLocaleString('en-US')}</strong>
            <small>{note}</small>
          </div>
        ))}
      </div>
      {partTotal > 0 && (
        <div className="mc-summary-bar" aria-hidden="true">
          {total.bars > 0 && (
            <span className="mc-bar" style={{ flexGrow: total.bars }} />
          )}
          {total.zero > 0 && (
            <span className="mc-zero" style={{ flexGrow: total.zero }} />
          )}
          {total.empty > 0 && (
            <span className="mc-empty" style={{ flexGrow: total.empty }} />
          )}
          {total.open > 0 && (
            <span className="mc-error" style={{ flexGrow: total.open }} />
          )}
        </div>
      )}
      <p>
        本区间 {days.length} 个交易日，已过{' '}
        {total.total.toLocaleString('en-US')} 分钟
        {confirmed
          ? '，已复核无成交 ' + confirmed + ' 分钟（不生成价格或零量柱）'
          : ''}
        {total.stored > 0
          ? '，其中 ' + total.stored + ' 分钟为归档或独立种子'
          : ''}
        {sparseDays > 0
          ? '，含 ' + sparseDays + ' 个已复核无成交稀疏日（不计入待重试缺口）'
          : ''}
        。
        {usable.length
          ? '区间内首个有柱日 ' +
            usable[0].session_date +
            '，最后一个 ' +
            usable.at(-1)?.session_date +
            '。'
          : '本区间暂无可展示的分钟柱。'}
      </p>
    </section>
  );
}

type Position = { date: string; minute: number };
type Props = {
  future: boolean;
  days: CoverageDay[];
  selected: CoverageDay;
  minute: number;
  pick: (day: CoverageDay, minute?: number) => void;
};
export function Grid({ days, selected, minute, pick, future }: Props) {
  const [hover, setHover] = useState<Position>();
  const [only, setOnly] = useState(false);
  const rows = useRef<HTMLDivElement>(null);
  // Move only the grid viewport. Scrolling the page here would hide the
  // controls or take a phone user away from the minute inspector.
  useLayoutEffect(() => {
    const area = rows.current;
    const row = area?.querySelector('.mc-day[aria-pressed=true]');
    if (!area || !row) return;
    const box = area.getBoundingClientRect();
    const header = area.querySelector('.mc-axis')?.getBoundingClientRect();
    const rect = row.getBoundingClientRect();
    if (rect.top < (header?.bottom ?? box.top))
      area.scrollTop += rect.top - (header?.bottom ?? box.top);
    else if (rect.bottom > box.top + area.clientHeight)
      area.scrollTop += rect.bottom - box.top - area.clientHeight + 1;
    const cursor = row.querySelector('i')?.getBoundingClientRect();
    const label = row.firstElementChild?.getBoundingClientRect();
    if (
      cursor &&
      label &&
      (cursor.left < label.right || cursor.right > box.left + area.clientWidth)
    )
      area.scrollLeft +=
        cursor.left - (label.right + box.left + area.clientWidth) / 2;
  }, [selected.session_date, only, minute]);
  const extended = future && days.some((d) => d.start_minute === 0);
  // Mixed windows can include older VX receipts at 09:30. Align their
  // existing wall-clock coordinates under the same overnight axis.
  function offset(d: CoverageDay) {
    return extended && d.start_minute !== 0 ? priorEvening + d.start_minute : 0;
  }
  const first = extended ? 0 : selected.start_minute;
  const width = Math.max(
    1,
    extended ? 23 * 60 : 960 - first,
    ...days.map((d) => offset(d) + d.minutes.length),
  );
  const last = first + width;
  const ticks = [first];
  const step = width > 720 ? 180 : width > 420 ? 120 : 60;
  for (let m = first + step; m < last - step / 2; m += step) ticks.push(m);
  ticks.push(last);
  const view = only ? days.filter(isUnresolvedGapDay) : days;
  const focus = hover && view.find((d) => d.session_date === hover.date);
  const active = focus ?? selected;
  const m = focus && hover ? hover.minute : minute;
  const label = (minute: number) =>
    minuteLabel(
      minute - active.start_minute + offset(active) + first,
      extended,
    );
  const span = segments(active).find((s) => s.start <= m && s.end > m);
  return (
    <section className="mc-panel mc-grid" aria-label="交易日分钟空洞图">
      <div className="mc-subhead">
        <h2>分钟空洞图</h2>
        <label>
          <input
            type="checkbox"
            checked={only}
            onChange={(e) => {
              setOnly(e.target.checked);
              setHover(undefined);
            }}
          />
          仅看有缺口日
        </label>
      </div>
      <div className="mc-legend">
        {days.some((day) => day.minutes.includes('o')) && (
          <span>
            <i className="mc-dot mc-outside" />
            合约已截止
          </span>
        )}
        {colors.map(([key, label]) => (
          <span key={key}>
            <i className={'mc-dot mc-' + key} />
            {label}
          </span>
        ))}
      </div>
      <div
        className="mc-rows"
        ref={rows}
        style={{ '--mc-width': width + 'px' } as CSSProperties}
        onMouseLeave={() => setHover(undefined)}
      >
        <div className="mc-line mc-axis">
          <span>交易日</span>
          <span>
            {ticks.map((t, i) => (
              <b
                key={t}
                style={{
                  left: ((t - first) * 100) / width + '%',
                  transform: `translateX(${i === 0 ? 0 : i === ticks.length - 1 ? -100 : -50}%)`,
                }}
              >
                {minuteLabel(t, extended)}
              </b>
            ))}
          </span>
          <span>有柱 / 已过</span>
        </div>
        {!view.length && (
          <p className="mc-note">所选区间没有符合条件的缺口。</p>
        )}
        {view.map((d, rowIdx) => {
          const totals = counts([d]);
          const id = d.session_date;
          const current = selected.session_date === id;
          const plot = (event: MouseEvent<HTMLButtonElement>) => {
            const el = event.currentTarget.querySelector('.mc-strip');
            if (el && el.contains(event.target as Node))
              return atMinute(event, el, d, width, offset(d));
          };
          const summary = dayStateLabel(d);
          const countText = totals.bars + ' / ' + totals.total;
          return (
            <button
              key={id}
              type="button"
              className="mc-line mc-day"
              aria-pressed={current}
              aria-label={
                id +
                ' ' +
                summary +
                '，有柱 ' +
                totals.bars +
                '，已过 ' +
                totals.total +
                ' 分钟'
              }
              onKeyDown={(e) => {
                if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                const nextIdx = e.key === 'ArrowDown' ? rowIdx + 1 : rowIdx - 1;
                if (nextIdx < 0 || nextIdx >= view.length) return;
                e.preventDefault();
                setHover(undefined);
                pick(view[nextIdx]);
                const buttons =
                  rows.current?.querySelectorAll<HTMLButtonElement>('.mc-day');
                buttons?.[nextIdx]?.focus();
              }}
              onMouseMove={(e) => {
                const t = plot(e);
                setHover(t === undefined ? undefined : { date: id, minute: t });
              }}
              onClick={(e) => {
                const t = e.detail === 0 ? undefined : plot(e);
                if (
                  t !== undefined &&
                  (t < d.start_minute || t >= d.start_minute + d.minutes.length)
                ) {
                  setHover({ date: id, minute: t });
                  return;
                }
                setHover(undefined);
                pick(d, t);
              }}
            >
              <span>{dateLabel(id)}</span>
              {d.minutes ? (
                <Strip
                  day={d}
                  width={width}
                  offset={offset(d)}
                  minute={focus === d ? m : current ? minute : undefined}
                />
              ) : (
                <span className="mc-off">{summary}</span>
              )}
              <span>{d.minutes ? countText : '—'}</span>
            </button>
          );
        })}
      </div>
      <div className="mc-hover">
        {active.session_date} ·{' '}
        {span ? (
          <>
            <b>
              {label(span.start)}–{label(span.end)}
            </b>
            · {minuteStatus(active, span.code)} · {span.end - span.start} 分钟
          </>
        ) : active.minutes.length && m < active.start_minute ? (
          <>{label(m)} · 当日未开市</>
        ) : active.minutes.length &&
          m >= active.start_minute + active.minutes.length ? (
          <>{label(m)} · 当日已收市</>
        ) : (
          dayStateLabel(active)
        )}
        {active.reason ? ' · ' + (reasons[active.reason] ?? '待排查') : ''}
      </div>
      <p className="mc-note">
        选择日期或色块查看分钟明细，可横向滚动时间轴。区间结束时刻不计入本段，休市、到期后和未收完的分钟不计缺口。
      </p>
    </section>
  );
}

export function startingMinute(d: CoverageDay) {
  const first = segments(d).find(
    (s) => gap(s.code) && !confirmedNoTrade(d, s.code),
  );
  return first?.start ?? d.start_minute;
}
