import { useMemo, useState, useSyncExternalStore } from 'react';
import { DetailPanelData } from '../../components/PanelDataClass';
import {
  decimalDivide,
  decimalSubtract,
  fixedDecimal,
  fixedText,
  formatBps,
} from '../../domain/decimal';
import { formatUserFacingError } from '../../domain/userFacingErrors';
import {
  includesDetailTime,
  type DetailDateRange,
} from '../../domain/market/detailRange';
import {
  DataState,
  displayDataTime,
  type DisplayTimeZone,
} from '../../components/TerminalStates';
import type {
  BookSource,
  BrokerLineBudget,
  Level,
  ReplaySubscriptionBudget,
  WebMarketControls,
} from '../../domain/market/marketData';
import { MarketTick } from './MarketTick';
import {
  applyBookEvent,
  waitingForBook,
  type BookEvent,
  type BookState,
} from '../../domain/market/orderBook';
import { OrderBookLadder, type DepthMeasure } from './OrderBookLadder';

function createBookStore(source?: BookSource) {
  let state: BookState = waitingForBook;
  let step = 0;
  let publish = () => {};
  function receive(event: BookEvent | BookState) {
    state =
      event.kind === 'waiting' || event.kind === 'current'
        ? event
        : applyBookEvent(state, event);
    publish();
  }
  return {
    subscribe(listener: () => void) {
      publish = listener;
      state = waitingForBook;
      step = 0;
      let active = true;
      const unsubscribe = source?.subscribe((event) => {
        if (active) receive(event);
      });
      return () => {
        active = false;
        publish = () => {};
        unsubscribe?.();
      };
    },
    getSnapshot: () => state,
    advance() {
      const event = source?.replay?.[step];
      if (event) {
        step += 1;
        receive(event);
      }
    },
    nextReplay: () => source?.replay?.[step]?.kind,
  };
}

export function useMarketDepth(source?: BookSource) {
  const store = useMemo(() => createBookStore(source), [source]);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return { state, advance: store.advance, next: store.nextReplay() };
}

function computeL1SpreadInfo(
  bids: readonly Level[],
  asks: readonly Level[],
): { spreadText: string; bpsText: string | null } | null {
  if (bids.length === 0 || asks.length === 0) return null;
  const bid = fixedDecimal(bids[0].price);
  const ask = fixedDecimal(asks[0].price);
  if (!bid || !ask || bid.units <= 0n) return null;
  const diff = decimalSubtract(ask, bid);
  if (diff.units < 0n) return null;
  const spreadText = fixedText(diff);
  const bpsFixed = decimalDivide(diff, bid, 6, 4);
  return {
    spreadText,
    bpsText: bpsFixed ? formatBps(fixedText(bpsFixed)) : null,
  };
}

export function DepthTable({
  bids,
  asks,
  currency,
  unit,
  label,
  flash,
}: {
  bids: readonly Level[];
  asks: readonly Level[];
  currency: string;
  unit: string;
  label: string;
  flash: boolean;
}) {
  const l1Spread = computeL1SpreadInfo(bids, asks);
  return (
    <>
      <table aria-label={label}>
        <thead>
          <tr>
            <th scope="col">方向</th>
            <th scope="col">价格（{currency}）</th>
            <th scope="col">数量（{unit}）</th>
          </tr>
        </thead>
        <tbody>
          {(['bid', 'ask'] as const).map((side) =>
            (side === 'bid' ? bids : asks).map(({ price, quantity }, index) => (
              <tr key={`${side}/${index}`}>
                <th scope="row">
                  {side === 'bid' ? '买' : '卖'} {index + 1}
                </th>
                <td>
                  <MarketTick value={price} flash={flash} />
                </td>
                <td>
                  <MarketTick value={quantity} flash={flash} />
                </td>
              </tr>
            )),
          )}
        </tbody>
      </table>
      {l1Spread && (
        <p className="market-l1-spread" aria-hidden="true">
          <span>
            价差 {l1Spread.spreadText} {currency}
          </span>
          {l1Spread.bpsText && <span>{l1Spread.bpsText}</span>}
        </p>
      )}
    </>
  );
}

