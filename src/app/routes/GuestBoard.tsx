import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { useAdminLogin } from './useAdminLogin';
import { RouteErrorBoundary } from '../../components/RouteErrorBoundary';
import {
  closeAdminSession,
  type SignOut,
  requestStatus,
} from '../../api/adminWeb';
import {
  publish,
  publicationChannel,
  readBoard,
  readChoices,
  type Choices,
  type GuestCard,
  type Exit,
} from '../../api/guest';
import {
  decimalBarPercent,
  formatCurrency,
  maxDecimalMagnitude,
} from '../../domain/decimal';
import './guest.css';

const Blog = lazy(() =>
  import('../../features/blog/Blog').then(({ Blog }) => ({ default: Blog })),
);
const BlogPost = lazy(() =>
  import('../../features/blog/Blog').then(({ BlogPost }) => ({
    default: BlogPost,
  })),
);

type Point = { label: string; percent: string | null };

const FIXED_UNIT = 10n ** 32n;

// Only round SVG coordinates. Money and labels remain the exact source text.
function fixed(text: string) {
  const [whole, part = ''] = text.replace(/^-/, '').split('.');
  return (
    (text.startsWith('-') ? -1n : 1n) *
    BigInt(whole + part.padEnd(32, '0').slice(0, 32))
  );
}
function tone(value: string | null) {
  if (value === null) return 'missing';
  const amount = fixed(value);
  return amount === 0n ? 'flat' : amount > 0n ? 'gain' : 'loss';
}
function heatIntensity(
  value: string | null,
): '1' | '2' | '3' | '4' | undefined {
  if (value === null) return undefined;
  const amount = fixed(value);
  if (amount === 0n) return undefined;
  const mag = amount < 0n ? -amount : amount;
  if (mag <= FIXED_UNIT / 2n) return '1';
  if (mag <= (15n * FIXED_UNIT) / 10n) return '2';
  if (mag <= 3n * FIXED_UNIT) return '3';
  return '4';
}
function utcStamp(iso: string) {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}
function hasFiveWholeDigits(raw: string) {
  return /^-?\d{5,}(?:\.\d+)?$/.test(raw.trim());
}
function Returns({ points, title }: { points: Point[]; title: string }) {
  const gradId = useId();
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const values = points.map((p) =>
    p.percent === null ? null : fixed(p.percent),
  );
  const validIndices = values.flatMap((v, idx) => (v === null ? [] : [idx]));
  const scale = values.reduce<bigint>(
    (top, v) =>
      v !== null && (v < 0n ? -v : v) > top ? (v < 0n ? -v : v) : top,
    1n,
  );
  const coords = values.map((v, i) =>
    v === null
      ? null
      : [((i + 0.5) * 480) / values.length, 55 - Number((v * 46n) / scale)],
  );
  const areaSegments: string[] = [];
  let currentRun: number[][] = [];
  for (const pt of coords) {
    if (pt) {
      currentRun.push(pt);
    } else if (currentRun.length > 1) {
      const first = currentRun[0];
      const lastPt = currentRun[currentRun.length - 1];
      const line = currentRun
        .map(([x, y]) => `L${x.toFixed(2)} ${y.toFixed(2)}`)
        .join(' ');
      areaSegments.push(
        `M${first[0].toFixed(2)} 55 ${line} L${lastPt[0].toFixed(2)} 55 Z`,
      );
      currentRun = [];
    } else {
      currentRun = [];
    }
  }
  if (currentRun.length > 1) {
    const first = currentRun[0];
    const lastPt = currentRun[currentRun.length - 1];
    const line = currentRun
      .map(([x, y]) => `L${x.toFixed(2)} ${y.toFixed(2)}`)
      .join(' ');
    areaSegments.push(
      `M${first[0].toFixed(2)} 55 ${line} L${lastPt[0].toFixed(2)} 55 Z`,
    );
  }
  const activeIdx = selectedIndex ?? hoveredIndex;
  const activePoint =
    activeIdx !== null && points[activeIdx] ? points[activeIdx] : null;
  return (
    <div className="guest-curve-wrap">
      <svg
        className="guest-curve"
        role="img"
        aria-label={title}
        viewBox="0 0 480 110"
        tabIndex={validIndices.length > 0 ? 0 : undefined}
        onMouseLeave={() => setHoveredIndex(null)}
        onKeyDown={(event) => {
          if (!validIndices.length) return;
          if (event.key === 'Escape' && selectedIndex !== null) {
            event.preventDefault();
            setSelectedIndex(null);
            return;
          }
          const pos =
            selectedIndex === null ? -1 : validIndices.indexOf(selectedIndex);
          if (event.key === 'ArrowRight') {
            event.preventDefault();
            const next = pos < 0 ? 0 : (pos + 1) % validIndices.length;
            setSelectedIndex(validIndices[next]);
          } else if (event.key === 'ArrowLeft') {
            event.preventDefault();
            const next = pos <= 0 ? validIndices.length - 1 : pos - 1;
            setSelectedIndex(validIndices[next]);
          } else if (event.key === 'Home') {
            event.preventDefault();
            setSelectedIndex(validIndices[0]);
          } else if (event.key === 'End') {
            event.preventDefault();
            setSelectedIndex(validIndices[validIndices.length - 1]);
          }
        }}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgb(138 212 230 / 18%)" />
            <stop offset="100%" stopColor="rgb(138 212 230 / 2%)" />
          </linearGradient>
        </defs>
        {areaSegments.map((d, idx) => (
          <path key={`area-${idx}`} d={d} fill={`url(#${gradId})`} />
        ))}
        <path d="M0 55H480" stroke="var(--line)" strokeDasharray="4 4" />
        {coords.map((point, i) => {
          if (!point) return null;
          const previous = coords[i - 1];
          const selected = activeIdx === i;
          const pointTone = tone(points[i].percent);
          const dotColor =
            pointTone === 'gain'
              ? 'var(--color-up)'
              : pointTone === 'loss'
                ? 'var(--color-down)'
                : 'var(--accent)';
          return (
            <g key={i}>
              {previous && (
                <line
                  x1={previous[0]}
                  y1={previous[1]}
                  x2={point[0]}
                  y2={point[1]}
                  stroke="var(--accent)"
                  strokeWidth="1.75"
                />
              )}
              {selected && (
                <circle
                  cx={point[0]}
                  cy={point[1]}
                  r="6.5"
                  fill="none"
                  stroke="var(--gold-bright)"
                  strokeWidth="1.4"
                />
              )}
              <circle
                cx={point[0]}
                cy={point[1]}
                r={selected ? '3.8' : '2.8'}
                fill={dotColor}
              >
                <title>
                  {points[i].label} · {points[i].percent}%
                </title>
              </circle>
              <circle
                className="guest-curve-hit"
                cx={point[0]}
                cy={point[1]}
                r="11"
                fill="transparent"
                onMouseEnter={() => setHoveredIndex(i)}
                onClick={() =>
                  setSelectedIndex((prev) => (prev === i ? null : i))
                }
              />
            </g>
          );
        })}
      </svg>
      {activePoint ? (
        <p className="guest-point-readout" role="status">
          {`检视节点：${activePoint.label}（收益率 ${activePoint.percent === null ? '缺失' : activePoint.percent + '%'}）`}
        </p>
      ) : (
        <p className="guest-point-readout guest-point-idle" aria-hidden="true">
          悬停、点击或聚焦曲线按 ← / → 检视单点收益率
        </p>
      )}
    </div>
  );
}
function Account({ card, index }: { card: GuestCard; index: number }) {
  const [compactHeat, setCompactHeat] = useState(false);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [cursorIndex, setCursorIndex] = useState(0);
  const selectedIdx = selectedDay
    ? card.days.findIndex((d) => d.day === selectedDay)
    : -1;
  const activeTabIdx =
    selectedIdx >= 0
      ? selectedIdx
      : Math.min(cursorIndex, Math.max(0, card.days.length - 1));
  const inspected = selectedIdx >= 0 ? card.days[selectedIdx] : undefined;
  let gainDays = 0;
  let lossDays = 0;
  let flatDays = 0;
  let missingDays = 0;
  for (const day of card.days) {
    const t = tone(day.percent);
    if (t === 'gain') gainDays++;
    else if (t === 'loss') lossDays++;
    else if (t === 'flat') flatDays++;
    else missingDays++;
  }
  const recentSeven = card.days.slice(-7).reverse();
  const peakRecentPnl = maxDecimalMagnitude(recentSeven.map((d) => d.pnl));
  return (
    <article className="guest-card">
      <div className="guest-card-head">
        <h2>
          账户 {index + 1} · {card.currency}
        </h2>
        <span className="guest-currency-pill">{card.currency}</span>
      </div>
      <div className="guest-amount-row">
        <strong className="guest-amount">{card.equity}</strong>
        {hasFiveWholeDigits(card.equity) && (
          <span className="guest-amount-human" aria-hidden="true">
            {formatCurrency(card.equity, card.currency)}
          </span>
        )}
      </div>
      <p className="guest-valuation-meta">
        含持仓市值 · 估值于{' '}
        <time dateTime={card.valued_at}>{utcStamp(card.valued_at)}</time>
      </p>
      <Returns
        title="每日收益率"
        points={card.days.map((d) => ({ label: d.day, percent: d.percent }))}
      />
      <div className="guest-section-head">
        <h3>近 90 天 · 日收益率</h3>
        {card.days.length > 14 && (
          <button
            type="button"
            className="guest-view-toggle"
            aria-pressed={compactHeat}
            onClick={() => setCompactHeat((prev) => !prev)}
          >
            {compactHeat ? '展开日期数值' : '紧凑热力视图'}
          </button>
        )}
      </div>
      {card.days.length > 0 && (
        <div
          className="guest-heat-summary"
          role="group"
          aria-label="日收益率天数分布"
        >
          <span data-tone="gain">盈利 {gainDays} 日</span>
          <span data-tone="loss">亏损 {lossDays} 日</span>
          <span data-tone="flat">平盘 {flatDays} 日</span>
          {missingDays > 0 && (
            <span data-tone="missing">缺失 {missingDays} 日</span>
          )}
        </div>
      )}
      <div className={compactHeat ? 'guest-heat compact' : 'guest-heat'}>
        {card.days.map((day, idx) => (
          <span
            key={day.day}
            data-heat-cell="true"
            data-tone={tone(day.percent)}
            data-intensity={heatIntensity(day.percent)}
            data-selected={selectedDay === day.day ? 'true' : undefined}
            tabIndex={idx === activeTabIdx ? 0 : -1}
            onClick={() => {
              setCursorIndex(idx);
              setSelectedDay((prev) => (prev === day.day ? null : day.day));
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                setCursorIndex(idx);
                setSelectedDay((prev) => (prev === day.day ? null : day.day));
                return;
              }
              if (event.key === 'Escape' && selectedDay !== null) {
                event.preventDefault();
                setSelectedDay(null);
                return;
              }
              const step =
                event.key === 'ArrowRight'
                  ? 1
                  : event.key === 'ArrowLeft'
                    ? -1
                    : event.key === 'ArrowDown'
                      ? 7
                      : event.key === 'ArrowUp'
                        ? -7
                        : null;
              let nextIdx: number | null = null;
              if (step !== null) {
                nextIdx = Math.max(
                  0,
                  Math.min(card.days.length - 1, idx + step),
                );
              } else if (event.key === 'Home') {
                nextIdx = 0;
              } else if (event.key === 'End') {
                nextIdx = card.days.length - 1;
              }
              if (nextIdx !== null) {
                event.preventDefault();
                setCursorIndex(nextIdx);
                setSelectedDay(card.days[nextIdx].day);
                const cells =
                  event.currentTarget.parentElement?.querySelectorAll<HTMLElement>(
                    '[data-heat-cell="true"]',
                  );
                cells?.[nextIdx]?.focus();
              }
            }}
            title={
              day.day +
              ' · ' +
              (day.percent === null ? '无数据' : day.percent + '%')
            }
          >
            <time dateTime={day.day}>{day.day.slice(5)}</time>
            {day.percent === null ? '—' : day.percent + '%'}
          </span>
        ))}
      </div>
      {inspected ? (
        <p className="guest-point-readout" role="status">
          {`检视日期：${inspected.day}（日收益 ${inspected.percent === null ? '缺失' : inspected.percent + '%'}）`}
        </p>
      ) : (
        <p className="guest-point-readout guest-point-idle" aria-hidden="true">
          点击或方向键漫游日期格检视单日收益率
        </p>
      )}
      <h3>近七日盈亏 · {card.currency}</h3>
      <dl>
        {recentSeven.map((d) => {
          const pnlTone = tone(d.pnl);
          const barPct =
            d.pnl !== null && (pnlTone === 'gain' || pnlTone === 'loss')
              ? decimalBarPercent(d.pnl, peakRecentPnl)
              : 0;
          return (
            <div
              key={d.day}
              className="guest-ledger-row"
              data-bar-tone={barPct > 0 ? pnlTone : undefined}
              style={
                barPct > 0
                  ? ({ '--bar-pct': `${barPct}%` } as CSSProperties)
                  : undefined
              }
            >
              <dt>{d.day}</dt>
              <dd data-tone={pnlTone}>
                <span>{d.pnl ?? '无数据'}</span>
                {d.pnl !== null && hasFiveWholeDigits(d.pnl) && (
                  <small className="guest-pnl-human" aria-hidden="true">
                    {formatCurrency(d.pnl, card.currency, { signed: true })}
                  </small>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </article>
  );
}
function Strategy({ trades, index }: { trades: Exit[]; index: number }) {
  const winCount = trades.filter((t) => tone(t.percent) === 'gain').length;
  const lossCount = trades.filter((t) => tone(t.percent) === 'loss').length;
  const peakTradePct = maxDecimalMagnitude(trades.map((t) => t.percent));
  return (
    <article className="guest-card">
      <div className="guest-card-head">
        <h2>匿名策略 {index + 1} · 已平仓收益率</h2>
        <div className="guest-pill-group">
          <span className="guest-currency-pill">{trades.length} 笔已平仓</span>
          {trades.length > 0 && (
            <span className="guest-win-pill" data-tone="gain">
              盈利 {winCount} 笔
            </span>
          )}
        </div>
      </div>
      <Returns
        title="按平仓日排列的逐笔收益率"
        points={trades.map((t) => ({
          label: t.opened + ' → ' + t.closed,
          percent: t.percent,
        }))}
      />
      <details>
        <summary>
          <span>开仓日、平仓日及该笔收益率</span>
          {trades.length > 0 && (
            <small className="guest-trade-summary-pill" aria-hidden="true">
              胜 {winCount} · 负 {lossCount}
            </small>
          )}
        </summary>
        <dl>
          {trades.map((t, i) => {
            const tradeTone = tone(t.percent);
            const barPct =
              tradeTone === 'gain' || tradeTone === 'loss'
                ? decimalBarPercent(t.percent, peakTradePct)
                : 0;
            return (
              <div
                key={i}
                className="guest-ledger-row"
                data-bar-tone={barPct > 0 ? tradeTone : undefined}
                style={
                  barPct > 0
                    ? ({ '--bar-pct': `${barPct}%` } as CSSProperties)
                    : undefined
                }
              >
                <dt>
                  {t.opened} → {t.closed}
                </dt>
                <dd data-tone={tradeTone}>{t.percent}%</dd>
              </div>
            );
          })}
        </dl>
      </details>
    </article>
  );
}
function Overview() {
  const client = useQueryClient();
  useEffect(() => {
    if (!window.BroadcastChannel) return;
    const notice = new BroadcastChannel(publicationChannel);
    notice.onmessage = ({ data }) => {
      if (data === 'changed')
        void client.resetQueries({ queryKey: ['guest', 'board'], exact: true });
    };
    return () => notice.close();
  }, [client]);
  const result = useQuery({
    queryKey: ['guest', 'board'],
    queryFn: ({ signal }) => readBoard(signal),
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchInterval: 30000,
  });
  if (result.isPaused)
    return <p role="status">网络离线，请恢复连接后核对公开内容。</p>;
  if (result.isPending) return <p role="status">正在读取公开内容…</p>;
  if (result.isError)
    return (
      <p role="alert">
        公开内容暂不可用。
        <button type="button" onClick={() => void result.refetch()}>
          重试
        </button>
      </p>
    );
  const data = result.data;
  return (
    <>
      <h1>收益概览</h1>
      <p>
        金额按账户原币种分别列示。日盈亏扣除出入金，日期按 UTC
        统计。横线表示缺失，零表示当日收益为零。
      </p>
      {!data.accounts.length && <p>暂无公开账户。</p>}
      <div className="guest-grid">
        {data.accounts.map((a, i) => (
          <Account key={i} index={i} card={a} />
        ))}
        {data.strategies.map((t, i) => (
          <Strategy key={i} index={i} trades={t} />
        ))}
        <article className="guest-editorial-card">
          <h2>公开 KOL 研究与战绩</h2>
          {data.kol.length ? (
            <ul className="guest-kol-list">
              {data.kol.map((post, i) => (
                <li key={i}>
                  <p>{post}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p>暂无公开内容。</p>
          )}
        </article>
        <article className="guest-editorial-card">
          <h2>未来事件</h2>
          {!data.events.length ? (
            <p>暂无已公布事件。</p>
          ) : (
            <ul className="guest-event-list">
              {data.events.map(([at, title], i) => (
                <li key={i}>
                  <time dateTime={at}>{utcStamp(at)}</time>
                  <span>{title}</span>
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>
    </>
  );
}
export function GuestBoard({ logout }: { logout?: SignOut }) {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const { pending, error, login } = useAdminLogin(
    'entry',
    logout === 'pending' || logout === 'failed',
  );
  return (
    <main className="guest">
      <header>
        <Link to="/">Fertile</Link>
        <Link to="/blog">博客</Link>
        <button
          type="button"
          disabled={pending || logout === 'pending' || logout === 'failed'}
          aria-expanded={open && logout !== 'pending' && logout !== 'failed'}
          onClick={() => setOpen(!open)}
        >
          管理
        </button>
      </header>
      {logout === 'pending' && <p role="status">正在安全退出…</p>}
      {logout === 'failed' && (
        <button type="button" onClick={() => void closeAdminSession()}>
          重试安全退出
        </button>
      )}
      {open && logout !== 'failed' && logout !== 'pending' && (
        <form className="guest-login" autoComplete="off" onSubmit={login}>
          <label>
            生产机管理密钥
            <input
              type="password"
              autoComplete="off"
              name="token"
              required
              disabled={pending}
            />
          </label>
          <button type="submit" disabled={pending}>
            登录
          </button>
          <p role="status">{pending ? '正在核对…' : error}</p>
        </form>
      )}
      <RouteErrorBoundary resetKey={location.key}>
        <Suspense fallback={<p role="status">正在读取文章…</p>}>
          <Routes>
            <Route path="/blog" element={<Blog />} />
            <Route path="/blog/:slug" element={<BlogPost />} />
            <Route path="*" element={<Overview />} />
          </Routes>
        </Suspense>
      </RouteErrorBoundary>
    </main>
  );
}

function Edit({ choices, current, etag }: Choices) {
  // A background refetch can update the available choices, but must never
  // assign its new version to a draft based on an older publication.
  const [version, setVersion] = useState(etag);
  const [accounts, setAccounts] = useState(current.accounts);
  const [kol, setKol] = useState(current.kol.join('\n'));
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || uncertain) return;
    const lines = kol
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (
      lines.length > 16 ||
      lines.some(
        (line) => [...line].length > 240 || /\p{Cc}|:\/\/|[<>]/u.test(line),
      )
    ) {
      setNotice(
        'KOL 内容最多 16 项，每项最多 240 个字符。请去掉链接、尖括号或控制字符。',
      );
      return;
    }
    if (
      Object.keys(accounts).length > 24 ||
      Object.values(accounts).some((items) => items.length > 32)
    ) {
      setNotice('最多公开 24 个账户，每个账户最多 32 项策略。');
      return;
    }
    setBusy(true);
    setNotice('正在保存…');
    try {
      const next = await publish({ accounts, kol: lines }, version);
      setVersion(next);
      setNotice('已保存公开范围。');
    } catch (error) {
      setNotice(
        requestStatus(error) === 409
          ? '公开范围已在其他页面更新，请重新核对。'
          : '未确认保存，请刷新核对，勿重复提交。',
      );
      setUncertain(true);
    } finally {
      setBusy(false);
    }
  }
  const ids = new Set([
    ...Object.keys(choices),
    ...Object.keys(current.accounts),
  ]);
  const kolLines = kol
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const longestLineChars = kolLines.reduce(
    (max, line) => Math.max(max, [...line].length),
    0,
  );
  const activeAccountCount = Object.keys(accounts).length;
  const kolOverBudget = kolLines.length > 16 || longestLineChars > 240;
  return (
    <form onSubmit={submit}>
      <div className="guest-card-head">
        <h1>公开范围</h1>
        <div className="guest-pub-meters" aria-hidden="true">
          <span className="guest-currency-pill">
            已勾选账户 {activeAccountCount} / 24
          </span>
          <span
            className="guest-pub-budget-pill"
            data-warn={kolOverBudget ? 'true' : undefined}
          >
            KOL 条目 {kolLines.length} / 16 · 最长行 {longestLineChars} / 240 字
          </span>
        </div>
      </div>
      <p>
        每个账户分别选择。启用后游客可见匿名净值、日收益率与近期盈亏。仅勾选正在运行且允许公开已平仓收益的策略。
      </p>
      <fieldset disabled={busy || uncertain}>
        {[...ids].map((id) => (
          <div key={id}>
            <label>
              <input
                type="checkbox"
                checked={Object.hasOwn(accounts, id)}
                onChange={(e) => {
                  const next = { ...accounts };
                  if (e.currentTarget.checked) next[id] = [];
                  else delete next[id];
                  setAccounts(next);
                }}
              />
              {id}
              {!Object.hasOwn(choices, id) && '（暂不可用，可取消公开）'}
            </label>
            {Object.hasOwn(accounts, id) &&
              [
                ...new Set([
                  ...(choices[id] ?? []),
                  ...(current.accounts[id] ?? []),
                ]),
              ].map((strategy) => (
                <label key={strategy} className="guest-nested">
                  <input
                    type="checkbox"
                    checked={accounts[id].includes(strategy)}
                    onChange={(e) => {
                      const active = accounts[id];
                      setAccounts({
                        ...accounts,
                        [id]: e.currentTarget.checked
                          ? [...active, strategy]
                          : active.filter((s) => s !== strategy),
                      });
                    }}
                  />
                  {strategy}
                </label>
              ))}
          </div>
        ))}
        {!ids.size && <p>暂无可发布账户。</p>}
        <label>
          可公开的 KOL 内容和战绩，每行一项，最多 16 项，每项最多 240
          个字符。请勿填写链接、账号、行情、私人资料或策略信息。
          <textarea
            rows={6}
            value={kol}
            onChange={(e) => setKol(e.currentTarget.value)}
          />
        </label>
        <button type="submit">保存公开范围</button>
      </fieldset>
      <p role="status">{notice}</p>
      {uncertain && (
        <button type="button" onClick={() => window.location.reload()}>
          重新核对公开范围
        </button>
      )}
    </form>
  );
}
export function PublicationPage() {
  const load = useQuery({
    queryKey: ['private', 'publication'],
    queryFn: ({ signal }) => readChoices(signal),
    gcTime: 0,
    retry: false,
    staleTime: 0,
  });
  return (
    <main className="guest">
      <header>
        <a href="/dashboard">返回工作台</a>
        <button type="button" onClick={() => void closeAdminSession()}>
          安全退出
        </button>
      </header>
      {load.isPending ? (
        <p>正在核对可发布项目…</p>
      ) : load.isError ? (
        <p>暂时无法读取公开范围。</p>
      ) : (
        <Edit {...load.data} />
      )}
    </main>
  );
}
