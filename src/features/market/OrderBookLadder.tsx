import { memo, useMemo, type CSSProperties } from 'react';
import { bookDecimal, type Level } from '../../domain/market/orderBook';
import { MarketTick } from './MarketTick';
import './order-book.css';

export type DepthMeasure = 'quantity' | 'cumulative';

function decimalPlaces(value: string) {
  const point = value.indexOf('.');
  return point < 0 ? 0 : value.length - point - 1;
}

function exactText(value: bigint, places: number) {
  if (!places) return value.toString();
  const sign = value < 0n ? '-' : '';
  const digits = (value < 0n ? -value : value)
    .toString()
    .padStart(places + 1, '0');
  return `${sign}${digits.slice(0, -places)}.${digits.slice(-places)}`;
}

function quantityPlaces(levels: readonly Level[]) {
  return levels.reduce(
    (max, level) => Math.max(max, decimalPlaces(level.quantity)),
    0,
  );
}

// BookState stores each side in validated best-first order. Accumulate in
// that order, then reverse only the visual placement of the ask rows.
function ladderRows(levels: readonly Level[], places: number) {
  let cumulative = 0n;
  return levels.map(({ price, quantity }, index) => {
    const quantityKey = bookDecimal(quantity, places);
    cumulative += quantityKey;
    return { price, quantity, quantityKey, cumulative, rank: index + 1 };
  });
}

function barLength(value: bigint, maximum: bigint) {
  if (value <= 0n || maximum === 0n) return '0%';
  return `max(1px, ${exactText((value * 10_000n) / maximum, 2)}%)`;
}

const LadderRow = memo(function LadderRow({
  side,
  rank,
  price,
  quantity,
  amount,
  maximum,
  cumulativePlaces,
}: Level & {
  side: 'bid' | 'ask';
  rank: number;
  amount: bigint;
  maximum: bigint;
  cumulativePlaces?: number;
}) {
  return (
    <tr
      data-side={side}
      style={{ '--book-depth': barLength(amount, maximum) } as CSSProperties}
    >
      <th scope="row">
        {side === 'bid' ? '买' : '卖'} {rank}
      </th>
      <td>
        <MarketTick value={price} />
      </td>
      <td>
        <MarketTick value={quantity} />
      </td>
      {cumulativePlaces !== undefined && (
        <td>
          <MarketTick value={exactText(amount, cumulativePlaces)} />
        </td>
      )}
    </tr>
  );
});

