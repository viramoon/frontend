import {
  compareDecimals,
  decimalBarPercent,
  maxDecimalMagnitude,
} from '../../domain/decimal';
import {
  DataClassLabel,
  DetailPanelData,
} from '../../components/PanelDataClass';
import {
  includesDetailTime,
  type DetailDateRange,
} from '../../domain/market/detailRange';
import {
  DataState,
  SourceDetails,
  displayDataTime,
  type DisplayTimeZone,
} from '../../components/TerminalStates';
import {
  DepthTable,
  MarketDepth,
  ReplayBudget,
  type useMarketDepth,
  WebSubscriptionBudget,
} from './MarketDepth';
import {
  hasReading,
  marketDataTypes,
  type MarketInstrument,
  type MarketQuote,
  type MarketReading,
  type WebMarketControls,
} from '../../domain/market/marketData';
import { MarketTick } from './MarketTick';
import type { CSSProperties, ComponentProps } from 'react';

export function Change({ quote }: { quote: Partial<MarketQuote> }) {
  if (!quote.direction || !quote.change) return null;
  const direction = { 上涨: 'up', 下跌: 'down', 持平: 'flat' }[quote.direction];
  return (
    <span className={`market-change market-change--${direction}`}>
      {quote.direction} {quote.change}
    </span>
  );
}

export function Unavailable({
  kind,
  fixture = true,
}: {
  fixture?: boolean;
  kind: Exclude<MarketReading['availability'], 'ready' | 'stale'>;
}) {
  const titles = {
    denied: '无权读取行情',
    empty: fixture ? '暂无回放数据' : '暂无已采集行情',
    loading: '正在加载行情',
    unavailable: '行情暂不可用',
    disabled_by_profile: 'Binance 已由部署配置关闭',
    region_restricted: 'Binance 区域限制（HTTP 451）',
  };
  return (
    <DataState
      kind={kind === 'denied' || kind === 'loading' ? kind : 'empty'}
      title={titles[kind]}
      illustrated={kind === 'empty'}
    />
  );
}

