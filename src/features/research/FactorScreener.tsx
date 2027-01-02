import { useViewportTiers } from '../../hooks/useViewportTiers';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAdminSession } from '../../hooks/useAdminProduct';
import { requestStatus, recheckAdminSession } from '../../api/adminWeb';
import { HistogramReadings } from '../../components/ResearchReadings';
import { SymbolBadge } from '../../components/SymbolBadge';
import { useSymbolActions } from '../../components/symbolActions';
import {
  decimalBarPercent,
  decimalSign,
  formatCurrency,
  formatStat,
  maxDecimalMagnitude,
  signedDecimalDelta,
} from '../../domain/decimal';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import { watchlistLimit } from '../../domain/market/watchlist';
import { formatUserFacingError } from '../../domain/userFacingErrors';
import {
  researchNetworkMode,
  type Factor,
  type FactorLeaderboardItem,
  type FactorRankRow,
  type FactorScreenerSnapshot,
  type ResearchAdapter,
} from '../../domain/research/adapter';
import {
  objectRefHref,
  sameObjectRef,
  type ObjectRefView,
  reviewStateLabels,
} from '../../domain/research/lineage';
import { compareDecimals } from './reviewMath';
import './factor-screener.css';

function replayHref(path: string, search: string) {
  const active = extractReplayParams(search);
  if (!active.size) return path;
  const [beforeHash, hash] = path.split('#', 2);
  const [pathname, query] = beforeHash.split('?', 2);
  const params = new URLSearchParams(query);
  for (const [key, value] of active) params.set(key, value);
  return `${pathname}?${params}${hash !== undefined ? `#${hash}` : ''}`;
}

export const factorKey = ({ id, version }: Factor) => `${id}@${version}`;
const freshnessLabel = { fresh: '新鲜', stale: '陈旧', unknown: '时效未知' };
const columns = [
  { key: 'rank', label: '排名' },
  { key: 'instrument', label: '标的' },
  { key: 'value', label: '因子原值' },
  { key: 'percentile', label: '百分位' },
  { key: 'return5dPercent', label: '近 5 日' },
  { key: 'return20dPercent', label: '近 20 日' },
  { key: 'tradedValue', label: '成交额' },
] as const;
type SortKey = (typeof columns)[number]['key'];
type Sort = { key: SortKey; direction: 'ascending' | 'descending' };

type LeaderboardSortKey =
  | 'rank'
  | 'rankIc'
  | 'icir'
  | 'netReturn'
  | 'turnover'
  | 'maxPairwiseCorr';

type LeaderboardSort = {
  key: LeaderboardSortKey;
  direction: 'ascending' | 'descending';
};

function compareLeaderboardItems(
  left: FactorLeaderboardItem,
  right: FactorLeaderboardItem,
  sort: LeaderboardSort,
) {
  const order = sort.direction === 'ascending' ? 1 : -1;
  if (sort.key === 'rank') return order * (left.rank - right.rank);
  const a = left[sort.key];
  const b = right[sort.key];
  if (a === null) return b === null ? left.rank - right.rank : 1;
  if (b === null) return -1;
  const cmp = compareDecimals(a, b);
  return cmp ? order * cmp : left.rank - right.rank;
}

function compareRows(left: FactorRankRow, right: FactorRankRow, sort: Sort) {
  const { key, direction } = sort;
  const order = direction === 'ascending' ? 1 : -1;
  if (key === 'rank') return order * (left.rank - right.rank);
  if (key === 'instrument')
    return order * left.instrument.localeCompare(right.instrument);
  const a = left[key];
  const b = right[key];
  if (a === null) return b === null ? left.rank - right.rank : 1;
  if (b === null) return -1;
  const comparison = compareDecimals(a, b);
  return comparison ? order * comparison : left.rank - right.rank;
}

type VersionSelection = {
  factors: readonly Factor[];
  selected?: Factor;
  choose: (key: string) => void;
};

