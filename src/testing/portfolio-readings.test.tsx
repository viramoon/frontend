import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readSubaccountEntityDetail } from '../api/subaccountsWeb';
import { PortfolioEquity } from '../features/portfolio/PortfolioEquity';
import {
  DailyAttribution,
  PagedDailyAttribution,
} from '../features/portfolio/DailyAttribution';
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

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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

function recentDays(child: string) {
  return Array.from({ length: 1500 }, (_, i) => ({
    ...day,
    date: new Date(Date.UTC(2020, 0, i + 1)).toISOString().slice(0, 10),
    sub_account_id: child,
  }));
}

const entity = { account_id: 'parent', currency: 'USD' };
const cursor = '2020-01-01@child-b';
function mountRecentDays(child = '', onDenied = vi.fn()) {
  const client = new QueryClient();
  const detail = {
    entity,
    daily_attribution_series: recentDays('child-b'),
    daily_attribution_next_cursor: cursor,
  };
  const view = render(
    <QueryClientProvider client={client}>
      <PagedDailyAttribution
        detail={detail}
        target={{ ...target, subAccountId: child }}
        onDenied={onDenied}
      />
    </QueryClientProvider>,
  );
  return { ...view, onDenied };
}

it('fetches an independent child page before its older rows, retaining exact values and alias scope', async () => {
  const requests: URL[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    expect(request.method).toBe('GET');
    expect(request.cache).toBe('no-store');
    const url = new URL(request.url);
    requests.push(url);
    return Response.json(
      requests.length === 1
        ? {
            entity,
            daily_attribution_series: recentDays('child-a'),
            daily_attribution_next_cursor: '2020-01-01@child-a',
          }
        : {
            entity,
            daily_attribution_series: [{ ...day, date: '2019-12-31' }],
          },
    );
  });
  mountRecentDays('child-a');
  expect(requests).toHaveLength(0);
  fireEvent.click(
    screen.getByRole('button', { name: '按当前子账户读取逐日归因' }),
  );
  fireEvent.click(
    await screen.findByRole('button', { name: '加载更早的逐日归因' }),
  );
  expect(await screen.findByText('2019-12-31')).toBeVisible();
  expect(screen.getByRole('region', { name: '逐日五桶归因' })).toHaveAttribute(
    'data-observation-count',
    '1501',
  );
  expect(screen.queryByText('child-b')).toBeNull();
  expect(screen.queryByText(/尚有更早记录/)).toBeNull();
  expect(requests).toHaveLength(2);
  for (const request of requests) {
    expect(request.pathname).toBe('/api/v1/accounts/subaccounts/parent');
    expect(request.searchParams.get('daily_limit')).toBe('1500');
    expect(request.searchParams.get('daily_sub_account_id')).toBe('child-a');
  }
  expect(requests[0].searchParams.has('daily_after')).toBe(false);
  expect(requests[1].searchParams.get('daily_after')).toBe(
    '2020-01-01@child-a',
  );
});

it('keeps same-day children across the cursor, rejecting overlap and preserving the last good page on retry', async () => {
  let attempt = 0;
  vi.stubGlobal('fetch', async (request: Request) => {
    const query = new URL(request.url).searchParams;
    expect(query.get('daily_after')).toBe(cursor);
    expect(query.has('daily_sub_account_id')).toBe(false);
    return Response.json({
      entity,
      daily_attribution_series: [
        {
          ...day,
          date: '2020-01-01',
          sub_account_id: ++attempt === 1 ? 'child-b' : 'child-a',
        },
      ],
    });
  });
  mountRecentDays();
  fireEvent.click(screen.getByRole('button', { name: '加载更早的逐日归因' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('已保留此前读数');
  expect(screen.getByRole('region', { name: '逐日五桶归因' })).toHaveAttribute(
    'data-observation-count',
    '1500',
  );
  fireEvent.click(screen.getByRole('button', { name: '加载更早的逐日归因' }));
  expect(await screen.findByText('child-a')).toBeVisible();
  expect(screen.getAllByText('2020-01-01')).toHaveLength(2);
});

it.each([401, 403])(
  'hides all daily history and reports a private access change on %i',
  async (status) => {
    const cancel = vi.fn();
    vi.stubGlobal(
      'fetch',
      async () => new Response(new ReadableStream({ cancel }), { status }),
    );
    const { onDenied } = mountRecentDays();
    fireEvent.click(screen.getByRole('button', { name: '加载更早的逐日归因' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('当前许可');
    expect(screen.queryByRole('table')).toBeNull();
    expect(onDenied).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledTimes(1);
  },
);

it('rejects cross-child cursors before requesting data, and rejects drift or a forged continuation in a response', async () => {
  const fetcher = vi.fn(async () =>
    Response.json({
      entity,
      daily_attribution_series: [day],
      daily_attribution_next_cursor: day.date + '@child-a',
    }),
  );
  vi.stubGlobal('fetch', fetcher);
  for (const scope of [
    { child: 'child-a', after: cursor },
    { child: 'u1234' },
    { after: '2020-01-01@child-b@' },
  ])
    await expect(
      readSubaccountEntityDetail('parent', undefined, scope),
    ).rejects.toMatchObject({ code: 'invalid' });
  expect(fetcher).not.toHaveBeenCalled();
  for (const child of ['child-a', 'child-b'])
    await expect(
      readSubaccountEntityDetail('parent', undefined, { child }),
    ).rejects.toMatchObject({ code: 'invalid' });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('can read an archived child alias with no current binding, independently of the management choices', async () => {
  const reads: URL[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    reads.push(new URL(request.url));
    return Response.json({
      entity,
      daily_attribution_series: [
        { ...day, date: '2019-12-31', sub_account_id: 'child-b' },
      ],
    });
  });
  mountRecentDays();
  fireEvent.change(screen.getByLabelText('逐日归因子账户'), {
    target: { value: 'child-b' },
  });
  expect(reads).toEqual([]);
  fireEvent.click(
    screen.getByRole('button', { name: '按当前子账户读取逐日归因' }),
  );
  expect(await screen.findByText('2019-12-31')).toBeVisible();
  expect(reads).toHaveLength(1);
  expect(reads[0].searchParams.get('daily_sub_account_id')).toBe('child-b');
  fireEvent.change(screen.getByLabelText('逐日归因子账户'), {
    target: { value: '' },
  });
  expect(screen.queryByText('2019-12-31')).toBeNull();
  expect(reads).toHaveLength(1);
});
