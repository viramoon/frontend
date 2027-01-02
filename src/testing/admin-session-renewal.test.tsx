import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import {
  MemoryRouter,
  useNavigate,
  type NavigateFunction,
} from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import {
  adminSessionExpiresAt,
  BACKGROUND_POLL_HEADER,
  checkAdminSession,
  DEFAULT_ADMIN_SESSION_TTL_SECONDS,
  notifyAdminSessionActivity,
  renewAdminSession,
} from '../api/adminWeb';
import { currentPermit, readChannelPermit } from '../api/channelPermit';
import { webIntegrations } from '../api/integrationsWeb';
import { AppRoutes } from '../app/routes/AppRoutes';
import { Entry } from '../app/routes/Audience';

const CAPABILITIES = '/api/v1/me/capabilities';
const ADMIN_SESSION = '/api/v1/admin/session';
const ALERTS = '/api/v1/alerts';
const PRODUCTION_STATUS = '/api/v1/system/production';
const PRODUCTION_ACTION = '/manage/production/action';
const PUBLIC_BOARD = '/public/board';

const BASE_TIME = Date.UTC(2026, 6, 1, 12, 0, 0);
const FULL_TTL_SECONDS = DEFAULT_ADMIN_SESSION_TTL_SECONDS; // 3600s (60 min)
const FULL_TTL_MS = FULL_TTL_SECONDS * 1000;

const sampleAlert = {
  id: '10000000-0000-4000-8000-000000000099',
  condition: 'source_unavailable',
  severity: 'urgent',
  sequence: '1001',
  phase: 'triggered',
  disposition: 'pending',
  duplicate_count: 0,
  created_at: '2026-07-01T11:55:00Z',
  observed_at: '2026-07-01T11:55:00Z',
  deliveries: [],
  silenced_until: null,
};

let client: QueryClient;
let navigate: NavigateFunction;

function NavigationBridge() {
  navigate = useNavigate();
  return null;
}

class MockEventSource extends EventTarget {
  static opened: MockEventSource[] = [];
  close = vi.fn();
  constructor(public url: string) {
    super();
    MockEventSource.opened.push(this);
  }
}

async function flushMicrotasks(rounds = 12) {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
  }
}

async function settle(passes = 4) {
  for (let i = 0; i < passes; i++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
      await flushMicrotasks();
    });
  }
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    await flushMicrotasks();
  });
  await settle();
}

beforeAll(async () => {
  await Promise.all([
    import('../app/routes/OperationsRoutes'),
    import('../app/routes/LiveMarket'),
    import('../app/routes/AppRoutes'),
  ]);
});

afterEach(() => {
  cleanup();
  client?.clear();
  document.querySelector('meta[name="fertile-guest-board"]')?.remove();
  localStorage.clear();
  sessionStorage.clear();
  MockEventSource.opened = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('keeps an unknown session read-only until expiry is confirmed, then renews on activity', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(BASE_TIME);
  let csrf = 'synthetic-restored';
  let remaining: number | undefined;
  const writes: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (request.method === 'GET' && path === CAPABILITIES)
        return Response.json({
          subject: 'admin',
          products: ['strategy_research'],
          csrf_token: csrf,
          expires_in: remaining,
        });
      writes.push(`${request.method} ${path}`);
      return Response.json({ csrf_token: csrf, expires_in: FULL_TTL_SECONDS });
    }),
  );
  await checkAdminSession();
  await advance(310_000);
  notifyAdminSessionActivity();
  await settle();
  expect(writes).toEqual([]);

  remaining = 300;
  await checkAdminSession(undefined, { background: true });
  expect(writes).toEqual([]);
  notifyAdminSessionActivity();
  notifyAdminSessionActivity();
  await settle();
  expect(writes).toEqual([`PUT ${ADMIN_SESSION}`]);
  expect(adminSessionExpiresAt()).toBe(Date.now() + FULL_TTL_MS);

  csrf = 'synthetic-other';
  remaining = undefined;
  await checkAdminSession();
  await advance(310_000);
  notifyAdminSessionActivity();
  await settle();
  expect(writes).toEqual([`PUT ${ADMIN_SESSION}`]);
});

