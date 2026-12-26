import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import type {
  PortfolioEquityPoint,
  PortfolioPosition,
  PortfolioSnapshot,
  PortfolioView,
} from '../api/generated/types.gen';
import { AppRoutes } from '../app/routes/AppRoutes';
import {
  maximumDrawdown,
  summarizeDrawdowns,
  summarizeGreeks,
} from '../features/portfolio-risk/riskMath';

const positions: PortfolioPosition[] = [
  {
    instrument_id: 'SIM-LONG',
    asset_class: 'option',
    quantity: '2',
    quote_currency: 'USD',
    weight_pct: '24.999999999999999999',
    greeks: { delta: '0.25', gamma: '0.2', vega: '0.015', theta: '-0.15' },
  },
  {
    instrument_id: 'SIM-SHORT',
    asset_class: 'option',
    quantity: '-3',
    quote_currency: 'USD',
    weight_pct: '-25.000000000000000001',
    greeks: { delta: '0.2', gamma: '0.2', theta: '-0.1' },
  },
  {
    instrument_id: 'SIM-EQUITY',
    asset_class: 'stock',
    quantity: '10',
    quote_currency: 'USD',
  },
];

function equityPoints(...values: string[]): PortfolioEquityPoint[] {
  return values.map((equity, index) => ({
    at: `2000-01-0${index + 1}T12:00:00Z`,
    equity,
  }));
}

const snapshot: PortfolioSnapshot = {
  as_of: '2000-01-04T12:00:00Z',
  session_date: '2000-01-04',
  currency: 'USD',
  equity: '90.000000000000000001',
  balances: { cash: '0.00' },
  daily_pnl: {},
  cumulative_pnl: {},
  positions,
  equity_history: equityPoints(
    '100.000000000000000001',
    '85.000000000000000001',
    '120.000000000000000001',
    '90.000000000000000001',
  ),
  exposure: { asset_classes: [], sectors: [] },
};

let client: QueryClient;

function mount(view: PortfolioView, admin = true) {
  const fetch = vi.fn((request: Request) => {
    const url = new URL(request.url);
    expect(url.origin).toBe(location.origin);
    expect(request.method).toBe('GET');
    expect(request.cache).toBe('no-store');
    if (url.pathname === '/api/v1/me/capabilities') {
      return Promise.resolve(
        Response.json({
          subject: admin ? 'admin' : 'anonymous',
          products: admin ? ['portfolio'] : [],
        }),
      );
    }
    if (url.pathname !== '/api/v1/portfolio')
      throw new Error('Unexpected route');
    return Promise.resolve(Response.json(view));
  });
  vi.stubGlobal('fetch', fetch);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/portfolio/risk']}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return fetch;
}

afterEach(() => {
  cleanup();
  client?.clear();
  vi.unstubAllGlobals();
});

