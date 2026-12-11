import { reviewFill } from '../api/backtestReviewModel';
import { expect, test } from 'vitest';
import {
  pairReviewFills,
  tradeExcursions,
  type ReviewFill,
} from '../domain/backtestReview';

function fill(
  id: string,
  day: number,
  side: ReviewFill['side'],
  price: string,
  quantity = '1',
  fee = '0',
  slippage = '0',
  instrument = 'AAA.TEST',
): ReviewFill {
  return {
    id,
    instrument,
    session: `2026-01-${String(day).padStart(2, '0')}`,
    side,
    price,
    quantity,
    fee,
    slippage,
  };
}

test('匹配多头与空头，使用成交价格和精确小数计算净盈亏', () => {
  const [long, short] = pairReviewFills([
    fill('a', 1, 'buy', '100.10', '1.5', '0.30', '0.15'),
    fill('b', 4, 'sell', '110.12', '1.5', '0.45', '0.20'),
    fill('c', 5, 'sell', '100', '1', '0', '0', 'BBB.TEST'),
    fill('d', 6, 'buy', '90', '1', '0.5', '0', 'BBB.TEST'),
  ]);
  expect(long).toMatchObject({
    direction: 'long',
    quantity: '1.5',
    holdingDays: 3,
    pnl: '14.28',
    pnlPercent: '9.51048951',
    fee: '0.75',
    slippage: '0.35',
  });
  expect(short).toMatchObject({
    direction: 'short',
    holdingDays: 1,
    pnl: '9.5',
    pnlPercent: '9.5',
  });
});

test('按标的 FIFO 配对加仓、部分退出和反手，反手成本分到已平仓和新仓位', () => {
  const trades = pairReviewFills([
    fill('a', 1, 'buy', '100', '2', '1', '0.2'),
    fill('unmatched', 1, 'buy', '100', '1', '0', '0', 'BBB.TEST'),
    fill('b', 2, 'buy', '105', '1', '0.5', '0.1'),
    fill('c', 3, 'sell', '110', '1', '0.3', '0.1'),
    fill('d', 4, 'sell', '90', '3', '3', '0.6'),
    fill('e', 7, 'buy', '80', '1', '0.5', '0.1'),
  ]);
  expect(
    trades.map((trade) => [
      trade.entry.id,
      trade.exit.id,
      trade.direction,
      trade.quantity,
      trade.pnl,
      trade.fee,
      trade.slippage,
    ]),
  ).toEqual([
    ['a', 'c', 'long', '1', '9.2', '0.8', '0.2'],
    ['a', 'd', 'long', '1', '-11.5', '1.5', '0.3'],
    ['b', 'd', 'long', '1', '-16.5', '1.5', '0.3'],
    ['d', 'e', 'short', '1', '8.5', '1.5', '0.3'],
  ]);
});

test('同一会话按账本顺序配对，成本部分分摊使用累积额度', () => {
  const trades = pairReviewFills([
    fill('z', 1, 'buy', '9007199254740995.01', '3', '1'),
    fill('b', 1, 'sell', '9007199254740996.02'),
    fill('a', 1, 'sell', '9007199254740996.02'),
    fill('c', 2, 'sell', '9007199254740996.02'),
  ]);
  expect(
    trades.map((trade) => [
      trade.exit.id,
      trade.holdingDays,
      trade.fee,
      trade.pnl,
    ]),
  ).toEqual([
    ['b', 0, '0.333333333333333333', '0.676666666666666667'],
    ['a', 0, '0.333333333333333334', '0.676666666666666666'],
    ['c', 1, '0.333333333333333333', '0.676666666666666667'],
  ]);
});

test('MAE 与 MFE 使用持仓期间的日线极值，空头调转方向', () => {
  const [long] = pairReviewFills([
    fill('a', 1, 'buy', '100'),
    fill('b', 3, 'sell', '105'),
  ]);
  const [short] = pairReviewFills([
    fill('a', 1, 'sell', '100'),
    fill('b', 3, 'buy', '95'),
  ]);
  const bars = [
    { time: '2026-01-01T00:00:00Z', high: '150', low: '60' },
    { time: '2026-01-02T00:00:00Z', high: '110', low: '90' },
    { time: '2026-01-03T00:00:00Z', high: '120', low: '100' },
    { time: '2026-01-04T00:00:00Z', high: '200', low: '10' },
  ];
  expect(tradeExcursions(long, bars)).toEqual({ mae: '-10', mfe: '20' });
  expect(tradeExcursions(short, bars)).toEqual({ mae: '-20', mfe: '10' });
  expect(tradeExcursions(long, bars.slice(1))).toEqual({
    mae: '-10',
    mfe: '20',
  });
  expect(tradeExcursions(long, bars.slice(0, 2))).toEqual({
    mae: null,
    mfe: null,
  });
  expect(tradeExcursions(long, [bars[0], bars[2]], ['2026-01-02'])).toEqual({
    mae: null,
    mfe: null,
  });
  expect(
    tradeExcursions(long, [bars[0], { ...bars[1], low: null }, bars[2]]),
  ).toEqual({ mae: null, mfe: null });
  const [sameClose] = pairReviewFills([
    fill('a', 1, 'buy', '100'),
    fill('b', 1, 'sell', '100'),
  ]);
  expect(tradeExcursions(sameClose, bars)).toEqual({ mae: null, mfe: null });
});

test('同一个订单的成交有独立顺序标识，缺少费用和快照字段保留缺值', () => {
  const open = reviewFill({
    sequence: 1,
    order_id: 'a',
    instrument_id: 'AAA.TEST',
    execution_session: '2026-01-01',
    side: 'buy',
    price: '10',
    quantity: '1',
    decision: { signal_session: '2026-01-01', indicators: { sma: '9.900000' } },
  });
  const exit = reviewFill({
    sequence: 2,
    order_id: 'a',
    instrument_id: 'AAA.TEST',
    execution_session: '2026-01-02',
    side: 'sell',
    price: '12',
    quantity: '1',
  });
  expect(open.id).not.toBe(exit.id);
  expect(open.snapshot).toMatchObject({
    signalAt: null,
    factorRank: null,
    indicators: { sma: '9.900000' },
  });
  expect(pairReviewFills([open, exit])[0]).toMatchObject({
    fee: null,
    slippage: null,
    pnl: null,
    pnlPercent: null,
  });
});