it('aligns with 60-minute default TTL, renews on 55th-minute interaction with throttling, and stays valid past minute 60 without resetting form state', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(BASE_TIME);

  let serverExpiresAt = Date.now() + FULL_TTL_MS;
  let csrf = 'synthetic-csrf-initial';
  let renewCalls = 0;
  let ackCalls = 0;
  const seenCapabilitiesBackgroundHeaders: (string | null)[] = [];
  const seenRenewHeaders: {
    origin: string | null;
    csrf: string | null;
    background: string | null;
  }[] = [];
  const seenAckCsrfs: (string | null)[] = [];

  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      const now = Date.now();
      const remaining = Math.ceil((serverExpiresAt - now) / 1000);
      const active = remaining > 0;

      if (url.pathname === CAPABILITIES && request.method === 'GET') {
        seenCapabilitiesBackgroundHeaders.push(
          request.headers.get(BACKGROUND_POLL_HEADER),
        );
        return Response.json(
          active
            ? {
                subject: 'admin',
                products: ['notifications', 'integrations', 'portfolio'],
                csrf_token: csrf,
                expires_in: remaining,
              }
            : { subject: 'anonymous', products: [] },
          active
            ? { headers: { 'X-Admin-Session-Expires-In': String(remaining) } }
            : undefined,
        );
      }

      if (url.pathname === ADMIN_SESSION && request.method === 'PUT') {
        renewCalls += 1;
        seenRenewHeaders.push({
          origin: request.headers.get('Origin'),
          csrf: request.headers.get('X-CSRF-Token'),
          background: request.headers.get(BACKGROUND_POLL_HEADER),
        });
        if (!active || request.headers.get('X-CSRF-Token') !== csrf) {
          return Response.json(
            { error: { code: 'authentication_required' } },
            { status: 401 },
          );
        }
        serverExpiresAt = now + FULL_TTL_MS;
        csrf = 'synthetic-csrf-renewed';
        return Response.json(
          { csrf_token: csrf, expires_in: FULL_TTL_SECONDS },
          {
            status: 200,
            headers: {
              'X-Admin-Session-Expires-In': String(FULL_TTL_SECONDS),
            },
          },
        );
      }

      if (url.pathname === ALERTS && request.method === 'GET') {
        return active
          ? Response.json({ items: [sampleAlert] })
          : Response.json({}, { status: 401 });
      }

      if (
        url.pathname === `${ALERTS}/${sampleAlert.id}/ack` &&
        request.method === 'POST'
      ) {
        ackCalls += 1;
        seenAckCsrfs.push(request.headers.get('X-CSRF-Token'));
        if (!active) return Response.json({}, { status: 401 });
        serverExpiresAt = now + FULL_TTL_MS;
        return Response.json(
          { ...sampleAlert, disposition: 'acknowledged' },
          {
            headers: {
              'X-Admin-Session-Expires-In': String(FULL_TTL_SECONDS),
            },
          },
        );
      }

      throw new Error(`Unexpected request: ${request.method} ${url.pathname}`);
    }),
  );

  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/alerts']}>
        <NavigationBridge />
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  await advance(10);
  expect(screen.getByText('采集源不可用')).toBeVisible();

  // Open capsule to check 60-minute initial countdown (no 15-minute lockout).
  const trigger = screen.getByRole('button', {
    name: '会话与权限 · 管理员在线',
  });
  fireEvent.click(trigger);
  expect(screen.getByText('会话剩余 60 分钟')).toBeVisible();
  // Close capsule before idle wait.
  fireEvent.click(trigger);

  // Preserve in-page form state (checkbox checked) across renewal.
  const checkbox = screen.getByRole('checkbox');
  fireEvent.click(checkbox);
  expect(checkbox).toBeChecked();
  // Clicks within the initial 60s throttle window must not trigger PUT.
  expect(renewCalls).toBe(0);

  // Advance 55 minutes with only background polling (no user interaction).
  await advance(55 * 60 * 1000);
  expect(renewCalls).toBe(0);
  expect(seenCapabilitiesBackgroundHeaders.length).toBeGreaterThan(5);
  expect(
    seenCapabilitiesBackgroundHeaders.every((header) => header === '1'),
  ).toBe(true);

  // At minute 55 (5 minutes remaining), user interacts via keydown + click + input.
  await act(async () => {
    fireEvent.keyDown(window, { key: 'a' });
    fireEvent.input(checkbox);
    fireEvent.pointerDown(checkbox);
    await flushMicrotasks();
  });

  // Throttled to exactly one PUT /api/v1/admin/session with Origin + CSRF and no background poll header.
  expect(renewCalls).toBe(1);
  expect(seenRenewHeaders[0]).toEqual({
    origin: window.location.origin,
    csrf: 'synthetic-csrf-initial',
    background: null,
  });
  // Form state and DOM node are retained across renewal (no remount).
  expect(screen.getByRole('checkbox')).toBe(checkbox);
  expect(checkbox).toBeChecked();

  // Advance another 15 minutes to minute 70 (10 minutes past the original 60m deadline).
  await advance(15 * 60 * 1000);
  expect(screen.getByText('采集源不可用')).toBeVisible();

  // Open capsule: remaining time is ~45 minutes (renewed from minute 55 to minute 115).
  fireEvent.click(
    screen.getByRole('button', { name: '会话与权限 · 管理员在线' }),
  );
  expect(screen.getByText('会话剩余 45 分钟')).toBeVisible();

  // Submitting an admin write at minute 70 succeeds with the renewed session.
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '确认告警' }));
    await flushMicrotasks();
  });
  expect(ackCalls).toBe(1);
  expect(seenAckCsrfs[0]).toBe('synthetic-csrf-renewed');

  // Route/tab switch after throttle window triggers renewal too.
  await advance(65 * 1000);
  const renewBeforeNav = renewCalls;
  await act(async () => {
    await navigate('/alerts?unacknowledged=true');
    await flushMicrotasks();
  });
  expect(renewCalls).toBe(renewBeforeNav + 1);
  expect(localStorage.length).toBe(0);
  expect(sessionStorage.length).toBe(0);
});

