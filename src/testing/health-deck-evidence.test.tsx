import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import type { Product } from '../api/generated/types.gen';
import FirstScreenAdminCards from '../app/routes/FirstScreenAdminCards';
import { FirstScreenHealthDeck } from '../app/routes/FirstScreenHealthDeck';
import { terminalHref } from '../app/routes/registry';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount(
  products: Product[],
  responses: Record<string, unknown>,
  search = '',
) {
  const requests: string[] = [];
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      requests.push(url.pathname);
      if (!Object.hasOwn(responses, url.pathname)) {
        return Response.json({}, { status: 403 });
      }
      return Response.json(responses[url.pathname]);
    }),
  );
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FirstScreenAdminCards products={products} search={search} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return requests;
}

const capacity = '/api/v1/research/capacity';
const quality = '/api/v1/quality/gaps';
const dispatcher = {
  status: 'unconfigured',
  active_colab_sessions: 0,
  max_colab_sessions: 0,
  available_tiers: [],
  remaining_daily_cu: null,
  reaped_orphans: 0,
  low_cu_alert: false,
  online_research_nodes: 0,
};

it('filters acknowledged and recovered events from unacknowledged in-app and pending alerts', async () => {
  mount(['notifications'], {
    '/api/v1/alerts': {
      items: [
        { disposition: 'in_app', severity: 'urgent' },
        { disposition: 'in_app', acknowledged_at: '2026-11-02T15:30:00Z' },
        { disposition: 'observed' },
        { disposition: 'pending', phase: 'recovered', severity: 'urgent' },
        {
          disposition: 'pending',
          phase: 'triggered',
          severity: 'urgent',
          incident_active: false,
        },
      ],
      next_cursor: null,
    },
  });
  expect(await screen.findByText('1 条未确认（紧急 1）')).toBeVisible();
  const [request] = vi.mocked(fetch).mock.calls[0];
  expect(
    new URL((request as Request).url).searchParams.get('unacknowledged'),
  ).toBe('true');
});

it('shows current low CU and the exact quota text, without treating tiers as inventory', async () => {
  mount(['strategy_research'], {
    [capacity]: {
      state: 'current',
      observed_at: '2026-12-27T15:16:00Z',
      dispatcher: {
        ...dispatcher,
        available_tiers: ['T4'],
        status: 'attention',
        remaining_daily_cu: '0.1000000000000001',
        low_cu_alert: true,
      },
      nodes: [],
    },
  });
  expect(await screen.findByText('Colab 低配额预警')).toBeVisible();
  expect(screen.getByText(/0\.1000000000000001/)).toBeVisible();
  expect(screen.queryByText(/T4|空闲 GPU/)).toBeNull();
});

it('keeps existing deep links intact and carries only replay flags', () => {
  expect(
    terminalHref(
      '/strategies?library=studies&capacity=1',
      'portfolio=replay&account=DEMO',
    ),
  ).toBe('/strategies?library=studies&capacity=1&portfolio=replay');
  expect(
    terminalHref('/portfolio?portfolio=subaccounts', 'calendar=replay'),
  ).toBe('/portfolio?portfolio=subaccounts&calendar=replay');
});

it('does not load a live domain in its own replay or silently exit portfolio replay', () => {
  const requests = mount(
    ['portfolio', 'strategy_research'],
    {},
    'portfolio=replay&research=replay',
  );
  expect(screen.getByRole('link', { name: '子账户管控 ↗' })).toHaveAttribute(
    'href',
    '/portfolio?view=subaccounts&research=replay&portfolio=replay',
  );
  expect(screen.getByText('回放不读取正式子账户')).toBeVisible();
  expect(screen.getByText('回放不读取正式算力')).toBeVisible();
  expect(requests).toEqual([]);
});

it('distinguishes an absent capacity snapshot from a healthy dispatcher', async () => {
  const requests = mount(
    ['strategy_research'],
    {
      [capacity]: { state: 'unconfigured', dispatcher, nodes: [] },
    },
    'portfolio=replay',
  );
  expect(await screen.findByText('研究端暂无算力快照')).toBeVisible();
  expect(screen.getByText('算力未知')).toBeVisible();
  expect(screen.getByRole('link', { name: '研究算力 ↗' })).toHaveAttribute(
    'href',
    '/strategies?library=studies&capacity=1&portfolio=replay',
  );
  expect(requests).toEqual([capacity]);
});

it('does not turn stale CU and node counts into live observations', async () => {
  mount(['strategy_research'], {
    [capacity]: {
      state: 'stale',
      dispatcher: {
        ...dispatcher,
        status: 'running',
        remaining_daily_cu: '0.75',
        low_cu_alert: true,
        online_research_nodes: 2,
      },
      nodes: [],
    },
  });
  expect(await screen.findByText('算力快照过期')).toBeVisible();
  expect(screen.getByText(/上次观测.*0\.75.*2 台/)).toBeVisible();
  expect(screen.queryByText('Colab 低配额预警')).toBeNull();
});