it('shows signed net Greeks and partial coverage, significant short concentration, and exact drawdown endpoints', async () => {
  mount({ state: 'available', snapshot });
  const greeks = within(
    await screen.findByRole('region', { name: '净希腊值' }),
  );
  const nav = within(screen.getByRole('navigation', { name: '主导航' }));
  fireEvent.click(nav.getByRole('button', { name: '期权与组合风控' }));
  expect(nav.getByRole('link', { name: '组合风险' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(nav.getByRole('link', { name: '账户与组合' })).not.toHaveAttribute(
    'aria-current',
  );
  for (const value of ['-0.1', '-0.2', '0.03', '0'])
    expect(greeks.getByText(value)).toBeVisible();
  expect(greeks.getByText('覆盖 1 / 2 个期权持仓')).toBeVisible();
  expect(greeks.getAllByText('覆盖 2 / 2 个期权持仓')).toHaveLength(3);
  const concentration = within(
    screen.getByRole('region', { name: '持仓集中度' }),
  );
  expect(concentration.getByText(/权重覆盖 2 \/ 3 个持仓/)).toBeVisible();
  expect(concentration.getByText('SIM-SHORT')).toBeVisible();
  expect(concentration.getByText('-25.000000000000000001%')).toBeVisible();
  expect(concentration.queryByText('SIM-LONG')).toBeNull();
  const drawdown = within(screen.getByRole('region', { name: '最大回撤' }));
  expect(drawdown.getByText('25%')).toBeVisible();
  expect(drawdown.getByText('120.000000000000000001 USD')).toBeVisible();
  expect(drawdown.getByText('90.000000000000000001 USD')).toBeVisible();
});

it.each([
  { positions: [], message: '当前快照没有持仓。' },
  {
    positions: [{ ...positions[0], greeks: null }],
    message: '当前持仓没有可用的期权希腊值。',
  },
])(
  'shows a Greek empty state with no numeric placeholder for $message',
  async ({ positions, message }) => {
    mount({
      state: 'available',
      snapshot: { ...snapshot, positions, equity_history: [] },
    });
    const greeks = within(
      await screen.findByRole('region', { name: '净希腊值' }),
    );
    expect(greeks.getByText(message)).toBeVisible();
    expect(greeks.queryByText('0')).toBeNull();
    expect(
      screen.getByText('当前快照没有足够的净权益历史计算回撤。'),
    ).toBeVisible();
  },
);

it('does not request or render a snapshot for an unauthenticated browser', async () => {
  const fetch = mount({ state: 'available', snapshot }, false);
  expect(await screen.findByText('此页面需要 web 管理员会话。')).toBeVisible();
  expect(screen.queryByRole('region', { name: '净希腊值' })).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('distinguishes the recovery of the worst loss from a later drawdown', async () => {
  const history = equityPoints(
    '100',
    '50',
    '99.999999999999999999',
    '100.00',
    '120',
    '108',
  );
  mount({
    state: 'available',
    snapshot: {
      ...snapshot,
      as_of: history[5].at,
      equity: '108',
      equity_history: history,
    },
  });
  const panel = within(await screen.findByRole('region', { name: '最大回撤' }));
  expect(panel.getByText('50%')).toBeVisible();
  expect(panel.getByText('首次收复前高')).toBeVisible();
  expect(panel.getByText('100.00 USD')).toBeVisible();
  expect(panel.getByText('2000-01-04 12:00:00 UTC')).toBeVisible();
  expect(panel.getByText('距前高 10%')).toBeVisible();
  expect(panel.getByText('2000-01-06 12:00:00 UTC')).toBeVisible();
});

it('does not carry the recovery of an earlier loss into a deeper unfinished drawdown', () => {
  const history = equityPoints('100', '70', '100', '130', '52', '65');
  expect(summarizeDrawdowns(history)).toMatchObject({
    maximum: {
      percent: '60',
      peak: history[3],
      trough: history[4],
      recovery: null,
    },
    latest: { point: history[5], percent: '50' },
  });
});

it('marks a recovered maximum as flat at the most recent usable observation', () => {
  const history = equityPoints('100', '80', '100', 'missing');
  expect(summarizeDrawdowns(history)).toMatchObject({
    maximum: { recovery: history[2] },
    latest: { point: history[2], percent: '0' },
  });
});

it('reports the most recent comparable valuation on a continuously rising series', () => {
  const history = equityPoints('100', '110', '120');
  expect(summarizeDrawdowns(history)).toEqual({
    maximum: { percent: '0' },
    latest: { point: history[2], percent: '0' },
  });
});

it('shows a disconnected account separately from empty holdings', async () => {
  mount({ state: 'disconnected', reason: 'account_source_unconfigured' });
  expect(await screen.findByText('账户数据源尚未接入')).toBeVisible();
  expect(screen.queryByText('当前快照没有持仓。')).toBeNull();
});

it('keeps the exact signed result above the safe integer range', () => {
  const pair = [
    {
      ...positions[0],
      quantity: '9007199254740993',
      greeks: { delta: '0.000000000000000001' },
    },
    {
      ...positions[1],
      quantity: '-9007199254740992',
      greeks: { delta: '0.000000000000000001' },
    },
  ];
  expect(summarizeGreeks(pair).metrics).toContainEqual({
    key: 'delta',
    value: '0.000000000000000001',
    covered: 2,
  });
});

it('ranks drawdowns by percentage, distinguishes rising equity, and retains tiny losses', () => {
  expect(
    maximumDrawdown(equityPoints('100', '60', '1000', '700')),
  ).toMatchObject({
    percent: '40',
    peak: { equity: '100' },
    trough: { equity: '60' },
  });
  expect(maximumDrawdown(equityPoints('1', '2'))).toEqual({ percent: '0' });
  expect(maximumDrawdown(equityPoints('0', '-1'))).toBeNull();
  expect(
    maximumDrawdown(
      equityPoints('1.000000000000000001', '1.000000000000000000'),
    ),
  ).toMatchObject({ percent: '<0.0001' });
});
