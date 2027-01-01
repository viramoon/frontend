import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  marketReadSignal,
  privateOptions,
  requestStatus,
} from '../../api/adminWeb';
import { marketRadarAlerts } from '../../api/generated/sdk.gen';
import type {
  RadarResponse,
  RadarAlertPage,
  PrintKind,
  TakerSide,
} from '../../api/generated/types.gen';
import {
  exact,
  instant,
  kinds,
  sides,
  type RadarLink,
  type TapeFilters,
} from './model';
import { Empty, ReadState } from './Common';
import { Prints } from './Prints';

type Inputs = {
  page: RadarResponse;
  link: RadarLink;
  replay: boolean;
  auto: boolean;
  filters: TapeFilters;
  history: string[];
  setHistory: (next: string[]) => void;
  symbol?: string;
};

function choices(items: Record<string, string>) {
  return Object.entries(items).map(([k, v]) => (
    <option value={k} key={k}>
      {v}
    </option>
  ));
}
function offsetDay(day: string, n: number) {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function Filters({
  session,
  filters,
  apply,
}: {
  session: string;
  filters: TapeFilters;
  apply: (q?: TapeFilters) => void;
}) {
  const [date, setDate] = useState(filters.session_date);
  const [warning, setWarning] = useState('');
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const get = (name: string) =>
      String(data.get(name) ?? '').trim() || undefined;
    const expiry = get('expiry');
    const min = get('min');
    if (min && !/^\d{1,12}$/u.test(min)) {
      setWarning('最低金额请输入不超过 12 位的整美元数。');
      return;
    }
    if (expiry && expiry < date) {
      setWarning('到期日不能早于成交日。');
      return;
    }
    setWarning('');
    apply({
      session_date: date,
      expiry,
      min_premium: min,
      kind: get('kind') as PrintKind | undefined,
      taker: get('taker') as TakerSide | undefined,
    });
  }
  return (
    <form
      className="rd-form rd-pad"
      aria-label="期权大单筛选"
      onSubmit={submit}
      onReset={() => {
        setDate(session);
        setWarning('');
        apply();
      }}
    >
      <label>
        成交日
        <input
          type="date"
          name="date"
          min={offsetDay(session, -14)}
          max={session}
          required
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      <label>
        到期日
        <input
          type="date"
          name="expiry"
          min={date}
          defaultValue={filters.expiry}
        />
      </label>
      <label>
        类型
        <select name="kind" defaultValue={filters.kind}>
          <option value="">全部类型</option>
          {choices(kinds)}
        </select>
      </label>
      <label>
        主动方向
        <select name="taker" defaultValue={filters.taker}>
          <option value="">全部方向</option>
          {choices(sides)}
        </select>
      </label>
      <label>
        最低权利金 · USD
        <input
          type="text"
          name="min"
          defaultValue={filters.min_premium}
          inputMode="numeric"
          placeholder="整美元"
          maxLength={12}
        />
      </label>
      <button type="submit" className="rd-primary">
        筛选大单
      </button>
      <button type="reset">重置</button>
      {warning && <p role="alert">{warning}</p>}
    </form>
  );
}
export function Tape({
  page,
  link,
  symbol,
  auto,
  replay,
  filters,
  history,
  setHistory,
}: Inputs) {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(
    () => !window.matchMedia?.('(max-width: 640px)').matches,
  );
  const activeFilters = [
    filters.expiry,
    filters.kind && kinds[filters.kind],
    filters.taker && sides[filters.taker],
    filters.min_premium && '≥ $' + exact(filters.min_premium),
  ]
    .filter(Boolean)
    .join(' · ');
  const query = { ...filters, symbol, before: history.at(-1) };
  const enabled = page.theta !== 'disabled';
  const active = (q: { state: { error: unknown } }) =>
    enabled &&
    !replay &&
    auto &&
    !history.length &&
    filters.session_date === page.session &&
    ![400, 401, 403, 429].includes(requestStatus(q.state.error) ?? 0);
  const read = useQuery<RadarAlertPage>({
    queryKey: [
      'options-web',
      'radar-alerts',
      replay ? 'replay' : 'live',
      query,
    ],
    enabled,
    networkMode: replay ? 'always' : 'online',
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: active,
    refetchOnReconnect: active,
    refetchInterval: (q) =>
      active(q) ? (q.state.error ? 30_000 : 5_000) : false,
    queryFn: async ({ signal }) =>
      replay
        ? (await import('./fixture')).replayAlerts(query)
        : (
            await marketRadarAlerts({
              ...privateOptions,
              query,
              signal: marketReadSignal(signal),
            })
          ).data,
  });
  if (!enabled)
    return (
      <Empty title="期权逐笔流未启用">
        需在采集端独立授权 ThetaData
        期权逐笔流。底层实时额度不决定期权流的范围。
      </Empty>
    );
  const tape = read.isError || read.isPaused ? undefined : read.data;
  const c = tape?.coverage;
  const next = tape?.next_cursor;
  return (
    <section className="rd-panel" aria-labelledby="rd-tape">
      <div className="rd-between rd-pad">
        <h2 id="rd-tape">
          期权大单{' '}
          <small>
            {symbol ?? '全部标的'} · {filters.session_date}
          </small>
        </h2>
        <small>含池外标的与远月合约 · 仅含已观察的成交</small>
      </div>
      <details
        className="rd-filter-drawer"
        open={expanded}
        onToggle={(e) => setExpanded(e.currentTarget.open)}
      >
        <summary>筛选条件 · {activeFilters || '全部期限与方向'}</summary>
        <Filters
          session={page.session}
          filters={filters}
          apply={(q) => {
            setHistory([]);
            void navigate(link({ view: 'tape', symbol, filters: q }));
          }}
        />
      </details>
      {(history.length > 0 || filters.session_date !== page.session) && (
        <p className="rd-guide">
          正在查看历史记录，本页大单仅手动刷新。全池状态仍以当前快照为准。
        </p>
      )}
      {c && (
        <div className="rd-guide">
          <span>
            首末成交 {instant(c.first_ms)} 至 {instant(c.last_ms)} ET
          </span>
          <span>连接 {c.connections} 次</span>
          <span className={c.interruptions || c.late ? 'rd-caution' : ''}>
            中断 {c.interruptions} 次 · 迟到丢弃 {exact(c.late)} 笔
          </span>
          {filters.session_date === page.session && (
            <span>
              当日更正 {exact(page.totals.corrections)} · 无效帧{' '}
              {exact(page.totals.invalid)}
            </span>
          )}
        </div>
      )}
      {!tape ? (
        <ReadState error={read.error} offline={read.isPaused} tape />
      ) : tape.rows.length ? (
        <Prints rows={tape.rows} link={link} />
      ) : (
        <Empty title="本次筛选没有已记录的大单">
          核对成交日、采集覆盖与告警阈值。无记录不能证明没有大单。
        </Empty>
      )}
      <div className="rd-between rd-pad">
        <small>点时间展开单笔依据和对侧估算。中断期间不自动追补。</small>
        <div className="rd-inline">
          {!!history.length && (
            <>
              <button type="button" onClick={() => setHistory([])}>
                回到最新
              </button>
              <button
                type="button"
                onClick={() => setHistory(history.slice(0, -1))}
              >
                上一页
              </button>
            </>
          )}
          <span>
            第 {history.length + 1} 页
            {tape ? ' · ' + tape.rows.length + ' 条' : ''}
          </span>
          {next && (
            <button
              type="button"
              onClick={() => setHistory([...history, next])}
            >
              更早大单
            </button>
          )}
        </div>
      </div>
      <details className="rd-policy">
        <summary>如何解释成交方向与权利金</summary>
        <p>
          仅统计已收到且达到采集门槛的告警。单笔按价格、张数与乘数估算。疑似扫单是
          500
          毫秒内跨场所的同合约同向成交，金额按组筛选，张数与报价仍为触发单。单笔和聚合可能重叠。
        </p>
        <p>
          按成交价在成交前 1.5
          秒内有效买卖报价中的位置推断主动方向。靠近中间价、条件冲突、组合、拍卖或缺少报价时方向未知。对侧张数按偏移加权，不能确认做市商身份、开平仓或总
          GEX。取消和更正不回写旧告警。
        </p>
      </details>
    </section>
  );
}