it('keeps disabled stop controls and paginated alerts out of all-clear claims', async () => {
  mount(['portfolio', 'notifications'], {
    '/api/v1/accounts/subaccounts': {
      state: 'disabled',
      entities: [],
      global_fence: null,
      generated_ms: 0,
    },
    '/api/v1/alerts': { items: [], next_cursor: '100' },
  });
  expect(await screen.findByText('停单状态未知')).toBeVisible();
  expect(await screen.findByText('仍有告警待核对')).toBeVisible();
  expect(screen.queryByText(/全局 放行|无积压异常/)).toBeNull();
});

it('does not use the integrations grant to read restricted quality data or report stale services as live', async () => {
  const requests = mount(['integrations'], {
    '/api/v1/system/production': {
      state: 'stale',
      detail: { services: [{ component: 'finance', state: 'running' }] },
    },
    '/api/v1/system/dependencies': {
      checked_at: '2026-11-02T15:00:00Z',
      checks: [
        'market_api',
        'broker_api',
        'google_drive',
        'ibkr',
        'thetadata',
      ].map((dependency) => ({ dependency, state: 'unconfigured' })),
    },
    '/api/v1/backup/status': { state: 'disabled' },
  });
  expect(await screen.findByText('生产快照陈旧')).toBeVisible();
  expect(await screen.findByText('5 项未配置')).toBeVisible();
  expect(screen.queryByText(/1 \/ 1 服务运行|全部连通/)).toBeNull();
  expect(requests).not.toContain(quality);
});

it('checks all three exact watermarks with only the market grant', async () => {
  const value = '9007199254740993';
  const requests = mount(
    ['restricted_market_data'],
    {
      [quality]: {
        state: 'available',
        items: [],
        coverage: [value, '9007199254740992', null].map((remote_verified) => ({
          watermarks: {
            local_durable: value,
            projected: value,
            remote_verified,
          },
        })),
      },
    },
    'calendar=replay',
  );
  expect(await screen.findByText('三级水位对齐 1/3 源')).toBeVisible();
  expect(screen.getByText('水位待核对')).toBeVisible();
  expect(requests).toEqual([quality]);
});

it('does not turn missing quality evidence into zero gaps', async () => {
  mount(
    ['restricted_market_data'],
    { [quality]: { state: 'unavailable', coverage: [], items: [] } },
    'calendar=replay',
  );
  expect(await screen.findByText('暂无采集质量观测')).toBeVisible();
  expect(screen.queryByText(/0 处缺口|链路正常/)).toBeNull();
});

it('clears the healthy deck indicator if a status refresh fails', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const status = {
    web: {
      version: '1.0.0',
      commit: 'abcdef',
      started_at: '2026-11-02T14:00:00Z',
    },
    database: { ok: true, latency_ms: 8 },
    finance: { ok: true, latency_ms: 9, circuit: 'closed' },
    market: {
      state: 'ready',
      source: 'synthetic',
      fresh: true,
      instrument_count: 2,
      stale_count: 0,
    },
    notifications: { state: 'idle' },
  };
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json(status))
      .mockResolvedValue(Response.json({}, { status: 503 })),
  );
  const { container } = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FirstScreenHealthDeck
          replay
          collapsed={false}
          onToggleCollapsed={() => {}}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByText('Web 服务')).toBeVisible();
  expect(container.querySelector('.health-deck-orb')).toHaveAttribute(
    'data-tone',
    'good',
  );
  fireEvent.click(screen.getByRole('button', { name: '刷新态势' }));
  expect(await screen.findByText('系统状态加载失败')).toBeVisible();
  expect(container.querySelector('.health-deck-orb')).not.toHaveAttribute(
    'data-tone',
    'good',
  );
});

it('keeps the market-only dashboard request budget and lets the operator check quality explicitly', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    const path = new URL(request.url).pathname;
    requests.push(path);
    if (path === '/api/v1/me/capabilities')
      return Response.json({
        subject: 'admin',
        products: ['restricted_market_data'],
        csrf_token: 'fixture-csrf',
      });
    if (path === quality)
      return Response.json({ state: 'unavailable', items: [], coverage: [] });
    return Response.json({}, { status: 503 });
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/dashboard?calendar=replay']}>
        <FirstScreenHealthDeck
          replay={false}
          collapsed={false}
          onToggleCollapsed={() => {}}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const check = await screen.findByRole('button', { name: '核对分钟缺口' });
  expect(requests).not.toContain(quality);
  fireEvent.click(check);
  expect(await screen.findByText('暂无采集质量观测')).toBeVisible();
  expect(requests.filter((path) => path === quality)).toEqual([quality]);
  expect(requests).not.toContain('/api/v1/system/production');
});