export function MarketDepth({
  source,
  depth,
  currency,
  unit,
  timeZone,
  detailRange,
  latestPrice,
}: {
  source: BookSource;
  depth: ReturnType<typeof useMarketDepth>;
  currency: string;
  unit: string;
  timeZone: DisplayTimeZone;
  detailRange: DetailDateRange;
  latestPrice?: string;
}) {
  const [measure, setMeasure] = useState<DepthMeasure>('quantity');
  const { availableFrom } = source;
  if (!availableFrom) return null;

  const { state, advance, next } = depth;
  const inRange =
    state.kind === 'current' &&
    includesDetailTime(detailRange, state.asOf, availableFrom);
  return (
    <section className="market-depth market-order-book" aria-label="盘口深度">
      <h3>盘口深度</h3>
      <p>
        {source.instrument} · {source.venue} 场所深度
      </p>
      <DetailPanelData availableFrom={availableFrom} range={detailRange}>
        <div className="market-book-status" aria-live="polite">
          {state.kind === 'current' ? (
            inRange ? (
              <p>
                已返回买 {state.bids.length} 档 / 卖 {state.asks.length} 档 ·
                已同步
              </p>
            ) : (
              <DataState kind="empty" title="该区间没有返回盘口快照" />
            )
          ) : (
            <DataState
              kind="stale"
              title={state.reason}
              detail="当前盘口档位已隐藏。"
            />
          )}
        </div>
        {inRange && (
          <>
            <p>
              样本覆盖 · 当前快照{' '}
              <time dateTime={state.asOf}>
                {displayDataTime(state.asOf, timeZone)}
              </time>{' '}
              · 盘口时效 {source.timeliness}
            </p>
            {state.bids.length + state.asks.length > 0 ? (
              <OrderBookLadder
                bids={state.bids}
                asks={state.asks}
                latestPrice={latestPrice}
                currency={currency}
                unit={unit}
                measure={measure}
                setMeasure={setMeasure}
              />
            ) : (
              <p className="market-book-empty">快照为空</p>
            )}
          </>
        )}
        {next && (
          <button type="button" className="market-control" onClick={advance}>
            {next === 'snapshot'
              ? '回放恢复快照'
              : state.kind === 'current'
                ? '回放盘口断序'
                : '回放后续增量'}
          </button>
        )}
        {source.coverage && <p>{source.coverage}</p>}
      </DetailPanelData>
    </section>
  );
}

export function MarketBudget({
  budget,
}: {
  budget?: BrokerLineBudget | 'unavailable';
}) {
  if (budget === undefined) return <p>正在读取券商线路额度</p>;
  if (budget === 'unavailable') return <p>券商线路额度待接入</p>;
  const partsSum =
    Math.max(0, budget.stocks) +
    Math.max(0, budget.hotOptions) +
    Math.max(0, budget.rotating) +
    Math.max(0, budget.reserve);
  return (
    <>
      <p>IBKR L1 预算 {budget.total} 行</p>
      {partsSum > 0 && (
        <div className="market-budget-bar" aria-hidden="true">
          {budget.stocks > 0 && (
            <span data-part="stocks" style={{ flexGrow: budget.stocks }} />
          )}
          {budget.hotOptions > 0 && (
            <span data-part="hot" style={{ flexGrow: budget.hotOptions }} />
          )}
          {budget.rotating > 0 && (
            <span data-part="rotating" style={{ flexGrow: budget.rotating }} />
          )}
          {budget.reserve > 0 && (
            <span data-part="reserve" style={{ flexGrow: budget.reserve }} />
          )}
        </div>
      )}
      <p>
        股票常驻 {budget.stocks} · 热点期权 {budget.hotOptions} · 期权轮换{' '}
        {budget.rotating} · 余量 {budget.reserve}
      </p>
      {budget.phase && (
        <p>
          调度阶段 {budget.phase} · 期权发现
          {budget.discoveryComplete ? '已完成' : '进行中'} · 已确认期权{' '}
          {budget.confirmedOptions ?? 0} / 已观测 {budget.observedOptions ?? 0}
        </p>
      )}
    </>
  );
}

