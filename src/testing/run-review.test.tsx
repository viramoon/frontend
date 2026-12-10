import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import type {
  BacktestSummary,
  ProductPolicy,
  WalRecord,
} from '../api/generated/types.gen';
import { AppRoutes } from '../app/routes/AppRoutes';
import {
  decimalDifference,
  monthlyReturns,
} from '../features/research/reviewMath';

const start = '2026-02-01T00:00:00Z';
const end = '2026-05-01T00:00:00Z';
const instrument = 'SYNTH.XNYS';
const close = '137.000000000000000001';

function nanos(time: string) {
  const [second, fraction = ''] = time.slice(0, -1).split('.');
  return String(
    BigInt(Date.parse(`${second}Z`)) * 1_000_000n +
      BigInt(fraction.padEnd(9, '0')),
  );
}

const fillTime = '2026-03-10T16:00:00.123456789Z';
const access: ProductPolicy = {
  source: 'synthetic',
  product: 'synthetic-bars',
  license: 'synthetic-open',
  display_live: true,
  record_local: true,
  derive_non_display: false,
  backup_personal_drive: false,
};
const bar: WalRecord = {
  position: '12',
  generation: '1',
  event: {
    schema_version: '1.0',
    channel: 'bars-1h',
    source: access.source,
    product: access.product,
    license: access.license,
    instrument_id: instrument,
    asset_kind: 'stock',
    venue: 'XNYS',
    epoch: '1',
    seq: '12',
    cursor: 'synthetic-12',
    revision: '0',
    exchange_ts: nanos(fillTime),
    receive_ts: nanos(fillTime),
    first_available_ts: nanos(fillTime),
    kind: 'bar_closed',
    payload: {
      open_ts: nanos('2026-03-10T15:00:00.123456789Z'),
      open: '136.5',
      high: '138',
      low: '135',
      close,
      volume: '500.1250000',
    },
  },
};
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
        fill_ts: nanos(fillTime),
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

let client: QueryClient;
beforeAll(async () => {
  await import('../app/routes/ResearchRoutes');
});
afterEach(() => {
  cleanup();
  client?.clear();
  vi.unstubAllGlobals();
});

async function mount({ deniedBars = false } = {}) {
  const calls: URL[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      expect(url.origin).toBe(location.origin);
      expect(request.method).toBe('GET');
      calls.push(url);
      switch (url.pathname) {
        case '/api/v1/me/capabilities':
          return Response.json({
            subject: 'admin',
            products: ['strategy_research', 'restricted_market_data'],
          });
        case '/api/v1/backtests':
          return Response.json({
            items: url.searchParams.has('cursor')
              ? [job(18), job(19)]
              : [job(17)],
            next_cursor: url.searchParams.has('cursor') ? null : 17,
          });
        case '/api/v1/backtests/17':
          return Response.json(job(17));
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
        case '/api/v1/market/products':
          return deniedBars
            ? Response.json(
                { error: { code: 'forbidden', message: 'Forbidden' } },
                { status: 403 },
              )
            : Response.json({ items: [access], next_offset: null, as_of: end });
        case '/api/v1/market/bars': {
          expect(url.searchParams.get('instrument_id')).toBe(instrument);
          expect(url.searchParams.get('until')).toBe(fillTime);
          expect(url.searchParams.get('from')).toBe('2026-03-03T16:00:00.123Z');
          expect(url.searchParams.get('limit')).toBe('128');
          const older = url.searchParams.has('through');
          if (older) expect(url.searchParams.get('through')).toBe('128');
          return Response.json({
            access,
            as_of: end,
            instrument_id: instrument,
            records: older ? [bar] : [],
            coverage: {
              after: older ? '0' : '128',
              through: older ? '128' : '256',
              durable_through: '256',
              next_after: null,
              scanned_records: 128,
            },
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
  return calls;
}

it('compares already published exact performance across pages and renders observed monthly returns', async () => {
  const calls = await mount();
  const user = userEvent.setup();
  const heatmap = within(
    await screen.findByRole(
      'region',
      { name: '月度收益读数' },
      { timeout: 3000 },
    ),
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

it('opens the exact closing candle from a simulated fill without a write or other market data', async () => {
  const calls = await mount();
  const user = userEvent.setup();
  const trigger = await screen.findByRole('button', {
    name: /定位第 1 笔成交/,
  });
  await user.click(trigger);
  const context = within(
    screen.getByRole('region', { name: '模拟成交 K 线上下文' }),
  );
  expect(context.getByText(fillTime)).toBeVisible();
  expect(await context.findByText(close)).toBeVisible();
  expect(context.getByText(/已定位覆盖成交时刻的 K 线/)).toBeVisible();
  expect(
    calls.filter((url) => url.pathname === '/api/v1/market/bars'),
  ).toHaveLength(2);
  await user.click(context.getByRole('button', { name: '关闭成交上下文' }));
  expect(trigger).toHaveFocus();
});

it('keeps the simulated fill visible while rejecting unauthorized market context', async () => {
  const calls = await mount({ deniedBars: true });
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole('button', { name: /定位第 1 笔成交/ }),
  );
  expect(
    await screen.findByText('当前会话无权读取此 K 线上下文。'),
  ).toBeVisible();
  expect(screen.getByText('137.125000000000000001')).toBeVisible();
  expect(calls.some((url) => url.pathname === '/api/v1/market/bars')).toBe(
    false,
  );
});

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
