import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Product, SystemStatus } from '../api/generated/types.gen';
import { AppRoutes } from '../app/routes/AppRoutes';

const systemStatus: SystemStatus = {
  web: {
    version: '1.2.0',
    commit: 'a1b2c3d4e5f6a1b2c3d4e5f6',
    started_at: '2026-11-02T14:00:00Z',
  },
  database: { ok: true, latency_ms: 12 },
  finance: {
    ok: false,
    latency_ms: 48,
    circuit: 'half_open',
    circuits: {
      research: { phase: 'half_open', consecutive_failures: 1 },
      market: { phase: 'closed', consecutive_failures: 0 },
      accounts: { phase: 'closed', consecutive_failures: 0 },
      radar: { phase: 'closed', consecutive_failures: 0, independent: true },
    },
  },
  market: {
    state: 'degraded',
    source: 'synthetic-feed',
    fresh: false,
    instrument_count: 18,
    stale_count: 3,
    updated_at: '2026-11-02T15:30:00Z',
  },
  notifications: { state: 'idle' },
};

class MockEventSource extends EventTarget {
  static opened: MockEventSource[] = [];
  closed = false;
  constructor(readonly url: string) {
    super();
    MockEventSource.opened.push(this);
  }
  close() {
    this.closed = true;
  }
  frame(type: string, payload: unknown) {
    this.dispatchEvent(
      new MessageEvent(type, { data: JSON.stringify(payload) }),
    );
  }
}

class MockWebSocket {
  onopen?: () => void;
  onclose?: () => void;
  onmessage?: (event: { data: string }) => void;
  send() {}
  close() {}
}

let queryClient: QueryClient;

