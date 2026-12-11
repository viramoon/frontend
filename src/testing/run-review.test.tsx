import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import type {
  BacktestReview,
  BacktestSummary,
} from '../api/generated/types.gen';
import { AppRoutes } from '../app/routes/AppRoutes';
import {
  decimalDifference,
  monthlyReturns,
} from '../features/research/reviewMath';

const start = '2026-02-01T00:00:00Z';
const end = '2026-05-01T00:00:00Z';
const instrument = 'SYNTH.XNYS';
const secondInstrument = 'SYNTHB.XNYS';
const readTimeout = { timeout: 6_000 };
const fillSession = '2026-03-10';
const exitSession = '2026-03-12';
const exactClose = '110.000000000000000001';
const bars = [
  {
    session: fillSession,
    open: '99',
    high: '105',
    low: '95',
    close: '100',
    volume: '500',
  },
  {
    session: '2026-03-11',
    open: '100',
    high: '112',
    low: '90',
    close: '107',
    volume: '300',
  },
  {
    session: exitSession,
    open: '108',
    high: '113',
    low: '107',
    close: exactClose,
    volume: '600',
  },
];
const benchmark = '100.000000000000000007';
const reviewSeries: BacktestReview = {
  state: 'available',
  account_kind: 'cash',
  price_basis: 'raw_split_free_reviewed',
  benchmark_title: '合成基准',
  equity: bars.map(({ session }, index) => ({
    session,
    net_equity: ['100', '95', '108'][index],
    drawdown_pct: ['0', '-5', '0'][index],
    benchmark_equity: benchmark,
  })),
};
const auditedFills = [
  {
    sequence: 1,
    instrument_id: instrument,
    order_id: 'synthetic-open',
    execution_session: fillSession,
    side: 'buy',
    quantity: '1',
    price: '100',
    commission: '1',
    slippage_cost: '0.30',
    decision: {
      signal_session: '2026-03-09',
      signal_at: null,
      indicators: { sma: '95.000000000000000001' },
      claims: [],
    },
  },
  {
    sequence: 2,
    instrument_id: instrument,
    order_id: 'synthetic-close',
    execution_session: exitSession,
    side: 'sell',
    quantity: '1',
    price: '110',
    commission: '1',
    slippage_cost: '0.50',
    decision: { signal_session: '2026-03-11', signal_at: null, claims: [] },
  },
];
const summary: BacktestSummary = {
  run_id: 'synthetic-review',
  strategy: 'StrategyBundle',
  instrument: 'PORTFOLIO',
  start,
  end,
  currency: 'USD',
  pnl: '3.50',
  generated_at: end,
  total_orders: 1,
  total_positions: 1,
  run_manifest: {
    data: { bars_ref: 'synthetic-1d' },
    calendar: { timezone: 'America/New_York' },
  },
  strategy_report: {
    pnl_as_of: '2026-04-30',
    equity: {
      '2026-04-30': '11495000000000000000.11495',
      '2026-03-31': '12100000000000000000.121',
      '2026-02-27': '11000000000000000000.11',
    },
    windows: [
      { window: '5y', coverage: 'insufficient', metrics: null },
      {
        window: 'longest_sample',
        coverage: 'full',
        actual_start: '2026-02-02',
        actual_end: '2026-04-30',
        rf_source: 'rf=0',
        metrics: {
          sharpe: '0.000000000000000011',
          max_drawdown_pct: '5.0000',
          turnover_pct: '12.5000',
        },
      },
    ],
    fills: [
      {
        instrument_id: instrument,
        fill_date: '2026-03-10',
        fill_ts: '1773158400123456789',
        side: 'buy',
        quantity: '1.000001',
        price: '137.125000000000000001',
        commission: '0.00100001',
      },
    ],
  },
};

function job(id: number, published = summary) {
  return {
    id,
    status: 'succeeded',
    attempt: 1,
    created_at: start,
    request: {
      strategy: 'StrategyBundle',
      source: { kind: 'registered', id: 'synthetic.example', version: '1.0.0' },
      start,
      end,
      content_sha256: 'd'.repeat(64),
    },
    summary: published,
  };
}

const comparableJobs = [
  [17, 'cash', 'raw'],
  [18, 'cash', 'raw'],
  [19, 'margin', 'raw'],
  [20, 'cash', 'adjusted'],
].map(([id, account, price]) =>
  job(Number(id), {
    ...summary,
    run_manifest: {
      ...summary.run_manifest,
      data: { bars_ref: 'synthetic-1d', price_basis: price },
      account: { account_type: account },
    },
  }),
);