export function WebSubscriptionBudget({
  quota,
  brokerBudget,
  readSubscriptionCoverage,
  readLatestProjectedEvent,
}: Pick<
  WebMarketControls,
  | 'quota'
  | 'brokerBudget'
  | 'readSubscriptionCoverage'
  | 'readLatestProjectedEvent'
>) {
  const [conIdInput, setConIdInput] = useState('');
  const [covStart, setCovStart] = useState('2026-11-02T14:30:00Z');
  const [covEnd, setCovEnd] = useState('2026-11-02T15:30:00Z');
  const [covLoading, setCovLoading] = useState(false);
  const [covError, setCovError] = useState('');
  const [covData, setCovData] = useState<Awaited<
    ReturnType<NonNullable<WebMarketControls['readSubscriptionCoverage']>>
  > | null>(null);

  const [projSource, setProjSource] = useState('ibkr');
  const [projProduct, setProjProduct] = useState('us_equities_l1');
  const [projChannel, setProjChannel] = useState('trades');
  const [projInstrument, setProjInstrument] = useState('SPY.ARCA');
  const [projEpoch, setProjEpoch] = useState('1');
  const [projSeq, setProjSeq] = useState('1');
  const [projLoading, setProjLoading] = useState(false);
  const [projError, setProjError] = useState('');
  const [projData, setProjData] = useState<Awaited<
    ReturnType<NonNullable<WebMarketControls['readLatestProjectedEvent']>>
  > | null>(null);

  const [probesOpen, setProbesOpen] = useState(false);

  return (
    <>
      {quota ? (
        <>
          <p>
            Web 订阅 {quota.active}/{quota.limit} · 可用 {quota.available}
          </p>
          {quota.limit > 0 && (
            <div className="market-quota-meter" aria-hidden="true">
              <span
                data-warn={quota.available === 0 ? 'true' : undefined}
                style={{
                  width: `${Math.max(
                    0,
                    Math.min(
                      100,
                      Math.round((quota.active * 100) / quota.limit),
                    ),
                  )}%`,
                }}
              />
            </div>
          )}
        </>
      ) : (
        <p>暂无 Web 订阅额度读数</p>
      )}
      <MarketBudget budget={brokerBudget} />
      {(readSubscriptionCoverage || readLatestProjectedEvent) && (
        <details className="market-subscription-probes" open={probesOpen}>
          <summary
            onClick={(event) => {
              event.preventDefault();
              setProbesOpen((prev) => !prev);
            }}
          >
            覆盖对账与投影探针
          </summary>
          {probesOpen && readSubscriptionCoverage && (
            <form
              className="market-study-form"
              onSubmit={(event) => {
                event.preventDefault();
                const parsed = Number(conIdInput.trim());
                if (!Number.isInteger(parsed) || parsed <= 0) {
                  setCovError('请输入正整数期权 ConId');
                  return;
                }
                setCovLoading(true);
                setCovError('');
                void readSubscriptionCoverage({
                  conId: parsed,
                  start: covStart.trim(),
                  end: covEnd.trim(),
                })
                  .then((res) => setCovData(res))
                  .catch((err: unknown) =>
                    setCovError(
                      formatUserFacingError(err, {
                        fallback: '无法读取订阅覆盖，请刷新后重试。',
                      }),
                    ),
                  )
                  .finally(() => setCovLoading(false));
              }}
            >
              <label className="market-field-label">
                单合约 OPRA 覆盖 ConId
                <input
                  aria-label="覆盖对账 ConId"
                  value={conIdInput}
                  onChange={(event) => setConIdInput(event.currentTarget.value)}
                />
              </label>
              <label className="market-field-label">
                覆盖起始 UTC
                <input
                  aria-label="覆盖起始 UTC"
                  value={covStart}
                  onChange={(event) => setCovStart(event.currentTarget.value)}
                />
              </label>
              <label className="market-field-label">
                覆盖结束 UTC
                <input
                  aria-label="覆盖结束 UTC"
                  value={covEnd}
                  onChange={(event) => setCovEnd(event.currentTarget.value)}
                />
              </label>
              <button
                type="submit"
                className="market-control"
                disabled={covLoading || !conIdInput.trim()}
              >
                {covLoading ? '核对中…' : '核对单合约覆盖'}
              </button>
              {covError && <p role="alert">{covError}</p>}
              {covData && (
                <p role="status">
                  ConId #{covData.conId} · 已覆盖 {covData.covered.length} 段 ·
                  未覆盖 {covData.uncovered.length} 段 · 未知{' '}
                  {covData.unknown.length} 段
                  {covData.lastObservedAt
                    ? ` · 最近观测 ${covData.lastObservedAt}`
                    : ''}
                </p>
              )}
            </form>
          )}
          {probesOpen && readLatestProjectedEvent && (
            <form
              className="market-study-form"
              onSubmit={(event) => {
                event.preventDefault();
                setProjLoading(true);
                setProjError('');
                void readLatestProjectedEvent({
                  source: projSource.trim(),
                  product: projProduct.trim(),
                  channel: projChannel.trim(),
                  instrumentId: projInstrument.trim(),
                  epoch: projEpoch.trim(),
                  seq: projSeq.trim(),
                })
                  .then((res) => setProjData(res))
                  .catch((err: unknown) =>
                    setProjError(
                      formatUserFacingError(err, {
                        fallback: '无法读取投影事件，请刷新后重试。',
                      }),
                    ),
                  )
                  .finally(() => setProjLoading(false));
              }}
            >
              <label className="market-field-label">
                投影来源
                <input
                  aria-label="投影探针 source"
                  value={projSource}
                  onChange={(event) => setProjSource(event.currentTarget.value)}
                />
              </label>
              <label className="market-field-label">
                投影产品
                <input
                  aria-label="投影探针 product"
                  value={projProduct}
                  onChange={(event) =>
                    setProjProduct(event.currentTarget.value)
                  }
                />
              </label>
              <label className="market-field-label">
                投影通道 (channel)
                <input
                  aria-label="投影探针 channel"
                  value={projChannel}
                  onChange={(event) =>
                    setProjChannel(event.currentTarget.value)
                  }
                />
              </label>
              <label className="market-field-label">
                投影标的 (instrument_id)
                <input
                  aria-label="投影探针标的"
                  value={projInstrument}
                  onChange={(event) =>
                    setProjInstrument(event.currentTarget.value)
                  }
                />
              </label>
              <label className="market-field-label">
                Epoch / Seq
                <input
                  aria-label="投影探针 epoch"
                  value={projEpoch}
                  onChange={(event) => setProjEpoch(event.currentTarget.value)}
                />
              </label>
              <label className="market-field-label">
                序号 (seq)
                <input
                  aria-label="投影探针 seq"
                  value={projSeq}
                  onChange={(event) => setProjSeq(event.currentTarget.value)}
                />
              </label>
              <button
                type="submit"
                className="market-control"
                disabled={projLoading}
              >
                {projLoading ? '探测中…' : '探测最新投影记录'}
              </button>
              {projError && <p role="alert">{projError}</p>}
              {projData && (
                <p role="status">
                  已投影至 seq={projData.projectedThrough} · 记录 epoch=
                  {projData.epoch}/seq={projData.seq} ({projData.eventKind}) ·
                  观测 {projData.asOf}
                </p>
              )}
            </form>
          )}
        </details>
      )}
    </>
  );
}