function mount(path: string, marketReplay = false) {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes marketReplay={marketReplay} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  queryClient?.clear();
  MockEventSource.opened = [];
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe('Wave 2 首屏健康态势总览舱、全局呼吸灯带与运维 SSE 联动', () => {
  it('renders the interactive health strip outside blog without unsolicited fetches on non-status pages', async () => {
    const requested: string[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = new URL(new Request(input).url);
      requested.push(url.pathname);
      if (url.pathname === '/api/v1/me/capabilities') {
        return Response.json({ subject: 'anonymous', products: [] });
      }
      if (url.pathname === '/api/v1/system/status') {
        return Response.json(systemStatus);
      }
      if (url.pathname === '/api/v1/blog/posts') {
        return Response.json({ items: [], next_offset: null });
      }
      throw new Error(`Unexpected path: ${url.pathname}`);
    });

    const user = userEvent.setup();
    const view = mount('/alerts', false);
    expect(
      await screen.findByRole('heading', { name: '事件' }, { timeout: 5000 }),
    ).toBeVisible();
    expect(screen.getByText('系统状态')).toBeVisible();
    expect(screen.getByText('按需核对')).toBeVisible();
    // The route heading can render before the asynchronous permission check.
    await waitFor(() => expect(requested).toEqual(['/api/v1/me/capabilities']));

    await user.click(screen.getByRole('button', { name: '按需核对系统状态' }));
    expect(await screen.findByText('部分服务需检查')).toBeVisible();
    expect(requested).toEqual([
      '/api/v1/me/capabilities',
      '/api/v1/system/status',
    ]);
    expect(
      screen.getByRole('link', { name: '下钻分钟空洞图' }),
    ).toHaveAttribute('href', '/market/coverage');
    expect(screen.getByRole('link', { name: '下钻事件告警' })).toHaveAttribute(
      'href',
      '/alerts',
    );

    view.unmount();
    mount('/blog', false);
    expect(await screen.findByText('暂无文章')).toBeVisible();
    expect(screen.queryByText('系统状态')).not.toBeInTheDocument();
  });

  it('shows public health cards and progressive unlock card on anonymous /dashboard with zero private requests', async () => {
    const requested: string[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = new URL(new Request(input).url);
      requested.push(url.pathname);
      if (url.pathname === '/api/v1/me/capabilities') {
        return Response.json({ subject: 'anonymous', products: [] });
      }
      if (url.pathname === '/api/v1/system/status') {
        return Response.json(systemStatus);
      }
      if (url.pathname === '/api/v1/backtests/sample') {
        return Response.json(
          { error: { code: 'not_found', message: 'none' } },
          { status: 404 },
        );
      }
      throw new Error(`Unexpected private request: ${url.pathname}`);
    });

    const user = userEvent.setup();
    mount('/dashboard', false);

    expect(
      await screen.findByRole('heading', { name: '全局健康与态势总览舱' }),
    ).toBeVisible();
    expect(
      await screen.findByRole('heading', {
        name: '解锁受限行情与全域管理员态势',
      }),
    ).toBeVisible();
    expect(await screen.findByText('48 ms')).toBeVisible();
    expect(
      screen.getByRole('link', { name: /进入合成回放预览/ }),
    ).toHaveAttribute('href', '/dashboard?market=replay');
    expect(
      screen.getAllByRole('button', { name: '建立管理员会话' }),
    ).toHaveLength(1);

    const toggleForm = screen.getByRole('button', { name: '收起令牌输入' });
    await user.click(toggleForm);
    expect(screen.queryByLabelText('管理令牌')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '展开令牌输入' }));
    expect(screen.getByLabelText('管理令牌')).toBeVisible();

    expect([...new Set(requested)].sort()).toEqual([
      '/api/v1/backtests/sample',
      '/api/v1/me/capabilities',
      '/api/v1/system/status',
    ]);
  });

  it('lights up only granted admin capability cards and never fetches ungranted products', async () => {
    const requested: string[] = [];
    const granted: Product[] = ['portfolio', 'notifications'];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = new URL(new Request(input).url);
      requested.push(url.pathname);
      switch (url.pathname) {
        case '/api/v1/me/capabilities':
          return Response.json({
            subject: 'admin',
            products: granted,
            csrf_token: 'csrf-syn-1',
          });
        case '/api/v1/system/status':
          return Response.json(systemStatus);
        case '/api/v1/backtests/sample':
          return Response.json({}, { status: 404 });
        case '/api/v1/accounts/subaccounts':
          return Response.json({
            state: 'ready',
            generated_ms: 1798286400000,
            global_fence: null,
            entities: [
              {
                account_id: 'SYN-PAPER-ENTITY',
                environment: 'paper',
                currency: 'USD',
                execution_enabled: true,
                execution_mode: 'paper',
                live_authorized: false,
                portfolio_mode: 'managed',
                allocated_capital: '100000',
                verified_capital: '100000',
                entity_cash: '50000',
                unallocated_cash: '50000',
                reserved_cash: '0',
                cost_basis: '50000',
                equity_peak: '100000',
                fees_paid: '0',
                realized_pnl: '0',
                block_reasons: [],
                active_fences: [],
                connection: {
                  venue: 'SYNTHETIC',
                  state: 'connected',
                  preflight_passed: true,
                  read_only_market_gateway: true,
                },
                reconciliation: {
                  clean: true,
                  invariant_holds: true,
                  external_quarantined: false,
                  external_unassigned_cash: '0',
                  external_unassigned_cost_basis: '0',
                  external_unassigned_positions: {},
                  quarantined_symbols: [],
                },
                risk_utilization: {
                  daily_loss_used: '0',
                  drawdown_used: '0',
                  gross_exposure_used: '0',
                  order_rate_used: 0,
                },
                sub_accounts: [
                  {
                    sub_account_id: 'sub-paper-a',
                    execution_enabled: true,
                    execution_mode: 'paper',
                    allocated_capital: '50000',
                    available_cash: '50000',
                    reserved_cash: '0',
                    cost_basis: '0',
                    equity_peak: '50000',
                    fees_paid: '0',
                    realized_pnl: '0',
                    binding_revision: 1,
                    block_reasons: [],
                    legacy_positions: {},
                    positions: [],
                    switch_state: 'idle',
                    risk_utilization: {
                      daily_loss_used: '0',
                      drawdown_used: '0',
                      gross_exposure_used: '0',
                      order_rate_used: 0,
                    },
                  },
                ],
              },
              {
                account_id: 'SYN-LIVE-ENTITY',
                environment: 'live',
                currency: 'USD',
                execution_enabled: false,
                execution_mode: 'live',
                live_authorized: false,
                portfolio_mode: 'managed',
                allocated_capital: '200000',
                verified_capital: '200000',
                entity_cash: '200000',
                unallocated_cash: '100000',
                reserved_cash: '0',
                cost_basis: '0',
                equity_peak: '200000',
                fees_paid: '0',
                realized_pnl: '0',
                block_reasons: [],
                active_fences: [
                  {
                    scope: 'entity',
                    account_id: 'SYN-LIVE-ENTITY',
                    sub_account_id: '*',
                    active: true,
                    allow_close_only: true,
                    operator: 'web_admin',
                    reason: 'manual_fence',
                    triggered_at_ns: 1798286400000000000,
                  },
                ],
                connection: {
                  venue: 'SYNTHETIC',
                  state: 'connected',
                  preflight_passed: true,
                  read_only_market_gateway: true,
                },
                reconciliation: {
                  clean: true,
                  invariant_holds: true,
                  external_quarantined: false,
                  external_unassigned_cash: '0',
                  external_unassigned_cost_basis: '0',
                  external_unassigned_positions: {},
                  quarantined_symbols: [],
                },
                risk_utilization: {
                  daily_loss_used: '0',
                  drawdown_used: '0',
                  gross_exposure_used: '0',
                  order_rate_used: 0,
                },
                sub_accounts: [
                  {
                    sub_account_id: 'sub-live-b',
                    execution_enabled: false,
                    execution_mode: 'live',
                    allocated_capital: '100000',
                    available_cash: '100000',
                    reserved_cash: '0',
                    cost_basis: '0',
                    equity_peak: '100000',
                    fees_paid: '0',
                    realized_pnl: '0',
                    binding_revision: 1,
                    block_reasons: [],
                    legacy_positions: {},
                    positions: [],
                    switch_state: 'idle',
                    risk_utilization: {
                      daily_loss_used: '0',
                      drawdown_used: '0',
                      gross_exposure_used: '0',
                      order_rate_used: 0,
                    },
                  },
                ],
              },
            ],
          });
        case '/api/v1/alerts':
          return Response.json({
            items: [
              {
                id: 'alert-syn-1',
                condition: 'source_unavailable',
                severity: 'urgent',
                sequence: '10',
                phase: 'triggered',
                disposition: 'pending',
                duplicate_count: 0,
                created_at: '2026-11-02T15:00:00Z',
                observed_at: '2026-11-02T15:00:00Z',
                deliveries: [],
              },
            ],
            next_cursor: null,
          });
        default:
          throw new Error(
            `Forbidden ungranted endpoint fetched: ${url.pathname}`,
          );
      }
    });

    const user = userEvent.setup();
    mount('/dashboard', false);

    const posture = within(
      await screen.findByRole('region', { name: '管理员全域安全与运行态势' }),
    );
    expect(await posture.findByText('局部停单激活')).toBeVisible();
    expect(posture.getByText('Paper 1/1 · Live 0/1')).toBeVisible();
    expect(await posture.findByText('1 条未确认（紧急 1）')).toBeVisible();
    expect(posture.getByText('未授权链路能力')).toBeVisible();
    expect(posture.getByText('未授权行情/投研')).toBeVisible();

    for (const forbidden of [
      '/api/v1/system/production',
      '/api/v1/quality/gaps',
      '/api/v1/backup/status',
      '/api/v1/system/dependencies',
      '/api/v1/market/calendar',
      '/api/v1/research/capacity',
    ]) {
      expect(requested).not.toContain(forbidden);
    }

    // Collapsing the deck writes zero Web Storage entries.
    await user.click(screen.getByRole('button', { name: '收起态势舱' }));
    expect(
      screen.queryByRole('region', { name: '管理员全域安全与运行态势' }),
    ).not.toBeInTheDocument();
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  it('invalidates active alerts, backup, and backtest job caches on /api/v1/events SSE frames', async () => {
    vi.stubGlobal('EventSource', MockEventSource);
    vi.stubGlobal('WebSocket', MockWebSocket);

    let alertReads = 0;
    let backupReads = 0;
    let pendingAlerts = 2;
    let backupDegraded = true;

    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = new URL(new Request(input).url);
      switch (url.pathname) {
        case '/api/v1/me/capabilities':
          return Response.json({
            subject: 'admin',
            products: [
              'restricted_market_data',
              'notifications',
              'integrations',
            ],
            csrf_token: 'csrf-syn-2',
          });
        case '/api/v1/system/status':
          return Response.json(systemStatus);
        case '/api/v1/backtests/sample':
          return Response.json({}, { status: 404 });
        case '/api/v1/alerts':
          alertReads++;
          return Response.json({
            items: Array.from({ length: pendingAlerts }, (_, idx) => ({
              id: `alert-${idx}`,
              condition: 'source_unavailable',
              severity: 'warning',
              sequence: String(idx + 1),
              phase: 'triggered',
              disposition: 'pending',
              duplicate_count: 0,
              created_at: '2026-11-02T15:00:00Z',
              observed_at: '2026-11-02T15:00:00Z',
              deliveries: [],
            })),
            next_cursor: null,
          });
        case '/api/v1/backup/status':
          backupReads++;
          return Response.json({
            state: 'ok',
            alert: false,
            degraded: backupDegraded,
            age_seconds: 120,
            observed_at: '2026-11-02T15:28:00Z',
          });
        case '/api/v1/system/production':
          return Response.json({
            state: 'current',
            detail: {
              services: [
                { component: 'finance', state: 'running' },
                { component: 'web', state: 'running' },
              ],
              coverage: [],
              symbols: 12,
              storage: {
                budget_mib: 1024,
                free_mib: 512,
                total_mib: 1024,
                used_mib: 512,
              },
            },
          });
        case '/api/v1/quality/gaps':
          return Response.json({
            state: 'ready',
            coverage: [],
            items: [
              {
                cause: 'source_gap',
                channel: 'bars-1m',
                from: '2026-11-02T14:35:00Z',
                to: '2026-11-02T14:40:00Z',
                instrument_id: 'AAPL.XNAS',
                product: 'equities',
                source: 'synthetic',
              },
            ],
            next_offset: null,
          });
        case '/api/v1/system/dependencies':
          return Response.json({
            checked_at: '2026-11-02T15:29:00Z',
            checks: [
              {
                dependency: 'market_api',
                state: 'slow',
                method: 'http',
                latency_ms: 620,
                http_status: 200,
              },
              {
                dependency: 'broker_api',
                state: 'reachable',
                method: 'tcp',
                latency_ms: 18,
              },
              {
                dependency: 'google_drive',
                state: 'reachable',
                method: 'http',
                latency_ms: 95,
                http_status: 200,
              },
              {
                dependency: 'ibkr',
                state: 'reachable',
                method: 'tcp',
                latency_ms: 11,
              },
              {
                dependency: 'thetadata',
                state: 'unconfigured',
              },
            ],
          });
        case '/api/v1/market/calendar':
          return Response.json({ events: [], coverage: [] });
        case '/api/v1/market/calendar/external':
          return Response.json({
            status: 'empty',
            events: [],
            budget_exhausted: false,
          });
        case '/api/v1/market/products':
        case '/api/v1/market/instruments':
        case '/api/v1/indicators':
          return Response.json({ items: [] });
        case '/api/v1/market/subscriptions':
          return Response.json({ web: { limit: 8, active: 0, available: 8 } });
        case '/api/v1/market/depth-focus':
          return Response.json({ instrument_id: null });
        default:
          if (url.pathname.startsWith('/api/v1/watchlists/')) {
            return Response.json({
              id: url.pathname.split('/').pop(),
              revision: 1,
              instrument_ids: [],
            });
          }
          return Response.json({}, { status: 503 });
      }
    });

    mount('/dashboard', false);

    const posture = within(
      await screen.findByRole('region', { name: '管理员全域安全与运行态势' }),
    );
    expect(await posture.findByText('2 条未确认')).toBeVisible();
    expect(await posture.findByText('降级可恢复')).toBeVisible();
    expect(posture.getByText(/行情 API 620ms/)).toBeVisible();
    expect(
      posture.getByRole('link', { name: 'AAPL 空洞图 ↗' }),
    ).toHaveAttribute('href', '/market/coverage?symbol=AAPL');
    expect(MockEventSource.opened).toHaveLength(1);

    // Seed a backtest job query in QueryClient to verify job SSE invalidation.
    queryClient.setQueryData(['backtests-web', 'job', '77'], {
      status: 'running',
    });
    expect(
      queryClient.getQueryState(['backtests-web', 'job', '77'])?.isInvalidated,
    ).toBe(false);

    pendingAlerts = 0;
    backupDegraded = false;
    const stream = MockEventSource.opened[0];

    await act(async () => {
      stream.frame('alert', {
        schema_version: '1.0',
        kind: 'alert',
        alert: {
          id: 'alert-0',
          condition: 'source_unavailable',
          disposition: 'observed',
          duplicate_count: 0,
          observed_at: '2026-11-02T15:31:00Z',
          phase: 'recovered',
          severity: 'warning',
        },
      });
      stream.frame('backup', {
        schema_version: '1.0',
        kind: 'backup',
        backup: {
          state: 'ok',
          alert: false,
          degraded: false,
        },
      });
      stream.frame('job', {
        schema_version: '1.0',
        kind: 'job',
        job: {
          id: '77',
          status: 'succeeded',
          attempt: 1,
        },
      });
    });

    expect(await posture.findByText('0 条未确认')).toBeVisible();
    expect(await posture.findByText('水位已核验')).toBeVisible();
    expect(alertReads).toBeGreaterThanOrEqual(2);
    expect(backupReads).toBeGreaterThanOrEqual(2);
    await waitFor(() =>
      expect(
        queryClient.getQueryState(['backtests-web', 'job', '77'])
          ?.isInvalidated,
      ).toBe(true),
    );
  });
});

