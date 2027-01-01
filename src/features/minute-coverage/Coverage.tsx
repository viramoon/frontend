import { GapSpans } from '../../components/GapSpans';
import { useViewportTiers } from '../../hooks/useViewportTiers';
import { useLayoutEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  marketReadSignal,
  privateOptions,
  requestStatus,
} from '../../api/adminWeb';
import {
  marketMinuteCoverage,
  marketRadarWatermarks,
} from '../../api/generated/sdk.gen';
import type {
  CoverageDay,
  MinuteCoverage,
  PartitionReceiptDrilldown,
  RadarSourceWatermark,
  RadarWatermarksResponse,
} from '../../api/generated/types.gen';
import { CausalLineageBar } from '../../components/CausalLineageBar';
import { UtcTime } from '../../components/OperationsStates';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import {
  futureExpiry,
  gapSamples,
  validMarketRoot,
} from '../../domain/market/reference';
import { SymbolBadge } from '../../components/SymbolBadge';
import {
  asOf,
  coverageRequest,
  lastSession,
  type DateLimits,
  formatDueMs,
  reasons,
  validFinalSession,
  watermarkSources,
  type Change,
  type Query,
} from './model';
import { Controls } from './Controls';
import { Detail } from './Detail';
import { Grid, startingMinute, Summary } from './Grid';
import './coverage.css';

function terminalHref(path: string, search: string) {
  const [pathname, query] = path.split('?', 2);
  const replay = new URLSearchParams(query);
  for (const [key, value] of extractReplayParams(search)) {
    replay.set(key, value);
  }
  return replay.size ? `${pathname}?${replay}` : path;
}

type Props = {
  query: Query;
  limits: DateLimits;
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
  const mini = q.product === 'mini';
  return (
    a.access?.source ===
      (mini ? 'databento' : q.expiry ? 'thetadata' : 'ibkr') &&
    a.access.product ===
      (mini ? 'equs.mini' : q.expiry ? 'options' : 'underlying') &&
    (!mini || (a.asset === 'equity' && !a.watermarks)) &&
    a.symbol === q.symbol &&
    (a.expiry ?? undefined) === q.expiry &&
    (a.strike ?? undefined) === q.strike &&
    (a.right ?? undefined) === q.right &&
    a.days[0]?.session_date === q.start &&
    a.days.at(-1)?.session_date === q.end
  );
}