export function OrderBookLadder({
  bids,
  asks,
  latestPrice,
  currency,
  unit,
  measure,
  setMeasure,
}: {
  bids: readonly Level[];
  asks: readonly Level[];
  latestPrice?: string;
  currency: string;
  unit: string;
  measure: DepthMeasure;
  setMeasure: (measure: DepthMeasure) => void;
}) {
  const bidPlaces = useMemo(() => quantityPlaces(bids), [bids]);
  const askPlaces = useMemo(() => quantityPlaces(asks), [asks]);
  const places = Math.max(bidPlaces, askPlaces);
  const bidRows = useMemo(() => ladderRows(bids, places), [bids, places]);
  const askRows = useMemo(() => ladderRows(asks, places), [asks, places]);
  const bestBid = bidRows[0]?.price;
  const bestAsk = askRows[0]?.price;
  const spreadPlaces = Math.max(
    decimalPlaces(bestBid ?? ''),
    decimalPlaces(bestAsk ?? ''),
  );
  const cumulative = measure === 'cumulative';
  const bidTotal = bidRows.at(-1)?.cumulative ?? 0n;
  const askTotal = askRows.at(-1)?.cumulative ?? 0n;
  const totalDepth = bidTotal + askTotal;
  const bidSharePct =
    totalDepth > 0n
      ? exactText((bidTotal * 10_000n + totalDepth / 2n) / totalDepth, 2)
      : undefined;
  const askSharePct =
    totalDepth > 0n
      ? exactText((askTotal * 10_000n + totalDepth / 2n) / totalDepth, 2)
      : undefined;

  const spreadUnits =
    bestBid !== undefined && bestAsk !== undefined
      ? bookDecimal(bestAsk, spreadPlaces) - bookDecimal(bestBid, spreadPlaces)
      : undefined;
  const midDoubleUnits =
    bestBid !== undefined && bestAsk !== undefined
      ? bookDecimal(bestAsk, spreadPlaces) + bookDecimal(bestBid, spreadPlaces)
      : 0n;
  const spread =
    spreadUnits !== undefined
      ? exactText(spreadUnits, spreadPlaces)
      : undefined;
  const spreadBps = useMemo(() => {
    if (spreadUnits === undefined || spreadUnits < 0n || midDoubleUnits <= 0n) {
      return undefined;
    }
    if (spreadUnits === 0n) return '0.00 bps';
    const scaled =
      (spreadUnits * 2n * 1_000_000n + midDoubleUnits / 2n) / midDoubleUnits;
    return scaled === 0n ? '<0.01 bps' : `${exactText(scaled, 2)} bps`;
  }, [midDoubleUnits, spreadUnits]);

  const currencySuffix = ` ${currency}`;
  const valueKey = cumulative ? 'cumulative' : 'quantityKey';
  const maximum = [...bidRows, ...askRows].reduce(
    (max, row) => (row[valueKey] > max ? row[valueKey] : max),
    0n,
  );

  function renderRows(
    rows: ReturnType<typeof ladderRows>,
    side: 'bid' | 'ask',
  ) {
    return rows.map((row) => (
      <LadderRow
        key={row.rank}
        side={side}
        rank={row.rank}
        price={row.price}
        quantity={row.quantity}
        amount={row[valueKey]}
        maximum={maximum}
        cumulativePlaces={cumulative ? places : undefined}
      />
    ));
  }

  return (
    <>
      <div className="market-book-mode" role="group" aria-label="深度显示口径">
        {(
          [
            ['quantity', '单档数量'],
            ['cumulative', '累计深度'],
          ] as const
        ).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            aria-pressed={measure === mode}
            onClick={() => setMeasure(mode)}
          >
            {label}
          </button>
        ))}
      </div>
      {bidSharePct !== undefined && askSharePct !== undefined && (
        <div className="market-book-imbalance" aria-hidden="true">
          <div className="market-book-imbalance-labels">
            <span data-side="bid">买盘占比 {bidSharePct}%</span>
            <span data-side="ask">卖盘占比 {askSharePct}%</span>
          </div>
          <div className="market-book-imbalance-track">
            <span
              className="market-book-imbalance-bid"
              style={{ width: `${bidSharePct}%` }}
            />
            <span
              className="market-book-imbalance-ask"
              style={{ width: `${askSharePct}%` }}
            />
          </div>
        </div>
      )}
      <div
        className="market-book-scroll"
        role="region"
        aria-label="盘口价阶"
        tabIndex={0}
      >
        <table className="market-book-ladder" aria-label="场所订单簿">
          <thead>
            <tr>
              <th scope="col">档位</th>
              <th scope="col">价格（{currency}）</th>
              <th scope="col">数量（{unit}）</th>
              {cumulative && <th scope="col">累计</th>}
            </tr>
          </thead>
          <tbody>{renderRows([...askRows].reverse(), 'ask')}</tbody>
          <tbody>
            <tr className="market-book-midpoint">
              <td colSpan={cumulative ? 4 : 3}>
                <dl>
                  <div className="market-book-last">
                    <dt>最新价</dt>
                    <dd>
                      {latestPrice === undefined ? (
                        '暂无'
                      ) : (
                        <MarketTick
                          value={latestPrice}
                          suffix={currencySuffix}
                        />
                      )}
                    </dd>
                  </div>
                  {spread !== undefined && (
                    <div>
                      <dt>价差</dt>
                      <dd className="market-book-spread-dd">
                        <MarketTick value={spread} suffix={currencySuffix} />
                        {spreadBps !== undefined && (
                          <span className="market-book-bps" aria-hidden="true">
                            {spreadBps}
                          </span>
                        )}
                      </dd>
                    </div>
                  )}
                  {bestAsk !== undefined && (
                    <div data-side="ask">
                      <dt>最优卖</dt>
                      <dd>
                        <MarketTick value={bestAsk} suffix={currencySuffix} />
                      </dd>
                    </div>
                  )}
                  {bestBid !== undefined && (
                    <div data-side="bid">
                      <dt>最优买</dt>
                      <dd>
                        <MarketTick value={bestBid} suffix={currencySuffix} />
                      </dd>
                    </div>
                  )}
                </dl>
              </td>
            </tr>
          </tbody>
          <tbody>{renderRows(bidRows, 'bid')}</tbody>
        </table>
      </div>
    </>
  );
}
