import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { PortfolioEquity } from '../features/portfolio/PortfolioEquity';
import { DailyAttribution } from '../features/portfolio/DailyAttribution';
import { GapSpans } from '../components/GapSpans';
import { validGapSpans, type GapSpan } from '../domain/gapSpans';
import {
  validDailyAttribution,
  type AttributionDay,
} from '../domain/dailyAttribution';
import {
  BUCKET_LABELS,
  BUCKET_ORDER,
  type DomainAttributionBucket,
} from '../domain/subaccountAttribution';

afterEach(cleanup);

it('switches to reported cumulative TWR, preserving intraday valuations, exact flows and unavailable observations', () => {
  const small = '-0.00000000000000000000000000000001';
  const history = [
    { at: '2026-01-02T05:00:00.001Z', equity: '100.00', twr_return_pct: '0' },
    {
      at: '2026-01-02T05:00:00.002Z',
      equity: '100.01',
      net_cash_flow: '0.0100',
      twr_return_pct: small,
    },
    { at: '2026-01-03T05:00:00Z', equity: '100.02' },
  ];
  const view = render(<PortfolioEquity history={history} currency="USD" />);
  fireEvent.click(screen.getByRole('button', { name: 'TWR 收益率' }));
  expect(screen.getByRole('img', { name: '累计时间加权收益率' })).toBeVisible();
  expect(screen.getByRole('figure')).toHaveAttribute('data-point-count', '3');
  fireEvent.click(screen.getByText('净权益历史明细'));
  const table = within(screen.getByRole('region', { name: '净权益历史表' }));
  expect(
    table.getByText('2026-01-02 05:00:00.001 UTC').closest('tr'),
  ).toHaveTextContent('100.00不可用0');
  expect(table.getByText(small).closest('tr')).toHaveTextContent(
    '100.010.0100' + small,
  );
  expect(table.getByText('100.02').closest('tr')).toHaveTextContent(
    '100.02不可用不可用',
  );
  fireEvent.click(screen.getByRole('button', { name: '原币净值' }));
  expect(screen.getByText('100.02 USD')).toBeVisible();
  view.rerender(<PortfolioEquity history={[history[2]]} currency="USD" />);
  expect(screen.queryByRole('button', { name: 'TWR 收益率' })).toBeNull();
  view.rerender(
    <PortfolioEquity
      history={[{ ...history[2], twr_return_pct: '1e-10' }]}
      currency="USD"
    />,
  );
  expect(screen.getByRole('alert')).toHaveTextContent('无法核验');
});

const empty = (venue_bucket: string): DomainAttributionBucket => ({
  venue_bucket,
  counts_toward_realized_pnl: false,
  completeness_status: 'empty',
  unknown_reasons: [],
  event_count: 0,
  filled_event_count: 0,
  total_filled_shares_abs: 0,
});
const day: AttributionDay = {
  date: '2026-01-02',
  sub_account_id: 'child-a',
  attribution: {
    signal_hypothetical: {
      ...empty('signal_hypothetical'),
      completeness_status: 'hypothetical_unfilled',
      event_count: 2,
    },
    backtest: empty('backtest'),
    simulation: empty('simulation'),
    paper: {
      ...empty('paper'),
      completeness_status: 'unknown',
      unknown_reasons: ['missing_quote'],
      known_fees: '0.0000000000000000001',
      event_count: 1,
    },
    live: {
      ...empty('live'),
      completeness_status: 'complete',
      event_count: 2,
      filled_event_count: 1,
      total_filled_shares_abs: 7,
      counts_toward_realized_pnl: true,
      net_realized_pnl: '0.000',
      known_fees: '0.1',
    },
  },
};
const target = {
  entityId: 'parent',
  subAccountId: '',
  strategyVersion: '',
  symbol: '',
  fromDate: '',
  toDate: '',
};
it('keeps the same UTC day for two children, real zeros, missing marks and unfilled signals separate', () => {
  const detail = {
    entity: { account_id: 'parent', currency: 'USD' },
    daily_attribution_series: [day, { ...day, sub_account_id: 'child-b' }],
    daily_attribution_next_cursor: '2026-01-02@child-a',
  };
  const view = render(<DailyAttribution target={target} detail={detail} />);
  expect(screen.getByRole('status')).toHaveTextContent('尚有更早记录');
  const table = within(screen.getByRole('table'));
  for (const bucket of BUCKET_ORDER)
    expect(table.getByText(BUCKET_LABELS[bucket])).toBeVisible();
  expect(table.getAllByText(day.date)).toHaveLength(2);
  expect(table.getAllByText('已实现净收益 0.000')).toHaveLength(2);
  expect(table.getAllByText('已知手续费 0.0000000000000000001')).toHaveLength(
    2,
  );
  expect(table.getAllByText('缺估值行情')).toHaveLength(2);
  expect(table.getAllByText('无事件')).toHaveLength(4);
  expect(table.getAllByText('假设信号，不计入已实现')).toHaveLength(2);
  view.rerender(
    <DailyAttribution
      target={{ ...target, subAccountId: 'child-b' }}
      detail={detail}
    />,
  );
  expect(screen.queryByText('child-a')).toBeNull();
  expect(screen.getByText('child-b')).toBeVisible();
  view.rerender(
    <DailyAttribution
      target={{ ...target, symbol: 'example' }}
      detail={detail}
    />,
  );
  expect(screen.queryByRole('table')).toBeNull();
  view.rerender(
    <DailyAttribution
      target={{ ...target, entityId: 'other' }}
      detail={detail}
    />,
  );
  expect(view.container).toBeEmptyDOMElement();
});