it('refreshes active stop status with the deck and separates internal simulation from Paper', async () => {
  let state: 'open' | 'closed' | 'failed' = 'open';
  let reads = 0;
  vi.stubGlobal('fetch', async (request: Request) => {
    switch (new URL(request.url).pathname) {
      case '/api/v1/me/capabilities':
        return Response.json({
          subject: 'admin',
          products: ['portfolio'],
          csrf_token: 'csrf-syn-1',
        });
      case '/api/v1/system/status':
        return Response.json(systemStatus);
      case '/api/v1/accounts/subaccounts': {
        reads++;
        if (state === 'failed') return Response.json({}, { status: 502 });
        const environments =
          state === 'open' ? ['simulate'] : ['simulate', 'paper', 'live'];
        return Response.json({
          state: 'available',
          generated_ms: 1798286400000,
          global_fence: state === 'closed' ? { active: true } : null,
          entities: environments.map((environment) => ({
            environment,
            active_fences: [],
            sub_accounts: [{ execution_enabled: environment !== 'live' }],
          })),
        });
      }
      default:
        return Response.json({}, { status: 404 });
    }
  });
  const user = userEvent.setup();
  mount('/dashboard');
  expect(
    await screen.findByText(
      'Paper 0/0 · Live 0/0 · 内部模拟 1/1',
      {},
      { timeout: 5000 },
    ),
  ).toBeVisible();
  for (const next of ['closed', 'open', 'failed'] as const) {
    state = next;
    await user.click(await screen.findByRole('button', { name: '刷新态势' }));
    if (next === 'closed') {
      expect(await screen.findByText('全局停单保护')).toBeVisible();
      expect(
        screen.getByText('Paper 1/1 · Live 0/1 · 内部模拟 1/1'),
      ).toBeVisible();
    } else if (next === 'open') {
      expect(await screen.findByText('三级停单正常')).toBeVisible();
    } else {
      expect(await screen.findByText('子账户总览暂不可读')).toBeVisible();
      expect(screen.queryByText(/全局 放行/)).toBeNull();
    }
  }
  expect(reads).toBe(4);
});