let client: QueryClient;
beforeAll(async () => {
  await import('../app/routes/ResearchRoutes');
});
afterEach(() => {
  cleanup();
  client?.clear();
  vi.unstubAllGlobals();
});

async function mount({
  audited = false,
  comparison = false,
  barFailure,
  rateLimit = false,
}: {
  audited?: boolean;
  comparison?: boolean;
  barFailure?: 'denied' | 'source_not_allowed' | 'no_bars';
  rateLimit?: boolean;
} = {}) {
  const calls: URL[] = [];
  let limited = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      expect(url.origin).toBe(location.origin);
      expect(request.method).toBe('GET');
      calls.push(url);
      if (comparison && url.pathname.startsWith('/api/v1/backtests/')) {
        const match = comparableJobs.find(({ id }) =>
          url.pathname.endsWith(`/${id}`),
        );
        if (match) return Response.json(match);
      }
      switch (url.pathname) {
        case '/api/v1/me/capabilities':
          return Response.json({
            subject: 'admin',
            products: ['strategy_research', 'restricted_market_data'],
          });
        case '/api/v1/backtests': {
          expect(url.searchParams.get('include_summary')).toBe('false');
          const nextPage = url.searchParams.has('cursor');
          const items = comparison
            ? comparableJobs
            : nextPage
              ? [job(18), job(19)]
              : [job(17)];
          return Response.json({
            items: items.map((item) => ({ ...item, summary: null })),
            next_cursor: comparison || nextPage ? null : 17,
          });
        }
        case '/api/v1/backtests/17':
          return Response.json(
            job(
              17,
              audited
                ? {
                    ...summary,
                    review_schema: 'fertile.finance/backtest-review/v1',
                  }
                : summary,
            ),
          );
        case '/api/v1/backtests/18':
          return Response.json(
            job(18, {
              ...summary,
              strategy_report: { equity: {}, windows: [] },
            }),
          );
        case '/api/v1/backtests/19':
          return Response.json(
            { error: { code: 'forbidden', message: 'Forbidden' } },
            { status: 403 },
          );
        case '/api/v1/backtests/17/review':
          expect(audited).toBe(true);
          return Response.json(reviewSeries);
        case '/api/v1/backtests/17/review/fills': {
          expect(audited).toBe(true);
          if (rateLimit)
            return Response.json({
              state: 'available',
              items: [
                ...auditedFills,
                ...auditedFills.map((fill) => ({
                  ...fill,
                  sequence: fill.sequence + 2,
                  order_id: `${fill.order_id}-second`,
                  instrument_id: secondInstrument,
                })),
              ],
            });
          const secondPage = url.searchParams.get('cursor') === '1';
          return Response.json({
            state: 'available',
            items: [auditedFills[secondPage ? 1 : 0]],
            next_cursor: secondPage ? null : 1,
          });
        }
        case '/api/v1/backtests/17/review/blocked':
          expect(audited).toBe(true);
          return Response.json({
            state: 'available',
            items: [
              {
                sequence: 1,
                instrument_id: instrument,
                execution_session: '2026-03-11',
                status: 'blocked',
                reason: 'margin_mark_unavailable',
                requested_quantity: '2',
              },
            ],
            next_cursor: null,
          });
        case '/api/v1/backtests/17/review/bars': {
          expect(audited).toBe(true);
          expect(request.credentials).toBe('same-origin');
          const requestedInstrument = url.searchParams.get('instrument_id');
          expect(
            rateLimit ? [instrument, secondInstrument] : [instrument],
          ).toContain(requestedInstrument);
          expect(url.searchParams.get('start')).toBe(fillSession);
          expect([fillSession, exitSession]).toContain(
            url.searchParams.get('end'),
          );
          if (barFailure === 'denied')
            return Response.json(
              { error: { code: 'forbidden', message: 'Forbidden' } },
              { status: 403 },
            );
          if (
            rateLimit &&
            requestedInstrument === secondInstrument &&
            !limited
          ) {
            limited = true;
            return Response.json(
              { error: { code: 'rate_limited', message: 'Rate limited' } },
              { status: 429 },
            );
          }
          return Response.json({
            instrument_id: requestedInstrument,
            state: barFailure ? 'unavailable' : 'available',
            reason: barFailure ?? null,
            bars: barFailure ? [] : bars,
          });
        }
        default:
          throw new Error('Unexpected synthetic review request');
      }
    }),
  );
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/backtests?run=17']}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await screen.findByRole('heading', { name: '配置作业 17' }, readTimeout);
  return calls;
}