it('never renews on background polls alone and strictly expires at 60 minutes, clearing private cache and returning to guest view', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(BASE_TIME);

  const meta = document.createElement('meta');
  meta.name = 'fertile-guest-board';
  meta.content = 'v1';
  document.head.append(meta);

  let serverExpiresAt = Date.now() + FULL_TTL_MS;
  let renewCalls = 0;
  const pollHeaders: { path: string; header: string | null }[] = [];

  vi.stubGlobal('EventSource', MockEventSource);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      const now = Date.now();
      const remaining = Math.ceil((serverExpiresAt - now) / 1000);
      const active = remaining > 0;

      if (url.pathname === ADMIN_SESSION && request.method === 'PUT') {
        renewCalls += 1;
        return Response.json({}, { status: 400 });
      }
      if (url.pathname === CAPABILITIES && request.method === 'GET') {
        pollHeaders.push({
          path: url.pathname,
          header: request.headers.get(BACKGROUND_POLL_HEADER),
        });
        return Response.json(
          active
            ? {
                subject: 'admin',
                products: ['notifications', 'integrations', 'portfolio'],
                csrf_token: 'synthetic-idle-csrf',
                expires_in: remaining,
              }
            : { subject: 'anonymous', products: [] },
        );
      }
      if (url.pathname === ALERTS) {
        return active
          ? Response.json({ items: [sampleAlert] })
          : Response.json({}, { status: 401 });
      }
      if (url.pathname === PRODUCTION_STATUS) {
        pollHeaders.push({
          path: url.pathname,
          header: request.headers.get(BACKGROUND_POLL_HEADER),
        });
        return Response.json({ state: 'unmanaged' });
      }
      if (url.pathname === PRODUCTION_ACTION && request.method === 'POST') {
        pollHeaders.push({
          path: url.pathname,
          header: request.headers.get(BACKGROUND_POLL_HEADER),
        });
        return Response.json({ status: { channels: {} } });
      }
      if (url.pathname === PUBLIC_BOARD) {
        return Response.json({
          accounts: [],
          strategies: [],
          kol: ['公开观点'],
          events: [],
        });
      }
      throw new Error(`Unexpected request: ${request.method} ${url.pathname}`);
    }),
  );

  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/alerts']}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  await advance(10);
  expect(screen.getByText('采集源不可用')).toBeVisible();
  client.setQueryData(['portfolio', 'web', 'private-holdings'], {
    secret: 'holder-only',
  });
  client.setQueryData(['options-web', 'chain'], { secret: 'options-only' });

  // Also invoke production status & host channel status background polls.
  await act(async () => {
    await webIntegrations.production(new AbortController().signal);
    await readChannelPermit(
      'paper',
      'alpha',
      new AbortController().signal,
      null,
    );
  });

  // Advance 59 minutes: still active, zero PUT renewals.
  await advance(59 * 60 * 1000);
  expect(renewCalls).toBe(0);
  expect(screen.getByText('采集源不可用')).toBeVisible();

  // Cross the 60-minute boundary with no user interaction.
  await advance(60 * 1000 + 50);

  expect(renewCalls).toBe(0);
  expect(pollHeaders.length).toBeGreaterThan(10);
  expect(pollHeaders.every((entry) => entry.header === '1')).toBe(true);
  expect(screen.queryByText('采集源不可用')).toBeNull();
  expect(screen.getByText('此页面需要 web 管理员会话。')).toBeVisible();
  expect(client.getQueryData(['u4', 'web', 'alerts'])).toBeUndefined();
  expect(
    client.getQueryData(['portfolio', 'web', 'private-holdings']),
  ).toBeUndefined();
  expect(client.getQueryData(['options-web', 'chain'])).toBeUndefined();
  expect(adminSessionExpiresAt()).toBeUndefined();
  expect(localStorage.length).toBe(0);
  expect(sessionStorage.length).toBe(0);

  // Also verify managed guest-board Entry switches back to guest board after 60m idle.
  cleanup();
  client.clear();
  serverExpiresAt = Date.now() + FULL_TTL_MS;

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/alerts']}>
        <Entry />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await advance(50);
  expect(screen.getByText('采集源不可用')).toBeVisible();
  client.setQueryData(['trading', 'web', 'orders'], ['private']);

  await advance(60 * 60 * 1000 + 50);
  expect(renewCalls).toBe(0);
  expect(screen.queryByText('采集源不可用')).toBeNull();
  expect(screen.getByText('公开观点')).toBeVisible();
  expect(client.getQueryData(['trading', 'web', 'orders'])).toBeUndefined();
});

