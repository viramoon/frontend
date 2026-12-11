import type { CSSProperties } from 'react';
import { bookDecimal, type Level } from '../../domain/market/orderBook';
import { MarketTick } from './MarketTick';
import './order-book.css';

export type DepthMeasure = 'quantity' | 'cumulative';

function decimalPlaces(value: string) {
  return value.split('.')[1]?.length ?? 0;
}

function exactText(value: bigint, places: number) {
  if (!places) return value.toString();
  const sign = value < 0n ? '-' : '';
  const digits = (value < 0n ? -value : value)
    .toString()
    .padStart(places + 1, '0');
  return `${sign}${digits.slice(0, -places)}.${digits.slice(-places)}`;
}

function ladderRows(
  levels: readonly Level[],
  side: 'bid' | 'ask',
  places: number,
) {
  const ordered = levels.map((level) => ({
    ...level,
    priceKey: bookDecimal(level.price),
  }));
  ordered.sort((left, right) => {
    if (left.priceKey === right.priceKey) return 0;
    const byPrice = left.priceKey < right.priceKey ? -1 : 1;
    return side === 'ask' ? byPrice : -byPrice;
  });

  let cumulative = 0n;
  return ordered.map(({ price, quantity }, index) => {
    const quantityKey = bookDecimal(quantity, places);
    cumulative += quantityKey;
    return { price, quantity, quantityKey, cumulative, rank: index + 1 };
  });
}

function barLength(value: bigint, maximum: bigint) {
  if (value <= 0n || maximum === 0n) return '0%';
  return `max(1px, ${exactText((value * 10_000n) / maximum, 2)}%)`;
}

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
  const places = [...bids, ...asks].reduce(
    (max, level) => Math.max(max, decimalPlaces(level.quantity)),
    0,
  );
  const bidRows = ladderRows(bids, 'bid', places);
  const askRows = ladderRows(asks, 'ask', places);
  const bestBid = bidRows[0]?.price;
  const bestAsk = askRows[0]?.price;
  const spreadPlaces = Math.max(
    decimalPlaces(bestBid ?? ''),
    decimalPlaces(bestAsk ?? ''),
  );
  const cumulative = measure === 'cumulative';
  const spread =
    bestBid !== undefined && bestAsk !== undefined
      ? exactText(
          bookDecimal(bestAsk, spreadPlaces) -
            bookDecimal(bestBid, spreadPlaces),
          spreadPlaces,
        )
      : undefined;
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
      <tr
        key={row.rank}
        data-side={side}
        style={
          { '--book-depth': barLength(row[valueKey], maximum) } as CSSProperties
        }
      >
        <th scope="row">
          {side === 'bid' ? '买' : '卖'} {row.rank}
        </th>
        <td>
          <MarketTick value={row.price} />
        </td>
        <td>
          <MarketTick value={row.quantity} />
        </td>
        {cumulative && (
          <td>
            <MarketTick value={exactText(row.cumulative, places)} />
          </td>
        )}
      </tr>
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
                      <dd>
                        <MarketTick value={spread} suffix={currencySuffix} />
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