it('compares already published exact performance across pages and renders observed monthly returns', async () => {
  const calls = await mount();
  const user = userEvent.setup();
  const heatmap = within(
    await screen.findByRole('region', { name: '月度收益读数' }, readTimeout),
  );
  expect(heatmap.getByText('10.00000000%')).toBeVisible();
  expect(heatmap.getByText('-5.00000000%')).toBeVisible();
  expect(heatmap.getByText('不可用')).toHaveAttribute(
    'title',
    '缺少可用的上月月末净值',
  );
  expect(
    screen.getByText('此作业未提供基准权益或逐会话基准序列。'),
  ).toBeVisible();

  await user.click(
    await screen.findByRole('checkbox', { name: '加入比较 17' }),
  );
  await user.click(screen.getByRole('button', { name: '下一页' }));
  await user.click(
    await screen.findByRole('checkbox', { name: '加入比较 18' }),
  );
  await user.click(screen.getByRole('checkbox', { name: '加入比较 19' }));
  const comparison = within(
    screen.getByRole('region', { name: '已有作业绩效表' }),
  );
  expect(comparison.getByText('0.000000000000000011')).toBeVisible();
  expect(comparison.getByText('5.0000')).toBeVisible();
  expect(comparison.getByText('12.5000')).toBeVisible();
  expect(await comparison.findByText('未提供可比的完整绩效窗')).toBeVisible();
  expect(await comparison.findByText('无权读取该作业')).toBeVisible();
  await user.click(comparison.getByRole('button', { name: '移除比较 18' }));
  expect(comparison.queryByText('18')).not.toBeInTheDocument();
  expect(calls.every((url) => !url.pathname.includes('/market/'))).toBe(true);
}, 10000);

it('keeps exact legacy ledger entries without fetching display bars for review', async () => {
  const calls = await mount();
  expect(await screen.findByText('137.125000000000000001')).toBeVisible();
  expect(screen.getByText(/旧作业未保存可分页的审计成交/)).toBeVisible();
  expect(
    screen.queryByRole('button', { name: /定位成交/ }),
  ).not.toBeInTheDocument();
  expect(calls.some((url) => /\/(review|market)\b/.test(url.pathname))).toBe(
    false,
  );
});

it('overlays the cash runs with matching price basis and labels the other account and price groups', async () => {
  const calls = await mount({ comparison: true });
  const user = userEvent.setup();
  const comparison = within(
    screen.getByRole('region', { name: '已有作业比较' }),
  );
  for (const id of [17, 18, 19, 20])
    await user.click(
      await screen.findByRole('checkbox', { name: `加入比较 ${id}` }),
    );
  expect(
    await comparison.findByText(/所选作业包含不同口径/, undefined, readTimeout),
  ).toBeVisible();
  expect(comparison.getByText('保证金账户 · raw · USD')).toBeVisible();
  expect(comparison.getByText('现金账户 · adjusted · USD')).toBeVisible();
  expect(
    comparison.getByRole('img', {
      name: '多 Run 净值对比 · 现金账户 · raw · USD',
    }),
  ).toBeVisible();
  expect(comparison.getAllByRole('img')).toHaveLength(1);
  expect(calls.some((url) => /\/(review|market)\b/.test(url.pathname))).toBe(
    false,
  );
}, 15_000);

