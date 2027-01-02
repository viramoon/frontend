import '@testing-library/jest-dom/vitest';
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import {
  MemoryRouter,
  useNavigate,
  type NavigateFunction,
} from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';
import { queryClient } from '../api';

const permissions = '/api/v1/me/capabilities';
const alerts = '/api/v1/alerts';
const authorized = {
  subject: 'admin',
  products: [
    'notifications',
    'strategy_research',
    'restricted_market_data',
    'portfolio',
  ],
  csrf_token: 'synthetic-csrf-a',
};
const anonymous = { subject: 'anonymous', products: ['system'] };
const alert = {
  id: '10000000-0000-4000-8000-000000000003',
  condition: 'source_unavailable',
  severity: 'urgent',
  sequence: '9991',
  phase: 'triggered',
  disposition: 'pending',
  duplicate_count: 0,
  created_at: '2000-01-03T12:00:00Z',
  observed_at: '2000-01-03T12:00:00Z',
  deliveries: [],
  silenced_until: null,
};
const alertKey = ['u4', 'web', 'alerts'];
const login = '此页面需要 web 管理员会话。';
const privateTitle = '采集源不可用';
const empty = '没有符合条件的告警';

let client: QueryClient;
let navigate: NavigateFunction;

function Navigation() {
  navigate = useNavigate();
  return null;
}

function mount(
  path: string,
  reply: (path: string, request: Request) => Response | Promise<Response>,
) {
  client = new QueryClient({ defaultOptions: queryClient.getDefaultOptions() });
  const fetch = vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    if (url.origin !== location.origin) throw Error('Unexpected service');
    return reply(url.pathname, request);
  });
  vi.stubGlobal('fetch', fetch);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Navigation />
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return fetch;
}

function deferred() {
  let resolve!: (response: Response) => void;
  const pending = new Promise<Response>((finish) => {
    resolve = finish;
  });
  return { pending, resolve };
}

const visit = (url: string) =>
  act(async () => {
    await navigate(url);
  });
const recheck = () =>
  act(async () => {
    await client.invalidateQueries({ queryKey: ['u4-access'] });
  });

beforeAll(async () => {
  await Promise.all([
    import('../app/routes/OperationsRoutes'),
    import('../app/routes/LiveMarket'),
    import('../features/review/ReviewJournal'),
  ]);
});

afterEach(() => {
  cleanup();
  client.clear();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
});

it('forgets the other products and their private data after an anonymous response, including an offline return', async () => {
  let admin = true;
  const calls = mount('/alerts', (path) => {
    if (path === permissions)
      return Response.json(admin ? authorized : anonymous);
    if (path === alerts && admin) return Response.json({ items: [alert] });
    throw Error('Unexpected read');
  });
  expect(await screen.findByText(privateTitle)).toBeVisible();
  admin = false;
  await visit('/review-journal');
  expect(await screen.findByText(login)).toBeVisible();
  const before = calls.mock.calls.length;
  act(() => onlineManager.setOnline(false));
  await visit('/alerts');
  expect(screen.queryByText(privateTitle)).toBeNull();
  expect(client.getQueryData(alertKey)).toBeUndefined();
  expect(calls).toHaveBeenCalledTimes(before);
  act(() => onlineManager.setOnline(true));
  expect(await screen.findByText(login)).toBeVisible();
  expect(calls).toHaveBeenCalledTimes(before + 1);
});

it('requires a new check when returning to a protected route even before expiry is known', async () => {
  const check = deferred();
  let checks = 0;
  const calls = mount('/alerts', (path) => {
    if (path === permissions)
      return ++checks === 1 ? Response.json(authorized) : check.pending;
    if (path === alerts) return Response.json({ items: [alert] });
    throw Error('Unexpected read');
  });
  expect(await screen.findByText(privateTitle)).toBeVisible();
  await visit('/unknown');
  await visit('/alerts');
  await waitFor(() => expect(checks).toBe(2));
  expect(screen.queryByText(privateTitle)).toBeNull();
  expect(
    calls.mock.calls.filter(([req]) => new URL(req.url).pathname === alerts),
  ).toHaveLength(1);
  check.resolve(Response.json(anonymous));
  expect(await screen.findByText(login)).toBeVisible();
  expect(client.getQueryData(alertKey)).toBeUndefined();
});