export function FactorVersion({ factors, selected, choose }: VersionSelection) {
  return (
    <div className="research-form">
      <label>
        因子版本
        <select
          value={selected ? factorKey(selected) : ''}
          disabled={!factors.length}
          onChange={(event) => choose(event.target.value)}
        >
          {!selected && (
            <option value="" disabled>
              {factors.length ? '请选择可用版本' : '暂无因子版本'}
            </option>
          )}
          {factors.map((factor) => (
            <option key={factorKey(factor)} value={factorKey(factor)}>
              {factor.title} · {factor.version}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

const leaderboardColumns: readonly {
  key: LeaderboardSortKey;
  label: string;
}[] = [
  { key: 'rank', label: '排名' },
  { key: 'rankIc', label: 'Rank IC' },
  { key: 'icir', label: 'ICIR' },
  { key: 'netReturn', label: '费后净收益' },
  { key: 'turnover', label: '换手率' },
  { key: 'maxPairwiseCorr', label: '最大相关性' },
];

function MetricBarCell({
  value,
  maxMag,
  signed = true,
  showRaw = true,
}: {
  value: string | null;
  maxMag: string;
  signed?: boolean;
  showRaw?: boolean;
}) {
  if (value === null) return <code>未提供</code>;
  const sign = decimalSign(value);
  const human = formatStat(value, 4);
  const hasDistinctRaw = human !== value;
  const tone = signed
    ? sign === 1
      ? 'up'
      : sign === -1
        ? 'down'
        : undefined
    : undefined;
  return (
    <div className="factor-lb-metric">
      {hasDistinctRaw ? (
        <strong className="factor-lb-human" data-return={tone} title={value}>
          {human}
        </strong>
      ) : (
        <code className="factor-lb-human" data-return={tone}>
          {value}
        </code>
      )}
      <span className="factor-micro-bar" aria-hidden="true">
        <span
          data-sign={
            signed
              ? sign === 1
                ? 'up'
                : sign === -1
                  ? 'down'
                  : 'flat'
              : 'neutral'
          }
          style={{ width: `${decimalBarPercent(value, maxMag)}%` }}
        />
      </span>
      {showRaw && hasDistinctRaw && (
        <code className="factor-lb-raw" title={value}>
          {value}
        </code>
      )}
    </div>
  );
}

function NotionalBoundBadge({ raw }: { raw: string }) {
  const human = formatCurrency(raw);
  const distinct = human !== raw;
  return (
    <>
      <code>{raw}</code>
      {distinct && (
        <small className="factor-lb-notional-human">（{human}）</small>
      )}
    </>
  );
}

function FactorLeaderboard({
  items,
  replay,
}: {
  items: readonly FactorLeaderboardItem[];
  replay: boolean;
}) {
  const { search } = useLocation();
  const [sort, setSort] = useState<LeaderboardSort>({
    key: 'rank',
    direction: 'ascending',
  });
  const [showRaw, setShowRaw] = useState(true);

  function toggleSort(key: LeaderboardSortKey) {
    const defaultDirection =
      key === 'rank' || key === 'turnover' || key === 'maxPairwiseCorr'
        ? 'ascending'
        : 'descending';
    if (sort.key !== key) {
      setSort({ key, direction: defaultDirection });
      return;
    }
    setSort({
      key,
      direction: sort.direction === 'ascending' ? 'descending' : 'ascending',
    });
  }

  const sortedItems = [...items].sort((a, b) =>
    compareLeaderboardItems(a, b, sort),
  );
  const maxIc = maxDecimalMagnitude(items.map((i) => i.rankIc));
  const maxIcir = maxDecimalMagnitude(items.map((i) => i.icir));
  const maxNet = maxDecimalMagnitude(items.map((i) => i.netReturn));
  const maxTurn = maxDecimalMagnitude(items.map((i) => i.turnover));
  const maxCorr = maxDecimalMagnitude(items.map((i) => i.maxPairwiseCorr));
  const hasLongDecimals = items.some((i) =>
    [i.rankIc, i.icir, i.netReturn, i.turnover, i.maxPairwiseCorr].some(
      (v) => v !== null && formatStat(v, 4) !== v,
    ),
  );

  const renderSortHeader = (key: LeaderboardSortKey, label: string) => (
    <th
      key={key}
      scope="col"
      aria-sort={sort.key === key ? sort.direction : undefined}
    >
      <button type="button" onClick={() => toggleSort(key)}>
        {label}
        {sort.key === key && (
          <span aria-hidden="true">
            {sort.direction === 'ascending' ? ' ↑' : ' ↓'}
          </span>
        )}
      </button>
    </th>
  );

  return (
    <div className="factor-lb-section">
      {hasLongDecimals && (
        <div className="factor-lb-headbar">
          <span>主读数统一收敛为 4 位统计量纲，次行保留原始十进制审计精度</span>
          <button
            type="button"
            className="factor-lb-raw-toggle"
            aria-pressed={!showRaw}
            onClick={() => setShowRaw((prev) => !prev)}
          >
            {showRaw ? '隐藏原值次行' : '显示原值次行'}
          </button>
        </div>
      )}
      <div
        className="result-table-wrap"
        role="region"
        aria-label="因子综合评价排行"
        tabIndex={0}
      >
        <table
          className="result-table factor-rank-table"
          aria-label="已发布因子综合评价排行"
        >
          <caption>已发布因子横截面综合排行（保留十进制精确值）</caption>
          <thead>
            <tr>
              {renderSortHeader('rank', leaderboardColumns[0].label)}
              <th scope="col">因子与 ObjectRef 版本摘要</th>
              <th scope="col">审核状态</th>
              {leaderboardColumns
                .slice(1)
                .map((col) => renderSortHeader(col.key, col.label))}
              <th scope="col">样本窗与适用边界</th>
              <th scope="col">血缘</th>
            </tr>
          </thead>
          <tbody>
            {sortedItems.map((item) => {
              const feeDrag = signedDecimalDelta(
                item.netReturn,
                item.grossReturn,
              );
              const hasExtraBounds =
                item.coverageRatio !== null ||
                item.grossReturn !== null ||
                item.applicabilityBounds.minLiquidityNotional !== null ||
                item.applicabilityBounds.maxCapacityNotional !== null ||
                item.applicabilityBounds.regimeNotes.length > 0;
              return (
                <tr
                  key={`${item.objectRef.kind}:${item.objectRef.id}@${item.objectRef.version}#${item.objectRef.digest}`}
                >
                  <td>{item.rank}</td>
                  <th scope="row">
                    <div>
                      <strong>{item.title}</strong>
                    </div>
                    <div>
                      <code>
                        {item.objectRef.kind}:{item.objectRef.id}@
                        {item.objectRef.version}
                      </code>
                    </div>
                    <div>
                      <small>
                        <code
                          className="factor-digest-code"
                          title={item.objectRef.digest}
                        >
                          {item.objectRef.digest}
                        </code>
                      </small>
                    </div>
                  </th>
                  <td>
                    {reviewStateLabels[item.reviewState] ?? item.reviewState}
                  </td>
                  <td>
                    <MetricBarCell
                      value={item.rankIc}
                      maxMag={maxIc}
                      showRaw={showRaw}
                    />
                  </td>
                  <td>
                    <MetricBarCell
                      value={item.icir}
                      maxMag={maxIcir}
                      showRaw={showRaw}
                    />
                  </td>
                  <td>
                    <MetricBarCell
                      value={item.netReturn}
                      maxMag={maxNet}
                      showRaw={showRaw}
                    />
                  </td>
                  <td>
                    <MetricBarCell
                      value={item.turnover}
                      maxMag={maxTurn}
                      signed={false}
                      showRaw={showRaw}
                    />
                  </td>
                  <td>
                    <MetricBarCell
                      value={item.maxPairwiseCorr}
                      maxMag={maxCorr}
                      signed={false}
                      showRaw={showRaw}
                    />
                  </td>
                  <td className="factor-lb-bounds-cell">
                    <div>
                      {item.datasetWindow.start} 至 {item.datasetWindow.end} ·{' '}
                      {item.applicabilityBounds.universeId}（
                      {item.applicabilityBounds.horizonBars} 柱）
                    </div>
                    {hasExtraBounds && (
                      <div className="factor-lb-bounds-sub">
                        {item.coverageRatio !== null && (
                          <span>
                            覆盖率 <code>{item.coverageRatio}</code>
                          </span>
                        )}
                        {item.grossReturn !== null && (
                          <span>
                            费前 <code>{item.grossReturn}</code>
                            {feeDrag ? `（费蚀 ${feeDrag.text}）` : ''}
                          </span>
                        )}
                        {item.applicabilityBounds.minLiquidityNotional !==
                          null && (
                          <span>
                            流动性 ≥{' '}
                            <NotionalBoundBadge
                              raw={
                                item.applicabilityBounds.minLiquidityNotional
                              }
                            />
                          </span>
                        )}
                        {item.applicabilityBounds.maxCapacityNotional !==
                          null && (
                          <span>
                            容量 ≤{' '}
                            <NotionalBoundBadge
                              raw={item.applicabilityBounds.maxCapacityNotional}
                            />
                          </span>
                        )}
                        {item.applicabilityBounds.regimeNotes.length > 0 && (
                          <span className="factor-lb-regime">
                            {item.applicabilityBounds.regimeNotes.join(' · ')}
                          </span>
                        )}
                      </div>
                    )}
                  </td>
                  <td>
                    <Link
                      to={replayHref(
                        objectRefHref(item.objectRef, 'factors', { replay }),
                        search,
                      )}
                    >
                      查看全血缘
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function FactorScreener({
  adapter,
  factors,
  selected,
  publication,
  choose,
}: VersionSelection & {
  adapter: ResearchAdapter;
  publication?: ObjectRefView | null;
}) {
  const viewport = useViewportTiers();
  const session = useAdminSession();
  const client = useQueryClient();
  const [revoked, revoke] = useState(false);
  const [published, choosePublished] = useState<ObjectRefView>();
  const standalone = publication !== undefined && adapter.source === 'web';
  const selection = standalone
    ? (published ?? publication)
    : selected
      ? { id: selected.id, version: selected.version }
      : undefined;
  const canQuery = Boolean(
    !revoked && selection !== undefined && adapter.factorScreener,
  );
  const snapshot = useQuery({
    networkMode: researchNetworkMode(adapter.source),
    gcTime: adapter.source === 'web' ? 0 : undefined,
    queryKey: [
      'research',
      adapter.source,
      'factor-screener',
      session?.generation,
      selection,
    ],
    queryFn: ({ signal }) =>
      selection !== undefined && adapter.factorScreener
        ? adapter.factorScreener(selection, signal)
        : Promise.resolve(null),
    enabled: canQuery,
    retry: false,
  });

  const deniedAccess = () => {
    revoke(true);
    client.removeQueries({
      queryKey: [
        'research',
        adapter.source,
        'factor-screener',
        session?.generation,
      ],
    });
    recheckAdminSession();
  };
  const ranking = snapshot.data?.leaderboard;
  const current = snapshot.data?.publication?.objectRef;
  const status = requestStatus(snapshot.error);
  const denied = status === 401 || status === 403;

  return (
    <section
      {...viewport}
      className="backtest-panel research-stack factor-screener"
      aria-labelledby="factor-screener-title"
    >
      <h2 id="factor-screener-title">因子筛选与排行</h2>
      {!standalone ? (
        <FactorVersion factors={factors} selected={selected} choose={choose} />
      ) : (
        <p>可按完整版本和摘要单独查看已发布的排行与标的明细。</p>
      )}
      {!adapter.factorScreener && (
        <p className="job-note" role="status">
          排行不可用。当前只发布了因子目录和评价，尚未提供可读取的最新横截面排名。
        </p>
      )}
      {revoked && (
        <p role="alert">当前许可无法读取排行和截面，已撤下先前内容。</p>
      )}
      {canQuery && (
        <>
          {standalone && !snapshot.isError && current && ranking && (
            <label>
              已发布排行版本
              <select
                aria-label="已发布排行版本"
                value={ranking.findIndex((item) =>
                  sameObjectRef(item.objectRef, current),
                )}
                onChange={(event) =>
                  choosePublished(
                    ranking[event.currentTarget.selectedIndex]?.objectRef,
                  )
                }
              >
                {ranking.map((item, i) => (
                  <option key={i} value={i}>
                    {item.title} · {item.objectRef.kind} · {item.objectRef.id}@
                    {item.objectRef.version}
                  </option>
                ))}
              </select>
            </label>
          )}
          {snapshot.isPending && <p role="status">正在读取因子截面…</p>}
          {snapshot.isError && (
            <div className="job-message" role="alert">
              <p>
                {denied ? '没有权限读取此因子截面。' : '因子截面读取失败。'}
              </p>
              {!denied && (
                <button type="button" onClick={() => void snapshot.refetch()}>
                  重新读取
                </button>
              )}
            </div>
          )}
          {!snapshot.isError && snapshot.data === null && (
            <p className="job-note" role="status">
              该因子版本暂无已发布截面。
            </p>
          )}
          {!snapshot.isError && snapshot.data && (
            <>
              {snapshot.data.leaderboard &&
                snapshot.data.leaderboard.length > 0 && (
                  <FactorLeaderboard
                    items={snapshot.data.leaderboard}
                    replay={adapter.source === 'fixture'}
                  />
                )}
              <ScreenerResults
                key={JSON.stringify([
                  session?.generation,
                  selected && factorKey(selected),
                  snapshot.data.asOf,
                  snapshot.data.publication,
                ])}
                read={adapter.factorUniverse}
                onDenied={deniedAccess}
                snapshot={snapshot.data}
                replay={adapter.source === 'fixture'}
              />
            </>
          )}
        </>
      )}
    </section>
  );
}

function ScreenerResults({
  snapshot,
  replay,
  read,
  onDenied,
}: {
  snapshot: FactorScreenerSnapshot;
  replay: boolean;
  read: ResearchAdapter['factorUniverse'];
  onDenied: () => void;
}) {
  const session = useAdminSession();
  const [requested, request] = useState(false);
  const [universeId, setUniverseId] = useState('');
  const [minimum, setMinimum] = useState('');
  const [excludeStale, setExcludeStale] = useState(false);
  const [positiveOnly, setPositiveOnly] = useState(false);
  const [sort, setSort] = useState<Sort>({
    key: 'rank',
    direction: 'ascending',
  });
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    text: string;
    failure?: boolean;
  }>();
  const { addToWatchlist } = useSymbolActions();

  const { universes, publication } = snapshot;
  const header = universes.find(({ id }) => id === universeId) ?? universes[0];
  const separate = !!(publication && read && header && !header.rows.length);
  const detail = useQuery({
    queryKey: [
      'research',
      'web',
      'factor-screener',
      session?.generation,
      'universe',
      publication,
      header?.id,
    ],
    enabled: separate && requested,
    queryFn: async ({ signal }) => {
      if (!publication || !read || !header) throw new Error('缺少截面依据。');
      try {
        const result = await read(publication, header, signal);
        signal.throwIfAborted();
        return result;
      } catch (error) {
        const status = requestStatus(error);
        if (!signal.aborted && (status === 401 || status === 403)) onDenied();
        throw error;
      }
    },
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const loaded =
    separate && requested && detail.isSuccess && detail.isFetchedAfterMount;
  const universe = loaded && detail.data ? detail.data : header;
  const pending = separate && (!loaded || detail.data === null);
  const threshold = minimum.trim();
  const validMinimum =
    threshold === '' || /^[0-9]+(?:\.[0-9]+)?$/.test(threshold);
  const rows = validMinimum
    ? (universe?.rows ?? [])
        .filter(
          (row) =>
            (!threshold ||
              (row.tradedValue !== null &&
                (compareDecimals(row.tradedValue, threshold) ?? -1) >= 0)) &&
            (!excludeStale || row.freshness !== 'stale') &&
            (!positiveOnly ||
              (row.value !== null && compareDecimals(row.value, '0') === 1)),
        )
        .sort((left, right) => compareRows(left, right, sort))
    : [];
  const instruments = [...new Set(rows.map(({ instrument }) => instrument))];

  function changeSort(key: SortKey) {
    const defaultDirection =
      key === 'rank' || key === 'instrument' ? 'ascending' : 'descending';
    if (sort.key !== key) {
      setSort({ key, direction: defaultDirection });
      return;
    }
    setSort({
      key,
      direction: sort.direction === 'ascending' ? 'descending' : 'ascending',
    });
  }

  async function save() {
    setFeedback(undefined);
    setBusy(true);
    try {
      const notice = await addToWatchlist(instruments);
      setFeedback({
        text: notice || `已同步 ${instruments.length} 个标的到默认自选。`,
      });
    } catch (error) {
      setFeedback({
        text: formatUserFacingError(error, {
          fallback: '自选同步失败，请稍后重试。',
        }),
        failure: true,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="factor-screener-source">
        <span>
          截面时间 <time dateTime={snapshot.asOf}>{snapshot.asOf}</time>
        </span>
        <span data-freshness={snapshot.freshness}>
          {freshnessLabel[snapshot.freshness]}
        </span>
      </div>
      {!universe ? (
        <p className="job-note" role="status">
          此截面未提供标的池。
        </p>
      ) : (
        <>
          <div className="research-form factor-filters">
            <label>
              标的池
              <select
                value={universe.id}
                onChange={(event) => {
                  request(false);
                  setFeedback(undefined);
                  setUniverseId(event.target.value);
                  setMinimum('');
                }}
              >
                {universes.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              最小成交额
              {universe.tradedValueCurrency
                ? `（${universe.tradedValueCurrency}）`
                : ''}
              <input
                inputMode="decimal"
                value={minimum}
                placeholder="不限"
                aria-invalid={!validMinimum}
                aria-describedby={
                  validMinimum ? undefined : 'factor-minimum-error'
                }
                disabled={!universe.tradedValueCurrency}
                onChange={(event) => setMinimum(event.target.value)}
              />
            </label>
            <div className="factor-toggles">
              <label>
                <input
                  type="checkbox"
                  checked={excludeStale}
                  onChange={(event) => setExcludeStale(event.target.checked)}
                />{' '}
                排除陈旧行情
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={positiveOnly}
                  onChange={(event) => setPositiveOnly(event.target.checked)}
                />{' '}
                仅看正向信号
              </label>
            </div>
          </div>
          {!validMinimum && (
            <p className="job-note" id="factor-minimum-error" role="alert">
              请输入大于或等于零的十进制金额。
            </p>
          )}
          {pending && (
            <div className="factor-rank-toolbar" data-universe={header.id}>
              {detail.isError && (
                <p role="alert">无法核对该标的池的排行明细，保留已读排行。</p>
              )}
              {loaded && (
                <p role="status">当前快照未提供此标的池的独立明细。</p>
              )}
              <button
                type="button"
                disabled={detail.isFetching}
                onClick={() =>
                  requested ? void detail.refetch() : request(true)
                }
              >
                {detail.isFetching
                  ? '正在读取标的明细…'
                  : requested
                    ? '重试读取标的明细'
                    : '读取标的明细'}
              </button>
            </div>
          )}
          <div className="factor-rank-toolbar">
            {!pending && (
              <span>
                {rows.length} / {universe.rows.length} 个标的
              </span>
            )}
            <button
              type="button"
              disabled={
                busy ||
                instruments.length === 0 ||
                instruments.length > watchlistLimit
              }
              onClick={() => void save()}
            >
              {busy ? '正在同步…' : '批量加入默认自选'}
            </button>
          </div>
          {instruments.length > watchlistLimit && (
            <p className="job-note" role="status">
              默认自选最多可保存 {watchlistLimit} 个标的。请缩小筛选范围。
            </p>
          )}
          {feedback && (
            <p role={feedback.failure ? 'alert' : 'status'}>{feedback.text}</p>
          )}
          {universe.histogramBins && (
            <details key={universe.id}>
              <summary>全截面分布（筛选前）</summary>
              <HistogramReadings
                label={universe.label + '全截面分布'}
                bins={universe.histogramBins}
              />
            </details>
          )}
          {rows.length > 0 ? (
            <>
              {(() => {
                let posCount = 0;
                let negCount = 0;
                let freshCount = 0;
                let staleCount = 0;
                for (const row of rows) {
                  const s = decimalSign(row.value);
                  if (s === 1) posCount++;
                  else if (s === -1) negCount++;
                  if (row.freshness === 'fresh') freshCount++;
                  else if (row.freshness === 'stale') staleCount++;
                }
                return (
                  <div className="factor-screener-digest" aria-hidden="true">
                    <span data-tone="up">正向信号 {posCount}</span>
                    <span data-tone="down">负向信号 {negCount}</span>
                    <span>新鲜行情 {freshCount}</span>
                    {staleCount > 0 && (
                      <span data-tone="warn">陈旧行情 {staleCount}</span>
                    )}
                    {posCount + negCount > 0 && (
                      <span className="factor-screener-balance">
                        {posCount > 0 && (
                          <i data-tone="up" style={{ flexGrow: posCount }} />
                        )}
                        {negCount > 0 && (
                          <i data-tone="down" style={{ flexGrow: negCount }} />
                        )}
                      </span>
                    )}
                  </div>
                );
              })()}
              <RankTable
                rows={rows}
                sort={sort}
                onSort={changeSort}
                currency={universe.tradedValueCurrency}
                replay={replay}
              />
            </>
          ) : (
            validMinimum &&
            !pending && (
              <p className="job-note" role="status">
                {universe.rows.length
                  ? '没有标的符合所选条件。'
                  : '此标的池的已发布截面没有排行记录。'}
              </p>
            )
          )}
        </>
      )}
    </>
  );
}

function RankTable({
  rows,
  sort,
  onSort,
  currency,
  replay,
}: {
  rows: readonly FactorRankRow[];
  sort: Sort;
  onSort: (key: SortKey) => void;
  currency: string | null;
  replay: boolean;
}) {
  return (
    <div
      className="result-table-wrap"
      role="region"
      aria-label="因子横截面排行"
      tabIndex={0}
    >
      <table
        className="result-table factor-rank-table"
        aria-label="已发布因子排行"
      >
        <thead>
          <tr>
            {columns.map(({ key, label }) => (
              <th
                key={key}
                scope="col"
                aria-sort={sort.key === key ? sort.direction : undefined}
              >
                <button type="button" onClick={() => onSort(key)}>
                  {label}
                  {key === 'tradedValue' && currency && `（${currency}）`}
                  {sort.key === key && (
                    <span aria-hidden="true">
                      {sort.direction === 'ascending' ? ' ↑' : ' ↓'}
                    </span>
                  )}
                </button>
              </th>
            ))}
            <th scope="col">行情状态</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.instrument}>
              <td>{row.rank}</td>
              <th scope="row">
                <SymbolBadge instrument={row.instrument} replay={replay} />
              </th>
              <td>{row.value ?? missing}</td>
              <td>
                <Percentile value={row.percentile} />
              </td>
              <td>
                <ReturnValue value={row.return5dPercent} />
              </td>
              <td>
                <ReturnValue value={row.return20dPercent} />
              </td>
              <td>{row.tradedValue ?? missing}</td>
              <td data-freshness={row.freshness}>
                {freshnessLabel[row.freshness]}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const missing = '未提供';

function Percentile({ value }: { value: string | null }) {
  if (
    value === null ||
    !/^[0-9]+(?:\.[0-9]+)?$/.test(value) ||
    compareDecimals(value, '100') === 1
  )
    return missing;
  return (
    <span className="factor-percentile">
      <span className="factor-percentile-track" aria-hidden="true">
        <span style={{ width: `${value}%` }} />
      </span>
      <span>{value}%</span>
    </span>
  );
}

function ReturnValue({ value }: { value: string | null }) {
  if (value === null) return missing;
  const change = compareDecimals(value, '0');
  return (
    <span
      data-return={change === 1 ? 'up' : change === -1 ? 'down' : undefined}
    >
      {value}%
    </span>
  );
}