it('reviews a paired trade across fill pages using the archived day bars and exact decisions', async () => {
  const calls = await mount({ audited: true });
  const user = userEvent.setup();
  const chartSeries = within(
    await screen.findByRole('region', { name: '净值与回撤' }),
  );
  await user.click(chartSeries.getByText('查看逐会话净值与回撤'));
  const readouts = within(
    chartSeries.getByRole('region', { name: '逐会话净值与回撤表' }),
  );
  expect(
    readouts.getByRole('columnheader', { name: '合成基准（USD）' }),
  ).toBeVisible();
  expect(readouts.getAllByText(benchmark)).toHaveLength(3);
  expect(readouts.getByText('-5')).toBeVisible();
  const trigger = await screen.findByRole(
    'button',
    { name: /定位交易 SYNTH.XNYS/ },
    readTimeout,
  );
  const trade = within(trigger.closest('tr')!);
  expect(await trade.findByText('-10%')).toBeVisible();
  expect(trade.getByText('13%')).toBeVisible();
  expect(trade.getByText('8%')).toBeVisible();
  await user.click(trigger);
  const context = within(screen.getByRole('region', { name: '回测日线复盘' }));
  expect(await context.findByText(exactClose)).toBeVisible();
  expect(context.getByText(/卖出（已选）/)).toBeVisible();
  expect(context.getByRole('region', { name: '开仓决策快照' })).toBeVisible();
  expect(context.getByRole('region', { name: '平仓决策快照' })).toBeVisible();
  expect(context.getByText('95.000000000000000001')).toBeVisible();
  expect(context.getAllByText('信号时刻')[0].parentElement).toHaveTextContent(
    '不可用',
  );
  const barCalls = calls.filter((url) => url.pathname.endsWith('/review/bars'));
  expect(
    barCalls.filter((url) => !url.searchParams.has('padding')),
  ).toHaveLength(1);
  expect(
    barCalls.some(
      (url) =>
        url.searchParams.get('end') === exitSession &&
        url.searchParams.get('padding') === '20',
    ),
  ).toBe(true);
  await user.click(context.getByRole('button', { name: '关闭成交上下文' }));
  expect(trigger).toHaveFocus();
  await user.click(screen.getByRole('button', { name: '下一页成交' }));
  const fills = within(
    await screen.findByRole('table', { name: '全量模拟成交' }),
  );
  expect(fills.getByText('卖出')).toBeVisible();
  expect(fills.queryByText('买入')).not.toBeInTheDocument();
  expect(calls.some((url) => url.pathname.includes('/market/'))).toBe(false);
}, 15_000);

it.each([
  ['denied', '当前会话无权读取此回测日线。'],
  ['source_not_allowed', '数据源许可不允许在复盘中展示日线。'],
  ['no_bars', '所选区间没有可用的回测日线。'],
] as const)(
  'keeps the audited trades visible when bars are %s',
  async (barFailure, message) => {
    const calls = await mount({ audited: true, barFailure });
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole(
        'button',
        { name: /定位交易 SYNTH.XNYS/ },
        readTimeout,
      ),
    );
    expect(
      await screen.findByText(message, undefined, readTimeout),
    ).toBeVisible();
    expect(screen.getByRole('table', { name: '全量模拟成交' })).toBeVisible();
    expect(
      screen.getByRole('table', { name: '被阻止或削减的订单' }),
    ).toHaveTextContent('margin_mark_unavailable');
    expect(calls.some((url) => url.pathname.includes('/market/'))).toBe(false);
  },
  15_000,
);

it('resumes rate-limited excursion reads and retains completed instrument values', async () => {
  const calls = await mount({ audited: true, rateLimit: true });
  const user = userEvent.setup();
  const retry = await screen.findByRole(
    'button',
    { name: '继续读取持仓区间日线' },
    readTimeout,
  );
  const first = within(
    screen.getByRole('button', { name: /定位交易 SYNTH\.XNYS/ }).closest('tr')!,
  );
  const second = within(
    screen
      .getByRole('button', { name: /定位交易 SYNTHB\.XNYS/ })
      .closest('tr')!,
  );
  expect(first.getByText('-10%')).toBeVisible();
  expect(second.queryByText('-10%')).not.toBeInTheDocument();
  await user.click(retry);
  expect(await second.findByText('-10%', undefined, readTimeout)).toBeVisible();
  const bulkReads = calls.filter(
    (url) =>
      url.pathname.endsWith('/review/bars') && !url.searchParams.has('padding'),
  );
  expect(bulkReads.map((url) => url.searchParams.get('instrument_id'))).toEqual(
    [instrument, secondInstrument, secondInstrument],
  );
}, 15_000);

it('leaves partial or missing months blank and uses exact subtraction for relative metrics', () => {
  expect(
    monthlyReturns(
      [
        { session: '2026-01-30', value: '100.0' },
        { session: '2026-02-27', value: null },
        { session: '2026-03-31', value: '120.0' },
        { session: '2026-04-30', value: '90.00' },
        { session: '2026-05-20', value: '500.0' },
      ],
      { start: '2026-01-15', end: '2026-05-22' },
    ),
  ).toEqual([
    { month: '2026-01', value: null, reason: '作业未覆盖整月' },
    { month: '2026-02', value: null, reason: '该月缺少净值' },
    { month: '2026-03', value: null, reason: '缺少可用的上月月末净值' },
    { month: '2026-04', value: '-25.00000000' },
    { month: '2026-05', value: null, reason: '作业未覆盖整月' },
  ]);
  expect(decimalDifference('0.01250000000000000001', '0.0125', 2)).toBe(
    '0.000000000000000001',
  );
});