function WatermarksPanel({
  sources,
  partitions,
  q,
  change,
}: {
  sources: readonly RadarSourceWatermark[];
  partitions: readonly PartitionReceiptDrilldown[];
  q: Query;
  change: Change;
}) {
  const gapSymbols = [
    ...new Set(
      sources.flatMap((s) =>
        s.source === 'ib' && !q.expiry && s.gaps > 0
          ? gapSamples(s.sample_gap_symbols, true)
          : [],
      ),
    ),
  ];
  if (!sources.length && !partitions.length) return null;
  return (
    <section className="mc-summary mc-watermarks" aria-label="源水位与缺口标的">
      {gapSymbols.length > 0 && (
        <div
          className="mc-gap-symbols"
          role="group"
          aria-label="缺口标的快捷选择"
        >
          <span>缺口标的快捷选择：</span>
          {gapSymbols.map((sym) => (
            <button
              key={sym}
              type="button"
              aria-pressed={!q.expiry && q.symbol === sym}
              onClick={() =>
                change({
                  ...q,
                  symbol: sym,
                  expiry: undefined,
                  strike: undefined,
                  right: undefined,
                })
              }
            >
              {sym}
            </button>
          ))}
        </div>
      )}
      {sources.length > 0 && (
        <div className="mc-watermark-grid">
          {sources.map((src) => {
            const causes = Object.entries(src.backlog_by_cause ?? {}).filter(
              ([, n]) => n > 0,
            );
            const retryDue = formatDueMs(src.next_retry_due_ms);
            const samples = gapSamples(
              src.sample_gap_symbols,
              src.source === 'ib',
            );
            const completed = src.completed ?? 0;
            const pending = src.pending ?? 0;
            const gaps = src.gaps ?? 0;
            const blocked = src.blocked ?? 0;
            const totalParts = completed + pending + gaps + blocked;
            const tone =
              blocked > 0
                ? 'blocked'
                : gaps > 0
                  ? 'gap'
                  : pending > 0
                    ? 'pending'
                    : 'ok';
            const toneLabel =
              blocked > 0
                ? '存在受阻'
                : gaps > 0
                  ? '存在缺口'
                  : pending > 0
                    ? '回补进行中'
                    : '水位正常';
            return (
              <article
                key={src.source}
                className="mc-watermark-card"
                data-tone={tone}
              >
                <div className="mc-watermark-head">
                  <h3>{watermarkSources[src.source] ?? src.source}</h3>
                  <span
                    className="mc-watermark-pill"
                    data-tone={tone}
                    aria-hidden="true"
                  >
                    {toneLabel}
                  </span>
                </div>
                {totalParts > 0 && (
                  <div className="mc-watermark-meter" aria-hidden="true">
                    {completed > 0 && (
                      <span
                        data-part="completed"
                        style={{ flexGrow: completed }}
                      />
                    )}
                    {pending > 0 && (
                      <span data-part="pending" style={{ flexGrow: pending }} />
                    )}
                    {gaps > 0 && (
                      <span data-part="gaps" style={{ flexGrow: gaps }} />
                    )}
                    {blocked > 0 && (
                      <span data-part="blocked" style={{ flexGrow: blocked }} />
                    )}
                  </div>
                )}
                <dl>
                  <div>
                    <dt>最新数据水位</dt>
                    <dd>
                      {src.latest_data_at ? (
                        <UtcTime value={src.latest_data_at} />
                      ) : (
                        '未记录'
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>双副本归档</dt>
                    <dd>
                      {src.verified_archive_at ? (
                        <UtcTime value={src.verified_archive_at} />
                      ) : (
                        '未校验'
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>研究快照</dt>
                    <dd>
                      {src.research_snapshot_at ? (
                        <UtcTime value={src.research_snapshot_at} />
                      ) : (
                        '未发布'
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>下次重试</dt>
                    <dd>
                      {src.next_retry_at ? (
                        <UtcTime value={src.next_retry_at} />
                      ) : (
                        (retryDue ?? '无待重试')
                      )}
                    </dd>
                  </div>
                  {(src.completed !== undefined ||
                    src.pending !== undefined ||
                    src.gaps !== undefined ||
                    src.blocked !== undefined ||
                    src.archived !== undefined) && (
                    <div>
                      <dt>分区状态计数</dt>
                      <dd>
                        完成 {src.completed ?? 0} · 待处理 {src.pending ?? 0} ·
                        缺口 {src.gaps ?? 0} · 受阻 {src.blocked ?? 0} · 已归档{' '}
                        {src.archived ?? 0}
                      </dd>
                    </div>
                  )}
                  {src.gaps > 0 && (src.source !== 'ib' || !samples.length) && (
                    <div>
                      <dt>缺口样本</dt>
                      <dd>{samples.join('、') || '暂无可用样本'}</dd>
                    </div>
                  )}
                  {(src.first_day || src.last_day) && (
                    <div>
                      <dt>已见交易日跨度</dt>
                      <dd>
                        {src.first_day ?? '—'} 至 {src.last_day ?? '—'}
                      </dd>
                    </div>
                  )}
                  {src.pending_backfill_window && (
                    <div>
                      <dt>待回补窗口</dt>
                      <dd>
                        {src.pending_backfill_window.start_day} 至{' '}
                        {src.pending_backfill_window.end_day}（待回补{' '}
                        {src.pending_backfill_window.pending_sessions}{' '}
                        个交易日）
                      </dd>
                    </div>
                  )}
                  {causes.length > 0 && (
                    <div>
                      <dt>积压原因</dt>
                      <dd>
                        {causes
                          .map(
                            ([cause, n]) => `${reasons[cause] ?? cause} ${n}`,
                          )
                          .join(' · ')}
                      </dd>
                    </div>
                  )}
                </dl>
              </article>
            );
          })}
        </div>
      )}
      {partitions.length > 0 && (
        <div className="mc-partitions" role="region" aria-label="分区回执列表">
          <h3>分区回执下钻（{partitions.length} 条）</h3>
          <div className="mc-gap-symbols">
            {partitions.map((item) => (
              <button
                key={`${item.source}:${item.symbol}:${item.session_date}`}
                type="button"
                data-partition-state={
                  item.settled_sparse
                    ? 'sparse'
                    : item.archive_replicas_verified
                      ? 'verified'
                      : (item.state ?? 'pending')
                }
                aria-pressed={
                  item.symbol === q.symbol && item.session_date === q.detail
                }
                onClick={() => {
                  change({ ...q, detail: item.session_date });
                }}
              >
                {item.symbol} · {item.session_date} ·{' '}
                {item.settled_sparse
                  ? '已复核无成交稀疏日'
                  : item.archive_replicas_verified
                    ? '双副本已验'
                    : `尝试 ${item.attempt_count} 次`}
                {item.state ? ` · ${item.state}` : ''}
                {item.gap_class && !item.settled_sparse
                  ? ` (${item.gap_class})`
                  : ''}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function Dashboard({
  data,
  q,
  change,
  loading,
  partitions,
  onInspectReceipt,
  receiptPending,
}: {
  data: MinuteCoverage;
  q: Query;
  change: Change;
  loading: boolean;
  partitions: readonly PartitionReceiptDrilldown[];
  onInspectReceipt?: () => void;
  receiptPending?: boolean;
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
  const drilldown =
    partitions.find(
      (p) =>
        p.session_date === selected.session_date && p.symbol === data.symbol,
    ) ?? null;
  return (
    <>
      <Summary data={data} />
      <GapSpans
        spans={data.gap_spans}
        limit={data.days.length * 1440}
        asOf={data.as_of}
      />
      <div className="mc-layout">
        <Grid
          future={data.asset === 'future'}
          days={data.days}
          selected={selected}
          minute={minute}
          pick={pick}
        />
        <Detail
          {...{
            data,
            day: selected,
            minute,
            loading,
            drilldown,
            onInspectReceipt,
            receiptPending,
          }}
          move={(value) => pick(selected, value)}
        />
      </div>
    </>
  );
}
export function Coverage({
  query: q,
  limits,
  replay,
  change,
  radar,
  heatmap,
  underlying,
}: Props) {
  const [auto, setAuto] = useState(true);
  const { search } = useLocation();
  const viewport = useViewportTiers();
  const [watermarksRequested, setWatermarksRequested] = useState(false);
  const mini = q.product === 'mini';
  const until = lastSession(limits, q.symbol);
  const realtime = q.end === until && !replay;
  const read = useQuery<MinuteCoverage, unknown>({
    queryKey: ['options-web', 'coverage', replay ? 'replay' : 'live', q],
    queryFn: async ({ signal }) => {
      if (replay) return (await import('./fixture')).sample(q);
      const { data } = await marketMinuteCoverage({
        ...privateOptions,
        query: coverageRequest(q),
        signal: marketReadSignal(signal),
      });
      if (
        data.days.some(
          (day) => !validFinalSession(day, data.symbol, data.asset),
        )
      ) {
        throw new Error('Invalid final trading session');
      }
      if (
        data.days.some(
          (day) =>
            day.reason != null &&
            (!Object.hasOwn(reasons, day.reason) ||
              (day.reason === 'outside_lifecycle' &&
                (data.asset !== 'future' || day.state !== 'blocked'))),
        )
      )
        throw new Error('Invalid coverage reason');
      return data;
    },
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
  const watermarksQuery = useQuery<RadarWatermarksResponse, unknown>({
    queryKey: [
      'options-web',
      'radar-watermarks',
      q.symbol,
      q.start,
      q.end,
      mini ? 'mini' : q.expiry ? 'options' : 'ib',
    ],
    queryFn: async ({ signal }) =>
      (
        await marketRadarWatermarks({
          ...privateOptions,
          query: {
            source: q.expiry ? 'options' : 'ib',
            symbol: q.symbol,
            start: q.start,
            end: q.end,
            limit: 93,
          },
          signal: marketReadSignal(signal),
        })
      ).data,
    enabled: !mini && !replay && watermarksRequested,
    gcTime: 0,
    retry: false,
  });
  const page =
    read.isSuccess &&
    read.data &&
    same(read.data, q) &&
    read.data.detail === q.detail
      ? read.data
      : undefined;
  const status = requestStatus(read.error);
  const source = mini
    ? 'Databento · EQUS.MINI'
    : q.expiry
      ? 'ThetaData · 期权'
      : 'IBKR · 底层';
  const scope = [
    q.product,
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
  const sources =
    watermarksQuery.data?.sources ??
    (data?.watermarks ? [data.watermarks] : []);
  const partitions = (watermarksQuery.data?.partitions ?? []).filter(
    (p) =>
      p.source === (q.expiry ? 'options' : 'ib') &&
      p.symbol === q.symbol &&
      validMarketRoot(p.symbol) &&
      p.session_date >= q.start &&
      p.session_date <= q.end,
  );
  const name = q.expiry
    ? [q.symbol, q.expiry, q.strike, q.right === 'C' ? 'Call' : 'Put'].join(
        ' · ',
      )
    : q.symbol;
  const productKey = replay
    ? 'replay'
    : mini
      ? 'mini'
      : q.expiry
        ? 'options'
        : 'ibkr';
  return (
    <section
      {...viewport}
      className="mc"
      data-product={productKey}
      aria-labelledby="mc-title"
    >
      <header className="mc-header">
        <div>
          <div className="mc-subhead">
            <h1 id="mc-title">分钟覆盖</h1>
            <span className="mc-badge" data-product={productKey}>
              {replay ? '合成回放' : source}
            </span>
          </div>
          <p className="mc-selected">
            <strong>{name}</strong>{' '}
            <SymbolBadge instrument={q.symbol} replay={replay} menuOnly /> ·{' '}
            {q.start} 至 {q.end}
          </p>
        </div>
        <nav aria-label="关联行情">
          {underlying && <Link to={underlying}>查看底层</Link>}
          {heatmap && <Link to={heatmap}>期权热力图 ↗</Link>}
          <Link to={radar}>市场雷达 ↗</Link>
        </nav>
      </header>
      <CausalLineageBar
        ariaLabel="数据采集供给链"
        chainName="数据采集供给链"
        upstream={{
          stageLabel: '上游输入 / 来源',
          title: replay ? '合成回放样本源' : source,
          detail: mini ? '本地分钟账本与归档回执' : '外部源与三级水位',
          to: terminalHref('/settings/integrations', search),
        }}
        focus={{
          stageLabel: '当前聚焦对象',
          title: `${name} · 分钟空洞与回执`,
          detail: `${q.start} – ${q.end}`,
        }}
        downstream={{
          stageLabel: '下游消费 / 去向',
          title: '市场雷达与策略回测',
          to: radar,
          links: [
            { label: '系统恢复水位 ↗', to: terminalHref('/system', search) },
            { label: '活动告警 ↗', to: terminalHref('/alerts', search) },
          ],
        }}
      />
      <Controls
        key={'controls:' + scope}
        query={q}
        change={change}
        limits={limits}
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
            {!mini && (
              <button
                type="button"
                disabled={watermarksQuery.isFetching}
                onClick={() => {
                  if (watermarksRequested) void watermarksQuery.refetch();
                  else setWatermarksRequested(true);
                }}
              >
                {watermarksQuery.isFetching
                  ? '核对水位中…'
                  : '核对水位与分区回执'}
              </button>
            )}
            <button
              type="button"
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
      {watermarksQuery.isError && (
        <p className="mc-banner" role="alert">
          无法读取源水位与分区回执（
          {message(requestStatus(watermarksQuery.error))}）
        </p>
      )}
      {!read.isError && (sources.length > 0 || partitions.length > 0) && (
        <WatermarksPanel
          sources={sources}
          partitions={partitions}
          q={q}
          change={change}
        />
      )}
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
          partitions={partitions}
          onInspectReceipt={
            replay || mini
              ? undefined
              : () => {
                  if (watermarksRequested) void watermarksQuery.refetch();
                  else setWatermarksRequested(true);
                }
          }
          receiptPending={watermarksQuery.isFetching}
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
          : mini
            ? '按正常交易时段核对 EQUS.MINI 股票和 ETF 分钟线。成交量仅含覆盖场所的观测量。缺报不能推断为零成交。'
            : futureExpiry(q.symbol)
              ? '按实际定月合约和纽约交易日核对。代码日期是经核准的最后交易日。扩展时段从前日 18:00 起算，旧版 VX 常规时段仍从 09:30 起算。'
              : '股票按美股现金交易时段核对。指数不提供股票成交量。期货请填品种代码和经核准的最后交易日，如 ES-YYYYMMDD。'}
      </p>
    </section>
  );
}