it('hides active private contents offline and waits for authorization on reconnect', async () => {
  const check = deferred();
  let checks = 0;
  let reads = 0;
  mount('/alerts', (path) => {
    if (path === permissions)
      return ++checks === 1 ? Response.json(authorized) : check.pending;
    if (path === alerts)
      return Response.json({ items: ++reads === 1 ? [alert] : [] });
    throw Error('Unexpected read');
  });
  expect(await screen.findByText(privateTitle)).toBeVisible();
  act(() => onlineManager.setOnline(false));
  expect(screen.queryByText(privateTitle)).toBeNull();
  expect(client.getQueryData(alertKey)).toBeUndefined();
  act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(checks).toBe(2));
  expect(screen.queryByText(privateTitle)).toBeNull();
  expect(reads).toBe(1);
  check.resolve(Response.json(authorized));
  expect(await screen.findByText(empty)).toBeVisible();
});

it('retains the same session on a normal poll, but replaces the page and cache on session rotation with identical products', async () => {
  let identity = authorized;
  let reads = 0;
  mount('/alerts', (path) => {
    if (path === permissions) return Response.json(identity);
    if (path === alerts)
      return Response.json({ items: ++reads === 1 ? [alert] : [] });
    throw Error('Unexpected read');
  });
  expect(await screen.findByText(privateTitle)).toBeVisible();
  const checkbox = screen.getByRole('checkbox');
  fireEvent.click(checkbox);
  await recheck();
  expect(screen.getByRole('checkbox')).toBe(checkbox);
  expect(checkbox).toBeChecked();
  expect(reads).toBe(1);
  identity = { ...authorized, csrf_token: 'synthetic-csrf-b' };
  await recheck();
  expect(await screen.findByText(empty)).toBeVisible();
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  expect(reads).toBe(2);
  expect(
    JSON.stringify(
      client
        .getQueryCache()
        .getAll()
        .map((q) => [q.queryKey, q.state]),
    ),
  ).not.toContain('synthetic-csrf');
});

it('cancels outstanding private reads, including those ignoring AbortSignal, and preserves public and replay results', async () => {
  let admin = true;
  const earlier = deferred();
  let reads = 0;
  let pendingRequest: Request | undefined;
  mount('/alerts', (path, request) => {
    if (path === permissions)
      return Response.json(admin ? authorized : anonymous);
    if (path === alerts) {
      if (++reads === 1) {
        pendingRequest = request;
        return earlier.pending;
      }
      return Response.json({ items: [] });
    }
    throw Error('Unexpected read');
  });
  await waitFor(() => expect(pendingRequest).toBeDefined());
  const keep = [
    ['u4', 'fixture', 'alerts'],
    ['research', 'fixture', 'runs'],
    ['backtests-web', 'page'],
    ['backtest-review', '1', 'series'],
    ['market', 'symbol-search', 'replay'],
  ];
  const clear = [
    ['options-web', 'chain'],
    ['portfolio', 'web'],
    ['market-calendar', 'external'],
    ['research', 'web', 'strategies'],
    ['backtest-review', '1', 'bars', 'SYN.TEST'],
  ];
  for (const key of [...keep, ...clear]) client.setQueryData(key, 'sample');
  admin = false;
  await recheck();
  expect(await screen.findByText(login)).toBeVisible();
  expect(pendingRequest!.signal.aborted).toBe(true);
  expect(client.getQueryState(alertKey)).toBeUndefined();
  for (const key of keep) expect(client.getQueryData(key)).toBe('sample');
  for (const key of clear) expect(client.getQueryData(key)).toBeUndefined();
  admin = true;
  await recheck();
  expect(await screen.findByText(empty)).toBeVisible();
  await act(async () => earlier.resolve(Response.json({ items: [alert] })));
  expect(screen.getByText(empty)).toBeVisible();
  expect(client.getQueryData(alertKey)).toEqual([]);
});

