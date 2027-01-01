import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { DataBadges } from '../../../components/TerminalStates';
import {
  dayOf,
  rootOk,
  seed,
  selection,
  syntheticDate,
  views,
  weekday,
  type Selection,
  type Select,
  type View,
} from './model';
import { Book } from './Book';
import { Audit } from './Audit';
import { Blocks } from './Tape';
import './heatmap.css';

export type LinkToOi = (root: string, day: string, expiry?: string) => string;
export type LinkToCoverage = (
  root: string,
  day: string,
  contract?: { expiry: string; strike: string; right: string },
) => string;
type Props = {
  selected: Selection;
  select: Select;
  replay: boolean;
  radarHref: string;
  interest: LinkToOi;
  coverage?: LinkToCoverage;
};

function Filters({
  selected,
  select,
  replay,
}: Pick<Props, 'selected' | 'select' | 'replay'>) {
  const [error, setError] = useState(false);
  const current = replay ? syntheticDate : dayOf();
  const { root, day } = selected;
  const later = weekday(day, 1),
    earlier = weekday(day, -1);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = String(new FormData(e.currentTarget).get('root') ?? '')
      .trim()
      .toUpperCase();
    if (!rootOk(value)) {
      setError(true);
      return;
    }
    select({ ...selected, root: value });
  }
  return (
    <div className="hm-flex hm-search">
      <form onSubmit={submit} className="hm-flex" role="search">
        <label>
          期权根
          <input
            aria-label="查询期权根"
            name="root"
            defaultValue={root}
            autoComplete="off"
            autoCapitalize="characters"
            maxLength={24}
            onChange={() => setError(false)}
            aria-invalid={error}
          />
        </label>
        <button type="submit" className="hm-go">
          查询
        </button>
      </form>
      <div className="hm-chips" role="group" aria-label="常用期权根">
        {['SPY', 'QQQ', 'SPXW', 'VIX'].map((s) => (
          <button
            type="button"
            key={s}
            aria-pressed={s === root}
            onClick={() => select({ ...selected, root: s })}
          >
            {s}
          </button>
        ))}
      </div>
      <div className="hm-chips hm-date">
        <button
          type="button"
          title="前一工作日"
          aria-label="前一工作日"
          disabled={earlier < '2012-01-01'}
          onClick={() => select({ ...selected, day: earlier })}
        >
          ‹
        </button>
        <input
          aria-label="观察交易日（纽约）"
          type="date"
          value={day}
          min="2012-01-01"
          max={current}
          onChange={(e) => {
            const next = selection(
              new URLSearchParams({ session_date: e.target.value }),
              replay,
            );
            if (next) select({ ...selected, day: next.day });
          }}
        />
        <button
          type="button"
          title="后一工作日"
          aria-label="后一工作日"
          disabled={later > current}
          onClick={() => select({ ...selected, day: later })}
        >
          ›
        </button>
      </div>
      <small>纽约时间</small>
      {error && <span role="alert">请填写正确的期权根，例如 SPXW。</span>}
    </div>
  );
}

export function Heatmap({
  selected,
  select,
  replay,
  radarHref,
  interest,
  coverage,
}: Props) {
  const [auto, setAuto] = useState(true);
  const client = useQueryClient();
  const [denied, setDenied] = useState(false);
  // All panes share one data entitlement, including pages with old cursors.
  const mode = { replay, auto, deny: () => setDenied(true) };
  if (denied && !replay)
    return (
      <div className="hm">
        <h1>期权热力图</h1>
        <div className="hm-note hm-flex" role="alert">
          <span>需要管理员会话及 ThetaData 展示权限。已隐藏全部行情。</span>
          <button
            type="button"
            onClick={() => {
              client.removeQueries({
                queryKey: ['options-web', 'heatmap', 'live'],
              });
              setDenied(false);
            }}
          >
            重新核验
          </button>
        </div>
      </div>
    );
  const { view, root, day } = selected;
  const scope = root + '|' + day + '|' + view;
  return (
    <section
      className="hm"
      data-fixture-seed={replay ? seed : undefined}
      aria-labelledby="hm-title"
    >
      <header className="hm-between">
        <div className="hm-flex">
          <svg
            viewBox="0 0 32 32"
            fill="currentColor"
            className="hm-mark"
            aria-hidden="true"
          >
            {[3, 15, 9, 1, 10, 14, 6, 11, 4].map((n, i) => (
              <rect
                key={i}
                x={1 + (i % 3) * 10.5}
                y={1 + Math.floor(i / 3) * 10.5}
                width="8.5"
                height="8.5"
                rx="1.3"
                opacity={0.25 + n / 20}
              />
            ))}
          </svg>
          <h1 id="hm-title">期权热力图</h1>
          {replay ? (
            <DataBadges fixture replay />
          ) : (
            <span className="hm-tag">ThetaData · 只读</span>
          )}
        </div>
        <div className="hm-flex hm-links">
          <Link to={radarHref}>市场雷达 ↗</Link>
          {coverage && <Link to={coverage(root, day)}>底层分钟覆盖 ↗</Link>}
          <Link to={interest(root, day)}>IBKR 持仓量时间轴 ↗</Link>
        </div>
      </header>
      <nav
        className="hm-tabs"
        aria-label="期权研究视图"
        onKeyDown={(event) => {
          if (
            event.key !== 'ArrowRight' &&
            event.key !== 'ArrowLeft' &&
            event.key !== 'Home' &&
            event.key !== 'End'
          ) {
            return;
          }
          const buttons = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>(
              'button:not(:disabled)',
            ),
          );
          const idx = buttons.indexOf(
            document.activeElement as HTMLButtonElement,
          );
          if (idx < 0 || buttons.length < 2) return;
          event.preventDefault();
          const nextIdx =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? buttons.length - 1
                : event.key === 'ArrowRight'
                  ? (idx + 1) % buttons.length
                  : (idx - 1 + buttons.length) % buttons.length;
          buttons[nextIdx]?.focus();
        }}
      >
        {(Object.keys(views) as View[]).map((v) => (
          <button
            type="button"
            key={v}
            aria-current={v === view ? 'page' : undefined}
            onClick={() => select({ ...selected, view: v })}
          >
            {views[v]}
          </button>
        ))}
      </nav>
      <div className="hm-between hm-filter">
        <Filters key={root} {...{ selected, select, replay }} />
        {!replay && (
          <div className="hm-flex">
            <label>
              <input
                type="checkbox"
                checked={auto}
                onChange={(e) => setAuto(e.target.checked)}
              />
              自动刷新
            </label>
            <button
              type="button"
              onClick={() =>
                void client.refetchQueries({
                  queryKey: ['options-web', 'heatmap', 'live'],
                  type: 'active',
                })
              }
            >
              刷新
            </button>
          </div>
        )}
      </div>
      {view === 'audit' ? (
        <Audit key={scope} {...{ selected, select, mode }} />
      ) : view === 'blocks' ? (
        <Blocks key={scope} {...{ selected, mode, interest }} />
      ) : (
        <Book key={scope} {...{ selected, select, mode, interest, coverage }} />
      )}
      <footer className="hm-foot">
        美国上市期权 · 按实际期权根查询。SPX 与 SPXW、VIX 与 VIXW
        分列。日期箭头跳过周末，节假日以采集记录为准。
        {replay
          ? '回放仅使用固定公式生成的示例，各视图独立演示，不用于交易。'
          : '本页只查本地数据。IBKR 时间轴按底层标的查看近期实收，ThetaData 两日 OI 链接会转到可向 Terminal 查询的雷达页面。'}
      </footer>
    </section>
  );
}
