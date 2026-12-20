import type {
  CoverageDay,
  MinuteCoverage,
} from '../../api/generated/types.gen';
import {
  clock,
  gap,
  group,
  hint,
  labels,
  reasons,
  segments,
  states,
} from './model';
import { Strip } from './Grid';

type Props = {
  data: MinuteCoverage;
  day: CoverageDay;
  minute: number;
  move: (minute: number) => void;
  loading: boolean;
};

export function Detail({ data, day, minute, move, loading }: Props) {
  const width = day.minutes.length;
  const option = data.asset === 'option';
  const start = day.start_minute;
  const end = start + width;
  const code = day.minutes[minute - start];
  const bar = data.bars.find((b) => b.minute === minute);
  const ranges = segments(day).filter((s) => gap(s.code));
  const status = states[day.state] ?? '待核对';
  const reason = day.reason ? reasons[day.reason] : '';
  const fields = bar
    ? [
        ['开', bar.open],
        ['高', bar.high],
        ['低', bar.low],
        ['收', bar.close],
        ...(bar.volume !== null && bar.volume !== undefined
          ? [[option ? '成交量（张）' : '成交量', bar.volume]]
          : []),
        ...(bar.trades ? [['笔数', bar.trades]] : []),
      ]
    : [];
  return (
    <aside className="mc-panel mc-detail" aria-label="分钟明细">
      <div className="mc-subhead">
        <h2>{day.session_date}</h2>
        <span>{status}</span>
      </div>
      {reason && <p className="mc-cause">当日状态 · {reason}</p>}
      {width > 0 ? (
        <div className="mc-inspect">
          <div className="mc-subhead">
            <strong>
              {clock(minute)}–{clock(minute + 1)}
            </strong>
            <span>
              <i className={'mc-dot mc-' + group(code)} />
              {labels[code]}
            </span>
          </div>
          <div className="mc-scale">
            <Strip day={day} minute={minute} width={width} />
            <input
              type="range"
              aria-label="选择纽约分钟"
              aria-valuetext={clock(minute) + ' ' + labels[code]}
              step={1}
              min={start}
              max={end - 1}
              value={minute}
              onChange={(e) => move(Number(e.currentTarget.value))}
            />
          </div>
          <div className="mc-step">
            <button
              disabled={minute <= start}
              onClick={() => move(minute - 1)}
              aria-label="前一分钟"
            >
              −1 分
            </button>
            <input
              aria-label="定位分钟"
              type="time"
              step={60}
              min={clock(start)}
              max={clock(end - 1)}
              value={clock(minute)}
              onChange={(e) => {
                const value = e.currentTarget.valueAsNumber / 60000;
                if (Number.isInteger(value) && value >= start && value < end)
                  move(value);
              }}
            />
            <button
              disabled={minute >= end - 1}
              onClick={() => move(minute + 1)}
              aria-label="后一分钟"
            >
              +1 分
            </button>
          </div>
          {bar ? (
            <dl className="mc-ohlc">
              {fields.map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            loading && <p role="status">正在读取分钟明细…</p>
          )}
          <p className="mc-note">{hint(day, code, option)}</p>
        </div>
      ) : (
        <p className="mc-note">{hint(day, '', option)}</p>
      )}
      <div className="mc-subhead">
        <h3>连续缺口</h3>
        <span>
          {ranges.length} 段 · {ranges.reduce((n, v) => n + v.end - v.start, 0)}{' '}
          分钟
        </span>
      </div>
      {ranges.length ? (
        <ol className="mc-ranges">
          {ranges.map((s) => (
            <li key={s.start}>
              <button
                onClick={() => move(s.start)}
                aria-pressed={minute >= s.start && minute < s.end}
              >
                <span>
                  <i className={'mc-dot mc-' + group(s.code)} />
                  {clock(s.start)}–{clock(s.end)}
                </span>
                <span>{labels[s.code]}</span>
                <b>{s.end - s.start} 分</b>
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mc-note">
          {!width
            ? '当日没有适用的分钟窗口。'
            : /[as]/.test(day.minutes)
              ? '本页没有归档或种子明细，无法判断逐分钟缺口。'
              : /^f+$/.test(day.minutes)
                ? '所选交易日尚无已收完的分钟。'
                : '已过时段没有发现缺口。'}
        </p>
      )}
      <p className="mc-note">
        缺口仅指本地没有取得柱或明确零量记录的已过分钟，不能直接认定为漏采。点选一段可定位到起点。
      </p>
    </aside>
  );
}