it('revalidates an expired HTTP session before the next scheduled poll', async () => {
  let admin = true;
  mount('/alerts', (path) => {
    if (path === permissions)
      return Response.json(admin ? authorized : anonymous);
    if (path === alerts)
      return admin
        ? Response.json({ items: [alert] })
        : Response.json(
            { error: { code: 'authentication_required' } },
            { status: 401 },
          );
    throw Error('Unexpected read');
  });
  expect(await screen.findByText(privateTitle)).toBeVisible();
  admin = false;
  await act(() => client.invalidateQueries({ queryKey: alertKey }));
  expect(await screen.findByText(login)).toBeVisible();
  expect(client.getQueryData(alertKey)).toBeUndefined();
});

it('ignores a late authorization result once another route has established the new session', async () => {
  let earlier: Request | undefined;
  const delayed = deferred();
  mount('/review-journal', (path, request) => {
    if (path === permissions) {
      if (!earlier) {
        earlier = request;
        return delayed.pending;
      }
      return Response.json(authorized);
    }
    if (path === alerts) return Response.json({ items: [alert] });
    throw Error('Unexpected read');
  });
  await waitFor(() => expect(earlier).toBeDefined());
  await visit('/alerts');
  expect(await screen.findByText(privateTitle)).toBeVisible();
  expect(earlier!.signal.aborted).toBe(true);
  await act(async () => delayed.resolve(Response.json(anonymous)));
  expect(screen.getByText(privateTitle)).toBeVisible();
  expect(client.getQueryData(alertKey)).toHaveLength(1);
});

it('fails closed when a capabilities poll fails and starts a fresh protected view after recovery', async () => {
  let outage = false;
  let reads = 0;
  mount('/alerts', (path) => {
    if (path === permissions)
      return outage
        ? Response.json({}, { status: 503 })
        : Response.json(authorized);
    if (path === alerts)
      return Response.json({ items: ++reads === 1 ? [alert] : [] });
    throw Error('Unexpected read');
  });
  expect(await screen.findByText(privateTitle)).toBeVisible();
  outage = true;
  await recheck();
  expect(await screen.findByText('读取状态失败')).toBeVisible();
  expect(screen.queryByText(privateTitle)).toBeNull();
  expect(client.getQueryData(alertKey)).toBeUndefined();
  outage = false;
  fireEvent.click(screen.getByRole('button', { name: '重新读取' }));
  expect(await screen.findByText(empty)).toBeVisible();
});

it('refuses a write prepared for a previous session, even if the new session grants the same product', async () => {
  const request = deferred();
  let checks = 0;
  let writes = 0;
  const replacement = { ...authorized, csrf_token: 'synthetic-csrf-b' };
  mount('/alerts', (path, req) => {
    if (path === permissions) {
      ++checks;
      if (checks === 2) return request.pending;
      return Response.json(checks > 2 ? replacement : authorized);
    }
    if (path === alerts)
      return Response.json({ items: checks > 2 ? [] : [alert] });
    if (req.method === 'POST') writes++;
    return Response.json({}, { status: 403 });
  });
  fireEvent.click(await screen.findByRole('button', { name: '确认告警' }));
  await waitFor(() => expect(checks).toBe(2));
  await recheck();
  expect(await screen.findByText(empty)).toBeVisible();
  await act(async () => request.resolve(Response.json(authorized)));
  expect(writes).toBe(0);
  expect(screen.getByText(empty)).toBeVisible();
});