it('rejects late renewal on server 401 without reviving the session and immediately clears private cache and streams', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(BASE_TIME);

  let serverAlive = true;
  vi.stubGlobal('EventSource', MockEventSource);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      if (url.pathname === CAPABILITIES) {
        return Response.json(
          serverAlive
            ? {
                subject: 'admin',
                products: [
                  'notifications',
                  'restricted_market_data',
                  'portfolio',
                ],
                csrf_token: 'synthetic-expiring-csrf',
                expires_in: FULL_TTL_SECONDS,
              }
            : { subject: 'anonymous', products: [] },
        );
      }
      if (url.pathname === ADMIN_SESSION && request.method === 'PUT') {
        return Response.json(
          { error: { code: 'authentication_required' } },
          { status: 401 },
        );
      }
      if (url.pathname === ALERTS) {
        return serverAlive
          ? Response.json({ items: [sampleAlert] })
          : Response.json({}, { status: 401 });
      }
      if (url.pathname === '/api/v1/portfolio') {
        return Response.json({
          state: 'disconnected',
          reason: 'account_source_unconfigured',
        });
      }
      if (url.pathname.startsWith('/api/v1/watchlists/')) {
        return Response.json({
          id: 'default',
          instrument_ids: [],
          revision: 1,
        });
      }
      if (
        url.pathname === '/api/v1/market/calendar' ||
        url.pathname === '/api/v1/market/calendar/external'
      ) {
        return Response.json({ events: [], status: 'empty' });
      }
      if (url.pathname === '/api/v1/market/depth-focus') {
        return Response.json({ instrument_id: null });
      }
      if (url.pathname === '/api/v1/market/subscriptions') {
        return Response.json({ web: { limit: 8, active: 0, available: 8 } });
      }
      if (
        url.pathname === '/api/v1/market/instruments' ||
        url.pathname === '/api/v1/market/products' ||
        url.pathname === '/api/v1/indicators'
      ) {
        return Response.json({ items: [] });
      }
      return Response.json({}, { status: 503 });
    }),
  );

  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  await advance(50);
  expect(MockEventSource.opened.length).toBeGreaterThanOrEqual(1);
  const initialStream = MockEventSource.opened[0];
  client.setQueryData(['u4', 'web', 'alerts'], [sampleAlert]);
  client.setQueryData(['research', 'web', 'strategies'], ['private-strategy']);

  // Advance past throttle window, then expire server-side (e.g. clock expiry or token rotation).
  await advance(2 * 60 * 1000);
  serverAlive = false;

  // Late user interaction triggers PUT /api/v1/admin/session -> server returns 401.
  let lateResult: Awaited<ReturnType<typeof renewAdminSession>> | undefined;
  await act(async () => {
    lateResult = await renewAdminSession({ force: true });
    await flushMicrotasks();
  });

  expect(lateResult).toEqual({ status: 'expired' });
  expect(adminSessionExpiresAt()).toBeUndefined();
  expect(client.getQueryData(['u4', 'web', 'alerts'])).toBeUndefined();
  expect(
    client.getQueryData(['research', 'web', 'strategies']),
  ).toBeUndefined();
  expect(initialStream.close).toHaveBeenCalled();
  expect(
    screen.getByText(
      /^(此页面需要 web 管理员会话。|登录后可查看完整行情与管理状态。)$/,
    ),
  ).toBeVisible();

  // Further renewal attempts cannot revive the expired session.
  expect(await renewAdminSession({ force: true })).toEqual({
    status: 'inactive',
  });
  expect(localStorage.length).toBe(0);
  expect(sessionStorage.length).toBe(0);
});

