import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import type {
  Alert,
  ChannelTest,
  Delivery,
  Rule,
  SilenceRequest,
  SilenceStatus,
  SystemStatus,
} from '../api/generated/types.gen';
import { webAlerts, webNotifications } from '../api/notificationsWeb';
import { AppRoutes } from '../app/routes/AppRoutes';
import { openNavigationGroup } from './navigation';

const time = '2000-01-03T12:00:00Z';
const capabilities = '/api/v1/me/capabilities';
const alerts = '/api/v1/alerts';
const rules = '/api/v1/notification-rules';
const tests = '/api/v1/notification-channels/email/tests';
const session = '/api/v1/admin/session';
const ruleId = '10000000-0000-4000-8000-000000000002';
const alertId = '10000000-0000-4000-8000-000000000003';
const csrf = 'synthetic-csrf-marker';

const admin = {
  subject: 'admin',
  products: ['notifications'],
  csrf_token: csrf,
};
const anonymous = { subject: 'anonymous', products: ['system'] };
const rule: Rule = {
  id: ruleId,
  revision: 4,
  condition: 'source_unavailable',
  severity: 'urgent',
  enabled: true,
  email_enabled: true,
  min_occurrences: 1,
  cooldown_seconds: 300,
  reminder_seconds: 7200,
};
const delivery: Delivery = {
  id: '10000000-0000-4000-8000-000000000004',
  kind: 'alert',
  status: 'failed',
  attempts: [{ attempt: 1, started_at: time, outcome: 'timeout' }],
  deferrals: [],
  summary_attempts: [],
  summary_deferrals: [],
  available_at: time,
  created_at: time,
  updated_at: time,
};
const alert: Alert = {
  id: alertId,
  condition: 'source_unavailable',
  severity: 'urgent',
  sequence: '9007199254740999',
  phase: 'triggered',
  disposition: 'pending',
  duplicate_count: 0,
  created_at: time,
  observed_at: time,
  deliveries: [delivery],
};

let client: QueryClient;

beforeAll(async () => {
  await import('../app/routes/OperationsRoutes');
});

function mount(path: string) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  client?.clear();
  vi.unstubAllGlobals();
});

function mockWeb(
  reply: (url: URL, request: Request) => Response | Promise<Response>,
) {
  const unexpected: string[] = [];
  const fetch = vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    expect(url.origin).toBe(location.origin);
    try {
      return await reply(url, request);
    } catch (error) {
      unexpected.push(`${request.method} ${url.pathname}`);
      throw error;
    }
  });
  vi.stubGlobal('fetch', fetch);
  return { fetch, unexpected };
}

function expectWrite(request: Request) {
  expect(request.headers.get('X-CSRF-Token')).toBe(csrf);
  expect(request.headers.get('Origin')).toBe(location.origin);
  expect(request.credentials).toBe('same-origin');
}

it('filters business and operations alerts without dropping acknowledgement and delivery status', async () => {
  const business: Alert = {
    ...alert,
    id: '10000000-0000-4000-8000-000000000006',
    condition: 'price_breakout',
    sequence: '9007199254741000',
  };
  const completed: Alert = {
    ...alert,
    id: '10000000-0000-4000-8000-000000000007',
    condition: 'backtest_completed',
    sequence: '9007199254741001',
    deliveries: [],
  };
  const user = userEvent.setup();
  const { unexpected } = mockWeb((url, request) => {
    if (url.pathname === capabilities) return Response.json(admin);
    if (url.pathname === alerts)
      return Response.json({ items: [completed, business, alert] });
    if (url.pathname.endsWith('/silence'))
      return Response.json({ active: false, silence: null });
    if (
      url.pathname === `${alerts}/${business.id}/ack` &&
      request.method === 'POST'
    ) {
      expectWrite(request);
      business.acknowledged_at = time;
      return Response.json(business);
    }
    throw new Error('Unexpected request');
  });
  mount('/alerts');
  expect(
    await screen.findByRole('region', { name: '采集源不可用' }),
  ).toBeVisible();
  const select = screen.getByRole('combobox', { name: '告警类别' });
  await user.selectOptions(select, 'business');
  expect(screen.queryByRole('region', { name: '采集源不可用' })).toBeNull();
  expect(
    within(screen.getByRole('region', { name: '回测完成' })).getByText(
      '已触发',
    ),
  ).toBeVisible();
  const card = within(screen.getByRole('region', { name: '收盘价突破阈值' }));
  expect(card.getByText('业务告警')).toBeVisible();
  expect(card.getByText('投递失败')).toBeVisible();
  const unacknowledged = screen.getByRole('checkbox', {
    name: '只看尚未确认的持续告警',
  });
  await user.click(unacknowledged);
  expect(screen.queryByRole('region', { name: '回测完成' })).toBeNull();
  await user.click(card.getByRole('button', { name: '确认告警' }));
  expect(await screen.findByText('没有符合条件的告警')).toBeVisible();
  await user.selectOptions(select, 'operations');
  const operations = within(
    screen.getByRole('region', { name: '采集源不可用' }),
  );
  expect(operations.getByText('运维告警')).toBeVisible();
  expect(unexpected).toEqual([]);
});

