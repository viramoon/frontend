import '@testing-library/jest-dom/vitest';
import {
  reviewBar,
  reviewBlocked,
  reviewFill,
} from '../api/backtestReviewModel';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import {
  BlockedOrdersTable,
  DecisionSnapshotDetail,
  ReviewMarketChart,
  RoundTripTable,
  reviewMarkers,
} from '../components/BacktestTradeReview';
import { pairReviewFills } from '../domain/backtestReview';

afterEach(cleanup);

function fill(
  sequence: number,
  instrument_id: string,
  side: 'buy' | 'sell',
  price: string,
) {
  return reviewFill({
    sequence,
    instrument_id,
    execution_session: '2026-01-01',
    side,
    price,
    quantity: '1',
    commission: '0',
    decision: { signal_session: '2026-01-01' },
  });
}

test('按精确盈亏排序，按标的和数值范围筛选，选择交易回传定位信息', () => {
  const trades = pairReviewFills([
    fill(1, 'AAA.TEST', 'buy', '1'),
    fill(2, 'AAA.TEST', 'sell', '9007199254740995.02'),
    fill(3, 'BBB.TEST', 'buy', '1'),
    fill(4, 'BBB.TEST', 'sell', '9007199254740995.01'),
  ]);
  const select = vi.fn();
  render(<RoundTripTable trades={trades} onSelect={select} />);
  const rows = () =>
    within(screen.getByRole('table', { name: '配对交易' }))
      .getAllByRole('row')
      .slice(1);
  expect(rows()[0]).toHaveTextContent('BBB.TEST');
  fireEvent.click(screen.getByRole('button', { name: '净盈亏' }));
  expect(rows()[0]).toHaveTextContent('AAA.TEST');
  fireEvent.change(screen.getByLabelText('下限'), {
    target: { value: '9007199254740994.02' },
  });
  expect(rows()).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: /定位交易 AAA.TEST/ }));
  expect(select).toHaveBeenCalledWith(trades[0]);
  fireEvent.change(screen.getByLabelText('筛选标的'), {
    target: { value: 'BBB' },
  });
  expect(screen.getByText('没有符合筛选条件的配对交易。')).toBeInTheDocument();
});

test('阻止或削减订单按原因筛选，缺失读数显示为不可用', () => {
  const orders = [
    reviewBlocked({
      sequence: 1,
      instrument_id: 'AAA.TEST',
      execution_session: '2026-01-01',
      reason: 'margin_mark_unavailable',
      status: 'blocked',
      requested_quantity: '2',
    }),
    reviewBlocked({
      sequence: 2,
      instrument_id: 'BBB.TEST',
      execution_session: '2026-01-01',
      reason: 'volume_limit',
      status: 'reduced',
      available_volume: '0',
    }),
  ];
  render(<BlockedOrdersTable orders={orders} />);
  fireEvent.change(screen.getByLabelText('筛选订单原因'), {
    target: { value: 'margin_mark_unavailable' },
  });
  expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2);
  expect(screen.getByText('AAA.TEST')).toBeInTheDocument();
  expect(screen.queryByText('BBB.TEST')).not.toBeInTheDocument();
  expect(within(screen.getByRole('table')).getAllByText('不可用')).toHaveLength(
    4,
  );
});

test('快照显示原始小数和可区分的缺失状态，日线回放区分旧作业和被拒绝的数据源', () => {
  const order = reviewFill({
    sequence: 1,
    instrument_id: 'AAA.TEST',
    execution_session: '2026-01-01',
    side: 'buy',
    quantity: '1',
    price: '1.00000001',
    decision: { commission: '0', indicators: { sma: '1.00000001' } },
  });
  render(<DecisionSnapshotDetail fill={order} />);
  expect(screen.getByText('信号时刻').nextElementSibling).toHaveTextContent(
    '不可用',
  );
  expect(screen.getByText('成交价').nextElementSibling).toHaveTextContent(
    '不可用',
  );
  expect(screen.getByText('手续费').nextElementSibling).toHaveTextContent(
    /^0$/,
  );
  expect(screen.getByText('指标 sma').nextElementSibling).toHaveTextContent(
    '1.00000001',
  );
  const chart = render(
    <ReviewMarketChart
      instrument={order.instrument}
      currency="USD"
      state={{ kind: 'legacy' }}
    />,
  );
  expect(screen.getByRole('status')).toHaveTextContent('旧作业');
  chart.rerender(
    <ReviewMarketChart
      instrument={order.instrument}
      currency="USD"
      state={{ kind: 'source_denied' }}
    />,
  );
  expect(screen.getByRole('status')).toHaveTextContent('数据源许可');
  chart.rerender(
    <ReviewMarketChart
      instrument={order.instrument}
      currency="USD"
      state={{ kind: 'missing' }}
    />,
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    '所选区间没有可用的回测日线',
  );
});

test('为可见成交日生成买卖箭头，所选标记独立高亮', () => {
  const buy = fill(1, 'AAA.TEST', 'buy', '1');
  const sell = fill(2, 'AAA.TEST', 'sell', '2');
  const rows = [
    reviewBar({
      session: '2026-01-01',
      open: '1',
      high: '2',
      low: '1',
      close: '2',
      volume: '100',
    }),
  ];
  expect(
    reviewMarkers(
      [buy, sell, { ...sell, id: '3', session: '2026-01-02' }],
      rows,
      [buy.id],
    ),
  ).toMatchObject([
    {
      side: 'buy',
      barTime: '2026-01-01T00:00:00Z',
      time: '2026-01-01',
      highlighted: true,
    },
    { side: 'sell', barTime: '2026-01-01T00:00:00Z', highlighted: false },
  ]);
  const later = reviewBar({ ...rows[0], session: '2026-01-03' });
  render(
    <ReviewMarketChart
      instrument={buy.instrument}
      currency="USD"
      state={{ kind: 'ready', bars: [...rows, later] }}
      fills={[buy, sell]}
      selectedIds={[buy.id]}
    />,
  );
  expect(
    within(screen.getByRole('list', { name: 'K 线标记' })).getByText(
      /买入（已选）/,
    ),
  ).toBeInTheDocument();
});