export function ReplayBudget({
  budget,
  pinned,
  follow,
  eligible,
  togglePin,
}: {
  budget: ReplaySubscriptionBudget;
  pinned: readonly string[];
  follow: string | null;
  eligible?: string;
  togglePin: () => void;
}) {
  const selectedPinned = !!eligible && pinned.includes(eligible);
  const full = pinned.length >= budget.pinnedDepth;
  return (
    <section className="market-depth" aria-label="模拟额度">
      <h3>模拟额度</h3>
      <MarketBudget budget={budget} />
      <p>
        Nasdaq 固定 {pinned.length}/{budget.pinnedDepth} ·{' '}
        {pinned.join('、') || '空闲'}
      </p>
      <p>
        Nasdaq 跟随 {follow ? 1 : 0}/{budget.followingDepth} ·{' '}
        {follow ?? '空闲'}
      </p>
      {eligible && (
        <button
          type="button"
          className="market-control"
          onClick={togglePin}
          disabled={!selectedPinned && full}
        >
          {selectedPinned ? '取消固定 Nasdaq 深度' : '固定 Nasdaq 深度'}
        </button>
      )}
      {eligible && !selectedPinned && full && (
        <p>固定名额已满，当前标的使用跟随名额。</p>
      )}
    </section>
  );
}