it('loads W3 alerts, follows the exact cursor, and acknowledges through the generated same-origin client', async () => {
  let acknowledgedAt: string | null = null;
  const written: Request[] = [];
  const history: Alert = {
    ...alert,
    id: '10000000-0000-4000-8000-000000000005',
    sequence: '9007199254740998',
    condition: 'backup_stale',
    deliveries: [],
  };
  const { fetch, unexpected } = mockWeb((url, request) => {
    if (url.pathname === capabilities) return Response.json(admin);
    if (url.pathname === '/api/v1/backup/status')
      return Response.json({
        state: 'unavailable',
        alert: true,
        degraded: false,
      });
    if (url.pathname === alerts && request.method === 'GET') {
      return Response.json(
        url.searchParams.has('cursor')
          ? { items: [history] }
          : {
              items: [{ ...alert, acknowledged_at: acknowledgedAt }],
              next_cursor: alert.sequence,
            },
      );
    }
    if (
      request.method === 'GET' &&
      [
        `${alerts}/${alertId}/silence`,
        `${alerts}/${history.id}/silence`,
      ].includes(url.pathname)
    )
      return Response.json({ active: false, silence: null });
    if (
      url.pathname === `${alerts}/${alertId}/ack` &&
      request.method === 'POST'
    ) {
      written.push(request);
      acknowledgedAt = time;
      // The update committed, but its response timed out.
      return Response.json({}, { status: 504 });
    }
    if (url.pathname === `${alerts}/${alertId}` && request.method === 'GET') {
      return Response.json({ ...alert, acknowledged_at: acknowledgedAt });
    }
    throw new Error('unexpected W3 route');
  });
  const user = userEvent.setup();
  mount('/unmatched-start');
  const nav = await openNavigationGroup(user, '数据链路与运维');
  nav.getByRole('link', { name: '事件' }).focus();
  await user.keyboard('{Enter}');
  await openNavigationGroup(user, '数据链路与运维');
  expect(nav.getByRole('link', { name: '事件' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  const live = within(
    await screen.findByRole('region', { name: '采集源不可用' }),
  );
  expect(live.getByText(/第 1 次尝试 · 中继超时/)).toBeVisible();
  const backup = within(
    screen.getByRole('region', { name: 'Drive 恢复水位事件' }),
  );
  expect(backup.getByText('恢复水位当前无法核验')).toBeVisible();
  expect(backup.queryByText('持续中')).not.toBeInTheDocument();
  expect(document.querySelector('[data-fixture-seed]')).toBeNull();
  expect(
    screen.queryByRole('button', { name: '静默一小时' }),
  ).not.toBeInTheDocument();
  await user.click(live.getByRole('button', { name: '确认告警' }));
  expect(await live.findByText(/^已确认 ·/, { selector: 'dd' })).toBeVisible();
  expect(acknowledgedAt).toBe(time);
  expect(written).toHaveLength(1);
  expectWrite(written[0]);
  expect(await written[0].text()).toBe('');
  const urls = fetch.mock.calls.map(([req]) => new URL(req.url));
  expect(
    urls.some((url) => url.searchParams.get('cursor') === '9007199254740999'),
  ).toBe(true);
  expect(urls.some((url) => url.pathname === `${alerts}/${alertId}`)).toBe(
    true,
  );
  expect(unexpected).toEqual([]);
});

it('updates a W3 rule with the quoted revision and keeps reminder and condition fields', async () => {
  let current = rule;
  const written: { request: Request; body: unknown }[] = [];
  const { unexpected } = mockWeb(async (url, request) => {
    if (url.pathname === capabilities) return Response.json(admin);
    if (url.pathname === rules) return Response.json({ items: [current] });
    if (
      url.pathname === `${rules}/${ruleId}/silence` &&
      request.method === 'GET'
    )
      return Response.json({ active: false, silence: null });
    if (url.pathname === `${rules}/${ruleId}` && request.method === 'GET')
      return Response.json(current);
    if (url.pathname === `${rules}/${ruleId}` && request.method === 'PUT') {
      const body = await request.json();
      written.push({ request, body });
      current = { ...current, ...body, revision: current.revision + 1 };
      return Response.json(current);
    }
    throw new Error('unexpected W3 route');
  });
  const user = userEvent.setup();
  mount('/unmatched-start');
  const nav = await openNavigationGroup(user, '数据链路与运维');
  nav.getByRole('link', { name: '通知设置' }).focus();
  await user.keyboard('{Enter}');
  await openNavigationGroup(user, '数据链路与运维');
  expect(nav.getByRole('link', { name: '通知设置' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const item = within(
    await screen.findByRole('region', { name: '采集源不可用' }),
  );
  await user.click(item.getByLabelText('启用邮件通知'));
  await user.click(item.getByRole('button', { name: '保存规则' }));
  expect(await item.findByText(/修订 5/)).toBeVisible();
  expect(written).toHaveLength(1);
  expectWrite(written[0].request);
  expect(written[0].request.headers.get('If-Match')).toBe('"4"');
  expect(written[0].body).toEqual({
    condition: 'source_unavailable',
    severity: 'urgent',
    reminder_seconds: 7200,
    cooldown_seconds: 300,
    enabled: true,
    email_enabled: false,
    min_occurrences: 1,
  });
  expect(screen.getByText(/收件人 · 由 web 部署管理/)).toBeVisible();
  expect(unexpected).toEqual([]);
});

const silenceTargets = [
  {
    target: 'alert',
    route: '/alerts',
    collection: alerts,
    entry: alert,
    detail: webAlerts.detail,
  },
  {
    target: 'rule',
    route: '/settings/notifications',
    collection: rules,
    entry: rule,
    detail: webNotifications.detail,
  },
];
const existingSilence = {
  until: '2000-01-03T13:00:00Z',
  reason: '合成维护',
  started_at: time,
  started_by: 'admin',
};
const localDeadline = '2099-01-03T13:12';

it('uses each incident cycle and its inline silence across alert pages', async () => {
  const original: Alert = {
    ...alert,
    condition: 'price_breakout',
    rule_id: ruleId,
    incident_active: false,
    silenced_until: null,
  };
  const recovered: Alert = {
    ...original,
    id: '10000000-0000-4000-8000-000000000005',
    sequence: '9007199254741000',
    phase: 'recovered',
  };
  const current: Alert = {
    ...original,
    id: '10000000-0000-4000-8000-000000000006',
    sequence: '9007199254741001',
    incident_active: true,
    silenced_until: existingSilence.until,
  };
  const { unexpected } = mockWeb((url) => {
    if (url.pathname === capabilities) return Response.json(admin);
    if (url.pathname === alerts)
      return Response.json(
        url.searchParams.get('cursor') === recovered.sequence
          ? { items: [original] }
          : { items: [current, recovered], next_cursor: recovered.sequence },
      );
    if (url.pathname === `${alerts}/${original.id}`)
      return Response.json(original);
    throw new Error('Unexpected per-alert request');
  });
  const user = userEvent.setup();
  mount('/alerts');
  expect(await screen.findAllByText('已恢复')).toHaveLength(2);
  await user.click(screen.getByLabelText('只看尚未确认的持续告警'));
  const card = within(screen.getByRole('region', { name: '收盘价突破阈值' }));
  expect(card.getByText('持续中')).toBeVisible();
  expect(card.getByText('2000-01-03 13:00:00 UTC')).toBeVisible();
  await expect(webAlerts.detail(original.id)).resolves.toMatchObject({
    active: false,
    silencedUntil: null,
  });
  expect(unexpected).toEqual([]);
});

it('keeps closed and unverified Drive events out of current backup checks', async () => {
  const { fetch } = mockWeb((url) => {
    if (url.pathname !== alerts) throw new Error('Unexpected extra read');
    const event = { ...alert, condition: 'backup_stale', silenced_until: null };
    return Response.json({
      items: [
        { ...event, incident_active: false },
        {
          ...event,
          id: '10000000-0000-4000-8000-000000000005',
          incident_active: null,
        },
      ],
    });
  });
  await expect(webAlerts.list()).resolves.toMatchObject([
    { active: false },
    { active: null },
  ]);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('reads 1000 alerts in ten list requests with no per-alert silence reads', async () => {
  const { fetch, unexpected } = mockWeb((url) => {
    if (url.pathname !== alerts)
      throw new Error('Unexpected per-alert request');
    const before = Number(url.searchParams.get('cursor') ?? '1001');
    const items = Array.from({ length: 100 }, (_, index) => {
      const sequence = String(before - index - 1);
      return {
        ...alert,
        id: `10000000-0000-4000-8000-${sequence.padStart(12, '0')}`,
        sequence,
        incident_active: false,
        silenced_until: null,
      };
    });
    return Response.json({
      items,
      next_cursor: before > 101 ? items[99].sequence : null,
    });
  });
  await expect(webAlerts.list()).resolves.toHaveLength(1000);
  expect(fetch).toHaveBeenCalledTimes(10);
  expect(unexpected).toEqual([]);
});

it('reads inline rule silence and corrects a legacy discrete threshold on explicit save', async () => {
  let current: Rule = {
    ...rule,
    condition: 'backtest_completed',
    min_occurrences: 3,
    silenced_until: existingSilence.until,
  };
  const { unexpected } = mockWeb(async (url, request) => {
    if (url.pathname === capabilities) return Response.json(admin);
    if (url.pathname === rules) return Response.json({ items: [current] });
    if (url.pathname === `${rules}/${ruleId}`) {
      if (request.method === 'PUT') {
        expectWrite(request);
        const body = await request.json();
        expect(body.min_occurrences).toBe(1);
        current = { ...current, ...body, revision: 5 };
      }
      return Response.json(current);
    }
    throw new Error('Unexpected per-rule request');
  });
  const user = userEvent.setup();
  mount('/settings/notifications');
  const item = within(await screen.findByRole('region', { name: '回测完成' }));
  expect(item.getByText(/已保存的次数为 3/)).toBeVisible();
  expect(item.getByLabelText('触发次数')).toHaveValue(1);
  expect(item.getByLabelText('触发次数')).toHaveAttribute('readonly');
  expect(item.getByText('2000-01-03 13:00:00 UTC')).toBeVisible();
  await expect(webNotifications.detail(ruleId)).resolves.toMatchObject({
    silencedUntil: existingSilence.until,
  });
  expect(current.min_occurrences).toBe(3);
  await user.click(item.getByRole('button', { name: '保存规则' }));
  expect(await item.findByText(/修订 5/)).toBeVisible();
  expect(unexpected).toEqual([]);
});

async function submitSilence(
  item: ReturnType<typeof within>,
  user: ReturnType<typeof userEvent.setup>,
) {
  fireEvent.change(item.getByLabelText('静默截止（本地时间）'), {
    target: { value: localDeadline },
  });
  const reason = item.getByLabelText('静默原因');
  await user.type(reason, '  合成巡检  ');
  await user.tab();
  expect(item.getByRole('button', { name: '设置静默' })).toHaveFocus();
  await user.keyboard('{Enter}');
}

it.each(silenceTargets)(
  'reads W5 $target silence in lists and details, displays expiry and updates through PUT and DELETE',
  async ({ target, route, collection, entry, detail }) => {
    const entryPath = `${collection}/${entry.id}`;
    const silencePath = `${entryPath}/silence`;
    let silence: SilenceStatus = { active: true, silence: existingSilence };
    const writes: Request[] = [];
    let putBody: SilenceRequest | undefined;
    const { unexpected } = mockWeb(async (url, request) => {
      if (url.pathname === capabilities) return Response.json(admin);
      if (url.pathname === collection && request.method === 'GET')
        return Response.json({ items: [entry] });
      if (url.pathname === entryPath && request.method === 'GET')
        return Response.json(entry);
      if (url.pathname === silencePath) {
        if (request.method === 'GET') {
          expect(request.credentials).toBe('same-origin');
          return Response.json(silence);
        }
        expectWrite(request);
        writes.push(request);
        if (request.method === 'PUT') {
          expect(request.headers.get('Content-Type')).toBe('application/json');
          const body: SilenceRequest = await request.json();
          putBody = body;
          silence = { active: true, silence: { ...existingSilence, ...body } };
          // The alert write committed even though the gateway timed out.
          if (target === 'alert') return Response.json({}, { status: 504 });
          return Response.json(silence);
        }
        if (request.method === 'DELETE') {
          expect(await request.text()).toBe('');
          silence = {
            active: false,
            silence: {
              ...silence.silence!,
              ended_at: time,
              end_action: 'released',
            },
          };
          return Response.json(silence);
        }
      }
      throw new Error('unexpected W5 request');
    });
    const user = userEvent.setup();
    mount(route);
    const item = within(
      await screen.findByRole('region', { name: '采集源不可用' }),
    );
    expect(item.getByText('2000-01-03 13:00:00 UTC')).toHaveAttribute(
      'datetime',
      existingSilence.until,
    );
    expect(item.getByRole('button', { name: '解除静默' })).toBeEnabled();
    await expect(detail(entry.id)).resolves.toMatchObject({
      id: entry.id,
      silencedUntil: existingSilence.until,
    });

    // W5 keeps the latest audit record after expiry and changes its active flag.
    silence = { ...silence, active: false };
    await act(() => client.invalidateQueries({ queryKey: ['u4', 'web'] }));
    expect(await item.findByText('未静默')).toBeVisible();
    expect(item.queryByRole('button', { name: '解除静默' })).toBeNull();
    await expect(detail(entry.id)).resolves.toMatchObject({
      silencedUntil: null,
    });

    await submitSilence(item, user);
    const deadline = new Date(localDeadline).toISOString();
    expect(await item.findByText('已设置静默。')).toBeVisible();
    const release = await item.findByRole('button', { name: '解除静默' });
    expect(
      item.getByText(deadline.replace('T', ' ').replace('.000Z', ' UTC')),
    ).toHaveAttribute('datetime', deadline);
    expect(putBody).toEqual({ until: deadline, reason: '合成巡检' });
    await waitFor(() => expect(release).toBeEnabled());
    release.focus();
    await user.keyboard('{Enter}');
    expect(await item.findByText('未静默')).toBeVisible();
    expect(item.getByText('已解除静默。')).toBeVisible();
    expect(writes.map(({ method }) => method)).toEqual(['PUT', 'DELETE']);
    expect(unexpected).toEqual([]);
  },
);

it.each(silenceTargets)(
  'shows W5 $target permission denial on writes and reads',
  async ({ route, collection, entry, detail }) => {
    const entryPath = `${collection}/${entry.id}`;
    let deniedRead = false;
    let active = false;
    const rejected: string[] = [];
    const { unexpected } = mockWeb((url, request) => {
      if (url.pathname === capabilities) return Response.json(admin);
      if (url.pathname === collection && request.method === 'GET')
        return Response.json({ items: [entry] });
      if (url.pathname === entryPath && request.method === 'GET')
        return Response.json(entry);
      if (url.pathname === `${entryPath}/silence`) {
        if (request.method === 'GET') {
          if (!deniedRead)
            return Response.json({ active, silence: existingSilence });
        } else {
          expectWrite(request);
          rejected.push(request.method);
        }
        return Response.json(
          { error: { code: 'permission_denied' } },
          { status: 403 },
        );
      }
      throw new Error('unexpected W5 request');
    });
    const user = userEvent.setup();
    mount(route);
    const item = within(
      await screen.findByRole('region', { name: '采集源不可用' }),
    );

    await submitSilence(item, user);
    expect(await item.findByRole('alert')).toHaveTextContent(
      '当前会话没有操作权限。',
    );
    expect(item.getByText('未静默')).toBeVisible();
    expect(item.queryByText('已设置静默。')).toBeNull();

    active = true;
    await act(() => client.invalidateQueries({ queryKey: ['u4', 'web'] }));
    const release = await item.findByRole('button', { name: '解除静默' });
    await waitFor(() => expect(release).toBeEnabled());
    await user.click(release);
    expect(await item.findByRole('alert')).toHaveTextContent(
      '当前会话没有操作权限。',
    );
    expect(item.getByText('2000-01-03 13:00:00 UTC')).toBeVisible();
    expect(item.queryByText('已解除静默。')).toBeNull();
    expect(rejected).toEqual(['PUT', 'DELETE']);

    await waitFor(() => expect(release).toBeEnabled());
    deniedRead = true;
    await act(() => client.invalidateQueries({ queryKey: ['u4', 'web'] }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        '当前会话没有读取权限。',
      ),
    );
    expect(screen.queryByRole('button', { name: '解除静默' })).toBeNull();
    await expect(detail(entry.id)).rejects.toMatchObject({ code: 'forbidden' });
    expect(unexpected).toEqual([]);
  },
);

it('starts a W3 test without a body, reconciles its original UUID and renders the delivery failure', async () => {
  const posted: Request[] = [];
  const checked: string[] = [];
  let key: string | null = null;
  const { unexpected } = mockWeb((url, request) => {
    if (url.pathname === capabilities) return Response.json(admin);
    if (url.pathname === rules) return Response.json({ items: [] });
    if (url.pathname === tests && request.method === 'POST') {
      posted.push(request);
      key = request.headers.get('Idempotency-Key');
      return Response.json({}, { status: 504 });
    }
    if (url.pathname.startsWith(`${tests}/`) && request.method === 'GET') {
      checked.push(url.pathname.slice(tests.length + 1));
      if (checked.length === 1)
        return Response.json(
          { error: { code: 'notification_not_found' } },
          { status: 404 },
        );
      const test: ChannelTest = {
        id: key!,
        available_at: time,
        created_at: time,
        updated_at: time,
        deferrals: [],
        status: 'failed',
        attempts: [
          { attempt: 1, started_at: time, outcome: 'configuration_error' },
        ],
      };
      return Response.json(test);
    }
    throw new Error('unexpected W3 route');
  });
  const user = userEvent.setup();
  mount('/settings/notifications');
  await user.click(await screen.findByRole('button', { name: '发送测试邮件' }));
  const retry = await screen.findByRole('button', {
    name: '按原请求重新发送测试邮件',
  });
  expect(key).toMatch(
    /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/,
  );
  expect(checked).toEqual([key]);
  expect(posted).toHaveLength(1);
  await user.click(retry);
  expect(await screen.findByText('投递失败')).toBeVisible();
  expect(screen.getByText(/邮件配置错误/)).toBeVisible();
  expect(posted).toHaveLength(2);
  expect(checked).toEqual([key, key]);
  for (const req of posted) {
    expectWrite(req);
    expect(req.headers.get('Idempotency-Key')).toBe(key);
    expect(await req.text()).toBe('');
  }
  expect(unexpected).toEqual([]);
});

it('polls an accepted W3 test request until the SMTP relay accepts delivery', async () => {
  const lookedUp: string[] = [];
  let key: string | null = null;
  const { unexpected } = mockWeb((url, request) => {
    if (url.pathname === capabilities) return Response.json(admin);
    if (url.pathname === rules) return Response.json({ items: [] });
    const test = (status: ChannelTest['status']): ChannelTest => ({
      id: key!,
      status,
      available_at: time,
      created_at: time,
      updated_at: time,
      deferrals: [],
      attempts:
        status === 'accepted'
          ? [{ attempt: 1, started_at: time, outcome: 'accepted' }]
          : [],
    });
    if (url.pathname === tests && request.method === 'POST' && key === null) {
      expectWrite(request);
      key = request.headers.get('Idempotency-Key');
      return Response.json(test('pending'), { status: 202 });
    }
    if (url.pathname.startsWith(`${tests}/`) && request.method === 'GET') {
      lookedUp.push(url.pathname.slice(tests.length + 1));
      return Response.json(
        test(lookedUp.length === 1 ? 'sending' : 'accepted'),
      );
    }
    throw new Error('unexpected W3 route');
  });
  const user = userEvent.setup();
  mount('/settings/notifications');
  await user.click(await screen.findByRole('button', { name: '发送测试邮件' }));
  expect(
    await screen.findByText('正在投递', {}, { timeout: 2000 }),
  ).toBeVisible();
  expect(
    await screen.findByText('SMTP 中继已接受', {}, { timeout: 3000 }),
  ).toBeVisible();
  expect(lookedUp).toEqual([key, key]);
  expect(unexpected).toEqual([]);
});

it('requires notification capability and exchanges a write-only admin token for a web session', async () => {
  let signedIn = false;
  const writes: Request[] = [];
  const marker = ['synthetic', 'admin', 'input'].join('-');
  const { fetch, unexpected } = mockWeb((url, request) => {
    if (url.pathname === capabilities)
      return Response.json(signedIn ? admin : anonymous);
    if (url.pathname === session && request.method === 'POST') {
      writes.push(request);
      signedIn = true;
      return Response.json(
        { csrf_token: csrf, expires_in: 300 },
        { status: 201 },
      );
    }
    if (url.pathname === alerts && signedIn)
      return Response.json({ items: [] });
    throw new Error('unexpected W3 route');
  });
  const user = userEvent.setup();
  const { container } = mount('/alerts');
  const input = await screen.findByLabelText('管理令牌');
  expect(input).toHaveAttribute('type', 'password');
  expect(fetch).toHaveBeenCalledTimes(1);
  await user.type(input, marker);
  await user.click(screen.getByRole('button', { name: '建立管理员会话' }));
  expect(input).toHaveValue('');
  expect(await screen.findByText('没有符合条件的告警')).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0].headers.get('Authorization')).toBe('Bearer ' + marker);
  expect(writes[0].headers.get('Origin')).toBe(location.origin);
  expect(client.getMutationCache().getAll()).toHaveLength(0);
  expect(
    JSON.stringify(client.getQueryData(['u4-access', 'notifications'])),
  ).not.toContain(csrf);
  expect(container.innerHTML).not.toContain(marker);
  expect(unexpected).toEqual([]);
});

it('uses live W4 catalogue and status routes while reading W3 mail health', async () => {
  const liveSystem: SystemStatus = {
    web: { version: '0.0.0', commit: 'synthetic-web', started_at: time },
    database: { ok: true },
    finance: {
      ok: true,
      latency_ms: 1,
      circuit: 'closed',
      circuits: {
        research: { phase: 'closed', consecutive_failures: 0 },
        market: { phase: 'closed', consecutive_failures: 0 },
        accounts: { phase: 'closed', consecutive_failures: 0 },
        radar: { phase: 'closed', consecutive_failures: 0, independent: true },
      },
    },
    market: {
      state: 'ready',
      source: 'synthetic',
      fresh: true,
      instrument_count: 0,
      stale_count: 0,
    },
    notifications: {
      state: 'degraded',
      last_attempt_at: time,
      last_outcome: 'rejected',
    },
  };
  let checks = 0;
  const { fetch, unexpected } = mockWeb((url, request) => {
    if (url.pathname === '/api/v1/system/dependencies') {
      expect(request.cache).toBe('no-store');
      expect(request.credentials).toBe('same-origin');
      expect(request.method).toBe('GET');
      expect(url.search).toBe('');
      checks++;
      if (checks === 2) return Response.json({}, { status: 503 });
      if (checks === 3) return Response.json({ checked_at: time, checks: [] });
      return Response.json({
        checked_at: time,
        checks: [
          {
            dependency: 'market_api',
            method: 'http',
            state: 'reachable',
            latency_ms: 0,
            http_status: 200,
          },
          {
            dependency: 'broker_api',
            method: 'tcp',
            state: 'slow',
            latency_ms: 523,
          },
          {
            dependency: 'google_drive',
            method: 'http',
            state: 'http_error',
            http_status: 503,
            latency_ms: 108,
          },
          { dependency: 'ibkr', method: 'tcp', state: 'timeout' },
          { dependency: 'thetadata', state: 'unconfigured' },
        ],
      });
    }
    if (url.pathname === capabilities)
      return Response.json({
        ...admin,
        products: ['notifications', 'integrations'],
      });
    if (url.pathname === '/api/v1/system/production')
      return Response.json({ state: 'unmanaged' });
    if (
      url.pathname === '/api/v1/integrations' ||
      url.pathname === '/api/v1/integrations/catalog'
    )
      return Response.json([]);
    if (url.pathname === '/api/v1/backup/status')
      return Response.json({
        state: 'disabled',
        alert: false,
        degraded: false,
      });
    if (url.pathname === '/api/v1/quality/gaps')
      return Response.json({ state: 'available', items: [], coverage: [] });
    if (url.pathname === '/api/v1/system/status')
      return Response.json(liveSystem);
    if (url.pathname === '/api/v1/backtests/sample')
      return Response.json({}, { status: 404 });
    throw new Error('unexpected W4 route');
  });
  const user = userEvent.setup();
  mount('/unmatched-start');
  const nav = await openNavigationGroup(user, '数据链路与运维');
  nav.getByRole('link', { name: '接口设置' }).focus();
  await user.keyboard('{Enter}');
  await openNavigationGroup(user, '数据链路与运维');
  expect(nav.getByRole('link', { name: '接口设置' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(await screen.findByText('暂无可配置的接口。')).toBeVisible();
  expect(
    screen.queryByRole('heading', { name: 'IBKR paper' }),
  ).not.toBeInTheDocument();
  expect(
    fetch.mock.calls.map(([request]) => new URL(request.url).pathname),
  ).toContain('/api/v1/integrations/catalog');
  await user.click(nav.getByRole('link', { name: '系统' }));
  const drive = within(
    await screen.findByRole('region', { name: 'Google Drive 备份' }),
  );
  expect(drive.getByText('异地备份已关闭')).toBeVisible();
  expect(drive.getByText('最后可恢复到')).toBeVisible();
  expect(drive.queryByRole('alert')).not.toBeInTheDocument();
  const health = within(
    await screen.findByRole('region', { name: '外部依赖连接' }),
  );
  expect(await health.findByText('行情 API')).toBeVisible();
  expect(health.getByText('0 ms')).toBeVisible();
  expect(health.getByText('券商 API')).toBeVisible();
  expect(health.getByText('523 ms')).toBeVisible();
  expect(health.getByText('延迟偏高')).toBeVisible();
  expect(health.getByText('Google Drive')).toBeVisible();
  expect(health.getByText('HTTP 503')).toBeVisible();
  expect(health.getByText('IBKR')).toBeVisible();
  expect(health.getByText('连接超时')).toBeVisible();
  expect(health.getByText('ThetaData')).toBeVisible();
  expect(health.getByText('未配置')).toBeVisible();
  const refresh = health.getByRole('button', { name: '刷新连接状态' });
  for (const attempt of [2, 3]) {
    await user.click(refresh);
    expect(await health.findByRole('alert')).toHaveTextContent(
      '暂时无法读取连接状态',
    );
    expect(health.queryByText('可达')).toBeNull();
    expect(checks).toBe(attempt);
  }
  await user.click(refresh);
  expect(await health.findByText('可达')).toBeVisible();
  const mail = within(screen.getByRole('region', { name: '邮件投递状态' }));
  expect(await mail.findByText('邮件渠道 · 降级')).toBeVisible();
  expect(mail.getByText('中继拒绝')).toBeVisible();
  expect(document.querySelector('[data-fixture-seed]')).toBeNull();
  await waitFor(() =>
    expect(
      fetch.mock.calls.some(
        ([request]) => new URL(request.url).pathname === '/api/v1/quality/gaps',
      ),
    ).toBe(true),
  );
  expect(unexpected).toEqual([]);
});

it('keeps dependency probes behind the administrator session', async () => {
  const { fetch } = mockWeb((url) =>
    url.pathname === capabilities
      ? Response.json(anonymous)
      : Response.json({}, { status: 503 }),
  );
  mount('/system');
  expect(
    await screen.findByRole('button', { name: '建立管理员会话' }),
  ).toBeVisible();
  expect(screen.queryByRole('region', { name: '外部依赖连接' })).toBeNull();
  expect(
    fetch.mock.calls.some(
      ([request]) =>
        new URL(request.url).pathname === '/api/v1/system/dependencies',
    ),
  ).toBe(false);
});