it('reads dashboard holdings from the same product list and closes the old stream when the session changes', async () => {
  const streams: (EventTarget & { close: ReturnType<typeof vi.fn> })[] = [];
  vi.stubGlobal(
    'EventSource',
    class extends EventTarget {
      close = vi.fn();
      constructor() {
        super();
        streams.push(this);
      }
    },
  );
  let identity: typeof authorized | typeof anonymous = authorized;
  let checks = 0;
  let holdings = 0;
  mount('/dashboard', (path) => {
    if (path === permissions) {
      checks++;
      return Response.json(identity);
    }
    if (path === '/api/v1/portfolio') {
      holdings++;
      return Response.json({
        state: 'disconnected',
        reason: 'account_source_unconfigured',
      });
    }
    if (path.startsWith('/api/v1/watchlists/'))
      return Response.json({
        id: path.split('/').pop(),
        instrument_ids: [],
        revision: 1,
      });
    if (
      path === '/api/v1/market/calendar' ||
      path === '/api/v1/market/calendar/external'
    )
      return Response.json({ events: [], status: 'empty' });
    if (path === '/api/v1/market/depth-focus')
      return Response.json({ instrument_id: null });
    if (path === '/api/v1/market/subscriptions')
      return Response.json({ web: { limit: 8, active: 0, available: 8 } });
    if (
      path === '/api/v1/market/instruments' ||
      path === '/api/v1/market/products' ||
      path === '/api/v1/indicators'
    )
      return Response.json({ items: [] });
    return Response.json({}, { status: 503 });
  });
  await waitFor(() => expect(holdings).toBe(1));
  expect(checks).toBe(1);
  expect(streams).toHaveLength(1);
  identity = { ...authorized, products: ['restricted_market_data'] };
  await recheck();
  await waitFor(() => expect(streams).toHaveLength(2));
  expect(streams[0].close).toHaveBeenCalledOnce();
  expect(holdings).toBe(1);
  expect(checks).toBe(2);
  expect(
    client.getQueryData(['market-calendar', 'portfolio-symbols']),
  ).toBeUndefined();
  identity = anonymous;
  const revoke = (stream: EventTarget) =>
    act(async () => {
      stream.dispatchEvent(
        new MessageEvent('permissions', {
          data: JSON.stringify({
            schema_version: '1.0',
            kind: 'permissions',
            state: 'revoked',
            products: [],
          }),
        }),
      );
    });
  await revoke(streams[0]);
  expect(checks).toBe(2);
  await revoke(streams[1]);
  expect(
    await screen.findByText('登录后可查看完整行情与管理状态。'),
  ).toBeVisible();
  expect(checks).toBe(3);
  expect(streams[1].close).toHaveBeenCalledOnce();
});

it('keeps a newer view intact after an earlier login fails on a different page', async () => {
  const earlier = deferred();
  let admin = false;
  let logins = 0;
  let reads = 0;
  mount('/review-journal', (path) => {
    if (path === permissions)
      return Response.json(admin ? authorized : anonymous);
    if (path === '/api/v1/admin/session') {
      ++logins;
      return earlier.pending;
    }
    if (path === alerts) {
      reads++;
      return Response.json({ items: [alert] });
    }
    throw Error('Unexpected read');
  });
  fireEvent.change(await screen.findByLabelText('管理令牌'), {
    target: { value: 'synthetic-token' },
  });
  fireEvent.click(screen.getByRole('button', { name: '建立管理员会话' }));
  await waitFor(() => expect(logins).toBe(1));
  admin = true;
  await visit('/alerts');
  expect(await screen.findByText(privateTitle)).toBeVisible();
  const checkbox = screen.getByRole('checkbox');
  fireEvent.click(checkbox);
  await act(async () => earlier.resolve(Response.json({}, { status: 401 })));
  expect(reads).toBe(1);
  expect(screen.getByRole('checkbox')).toBe(checkbox);
  expect(checkbox).toBeChecked();
});

it('offers recovery immediately when the check before a write fails', async () => {
  let checks = 0;
  let writes = 0;
  mount('/alerts', (path, req) => {
    if (path === permissions)
      return ++checks === 2
        ? Response.json({}, { status: 503 })
        : Response.json(authorized);
    if (path === alerts) return Response.json({ items: [alert] });
    if (req.method === 'POST') writes++;
    throw Error('Unexpected write');
  });
  fireEvent.click(await screen.findByRole('button', { name: '确认告警' }));
  expect(await screen.findByText('读取状态失败')).toBeVisible();
  expect(screen.queryByText(privateTitle)).toBeNull();
  expect(writes).toBe(0);
  fireEvent.click(screen.getByRole('button', { name: '重新读取' }));
  expect(await screen.findByText(privateTitle)).toBeVisible();
  expect(checks).toBe(3);
});

