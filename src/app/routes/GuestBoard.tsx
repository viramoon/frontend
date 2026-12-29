import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { RouteErrorBoundary } from '../../components/RouteErrorBoundary';
import {
  closeAdminSession,
  type SignOut,
  openAdminSession,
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
function Returns({ points, title }: { points: Point[]; title: string }) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const values = points.map((p) =>
    p.percent === null ? null : fixed(p.percent),
  );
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
  const activePoint =
    selectedIndex !== null && points[selectedIndex]
      ? points[selectedIndex]
      : null;
  return (
    <div className="guest-curve-wrap">
      <svg
        className="guest-curve"
        role="img"
        aria-label={title}
        viewBox="0 0 480 110"
      >
        <path d="M0 55H480" stroke="var(--line)" strokeDasharray="4 4" />
        {coords.map((point, i) => {
          if (!point) return null;
          const previous = coords[i - 1];
          const selected = selectedIndex === i;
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
                onClick={() =>
                  setSelectedIndex((prev) => (prev === i ? null : i))
                }
              />
            </g>
          );
        })}
      </svg>
      {activePoint && (
        <p className="guest-point-readout" role="status">
          {`检视节点：${activePoint.label}（收益率 ${activePoint.percent === null ? '缺失' : activePoint.percent + '%'}）`}
        </p>
      )}
    </div>
  );
}
function Account({ card, index }: { card: GuestCard; index: number }) {
  const [compactHeat, setCompactHeat] = useState(false);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const inspected = selectedDay
    ? card.days.find((d) => d.day === selectedDay)
    : undefined;
  return (
    <article className="guest-card">
      <div className="guest-card-head">
        <h2>
          账户 {index + 1} · {card.currency}
        </h2>
        <span className="guest-currency-pill">{card.currency}</span>
      </div>
      <strong className="guest-amount">{card.equity}</strong>
      <p>
        含持仓市值 · 估值于 {new Date(card.valued_at).toLocaleString('zh-CN')}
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
      <div className={compactHeat ? 'guest-heat compact' : 'guest-heat'}>
        {card.days.map((day) => (
          <span
            key={day.day}
            data-tone={tone(day.percent)}
            data-selected={selectedDay === day.day ? 'true' : undefined}
            tabIndex={0}
            onClick={() =>
              setSelectedDay((prev) => (prev === day.day ? null : day.day))
            }
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                setSelectedDay((prev) => (prev === day.day ? null : day.day));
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
      {inspected && (
        <p className="guest-point-readout" role="status">
          {`检视日期：${inspected.day}（日收益 ${inspected.percent === null ? '缺失' : inspected.percent + '%'}）`}
        </p>
      )}
      <h3>近七日盈亏 · {card.currency}</h3>
      <dl>
        {card.days
          .slice(-7)
          .reverse()
          .map((d) => (
            <div key={d.day}>
              <dt>{d.day}</dt>
              <dd data-tone={tone(d.pnl)}>{d.pnl ?? '无数据'}</dd>
            </div>
          ))}
      </dl>
    </article>
  );
}
function Strategy({ trades, index }: { trades: Exit[]; index: number }) {
  return (
    <article className="guest-card">
      <div className="guest-card-head">
        <h2>匿名策略 {index + 1} · 已平仓收益率</h2>
        <span className="guest-currency-pill">{trades.length} 笔已平仓</span>
      </div>
      <Returns
        title="按平仓日排列的逐笔收益率"
        points={trades.map((t) => ({
          label: t.opened + ' → ' + t.closed,
          percent: t.percent,
        }))}
      />
      <details>
        <summary>开仓日、平仓日及该笔收益率</summary>
        <dl>
          {trades.map((t, i) => (
            <div key={i}>
              <dt>
                {t.opened} → {t.closed}
              </dt>
              <dd data-tone={tone(t.percent)}>{t.percent}%</dd>
            </div>
          ))}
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
        <button onClick={() => void result.refetch()}>重试</button>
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
        <article>
          <h2>公开 KOL 研究与战绩</h2>
          {data.kol.length ? (
            data.kol.map((post, i) => <p key={i}>{post}</p>)
          ) : (
            <p>暂无公开内容。</p>
          )}
        </article>
        <article>
          <h2>未来事件</h2>
          {!data.events.length && <p>暂无已公布事件。</p>}
          {data.events.map(([at, title], i) => (
            <p key={i}>
              <time dateTime={at}>{new Date(at).toLocaleString('zh-CN')}</time>{' '}
              · {title}
            </p>
          ))}
        </article>
      </div>
    </>
  );
}
export function GuestBoard({ logout }: { logout?: SignOut }) {
  const location = useLocation();
  const [pending, setPending] = useState(false);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || logout === 'pending' || logout === 'failed') return;
    const token = String(
      new FormData(event.currentTarget).get('token') ?? '',
    ).trim();
    event.currentTarget.reset();
    setPending(true);
    setMessage('正在核对…');
    try {
      await openAdminSession(token);
      window.location.replace('/dashboard');
    } catch {
      setPending(false);
      setMessage('管理会话未建立，请核对密钥或稍后重试。');
    }
  }
  return (
    <main className="guest">
      <header>
        <Link to="/">Fertile</Link>
        <Link to="/blog">博客</Link>
        <button
          disabled={logout === 'pending' || logout === 'failed'}
          onClick={() => setOpen(!open)}
        >
          管理
        </button>
      </header>
      {logout === 'pending' && <p role="status">正在安全退出…</p>}
      {logout === 'failed' && (
        <button onClick={() => void closeAdminSession()}>重试安全退出</button>
      )}
      {open && !pending && logout !== 'failed' && logout !== 'pending' && (
        <form autoComplete="off" onSubmit={login}>
          <label>
            生产机管理密钥
            <input type="password" autoComplete="off" name="token" required />
          </label>
          <button>登录</button>
          <p role="status">{message}</p>
        </form>
      )}
      {pending && <p role="status">正在核对…</p>}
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
  return (
    <form onSubmit={submit}>
      <h1>公开范围</h1>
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
        <button onClick={() => void closeAdminSession()}>安全退出</button>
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