export function MarketQuotes({
  instrument,
  reading,
  depth,
  detailRange,
  replayBudget,
  timeZone,
  replayTime,
  trading,
  web,
}: {
  instrument: MarketInstrument;
  reading: MarketReading;
  depth: ReturnType<typeof useMarketDepth>;
  detailRange: DetailDateRange;
  replayBudget?: ComponentProps<typeof ReplayBudget>;
  timeZone: DisplayTimeZone;
  replayTime?: string;
  trading: boolean;
  web?: WebMarketControls;
}) {
  const unit = instrument.quantityUnit;
  const quoteIdentity = hasReading(reading)
    ? `${reading.instrument}/${reading.venue}/${reading.product}`
    : '';
  return (
    <div className="market-quote-content">
      <h2>报价与来源</h2>
      <DataClassLabel kind="price-volume" />
      <p className="market-instrument-description">
        {hasReading(reading) ? reading.instrument : instrument.id} ·{' '}
        {instrument.name}
      </p>
      {hasReading(reading) ? (
        <>
          {reading.quote ? (
            <div className="market-quote">
              <p className="market-quote-label">
                {reading.venue} {reading.product} · 最近读数（{reading.currency}
                ）
              </p>
              {reading.quote.price !== undefined && (
                <p className="market-quote-price">
                  <MarketTick
                    as="strong"
                    key={quoteIdentity}
                    flash={reading.availability === 'ready'}
                    value={reading.quote.price}
                  />
                </p>
              )}
              <div className="market-quote-comparison">
                {web && !reading.streaming && (
                  <span className="terminal-badge">报价快照</span>
                )}
                <Change quote={reading.quote} />
                {reading.marketDataType !== undefined && (
                  <span className="terminal-badge">
                    marketDataType {reading.marketDataType} ·{' '}
                    {marketDataTypes[reading.marketDataType]}
                  </span>
                )}
              </div>
              {instrument.kind === 'l1-only' && (
                <p className="market-quote-label">SPY 仅启用美国综合 L1。</p>
              )}
              {(reading.quote.bid || reading.quote.ask) && (
                <DepthTable
                  key={quoteIdentity}
                  bids={reading.quote.bid ? [reading.quote.bid] : []}
                  asks={reading.quote.ask ? [reading.quote.ask] : []}
                  currency={reading.currency}
                  unit={unit}
                  label={web ? '场所最优报价' : 'L1 最优报价'}
                  flash={reading.availability === 'ready'}
                />
              )}
            </div>
          ) : (
            <DataState kind="empty" title="暂无最优报价" />
          )}
          <SourceDetails
            source={reading.source}
            asOf={reading.asOf}
            freshness={
              reading.availability === 'stale'
                ? 'stale'
                : reading.freshnessUnknown
                  ? 'unknown'
                  : 'current'
            }
            live={
              reading.availability === 'ready' &&
              !reading.freshnessUnknown &&
              !reading.fixture &&
              !reading.replay &&
              !reading.delay &&
              (reading.streaming || reading.marketDataType === 1)
            }
            timeZone={timeZone}
          />
          {reading.delay && (
            <p className="market-quote-label">数据延迟 {reading.delay}</p>
          )}
          {instrument.kind !== 'l1-only' && reading.book && (
            <MarketDepth
              source={reading.book}
              depth={depth}
              detailRange={detailRange}
              currency={reading.currency}
              unit={unit}
              timeZone={timeZone}
              latestPrice={reading.quote?.price}
            />
          )}
          {trading && instrument.kind !== 'l1-only' && reading.derivatives && (
            <section className="market-depth" aria-label="永续合约指标">
              <h3>永续合约指标</h3>
              <DataClassLabel kind="price-volume" />
              <dl className="market-readings">
                <dt>标记价格（{reading.currency}）</dt>
                <dd>{reading.derivatives.mark}</dd>
                <dt>资金费率</dt>
                <dd>{reading.derivatives.fundingRate}</dd>
                <dt>未平仓量（{unit}）</dt>
                <dd>{reading.derivatives.openInterest}</dd>
              </dl>
            </section>
          )}
        </>
      ) : (
        <Unavailable kind={reading.availability} fixture={!web} />
      )}
      {web ? (
        <section className="market-depth" aria-label="订阅额度与深度焦点">
          <h3>订阅额度与深度焦点</h3>
          <WebSubscriptionBudget
            quota={web.quota}
            brokerBudget={web.brokerBudget}
            readSubscriptionCoverage={web.readSubscriptionCoverage}
            readLatestProjectedEvent={web.readLatestProjectedEvent}
          />
          {web.focus !== undefined && (
            <>
              <p>当前焦点 {web.focus ?? '未设置'}</p>
              <button
                type="button"
                className="market-control"
                disabled={
                  web.busy ||
                  (web.focus !== instrument.id &&
                    (!hasReading(reading) || !reading.book?.availableFrom))
                }
                onClick={() =>
                  void web.setFocus(
                    web.focus === instrument.id ? null : instrument.id,
                  )
                }
              >
                {web.focus === instrument.id ? '清除深度焦点' : '设为深度焦点'}
              </button>
            </>
          )}
          {web.message && <p role="status">{web.message}</p>}
        </section>
      ) : (
        replayBudget && <ReplayBudget {...replayBudget} />
      )}
      {replayTime && (
        <section className="market-source-note">
          <h3>读数说明</h3>
          <p>
            合成回放基准{' '}
            <time dateTime={replayTime}>
              {displayDataTime(replayTime, timeZone)}
            </time>
          </p>
        </section>
      )}
    </div>
  );
}

