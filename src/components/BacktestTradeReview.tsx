import { useId, useMemo, useState, type ReactNode } from 'react';
import type {
  DecisionSnapshot,
  ReviewBlocked,
  ReviewFill,
  ReviewMarketState,
  ReviewTrade,
  TradeExcursion,
} from '../domain/backtestReview';
import {
  decimalBarPercent,
  decimalSign,
  decimalSubtract,
  fixedDecimal,
  maxDecimalMagnitude,
} from '../domain/decimal';
import type { ChartBar, ChartMarker } from '../domain/market/chart';
import { MarketChart } from './MarketChart';
import './backtest-trade-review.css';

const unavailable = '不可用';
const sideLabels = { buy: '买入', sell: '卖出' };
const emptyFills: readonly ReviewFill[] = [];
const emptyIds: readonly string[] = [];
const pageSize = 50;

function exact(value: string | number | null | undefined, suffix = '') {
  return value == null ? unavailable : `${value}${suffix}`;
}

function ReviewRows({
  label,
  headers,
  children,
}: {
  label: string;
  headers: readonly ReactNode[];
  children: ReactNode;
}) {
  return (
    <div
      className="backtest-review-scroll"
      role="region"
      aria-label={label}
      tabIndex={0}
    >
      <table aria-label={label} className="backtest-review-table">
        <thead>
          <tr>{headers}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function headers(labels: readonly string[]) {
  return labels.map((label) => (
    <th key={label} scope="col">
      {label}
    </th>
  ));
}

function ReviewPages({
  page,
  total,
  change,
}: {
  page: number;
  total: number;
  change: (page: number) => void;
}) {
  return total > pageSize ? (
    <div className="backtest-review-controls">
      <button
        type="button"
        disabled={page === 0}
        onClick={() => change(page - 1)}
      >
        上一页
      </button>
      <span role="status">
        {page + 1} / {Math.ceil(total / pageSize)} 页 · 共 {total} 条
      </span>
      <button
        type="button"
        disabled={(page + 1) * pageSize >= total}
        onClick={() => change(page + 1)}
      >
        下一页
      </button>
    </div>
  ) : null;
}

const tradeFields = {
  instrument: '标的',
  holdingDays: '持仓天数',
  pnl: '净盈亏',
  pnlPercent: '净盈亏率',
  mae: 'MAE',
  mfe: 'MFE',
} as const;
type TradeField = keyof typeof tradeFields;
type NumericTradeField = Exclude<TradeField, 'instrument'>;

function tradeValue(
  trade: ReviewTrade,
  field: TradeField,
  excursion?: TradeExcursion,
) {
  if (field === 'mae' || field === 'mfe') return excursion?.[field] ?? null;
  const value = trade[field];
  return value === null ? null : String(value);
}

export function RoundTripTable({
  trades,
  onSelect,
  selectedId,
  excursions,
}: {
  trades: readonly ReviewTrade[];
  onSelect: (trade: ReviewTrade) => void;
  selectedId?: string;
  excursions?: ReadonlyMap<string, TradeExcursion>;
}) {
  const [sort, setSort] = useState<{
    field: TradeField;
    direction: 'ascending' | 'descending';
  }>({ field: 'pnl', direction: 'ascending' });
  const [instrument, setInstrument] = useState('');
  const [metric, setMetric] = useState<NumericTradeField>('pnl');
  const [minimum, setMinimum] = useState('');
  const [maximum, setMaximum] = useState('');
  const [pageIndex, setPage] = useState(0);
  const id = useId();
  const min = fixedDecimal(minimum.trim());
  const max = fixedDecimal(maximum.trim());
  const invalidRange = Boolean(
    (minimum.trim() && !min) ||
      (maximum.trim() && !max) ||
      (min && max && decimalSubtract(min, max).units > 0n),
  );
  const sorted = trades
    .filter((trade) => {
      if (
        !trade.instrument
          .toLowerCase()
          .includes(instrument.trim().toLowerCase())
      )
        return false;
      if (!min && !max) return true;
      const value = tradeValue(trade, metric, excursions?.get(trade.id));
      const number = value === null ? null : fixedDecimal(value);
      return (
        number !== null &&
        (!min || decimalSubtract(number, min).units >= 0n) &&
        (!max || decimalSubtract(number, max).units <= 0n)
      );
    })
    .sort((left, right) => {
      const direction = sort.direction === 'descending' ? -1 : 1;
      if (sort.field === 'instrument') {
        return direction * left.instrument.localeCompare(right.instrument);
      }
      const a = tradeValue(left, sort.field, excursions?.get(left.id));
      const b = tradeValue(right, sort.field, excursions?.get(right.id));
      const leftValue = a === null ? null : fixedDecimal(a);
      const rightValue = b === null ? null : fixedDecimal(b);
      if (!leftValue || !rightValue)
        return Number(!leftValue) - Number(!rightValue);
      const difference = decimalSubtract(leftValue, rightValue).units;
      const order = difference < 0n ? -1 : difference > 0n ? 1 : 0;
      return direction * order;
    });
  const page = Math.min(
    pageIndex,
    Math.max(0, Math.ceil(sorted.length / pageSize) - 1),
  );
  const maxExcursionMag = useMemo(
    () =>
      maxDecimalMagnitude(
        sorted.flatMap((trade) => {
          const ex = excursions?.get(trade.id);
          return [ex?.mae ?? null, ex?.mfe ?? null];
        }),
      ),
    [sorted, excursions],
  );

  function sortHeader(field: TradeField) {
    const current = sort.field === field;
    return (
      <th
        key={field}
        scope="col"
        aria-sort={current ? sort.direction : undefined}
      >
        <button
          type="button"
          onClick={() => {
            setSort({
              field,
              direction:
                current && sort.direction === 'ascending'
                  ? 'descending'
                  : 'ascending',
            });
            setPage(0);
          }}
        >
          {tradeFields[field]}
          {current && (
            <span aria-hidden="true">
              {sort.direction === 'ascending' ? ' ↑' : ' ↓'}
            </span>
          )}
        </button>
      </th>
    );
  }

  return (
    <section className="backtest-review-block" aria-labelledby={`${id}-trades`}>
      <h4 id={`${id}-trades`}>配对交易</h4>
      <p className="job-note">
        按标的以先进先出（FIFO）配对。部分平仓分行，反手余量开启反向仓位。持仓天数按会话日期差计，手续费与滑点按成交数量分摊。净盈亏使用已计入滑点的成交价并扣除手续费。
      </p>
      <p className="job-note">
        MAE（最大浮亏）与
        MFE（最大浮盈）按日线高低点近似，非盘中逐笔。以开仓成交价为基准，使用开仓日收盘之后到平仓日收盘为止的完整日线。同一收盘开平仓时不可用。
      </p>
      {trades.length > 0 && (
        <div className="backtest-review-controls">
          <label>
            筛选标的
            <input
              type="search"
              value={instrument}
              onChange={(event) => {
                setInstrument(event.currentTarget.value);
                setPage(0);
              }}
            />
          </label>
          <label>
            范围指标
            <select
              value={metric}
              onChange={(event) => {
                setMetric(event.currentTarget.value as NumericTradeField);
                setPage(0);
              }}
            >
              {Object.entries(tradeFields)
                .filter(([field]) => field !== 'instrument')
                .map(([field, label]) => (
                  <option key={field} value={field}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
          <label>
            下限
            <input
              inputMode="decimal"
              value={minimum}
              aria-invalid={invalidRange}
              onChange={(event) => {
                setMinimum(event.currentTarget.value);
                setPage(0);
              }}
            />
          </label>
          <label>
            上限
            <input
              inputMode="decimal"
              value={maximum}
              aria-invalid={invalidRange}
              onChange={(event) => {
                setMaximum(event.currentTarget.value);
                setPage(0);
              }}
            />
          </label>
        </div>
      )}
      {invalidRange ? (
        <p role="alert">请输入有效的数值范围，下限应小于或等于上限。</p>
      ) : sorted.length === 0 ? (
        <p role="status">
          {trades.length
            ? '没有符合筛选条件的配对交易。'
            : '暂无已平仓的配对交易。'}
        </p>
      ) : (
        <>
          <ReviewRows
            label="配对交易"
            headers={[
              sortHeader('instrument'),
              ...headers(['方向', '开仓日', '平仓日', '数量']),
              sortHeader('holdingDays'),
              sortHeader('pnl'),
              sortHeader('pnlPercent'),
              ...headers(['手续费与滑点合计']),
              sortHeader('mae'),
              sortHeader('mfe'),
            ]}
          >
            {sorted
              .slice(page * pageSize, (page + 1) * pageSize)
              .map((trade) => {
                const excursion = excursions?.get(trade.id);
                const selected = selectedId === trade.id;
                const pnlSign = decimalSign(trade.pnl);
                const pnlTone =
                  pnlSign === 1 ? 'up' : pnlSign === -1 ? 'down' : undefined;
                return (
                  <tr key={trade.id} data-selected={selected || undefined}>
                    <td>
                      <button
                        type="button"
                        aria-pressed={selected}
                        aria-label={`定位交易 ${trade.instrument} ${trade.entry.session} 至 ${trade.exit.session}，数量 ${trade.quantity}`}
                        onClick={() => onSelect(trade)}
                      >
                        {trade.instrument}
                      </button>
                    </td>
                    <td>{trade.direction === 'long' ? '多头' : '空头'}</td>
                    <td>
                      <time dateTime={trade.entry.session}>
                        {trade.entry.session}
                      </time>
                    </td>
                    <td>
                      <time dateTime={trade.exit.session}>
                        {trade.exit.session}
                      </time>
                    </td>
                    <td>{trade.quantity}</td>
                    <td>{trade.holdingDays}</td>
                    <td data-pnl-tone={pnlTone}>{exact(trade.pnl)}</td>
                    <td data-pnl-tone={pnlTone}>
                      {exact(trade.pnlPercent, '%')}
                    </td>
                    <td>
                      {exact(trade.totalCost)}
                      <small className="backtest-review-cost">
                        手续费 {exact(trade.fee)} · 滑点 {exact(trade.slippage)}
                      </small>
                    </td>
                    <td>
                      <span className="backtest-excursion-cell">
                        <span>{exact(excursion?.mae, '%')}</span>
                        {excursion?.mae != null && (
                          <span
                            className="backtest-excursion-bar"
                            aria-hidden="true"
                          >
                            <span
                              data-kind="mae"
                              style={{
                                width: `${decimalBarPercent(excursion.mae, maxExcursionMag)}%`,
                              }}
                            />
                          </span>
                        )}
                      </span>
                    </td>
                    <td>
                      <span className="backtest-excursion-cell">
                        <span>{exact(excursion?.mfe, '%')}</span>
                        {excursion?.mfe != null && (
                          <span
                            className="backtest-excursion-bar"
                            aria-hidden="true"
                          >
                            <span
                              data-kind="mfe"
                              style={{
                                width: `${decimalBarPercent(excursion.mfe, maxExcursionMag)}%`,
                              }}
                            />
                          </span>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
          </ReviewRows>
          <ReviewPages page={page} total={sorted.length} change={setPage} />
        </>
      )}
    </section>
  );
}

export function ReviewFillsTable({
  fills,
  selectedId,
  onSelect,
}: {
  fills: readonly ReviewFill[];
  selectedId?: string;
  onSelect?: (fill: ReviewFill) => void;
}) {
  if (!fills.length) return <p role="status">暂无模拟成交。</p>;
  return (
    <ReviewRows
      label="全量模拟成交"
      headers={headers([
        '标的',
        '信号日',
        '成交日',
        '方向',
        '成交数量',
        '成交价',
        '手续费',
        '滑点成本',
      ])}
    >
      {fills.map((fill) => (
        <tr key={fill.id} data-selected={selectedId === fill.id || undefined}>
          <td>
            {onSelect ? (
              <button
                type="button"
                aria-pressed={selectedId === fill.id}
                aria-label={`定位成交 ${fill.instrument} ${fill.session} ${sideLabels[fill.side]}，数量 ${fill.quantity}`}
                onClick={() => onSelect(fill)}
              >
                {fill.instrument}
              </button>
            ) : (
              fill.instrument
            )}
          </td>
          <td>{exact(fill.snapshot?.signalSession)}</td>
          <td>
            <time dateTime={fill.session}>{fill.session}</time>
          </td>
          <td>{sideLabels[fill.side]}</td>
          <td>{fill.quantity}</td>
          <td>{fill.price}</td>
          <td>{exact(fill.fee)}</td>
          <td>{exact(fill.slippage)}</td>
        </tr>
      ))}
    </ReviewRows>
  );
}

export function BlockedOrdersTable({
  orders,
  reason,
  onReasonChange,
}: {
  orders: readonly ReviewBlocked[];
  reason?: string;
  onReasonChange?: (reason: string) => void;
}) {
  const [localReason, setLocalReason] = useState('');
  const [pageIndex, setPage] = useState(0);
  const current = reason ?? localReason;
  const reasons = [...new Set(orders.map((order) => order.reason))].sort();
  const shown = current
    ? orders.filter((order) => order.reason === current)
    : orders;
  const page = Math.min(
    pageIndex,
    Math.max(0, Math.ceil(shown.length / pageSize) - 1),
  );
  if (!orders.length) return <p role="status">暂无被阻止或削减的订单。</p>;
  return (
    <div className="backtest-review-block">
      <div className="backtest-review-controls">
        <label>
          筛选订单原因
          <select
            value={current}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setLocalReason(value);
              setPage(0);
              onReasonChange?.(value);
            }}
          >
            <option value="">全部原因</option>
            {reasons.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      </div>
      {shown.length ? (
        <>
          <ReviewRows
            label="被阻止或削减的订单"
            headers={headers([
              '标的',
              '信号日',
              '执行日',
              '状态',
              '原因',
              '请求数量',
              '成交数量',
              '可用成交量',
              '资金缺口',
            ])}
          >
            {shown
              .slice(page * pageSize, (page + 1) * pageSize)
              .map((order) => (
                <tr key={order.id}>
                  <td>{order.instrument}</td>
                  <td>{exact(order.signalSession)}</td>
                  <td>{exact(order.session)}</td>
                  <td>{order.status === 'reduced' ? '削减' : '阻止'}</td>
                  <td>
                    <code>{order.reason}</code>
                  </td>
                  <td>{exact(order.requestedQuantity)}</td>
                  <td>{exact(order.filledQuantity)}</td>
                  <td>{exact(order.availableVolume)}</td>
                  <td>{exact(order.cashShortfall)}</td>
                </tr>
              ))}
          </ReviewRows>
          <ReviewPages page={page} total={shown.length} change={setPage} />
        </>
      ) : (
        <p role="status">没有符合该原因的订单。</p>
      )}
    </div>
  );
}

function SnapshotReadings({
  entries,
}: {
  entries: readonly (readonly [string, string | null | undefined])[];
}) {
  return (
    <dl className="backtest-review-readings">
      {entries.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{exact(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function signalEntries(
  snapshot: Pick<
    DecisionSnapshot,
    | 'signalSession'
    | 'signalAt'
    | 'signalClosePrice'
    | 'targetQuantity'
    | 'requestedQuantity'
    | 'filledQuantity'
    | 'reason'
    | 'indicators'
    | 'factorRank'
  >,
) {
  const indicators = Object.entries(snapshot.indicators ?? {});
  return [
    ['信号日', snapshot.signalSession],
    ['信号时刻', snapshot.signalAt],
    ['信号日收盘价', snapshot.signalClosePrice],
    ['目标数量', snapshot.targetQuantity],
    ['请求数量', snapshot.requestedQuantity],
    ['实际成交数量', snapshot.filledQuantity],
    ['信号触发、拦截或削减原因', snapshot.reason],
    ['因子排名', snapshot.factorRank],
    ...(indicators.length
      ? indicators.map(([key, value]) => [`指标 ${key}`, value] as const)
      : [['指标读数', null] as const]),
  ] as const;
}

export function DecisionSnapshotDetail({
  fill,
  title = '成交决策快照',
}: {
  fill: ReviewFill;
  title?: string;
}) {
  const { snapshot } = fill;
  return (
    <section className="backtest-review-block" aria-label={title}>
      <h4>{title}</h4>
      <p className="job-note">
        {fill.instrument} · {fill.session} · {sideLabels[fill.side]} · 订单{' '}
        {exact(fill.orderId)}
      </p>
      {snapshot ? (
        <>
          <SnapshotReadings
            entries={[
              ...signalEntries(snapshot),
              ['成交会话收盘价', snapshot.closePrice],
              ['成交价', snapshot.executionPrice],
              ['手续费', snapshot.commission],
              ['滑点成本', snapshot.slippageCost],
              ['目标权重', snapshot.targetWeight],
            ]}
          />
          {snapshot.claims.map((claim, index) => (
            <details key={`${claim.recipe}-${index}`}>
              <summary>子策略 {claim.recipe}</summary>
              <SnapshotReadings entries={signalEntries(claim)} />
            </details>
          ))}
        </>
      ) : (
        <p role="status">此笔成交的决策快照不可用。</p>
      )}
    </section>
  );
}

export function reviewMarkers(
  fills: readonly ReviewFill[],
  bars: readonly ChartBar[],
  selectedIds: readonly string[] = [],
): ChartMarker[] {
  const bySession = new Map(
    bars.map((bar) => [bar.time.slice(0, 10), bar.time]),
  );
  const selected = new Set(selectedIds);
  return fills.flatMap((fill) => {
    const barTime = bySession.get(fill.session);
    if (!barTime) return [];
    const highlighted = selected.has(fill.id);
    const time =
      fill.executedAt && Number.isFinite(Date.parse(fill.executedAt))
        ? fill.executedAt
        : fill.session;
    return [
      {
        id: fill.id,
        time,
        barTime,
        label: `${sideLabels[fill.side]}${highlighted ? '（已选）' : ''}`,
        side: fill.side,
        price: fill.price,
        quantity: fill.quantity,
        highlighted,
      },
    ];
  });
}

const marketMessages = {
  idle: '选择成交或配对交易以查看日线回放。',
  loading: '正在读取回测日线…',
  offline: '离线时无法读取回测日线。',
  denied: '当前会话无权读取此回测日线。',
  legacy: '旧作业未保留可复盘的日线。',
  source_denied: '数据源许可不允许在复盘中展示日线。',
  missing: '所选区间没有可用的回测日线。',
  error: '读取回测日线失败。',
};

export function ReviewMarketChart({
  instrument,
  currency,
  quantityUnit,
  state,
  fills = emptyFills,
  selectedIds = emptyIds,
  retry,
}: {
  instrument: string;
  currency: string;
  quantityUnit?: string;
  state: ReviewMarketState;
  fills?: readonly ReviewFill[];
  selectedIds?: readonly string[];
  retry?: () => void;
}) {
  const bars = state.kind === 'ready' ? state.bars : undefined;
  const markers = useMemo(
    () =>
      bars &&
      reviewMarkers(
        fills.filter((fill) => fill.instrument === instrument),
        bars,
        selectedIds,
      ),
    [bars, fills, instrument, selectedIds],
  );
  const focusTime = markers?.find(
    ({ id }) => id === selectedIds.at(-1),
  )?.barTime;
  if (state.kind !== 'ready') {
    return (
      <div className="backtest-review-block">
        <p
          role={
            state.kind === 'error' || state.kind === 'denied'
              ? 'alert'
              : 'status'
          }
        >
          {marketMessages[state.kind]}
        </p>
        {state.kind === 'error' && retry && (
          <button type="button" onClick={retry}>
            重新读取 K 线
          </button>
        )}
      </div>
    );
  }
  if (!state.bars.length) return <p role="status">{marketMessages.missing}</p>;
  return (
    <div className="backtest-review-block">
      <MarketChart
        bars={state.bars}
        instrument={instrument}
        currency={currency}
        quantityUnit={quantityUnit}
        markers={markers}
        focusTime={focusTime}
      />
      {state.source && <p className="job-note">回测数据源 {state.source}</p>}
    </div>
  );
}