it('validates 1500 days per child without accepting invented historical P&L, unordered pages or attribution leakage', () => {
  const days = Array.from({ length: 1500 }, (_, i) =>
    new Date(Date.UTC(2020, 0, i + 1)).toISOString().slice(0, 10),
  ).flatMap((date) =>
    ['child-a', 'child-b'].map((sub_account_id) => ({
      ...day,
      date,
      sub_account_id,
    })),
  );
  expect(validDailyAttribution(days)).toBe(true);
  expect(validDailyAttribution([days[2], days[1]])).toBe(false);
  expect(validDailyAttribution([days[0], days[0]])).toBe(false);
  for (const change of [
    { live: { ...day.attribution.live, unrealized_pnl: '1000' } },
    { backtest: { ...day.attribution.backtest, known_fees: '0' } },
    {
      signal_hypothetical: {
        ...day.attribution.signal_hypothetical,
        counts_toward_realized_pnl: true,
      },
    },
    { paper: { ...day.attribution.paper, net_realized_pnl: '0' } },
  ])
    expect(
      validDailyAttribution([
        { ...day, attribution: { ...day.attribution, ...change } },
      ]),
    ).toBe(false);
});

it('keeps adjacent UTC nanosecond gaps separate and never fabricates a coverage reason', () => {
  const instant = (i: number) => '2026-01-02T14:00:00.00000000' + i + 'Z';
  const spans: GapSpan[] = (
    [
      'market_closed',
      'settled_sparse',
      'pending_backfill',
      'not_subscribed',
    ] as const
  ).map((reason, i) => ({ start: instant(i), end: instant(i + 1), reason }));
  const view = render(<GapSpans spans={spans} asOf={instant(4)} />);
  expect(screen.getByText('市场休市')).toBeVisible();
  expect(screen.getByText('已结算稀疏时段')).toBeVisible();
  expect(screen.getByText('待补采')).toBeVisible();
  expect(screen.getByText('未订阅')).toBeVisible();
  expect(screen.getAllByText(instant(1))).toHaveLength(2);
  expect(validGapSpans(spans, 3)).toBe(false);
  for (const invalid of [
    [...spans, spans[0]],
    [{ ...spans[0], end: instant(0) }],
    [{ ...spans[0], start: '2026-01-02T14:00:00+01:00' }],
  ])
    expect(validGapSpans(invalid, 20)).toBe(false);
  view.rerender(<GapSpans spans={spans} asOf={instant(3)} />);
  expect(screen.getByRole('alert')).toHaveTextContent('无法核验');
  view.rerender(<GapSpans />);
  expect(view.container).toBeEmptyDOMElement();
});