export function TradePrints({
  reading: quoted,
  instrument,
  timeZone,
  detailRange,
}: {
  reading: MarketReading;
  instrument: MarketInstrument;
  timeZone: DisplayTimeZone;
  detailRange: DetailDateRange;
}) {
  if (!hasReading(quoted) || !quoted.tradesAvailableFrom) return null;
  const { tradesAvailableFrom } = quoted;
  const prints = quoted.trades?.filter(({ time }) =>
    includesDetailTime(detailRange, time, tradesAvailableFrom),
  );
  let first = prints?.[0]?.time ?? '';
  let last = first;
  for (const { time } of prints ?? []) {
    // Compare UTC timestamps without the Z suffix so fractional seconds sort naturally.
    const utc = time.slice(0, -1);
    if (utc < first.slice(0, -1)) first = time;
    if (utc > last.slice(0, -1)) last = time;
  }
  const peakQty = prints?.length
    ? maxDecimalMagnitude(prints.map((p) => p.quantity))
    : '0';
  const newestFirst =
    Boolean(prints && prints.length >= 2) &&
    prints![0].time.slice(0, -1) >
      prints![prints!.length - 1].time.slice(0, -1);
  const tones = (prints ?? []).map(({ price }, idx, arr) => {
    const prior = newestFirst ? arr[idx + 1] : arr[idx - 1];
    if (!prior) return 'flat' as const;
    const cmp = compareDecimals(price, prior.price);
    return cmp == null || cmp === 0 ? 'flat' : cmp > 0 ? 'up' : 'down';
  });
  const upTicks = tones.filter((t) => t === 'up').length;
  const downTicks = tones.filter((t) => t === 'down').length;

  return (
    <section className="market-panel market-trades" aria-label="已成交记录">
      <h2>已成交记录</h2>
      <p className="market-quote-label">
        {quoted.instrument} · {quoted.venue} {quoted.product}
        {quoted.availability === 'stale' && ' · 陈旧'}
      </p>
      <DetailPanelData availableFrom={tradesAvailableFrom} range={detailRange}>
        {quoted.tradesCoverage && (
          <p className="market-quote-label">{quoted.tradesCoverage}</p>
        )}
        {prints?.length ? (
          <>
            <p className="market-quote-label">
              样本覆盖 ·{' '}
              <time dateTime={first}>{displayDataTime(first, timeZone)}</time>
              {first !== last && (
                <>
                  {' 至 '}
                  <time dateTime={last}>{displayDataTime(last, timeZone)}</time>
                </>
              )}
            </p>
            <div className="market-trades-digest" aria-hidden="true">
              <span>共 {prints.length} 笔</span>
              <span data-tone="up">上跳 {upTicks}</span>
              <span data-tone="down">下跳 {downTicks}</span>
              <span>
                峰值量 {peakQty} {instrument.quantityUnit}
              </span>
            </div>
            <table aria-label="逐笔成交">
              <thead>
                <tr>
                  <th scope="col">成交时间</th>
                  <th scope="col">价格（{quoted.currency}）</th>
                  <th scope="col">数量（{instrument.quantityUnit}）</th>
                </tr>
              </thead>
              <tbody>
                {prints.map(({ id, time, price, quantity }, idx) => {
                  const tickTone = tones[idx];
                  const barPct = decimalBarPercent(quantity, peakQty);
                  return (
                    <tr key={id}>
                      <td>
                        <time dateTime={time}>
                          {displayDataTime(time, timeZone)}
                        </time>
                      </td>
                      <td data-tick-tone={tickTone}>{price}</td>
                      <td
                        data-qty-bar={barPct > 0 ? 'true' : undefined}
                        style={
                          barPct > 0
                            ? ({ '--bar-pct': `${barPct}%` } as CSSProperties)
                            : undefined
                        }
                      >
                        {quantity}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        ) : (
          <DataState
            kind="empty"
            title={quoted.tradesUnavailable ? '逐笔暂不可用' : '暂无逐笔成交'}
          />
        )}
      </DetailPanelData>
    </section>
  );
}