it('clears private query cache, resets to guest state, and writes no sensitive storage on active sign-out', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(BASE_TIME);

  const meta = document.createElement('meta');
  meta.name = 'fertile-guest-board';
  meta.content = 'v1';
  document.head.append(meta);

  let signedIn = true;
  let deleteCalled = false;
  const csrf = 'synthetic-signout-csrf';

  vi.stubGlobal('EventSource', MockEventSource);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      if (url.pathname === CAPABILITIES) {
        return Response.json(
          signedIn
            ? {
                subject: 'admin',
                products: ['notifications', 'portfolio'],
                csrf_token: csrf,
                expires_in: FULL_TTL_SECONDS,
              }
            : { subject: 'anonymous', products: [] },
        );
      }
      if (url.pathname === ADMIN_SESSION && request.method === 'DELETE') {
        expect(request.headers.get('Origin')).toBe(window.location.origin);
        expect(request.headers.get('X-CSRF-Token')).toBe(csrf);
        deleteCalled = true;
        signedIn = false;
        return new Response(null, { status: 204 });
      }
      if (url.pathname === ALERTS) {
        return signedIn
          ? Response.json({ items: [sampleAlert] })
          : Response.json({}, { status: 401 });
      }
      if (url.pathname === PUBLIC_BOARD) {
        return Response.json({
          accounts: [],
          strategies: [],
          kol: ['安全退出后仅见公开内容'],
          events: [],
        });
      }
      throw new Error(`Unexpected request: ${request.method} ${url.pathname}`);
    }),
  );

  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/alerts']}>
        <Entry />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  await advance(50);
  expect(screen.getByText('采集源不可用')).toBeVisible();
  client.setQueryData(['portfolio', 'web', 'accounts'], ['private-account']);

  // Open capsule and click sign out.
  fireEvent.click(
    screen.getByRole('button', { name: '会话与权限 · 管理员在线' }),
  );
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '安全退出管理员会话' }));
    await flushMicrotasks();
  });

  expect(deleteCalled).toBe(true);
  expect(adminSessionExpiresAt()).toBeUndefined();
  expect(screen.queryByText('采集源不可用')).toBeNull();
  expect(screen.getByText('安全退出后仅见公开内容')).toBeVisible();
  expect(client.getQueryData(['u4', 'web', 'alerts'])).toBeUndefined();
  expect(client.getQueryData(['portfolio', 'web', 'accounts'])).toBeUndefined();
  expect(localStorage.length).toBe(0);
  expect(sessionStorage.length).toBe(0);
  expect(document.body.innerHTML).not.toContain(csrf);
});

