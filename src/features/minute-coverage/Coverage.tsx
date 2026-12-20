import { useLayoutEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  marketReadSignal,
  privateOptions,
  requestStatus,
} from '../../api/adminWeb';
import { marketMinuteCoverage } from '../../api/generated/sdk.gen';
import type {
  CoverageDay,
  MinuteCoverage,
} from '../../api/generated/types.gen';
import { asOf, type Change, type Query } from './model';
import { Controls } from './Controls';
import { Detail } from './Detail';
import { Grid, startingMinute, Summary } from './Grid';
import './coverage.css';

type Props = {
  query: Query;
  until: string;
  replay: boolean;
  change: Change;
  radar: string;
  heatmap?: string;
  underlying?: string;
};
function message(status?: number) {
  switch (status) {
    case 400:
      return '查询条件无效，请核对代码、日期范围和期权合约。';
    case 401:
    case 403:
      return '会话或行情展示权限不足，已隐藏数据。请重新核验管理员会话和订阅许可。';
    case 429:
      return '请求过于频繁，请稍后再试。';
    case 503:
      return '本地分钟账本不可用。请核对采集开关、账本初始化和对应的行情授权。';
    case 504:
      return '本地读取超时，请稍后重试或缩小日期范围。';
    default:
      return '暂时无法核验分钟数据，请稍后重试。';
  }
}
function same(a: MinuteCoverage, q: Query) {
  return (
    a.symbol === q.symbol &&
    (a.expiry ?? undefined) === q.expiry &&
    (a.strike ?? undefined) === q.strike &&
    (a.right ?? undefined) === q.right &&
    a.days[0]?.session_date === q.start &&
    a.days.at(-1)?.session_date === q.end
  );
}
function Dashboard({
  data,
  q,
  change,
  loading,
}: {
  data: MinuteCoverage;
  q: Query;
  change: Change;
  loading: boolean;
}) {
  const selected = data.days.find((d) => d.session_date === q.detail);
  const [cursor, setCursor] = useState<{ date: string; minute: number }>();
  if (!selected) return <p role="alert">未返回选中交易日。</p>;
  function pick(d: CoverageDay, t?: number) {
    setCursor({ date: d.session_date, minute: t ?? startingMinute(d) });
    if (q.detail !== d.session_date)
      change({ ...q, detail: d.session_date }, true);
  }
  const minute =
    cursor?.date === q.detail &&
    cursor.minute >= selected.start_minute &&
    cursor.minute < selected.start_minute + selected.minutes.length
      ? cursor.minute
      : startingMinute(selected);
  return (
    <>
      <Summary data={data} />
      <div className="mc-layout">
        <Grid
          days={data.days}
          selected={selected}
          minute={minute}
          pick={pick}
        />
        <Detail
          {...{ data, day: selected, minute, loading }}
          move={(value) => pick(selected, value)}
        />
      </div>
    </>
  );
}
export function Coverage({
  query: q,
  until,
  replay,
  change,
  radar,
  heatmap,
  underlying,
}: Props) {
  const [auto, setAuto] = useState(true);
  const realtime = q.end === until && !replay;
  const read = useQuery<MinuteCoverage, unknown>({
    queryKey: ['options-web', 'coverage', replay ? 'replay' : 'live', q],
    queryFn: async ({ signal }) =>
      replay
        ? (await import('./fixture')).sample(q)
        : (
            await marketMinuteCoverage({
              ...privateOptions,
              query: q,
              signal: marketReadSignal(signal),
            })
          ).data,
    gcTime: 0,
    retry: false,
    networkMode: replay ? 'always' : 'online',
    refetchInterval: (query) =>
      realtime &&
      auto &&
      ![400, 401, 403, 429].includes(requestStatus(query.state.error) ?? 0)
        ? 60_000
        : false,
    refetchOnReconnect: (query) =>
      !replay && ![401, 403].includes(requestStatus(query.state.error) ?? 0),
    refetchOnWindowFocus: false,
  });
  const page =
    read.isSuccess &&
    read.data &&
    same(read.data, q) &&
    read.data.detail === q.detail
      ? read.data
      : undefined;
  const status = requestStatus(read.error);
  const source = q.expiry ? 'ThetaData · 期权' : 'IBKR · 底层';
  const scope = [
    q.symbol,
    q.start,
    q.end,
    q.expiry,
    q.strike,
    q.right,
    replay,
  ].join('|');
  // Only bridge a change of detail date within this mounted, authorized
  // session. Query's "last defined data" can predate a failed request.
  const [summary, setSummary] = useState<{
    scope: string;
    overview: MinuteCoverage;
  }>();
  useLayoutEffect(() => {
    if (page)
      setSummary({ scope, overview: { ...page, detail: undefined, bars: [] } });
    else if (!read.isPending) setSummary(undefined);
    else setSummary((old) => (old?.scope === scope ? old : undefined));
  }, [page, read.isPending, scope]);
  const data =
    page ??
    (read.isPending && summary?.scope === scope ? summary.overview : undefined);
  const name = q.expiry
    ? [q.symbol, q.expiry, q.strike, q.right === 'C' ? 'Call' : 'Put'].join(
        ' · ',
      )
    : q.symbol;
  return (
    <section className="mc" aria-labelledby="mc-title">
      <header className="mc-header">
        <div>
          <div className="mc-subhead">
            <h1 id="mc-title">分钟覆盖</h1>
            <span className="mc-badge">{replay ? '合成回放' : source}</span>
          </div>
          <p className="mc-selected">
            <strong>{name}</strong> · {q.start} 至 {q.end}
          </p>
        </div>
        <nav aria-label="关联行情">
          {underlying && <Link to={underlying}>查看底层</Link>}
          {heatmap && <Link to={heatmap}>期权热力图 ↗</Link>}
          <Link to={radar}>市场雷达 ↗</Link>
        </nav>
      </header>
      <Controls
        key={'controls:' + scope}
        query={q}
        change={change}
        until={until}
      />
      <div className="mc-refresh">
        <span>
          {replay ? '合成数据，仅演示缺口与定位' : '只读本地账本'} · 1 分钟{' '}
          {data ? '· ' + asOf(data.as_of) + ' ET' : ''}
        </span>
        {!replay && (
          <div>
            {realtime && (
              <label>
                <input
                  type="checkbox"
                  checked={auto}
                  onChange={(e) => setAuto(e.target.checked)}
                />
                每分钟刷新
              </label>
            )}
            <button
              disabled={read.isFetching}
              onClick={() => void read.refetch()}
            >
              {read.isFetching
                ? '读取中…'
                : status === 401 || status === 403
                  ? '重新核验'
                  : '刷新'}
            </button>
          </div>
        )}
      </div>
      {read.isError ? (
        <p className="mc-banner" role="alert">
          {message(status)}
        </p>
      ) : data ? (
        <Dashboard
          key={scope}
          data={data}
          q={q}
          change={change}
          loading={read.isPending}
        />
      ) : (
        <p className="mc-banner" role="status">
          {read.isPaused
            ? '离线，等待重新连接。'
            : read.isPending
              ? '正在核验分钟覆盖…'
              : '返回的标的或日期与所选条件不一致。'}
        </p>
      )}
      <p className="mc-note">
        {q.expiry
          ? '按确切合约核对一分钟 OHLCV。未平仓量按日发布，逐笔和 Greeks 不参与本页覆盖统计。'
          : '仅核对美股现金交易时段。VX 需指定到期日，不含期货夜盘。指数不提供股票成交量。'}
      </p>
    </section>
  );
}