it('removes private historical bars on revocation while public results stay mounted', async () => {
  const { AdminSession } = await import('../app/routes/AdminSession');
  const { HistoricalReview } = await import(
    '../features/backtest/HistoricalReview'
  );
  client = new QueryClient({ defaultOptions: queryClient.getDefaultOptions() });
  let admin = true;
  let reads = 0;
  vi.stubGlobal('fetch', async (request: Request) => {
    const path = new URL(request.url).pathname;
    if (path === permissions)
      return Response.json(admin ? authorized : anonymous);
    if (path.endsWith('/review/bars')) {
      reads++;
      return Response.json({
        state: 'available',
        instrument_id: 'SYN.TEST',
        bars: [
          {
            session: '2000-01-03',
            open: '77',
            high: '77',
            low: '77',
            close: '77',
            volume: '1',
          },
        ],
      });
    }
    if (path.endsWith('/review'))
      return Response.json({
        state: 'available',
        equity: [],
        benchmark_reason: 'not_configured',
      });
    return Response.json({ state: 'available', items: [], next_cursor: null });
  });
  render(
    <QueryClientProvider client={client}>
      <AdminSession>
        <HistoricalReview
          id="1"
          instrument="SYN.TEST"
          lastSession="2000-01-03"
          currency="USD"
          source="synthetic"
        />
      </AdminSession>
    </QueryClientProvider>,
  );
  const publicResult = await screen.findByText('本次回测未配置基准。');
  const publicFills = await screen.findByText('暂无模拟成交。');
  expect(
    await screen.findByRole('figure', { name: /K 线和成交量/ }),
  ).toBeVisible();
  admin = false;
  await recheck();
  expect(await screen.findByText('当前会话无权读取此回测日线。')).toBeVisible();
  expect(screen.queryByRole('figure', { name: /K 线和成交量/ })).toBeNull();
  expect(publicResult).toBeVisible();
  expect(publicFills).toBeVisible();
  expect(reads).toBe(1);
});

it.each(['revision', 'saved', 'unknown'])(
  'isolates queued watchlist writes across session changes during a %s response',
  async (stage) => {
    const { AdminSession } = await import('../app/routes/AdminSession');
    const { SymbolSession } = await import('../app/routes/SymbolSession');
    const { useSymbolActions } = await import('../components/symbolActions');
    const { useAdminProduct } = await import('../hooks/useAdminProduct');
    let actions!: ReturnType<typeof useSymbolActions>;
    function Symbols() {
      actions = useSymbolActions();
      const access = useAdminProduct('restricted_market_data');
      return access.isSuccess && access.data ? 'ready' : 'waiting';
    }
    client = new QueryClient({
      defaultOptions: queryClient.getDefaultOptions(),
    });
    let identity = authorized;
    const delayed = deferred();
    const writes: string[] = [];
    let reads = 0;
    const list = (instrument_ids: string[] = []) =>
      Response.json({ id: 'default', revision: 1, instrument_ids });
    vi.stubGlobal('fetch', async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (path === permissions) return Response.json(identity);
      if (path !== '/api/v1/watchlists/default')
        throw Error('Unexpected request');
      if (request.method === 'GET')
        return ++reads === 1 && stage === 'revision' ? delayed.pending : list();
      const ids: string[] = (await request.json()).instrument_ids;
      writes.push(...ids);
      return ids[0] === 'OLD.TEST' && stage !== 'revision'
        ? delayed.pending
        : list(ids);
    });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AdminSession>
            <SymbolSession replay={false}>
              <Symbols />
            </SymbolSession>
          </AdminSession>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('ready');
    const old = Promise.allSettled([
      actions.addToWatchlist(['OLD.TEST']),
      actions.addToWatchlist(['QUEUED.TEST']),
    ]);
    await waitFor(() =>
      expect(stage === 'revision' ? reads : writes.length).toBe(1),
    );
    identity = { ...authorized, csrf_token: 'synthetic-csrf-b' };
    await recheck();
    const fresh = actions.addToWatchlist(['NEW.TEST']);
    await waitFor(() => expect(writes).toContain('NEW.TEST'));
    delayed.resolve(
      stage === 'unknown'
        ? Response.json({}, { status: 504 })
        : list(stage === 'saved' ? ['OLD.TEST'] : []),
    );
    const [first, queued] = await old;
    await fresh;
    expect(first.status).toBe(stage === 'saved' ? 'fulfilled' : 'rejected');
    if (stage === 'unknown' && first.status === 'rejected')
      expect(first.reason.message).toContain('无法确认');
    expect(queued.status).toBe('rejected');
    expect(writes).toEqual(
      stage === 'revision' ? ['NEW.TEST'] : ['OLD.TEST', 'NEW.TEST'],
    );
    expect(reads).toBe(2);
  },
);