it('handles same-origin production postMessage heartbeat, rejects cross-origin messages, degrades gracefully on 404/405, syncs X-Admin-Session-Expires-In, and never extends live grants', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(BASE_TIME);

  let renewStatus = 200;
  let renewCalls = 0;

  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      if (url.pathname === CAPABILITIES) {
        return Response.json({
          subject: 'admin',
          products: ['notifications', 'portfolio'],
          csrf_token: 'synthetic-compat-csrf',
        });
      }
      if (url.pathname === ALERTS) {
        return Response.json(
          { items: [sampleAlert] },
          { headers: { 'X-Admin-Session-Expires-In': '2400' } },
        );
      }
      if (url.pathname === ADMIN_SESSION && request.method === 'PUT') {
        renewCalls += 1;
        if (renewStatus === 405) {
          return new Response(null, { status: 405 });
        }
        return Response.json(
          { csrf_token: 'synthetic-compat-csrf', expires_in: 3600 },
          { status: 200, headers: { 'X-Admin-Session-Expires-In': '3600' } },
        );
      }
      throw new Error(`Unexpected request: ${request.method} ${url.pathname}`);
    }),
  );

  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/alerts']}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  await advance(10);
  expect(screen.getByText('采集源不可用')).toBeVisible();
  // Response header X-Admin-Session-Expires-In: 2400 synced the countdown (40 min).
  fireEvent.click(
    screen.getByRole('button', { name: '会话与权限 · 管理员在线' }),
  );
  expect(screen.getByText('会话剩余 40 分钟')).toBeVisible();

  // Advance past throttle window.
  await advance(2 * 60 * 1000);

  // Cross-origin postMessage is strictly ignored.
  await act(async () => {
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://untrusted.example',
        data: { type: 'fertile:production-activity', expires_in: 7200 },
      }),
    );
    await flushMicrotasks();
  });
  expect(renewCalls).toBe(0);

  // Same-origin production iframe heartbeat triggers renewal.
  await act(async () => {
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        data: { type: 'fertile:production-activity' },
      }),
    );
    await flushMicrotasks();
  });
  expect(renewCalls).toBe(1);
  expect(screen.getByText('会话剩余 60 分钟')).toBeVisible();

  // Legacy web returning 405 disables further PUT attempts without breaking the session.
  await advance(2 * 60 * 1000);
  renewStatus = 405;
  expect(await renewAdminSession()).toEqual({ status: 'unsupported' });
  expect(renewCalls).toBe(2);
  await advance(2 * 60 * 1000);
  expect(await renewAdminSession()).toEqual({ status: 'unsupported' });
  expect(renewCalls).toBe(2);
  expect(screen.getByText('采集源不可用')).toBeVisible();

  // Admin session renewal never extends an expired live trading grant.
  const grantNow = Date.now();
  const expiredLiveSlot = {
    configured: true,
    armed: true,
    simulated: false,
    targetAccountId: 'alpha',
    liveGrant: {
      accountId: 'alpha',
      reference: 'grant-live-' + 'b'.repeat(32),
      issuedNs: String(BigInt(grantNow - 10_000) * 1_000_000n),
      expiresNs: String(BigInt(grantNow - 1) * 1_000_000n),
    },
  };
  expect(currentPermit(expiredLiveSlot, 'live', 'alpha', grantNow)).toBeNull();
});
