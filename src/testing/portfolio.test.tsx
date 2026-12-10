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
import { AppRoutes } from '../app/routes/AppRoutes';

const capabilityPath = '/api/v1/me/capabilities';
const portfolioPath = '/api/v1/portfolio';
const admin = { subject: 'admin', products: ['portfolio'] };
let client: QueryClient;

function mount(path: string, respond: (request: Request) => Response) {
  const request = vi.fn((input: Request) => Promise.resolve(respond(input)));
  vi.stubGlobal('fetch', request);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return request;
}

afterEach(() => {
  cleanup();
  client?.clear();
  vi.unstubAllGlobals();
});

it('uses only the same-origin portfolio GET and keeps disconnected accounts distinct from synthetic data', async () => {
  const requests = mount(
    '/portfolio?market=replay&research=replay',
    (request) => {
      const url = new URL(request.url);
      expect(url.origin).toBe(window.location.origin);
      expect(request.method).toBe('GET');
      expect(request.cache).toBe('no-store');
      if (url.pathname === capabilityPath) return Response.json(admin);
      if (url.pathname !== portfolioPath) throw new Error('Unexpected request');
      return Response.json({
        state: 'disconnected',
        reason: 'account_source_unconfigured',
      });
    },
  );

  expect(await screen.findByText('账户数据源尚未接入')).toBeVisible();
  expect(screen.queryByRole('heading', { name: '持仓' })).toBeNull();
  expect(screen.queryByText(/合成回放 · 示例数据/)).toBeNull();
  expect(requests).toHaveBeenCalledTimes(2);
});

it('allows an explicit offline replay and shows exact equity, P&L, position and exposure data', async () => {
  const requests = mount('/portfolio?portfolio=replay', () => {
    throw new Error('Replay must remain offline');
  });
  expect(await screen.findByText('合成回放 · 示例数据')).toBeVisible();
  const balances = within(screen.getByRole('region', { name: '账户余额' }));
  expect(balances.getByText('200000.000000000000000001 USD')).toBeVisible();
  expect(balances.getByText('100000.000000000000000001 USD')).toBeVisible();
  expect(balances.getByText('6250.0000 USD')).toBeVisible();
  const pnl = within(screen.getByRole('region', { name: '盈亏' }));
  for (const value of [
    '120.0100',
    '-50.606000000000000001',
    '951.0500',
    '2250.0000',
  ]) {
    expect(pnl.getByText(`${value} USD`)).toBeVisible();
  }
  fireEvent.click(screen.getByText('净权益历史明细'));
  const history = within(screen.getByRole('region', { name: '净权益历史表' }));
  expect(history.getByText('197700.125000')).toBeVisible();
  expect(history.getByText('-1100.0000')).toBeVisible();
  const short = within(screen.getByRole('row', { name: /SIM-OPTION/ }));
  for (const value of ['5.50000 USD', '5.00000 USD', '-2.500%', '500.0000']) {
    expect(short.getByText(value)).toBeVisible();
  }
  const assets = within(screen.getByRole('region', { name: '按资产类别' }));
  for (const name of ['股票', 'ETF', '加密资产', '期权']) {
    expect(assets.getByRole('rowheader', { name })).toBeVisible();
  }
  expect(
    within(screen.getByRole('region', { name: '按行业' })).getByText(
      '45000.00000',
    ),
  ).toBeVisible();
  expect(requests).not.toHaveBeenCalled();
});

it('does not read an unauthenticated account', async () => {
  const requests = mount('/portfolio', (request) => {
    expect(new URL(request.url).pathname).toBe(capabilityPath);
    return Response.json({ subject: 'anonymous', products: [] });
  });
  expect(await screen.findByText('此页面需要 web 管理员会话。')).toBeVisible();
  expect(requests).toHaveBeenCalledTimes(1);
});

it('shows a read failure and distinct empty holdings after retrying a successful snapshot', async () => {
  let attempts = 0;
  mount('/portfolio', (request) => {
    const path = new URL(request.url).pathname;
    if (path === capabilityPath) return Response.json(admin);
    if (path !== portfolioPath) throw new Error('Unexpected request');
    if (attempts++ === 0)
      return Response.json({ error: { code: 'unavailable' } }, { status: 503 });
    return Response.json({
      state: 'available',
      snapshot: {
        as_of: '2000-01-03T12:00:00Z',
        session_date: '2000-01-03',
        currency: 'USD',
        equity: '0.00',
        balances: { cash: '0.00', margin_used: null, margin_available: null },
        daily_pnl: { realized: '0.00', unrealized: null },
        cumulative_pnl: { realized: '0.00', unrealized: null },
        equity_history: [],
        positions: [],
        exposure: { asset_classes: [], sectors: [] },
      },
    });
  });
  expect(await screen.findByText('账户组合读取失败')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '重新读取' }));
  expect(await screen.findByText('当前快照没有持仓。')).toBeVisible();
  expect(screen.getByText('当前快照没有净权益历史。')).toBeVisible();
  expect(
    within(screen.getByRole('region', { name: '账户余额' })).getAllByText(
      '不可用',
    ),
  ).toHaveLength(2);
  expect(attempts).toBe(2);
});
