import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import type {
  BackupStatus,
  CatalogEntry,
  Integration,
  MarketResult,
  ProductionCoverage,
  ProductionStatus,
  QualityGapsPage,
  TestView,
} from '../api/generated/types.gen';
import { AppRoutes } from '../app/routes/AppRoutes';
import { visitOperationsPage } from './navigation';

const base = '/api/v1/integrations';
const backupPath = '/api/v1/backup/status';
const gapsPath = '/api/v1/quality/gaps';
const time = '2000-01-03T12:00:00Z';
const admin = {
  subject: 'admin',
  products: ['integrations', 'notifications'],
  csrf_token: 'u4-synthetic-csrf',
};
const id = '10000000-0000-4000-8000-000000000030';

const catalogEntry: CatalogEntry = {
  connector: 'ibkr_paper',
  product: 'integrations',
  auth_kind: 'none',
  auto_backfill: false,
  credential_fields: [],
  fee_class: 'unavailable',
  file_types: [],
  profiles: [],
  settings_fields: ['symbol'],
  symbols: ['SPY', 'QQQ'],
  test_method: 'authorized_read',
  test_available: true,
  title: 'IBKR paper',
};

function candidate(testId: string, result: MarketResult): TestView {
  return {
    id: testId,
    integration_id: id,
    config_version: 2,
    started_at: time,
    finished_at: time,
    status:
      result === 'verified'
        ? 'passed'
        : result === 'adapter_unavailable'
          ? 'unavailable'
          : 'failed',
    evidence: { kind: 'market', details: { result } },
  };
}

const draft: Integration = {
  id,
  connector: 'ibkr_paper',
  revision: 2,
  rollback_versions: [],
  latest: { version: 2, state: 'draft', settings: { symbol: 'QQQ' } },
  active: { version: 1, state: 'active', settings: { symbol: 'SPY' } },
};

let client: QueryClient;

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

function mockWeb(
  reply: (request: Request, url: URL) => Response | Promise<Response>,
  production: () => Response = () => Response.json({ state: 'unmanaged' }),
) {
  const unexpected: string[] = [];
  const fetch = vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    try {
      expect(url.origin).toBe(location.origin);
      if (url.pathname === '/api/v1/me/capabilities')
        return Response.json(admin);
      if (url.pathname === '/api/v1/system/production') {
        expect(request.method).toBe('GET');
        expect(request.credentials).toBe('same-origin');
        expect(url.search).toBe('');
        return production();
      }
      return await reply(request, url);
    } catch (error) {
      unexpected.push(`${request.method} ${url.pathname}: ${String(error)}`);
      throw error;
    }
  });
  vi.stubGlobal('fetch', fetch);
  return { fetch, unexpected };
}

function expectMutation(request: Request, revision?: number) {
  expect(request.headers.get('X-CSRF-Token')).toBe(admin.csrf_token);
  expect(request.headers.get('Origin')).toBe(location.origin);
  expect(request.headers.get('If-Match')).toBe(
    revision ? `"${revision}"` : null,
  );
  expect(request.credentials).toBe('same-origin');
}

function field(card: ReturnType<typeof within>, label: string) {
  return card.getByText(label, { selector: 'dt' }).nextElementSibling!;
}

beforeAll(async () => {
  await import('../app/routes/OperationsRoutes');
});

afterEach(() => {
  cleanup();
  client?.clear();
  vi.unstubAllGlobals();
});

it('uses W4 draft, scoped tests, activation and rollback without discarding the active version on adapter_unavailable', async () => {
  let integration = { ...draft, revision: 1, latest: draft.active! };
  let test: TestView | undefined;
  const writes: string[] = [];
  let scopeReads = 0;
  const { unexpected } = mockWeb(async (request, url) => {
    const path = url.pathname;
    const method = request.method;
    if (path === base + '/catalog') return Response.json([catalogEntry]);
    if (path === base && method === 'GET') return Response.json([integration]);
    if (path === base && method === 'POST') {
      expectMutation(request);
      expect(await request.json()).toEqual({
        connector: 'ibkr_paper',
        settings: { symbol: 'QQQ' },
      });
      writes.push('create');
      return Response.json(integration, { status: 201 });
    }
    if (path === base + '/' + id && method === 'GET')
      return Response.json(integration);
    if (path === base + '/' + id && method === 'PATCH') {
      expectMutation(request, integration.revision);
      expect(await request.json()).toEqual({
        action: 'configure',
        settings: { symbol: 'QQQ' },
      });
      integration = { ...draft, revision: 2 };
      writes.push('configure');
      return Response.json(integration);
    }
    if (path === base + '/' + id + '/tests' && method === 'POST') {
      expectMutation(request, integration.revision);
      expect(await request.text()).toBe('');
      const second = integration.revision > 2;
      const testId = `10000000-0000-4000-8000-00000000003${second ? 2 : 1}`;
      test = candidate(testId, second ? 'verified' : 'adapter_unavailable');
      integration = {
        ...integration,
        revision: integration.revision + 1,
        last_test_id: testId,
        latest: { ...integration.latest, state: 'candidate' },
      };
      writes.push('test');
      // Exercise reconciliation by configuration revision and scoped test ID.
      return second
        ? Response.json(test, { status: 202 })
        : Response.json({}, { status: 504 });
    }
    if (
      test &&
      path === base + '/' + id + '/tests/' + test.id &&
      method === 'GET'
    ) {
      scopeReads += 1;
      return Response.json(test);
    }
    if (test && path === base + '/' + id + '/activate' && method === 'POST') {
      expectMutation(request, integration.revision);
      expect(await request.json()).toEqual({ test_id: test.id });
      const active = { ...integration.latest, state: 'active' as const };
      integration = {
        ...integration,
        revision: 5,
        latest: active,
        active,
        rollback_versions: [1],
      };
      writes.push('activate');
      return Response.json(integration);
    }
    if (path === base + '/' + id + '/rollback' && method === 'POST') {
      expectMutation(request, integration.revision);
      expect(await request.json()).toEqual({ version: 1 });
      const active = { ...draft.active!, version: 3 };
      integration = {
        ...integration,
        revision: 6,
        latest: active,
        active,
        last_test_id: null,
        rollback_versions: [2],
      };
      writes.push('rollback');
      return Response.json(integration);
    }
    throw new Error('unexpected W4 route');
  });
  const user = userEvent.setup();
  mount('/settings/integrations');
  const create = within(
    await screen.findByRole('region', { name: '新建配置' }),
  );
  await user.selectOptions(create.getByLabelText('标的'), 'QQQ');
  await user.click(create.getByRole('button', { name: '创建草稿' }));
  expect(await create.findByText('已创建草稿。')).toBeVisible();
  const entry = within(
    await screen.findByRole('region', { name: 'IBKR paper' }),
  );
  await user.selectOptions(entry.getByLabelText('标的'), 'QQQ');
  await user.click(entry.getByRole('button', { name: '保存草稿' }));
  await waitFor(() => expect(field(entry, '修订')).toHaveTextContent('2'));
  await user.click(entry.getByRole('button', { name: '测试候选' }));
  expect(await entry.findByText(/当前服务适配器不可用/)).toBeVisible();
  expect(field(entry, '活动版本')).toHaveTextContent('v1 · SPY');
  expect(entry.getByRole('button', { name: '启用候选' })).toBeDisabled();
  await user.click(entry.getByRole('button', { name: '测试候选' }));
  await waitFor(() =>
    expect(entry.getByRole('button', { name: '启用候选' })).toBeEnabled(),
  );
  await user.click(entry.getByRole('button', { name: '启用候选' }));
  await waitFor(() =>
    expect(field(entry, '活动版本')).toHaveTextContent('v2 · QQQ'),
  );
  await user.click(entry.getByRole('button', { name: '回滚配置' }));
  await waitFor(() =>
    expect(field(entry, '活动版本')).toHaveTextContent('v3 · SPY'),
  );
  expect(writes).toEqual([
    'create',
    'configure',
    'test',
    'test',
    'activate',
    'rollback',
  ]);
  expect(scopeReads).toBeGreaterThanOrEqual(3);
  expect(unexpected).toEqual([]);
});

it.each([
  ['market_closed', '收盘待验'],
  ['no_permission', '权限失败'],
] as const)(
  'renders W4 %s without enabling an unverified candidate',
  async (result, text) => {
    const test = candidate('10000000-0000-4000-8000-000000000031', result);
    const { unexpected } = mockWeb((_request, url) => {
      if (url.pathname === base + '/catalog')
        return Response.json([catalogEntry]);
      if (url.pathname === base)
        return Response.json([
          {
            ...draft,
            latest: { ...draft.latest, state: 'candidate' },
            last_test_id: test.id,
          },
        ]);
      if (url.pathname === base + '/' + id + '/tests/' + test.id)
        return Response.json(test);
      throw new Error('unexpected W4 route');
    });
    mount('/settings/integrations');
    const entry = within(
      await screen.findByRole('region', { name: 'IBKR paper' }),
    );
    expect(await entry.findByText(text)).toBeVisible();
    expect(field(entry, '活动版本')).toHaveTextContent('v1 · SPY');
    expect(entry.getByRole('button', { name: '启用候选' })).toBeDisabled();
    expect(unexpected).toEqual([]);
  },
);

it('writes a W4 credential once and keeps returned masks and raw values out of visible state and caches', async () => {
  const marker = ['synthetic', 'write', 'only', 'input'].join('-');
  const entry: CatalogEntry = {
    ...catalogEntry,
    connector: 'licensed_options',
    title: '授权期权测试',
    auth_kind: 'api_token',
    symbols: ['SPX'],
    credential_fields: ['api_token'],
  };
  let integration = { ...draft, connector: entry.connector };
  let writes = 0;
  const { unexpected } = mockWeb(async (request, url) => {
    if (url.pathname === base + '/catalog') return Response.json([entry]);
    if (url.pathname === base) return Response.json([integration]);
    if (
      url.pathname === base + '/' + id + '/credential' &&
      request.method === 'PUT'
    ) {
      expectMutation(request, 2);
      expect(await request.json()).toEqual({ api_token: marker });
      writes += 1;
      integration = {
        ...integration,
        revision: 3,
        latest: {
          ...integration.latest,
          version: 3,
          credential: { mask: marker, rotated_at: time, version: 1 },
        },
      };
      return Response.json(integration);
    }
    throw new Error('unexpected W4 route');
  });
  const user = userEvent.setup();
  const { container } = mount('/settings/integrations');
  const card = within(
    await screen.findByRole('region', { name: '授权期权测试' }),
  );
  const fieldInput = card.getByLabelText('替换凭据');
  await user.type(fieldInput, marker);
  await user.click(card.getByRole('button', { name: '保存替换' }));
  expect(fieldInput).toHaveValue('');
  await waitFor(() =>
    expect(field(card, '当前凭据')).toHaveTextContent('•••••••• · v1'),
  );
  expect(writes).toBe(1);
  expect(container.innerHTML).not.toContain(marker);
  expect(
    JSON.stringify(client.getQueryData(['u4', 'web', 'integrations'])),
  ).not.toContain(marker);
  expect(client.getMutationCache().getAll()).toHaveLength(0);
  expect(unexpected).toEqual([]);
});

const triggeredBackupEvent = {
  id,
  condition: 'backup_stale',
  severity: 'urgent',
  phase: 'triggered',
  disposition: 'pending',
  observed_at: time,
  created_at: time,
  sequence: '4',
  deliveries: [],
  duplicate_count: 0,
};

it.each([
  {
    description: 'a recent recovery point with producer degradation',
    backup: {
      state: 'degraded',
      age_seconds: 1200,
      alert: true,
      degraded: true,
      last_recoverable_at: time,
    },
    title: 'Drive 恢复点超过一小时',
    status: '当前未确认恢复点超时',
  },
  {
    description: 'producer degradation at the whole-second timeout boundary',
    backup: {
      state: 'degraded',
      age_seconds: 3600,
      alert: true,
      degraded: true,
      last_recoverable_at: time,
    },
    title: 'Drive 恢复点超过一小时',
    status: '当前未确认恢复点超时',
  },
  {
    description: 'no verified recovery point',
    backup: {
      state: 'no_verified_point',
      age_seconds: null,
      alert: true,
      degraded: false,
      last_recoverable_at: null,
    },
    title: 'Drive 恢复水位事件',
    status: '恢复水位当前无法核验',
  },
])(
  'excludes historical backup timeouts from ongoing alerts for $description',
  async ({ backup, title, status }) => {
    const { unexpected } = mockWeb((request, url) => {
      expect(request.method).toBe('GET');
      if (url.pathname === backupPath) return Response.json(backup);
      if (url.pathname === '/api/v1/alerts')
        return Response.json({ items: [triggeredBackupEvent] });
      if (url.pathname === `/api/v1/alerts/${triggeredBackupEvent.id}/silence`)
        return Response.json({ active: false, silence: null });
      throw new Error('unexpected W3/W4 route');
    });
    const user = userEvent.setup();
    mount('/alerts');
    const event = within(await screen.findByRole('region', { name: title }));
    expect(event.getByText(status)).toBeVisible();
    expect(event.queryByText('持续中')).not.toBeInTheDocument();
    expect(event.queryByText('已恢复')).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('checkbox', { name: '只看尚未确认的持续告警' }),
    );
    expect(screen.getByText('没有符合条件的告警')).toBeVisible();
    expect(
      screen.queryByRole('region', { name: title }),
    ).not.toBeInTheDocument();
    expect(unexpected).toEqual([]);
  },
);

it('uses web Drive age and alert while the observation stalls, preserves exact watermarks, and ends a disabled alert', async () => {
  let backup: BackupStatus = {
    state: 'healthy',
    alert: false,
    degraded: false,
    observed_at: '2000-01-03T11:20:00.000000001Z',
    age_seconds: 3600,
    last_recoverable_at: '2000-01-03T11:00:00.000000001Z',
    last_hourly_at: '2000-01-03T11:55:00Z',
    last_full_at: '2000-01-03T03:00:00Z',
  };
  // Fixed synthetic observations above JS's safe integer range exercise exact display.
  const snapshot: QualityGapsPage = {
    state: 'available',
    as_of: time,
    next_offset: 20,
    coverage: [
      {
        source: 'ibkr',
        product: 'synthetic',
        license: 'display_only',
        watermarks: {
          local_durable: '9007199254740999',
          projected: '9007199254740998',
          remote_verified: '9007199254740997',
          source_latest: {
            channel: 'bars',
            instrument_id: 'SPY.SYNTHETIC',
            epoch: '9007199254740995',
            seq: '9007199254740993',
            exchange_ts: null,
            receive_ts: '947203200000000001',
          },
        },
      },
      {
        source: 'ibkr',
        product: 'synthetic-partial',
        license: 'display_only',
        watermarks: {
          local_durable: '0',
          projected: '0',
          remote_verified: null,
          source_latest: null,
        },
      },
      {
        source: 'ibkr',
        product: 'synthetic-unavailable',
        license: 'display_only',
        watermarks: null,
      },
    ],
    items: [
      {
        source: 'ibkr',
        product: 'synthetic',
        channel: 'bars',
        instrument_id: 'SPY.SYNTHETIC',
        from: '2000-01-03T10:10:00Z',
        to: '2000-01-03T10:15:00Z',
        cause: 'disconnected',
        outcome: 'bar_backfilled',
        count: '9007199254740999',
      },
    ],
  };
  const { unexpected } = mockWeb((request, url) => {
    expect(request.method).toBe('GET');
    if (url.pathname === backupPath) return Response.json(backup);
    if (url.pathname === '/api/v1/system/dependencies')
      return Response.json({}, { status: 503 });
    if (url.pathname === gapsPath)
      return Response.json(
        url.searchParams.get('offset') === '0'
          ? snapshot
          : { ...snapshot, as_of: '2000-01-03T12:00:05Z', next_offset: null },
      );
    if (url.pathname === '/api/v1/system/status')
      return Response.json({}, { status: 503 });
    if (url.pathname === '/api/v1/backtests/sample')
      return Response.json({}, { status: 404 });
    if (url.pathname === '/api/v1/alerts')
      return Response.json({ items: [triggeredBackupEvent] });
    if (url.pathname === `/api/v1/alerts/${triggeredBackupEvent.id}/silence`)
      return Response.json({ active: false, silence: null });
    throw new Error('unexpected W4 route');
  });
  const user = userEvent.setup();
  mount('/system');
  const drive = within(
    await screen.findByRole('region', { name: 'Google Drive 备份' }),
  );
  expect(field(drive, '最后可恢复到').querySelector('time')).toHaveAttribute(
    'datetime',
    backup.last_recoverable_at,
  );
  expect(field(drive, '观测时间').querySelector('time')).toHaveAttribute(
    'datetime',
    backup.observed_at,
  );
  expect(field(drive, '恢复点年龄')).toHaveTextContent('60 分 0 秒');
  expect(drive.queryByRole('alert')).not.toBeInTheDocument();
  const quality = within(
    await screen.findByRole('region', { name: '采集水位与缺口' }),
  );
  const watermarks = within(
    await quality.findByRole('region', { name: 'ibkr synthetic 水位' }),
  );
  expect(field(watermarks, '本机持久位置')).toHaveTextContent(
    '9007199254740999',
  );
  expect(field(watermarks, '投影位置')).toHaveTextContent('9007199254740998');
  expect(field(watermarks, '远端已验证位置')).toHaveTextContent(
    '9007199254740997',
  );
  expect(field(watermarks, '源最新位置')).toHaveTextContent(
    'epoch 9007199254740995 / seq 9007199254740993',
  );
  expect(field(watermarks, '源接收时间（ns）')).toHaveTextContent(
    '947203200000000001',
  );
  const partial = within(
    quality.getByRole('region', { name: 'ibkr synthetic-partial 水位' }),
  );
  expect(field(partial, '本机持久位置')).toHaveTextContent(/^0$/);
  expect(field(partial, '投影位置')).toHaveTextContent(/^0$/);
  expect(field(partial, '源最新位置')).toHaveTextContent('未知');
  expect(field(partial, '源接收时间（ns）')).toHaveTextContent('未知');
  expect(field(partial, '远端已验证位置')).toHaveTextContent('未知');
  const unavailable = within(
    quality.getByRole('region', { name: 'ibkr synthetic-unavailable 水位' }),
  );
  expect(unavailable.getAllByText('未知')).toHaveLength(5);
  expect(
    quality.getByText(/断连 · 仅 K 线补齐 · 计数 9007199254740999/),
  ).toBeVisible();
  await user.click(quality.getByRole('button', { name: '下一页' }));
  expect(await quality.findByText(/采集快照已更新/)).toBeVisible();
  expect(quality.queryByText(/SPY.SYNTHETIC/)).not.toBeInTheDocument();

  backup = {
    ...backup,
    state: 'degraded',
    // web truncates the age to whole seconds, but evaluates the alert before truncating.
    alert: true,
  };
  await user.click(screen.getByRole('button', { name: '刷新备份状态' }));
  expect(await drive.findByRole('alert')).toHaveTextContent('超过一小时');
  expect(drive.getByRole('alert')).not.toHaveTextContent('远端备份验证降级');

  // The producer file has stopped updating. Only the server's current age changes.
  backup = { ...backup, age_seconds: 4320 };
  await user.click(screen.getByRole('button', { name: '刷新备份状态' }));
  await waitFor(() =>
    expect(field(drive, '恢复点年龄')).toHaveTextContent('72 分 0 秒'),
  );
  expect(field(drive, '观测时间').querySelector('time')).toHaveAttribute(
    'datetime',
    '2000-01-03T11:20:00.000000001Z',
  );
  expect(drive.getByRole('alert')).toHaveTextContent('超过一小时');
  await visitOperationsPage(user, '事件');
  const active = within(
    await screen.findByRole('region', { name: 'Drive 恢复点超过一小时' }),
  );
  expect(active.getByText('持续中')).toBeVisible();
  expect(active.queryByText('已恢复')).not.toBeInTheDocument();
  await user.click(
    screen.getByRole('checkbox', { name: '只看尚未确认的持续告警' }),
  );
  expect(
    screen.getByRole('region', { name: 'Drive 恢复点超过一小时' }),
  ).toBeVisible();

  backup = { ...backup, age_seconds: 1200, degraded: true };
  await visitOperationsPage(user, '系统');
  const degraded = within(
    await screen.findByRole('region', { name: 'Google Drive 备份' }),
  );
  await waitFor(() =>
    expect(degraded.getByRole('alert')).toHaveTextContent('远端备份验证降级'),
  );
  expect(degraded.getByRole('alert')).not.toHaveTextContent('超过一小时');
  await visitOperationsPage(user, '事件');
  const recent = within(
    await screen.findByRole('region', { name: 'Drive 恢复点超过一小时' }),
  );
  expect(await recent.findByText('当前未确认恢复点超时')).toBeVisible();
  expect(recent.queryByText('持续中')).not.toBeInTheDocument();

  // A triggered event remains historical evidence when the current backup alarm clears.
  backup = {
    ...backup,
    state: 'healthy',
    alert: false,
    age_seconds: 1200,
    degraded: false,
  };
  await visitOperationsPage(user, '系统');
  await visitOperationsPage(user, '事件');
  const cleared = within(
    await screen.findByRole('region', { name: 'Drive 恢复点超过一小时' }),
  );
  expect(await cleared.findByText('当前备份水位未告警')).toBeVisible();
  expect(cleared.queryByText('已恢复')).not.toBeInTheDocument();

  backup = { state: 'disabled', alert: false, degraded: false };
  await visitOperationsPage(user, '系统');
  const disabled = within(
    await screen.findByRole('region', { name: 'Google Drive 备份' }),
  );
  expect(await disabled.findByText('异地备份已关闭')).toBeVisible();
  await visitOperationsPage(user, '事件');
  const history = within(
    await screen.findByRole('region', { name: 'Drive 恢复点超过一小时' }),
  );
  expect(await history.findByText('异地备份已关闭')).toBeVisible();
  expect(history.queryByText('持续中')).not.toBeInTheDocument();
  expect(unexpected).toEqual([]);
});

const hostSnapshot: ProductionStatus = {
  state: 'current',
  observed_at: time,
  detail: {
    services: [
      { component: 'gateway', state: 'unconfigured' },
      { component: 'terminal', state: 'running' },
      { component: 'archive', state: 'retrying' },
    ],
    coverage: [
      {
        product: 'flow',
        first_day: '2000-01-03',
        last_day: '2000-01-05',
        completed: 117,
        pending: 14,
        gaps: 5,
        blocked: 1,
        archived: 97,
      },
      {
        product: 'macro',
        first_day: null,
        last_day: null,
        completed: 0,
        pending: 0,
        gaps: 0,
        blocked: 0,
        archived: 0,
      },
    ],
    storage: {
      budget_mib: 8192,
      used_mib: 1536,
      free_mib: 385,
      total_mib: 65536,
    },
    symbols: 12808,
  },
};

function productionPage(production: () => Response) {
  const result = mockWeb((_, url) => {
    if (url.pathname === base + '/catalog')
      return Response.json([catalogEntry]);
    if (url.pathname === base) return Response.json([]);
    throw new Error('unexpected production request');
  }, production);
  mount('/settings/integrations');
  return result;
}

it('routes managed accounts to host checks and only allows cleanup of old market records', async () => {
  const user = userEvent.setup();
  const optionsId = '10000000-0000-4000-8000-000000000031';
  const records: Integration[] = [
    { ...draft, last_test_id: id, rollback_versions: [1] },
    {
      ...draft,
      id: optionsId,
      connector: 'licensed_options',
      active: null,
      latest: {
        ...draft.latest,
        settings: { symbol: 'SPX' },
        credential: { version: 1, mask: '********', rotated_at: time },
      },
    },
  ];
  const writes: string[] = [];
  const { unexpected } = mockWeb(
    async (request, url) => {
      if (url.pathname === base + '/catalog') {
        // Mixed versions: the old server still advertises both legacy workflows.
        return Response.json([
          catalogEntry,
          {
            ...catalogEntry,
            connector: 'licensed_options',
            title: 'Licensed Options',
            symbols: ['SPX'],
            credential_fields: ['api_token'],
          },
          {
            ...catalogEntry,
            connector: 'smtp',
            title: 'SMTP',
            symbols: [],
            profiles: ['primary'],
          },
        ]);
      }
      if (url.pathname === base && request.method === 'GET')
        return Response.json(records);
      expectMutation(request, 2);
      if (url.pathname === base + '/' + id && request.method === 'PATCH') {
        expect(await request.json()).toEqual({ action: 'disable' });
        writes.push('disable');
        records[0] = { ...draft, revision: 3, active: null };
        return Response.json(records[0]);
      }
      if (
        url.pathname === base + '/' + optionsId + '/credential' &&
        request.method === 'DELETE'
      ) {
        expect(request.body).toBeNull();
        writes.push('revoke');
        records[1] = {
          ...records[1]!,
          revision: 3,
          latest: { ...records[1]!.latest, credential: null },
        };
        return Response.json(records[1]);
      }
      throw new Error('unexpected legacy write or test read');
    },
    () => Response.json({ ...hostSnapshot, state: 'stale' }),
  );
  mount('/settings/integrations');
  const host = within(await screen.findByRole('region', { name: '生产机' }));
  expect(host.getByText('美股与 ETF').parentElement).toHaveTextContent(
    'Databento',
  );
  expect(host.getByText('个股与指数期权').parentElement).toHaveTextContent(
    'ThetaData',
  );
  expect(
    host.getByText('指定期货、参考指数与市场宽度').parentElement,
  ).toHaveTextContent('IBKR');
  expect(host.getByText(/只读检查不会开启交易/)).toBeVisible();
  expect(host.getByRole('link', { name: '账户与策略绑定' })).toHaveAttribute(
    'href',
    '/portfolio?portfolio=subaccounts&tab=bind',
  );
  const picker = within(await screen.findByLabelText('接口类型'));
  expect(
    picker.getAllByRole('option').map((option) => option.textContent),
  ).toEqual(['SMTP']);
  expect(screen.queryByLabelText('替换凭据')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', {
      name: /测试候选|启用候选|回滚配置|保存草稿/,
    }),
  ).not.toBeInTheDocument();
  expect(writes).toEqual([]);
  await user.click(screen.getByRole('button', { name: '停用旧集成' }));
  await waitFor(() =>
    expect(screen.queryByText('旧模拟行情抽样')).not.toBeInTheDocument(),
  );
  await user.click(screen.getByRole('button', { name: '撤销旧凭据' }));
  await waitFor(() =>
    expect(screen.queryByText('旧期权令牌')).not.toBeInTheDocument(),
  );
  expect(writes).toEqual(['disable', 'revoke']);
  expect(unexpected).toEqual([]);
});

it('never offers an old connector when production status is unavailable', async () => {
  const { unexpected } = productionPage(() =>
    Response.json({}, { status: 503 }),
  );
  expect(await screen.findByText(/暂时无法读取生产机状态/)).toBeVisible();
  expect(await screen.findByText('暂无可配置的接口。')).toBeVisible();
  expect(screen.queryByLabelText('接口类型')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: '创建草稿' }),
  ).not.toBeInTheDocument();
  expect(unexpected).toEqual([]);
});

it.each([
  [false, '未知'],
  [true, '0'],
] as const)(
  'distinguishes missing Databento evidence from a verified empty roster (%s)',
  async (known, label) => {
    productionPage(() =>
      Response.json({
        ...hostSnapshot,
        detail: {
          ...hostSnapshot.detail,
          symbols: 0,
          symbols_known: known,
          services: [{ component: 'databento', state: 'running' }],
          coverage: [
            {
              product: 'databento',
              first_day: '2025-01-02',
              last_day: '2025-01-03',
              completed: 1,
              pending: 2,
              gaps: 1,
              blocked: 0,
              archived: 1,
            },
          ],
        },
      }),
    );
    const panel = within(await screen.findByRole('region', { name: '生产机' }));
    expect(await panel.findByText('Databento 采集')).toBeVisible();
    expect(panel.getByText('名录标的')).toHaveTextContent('名录标的' + label);
    expect(
      panel.getByRole('row', { name: /Databento 股票与 ETF/ }),
    ).toHaveTextContent('2025-01-02');
  },
);

function databentoPage(coverage: Partial<ProductionCoverage> = {}) {
  productionPage(() =>
    Response.json({
      ...hostSnapshot,
      detail: {
        ...hostSnapshot.detail,
        services: [{ component: 'databento', state: 'running' }],
        coverage: [
          {
            product: 'databento',
            first_day: null,
            last_day: null,
            completed: 0,
            pending: 0,
            gaps: 0,
            blocked: 0,
            archived: 0,
            ...coverage,
          },
        ],
      },
    }),
  );
}

it('does not report zero Databento gaps without historical receipts', async () => {
  databentoPage();
  const row = within(
    await screen.findByRole('row', { name: /Databento 股票与 ETF/ }),
  );
  expect(row.getByRole('cell')).toHaveTextContent('待核实（暂无历史分区回执）');
  const card = within(
    screen.getByRole('article', { name: 'Databento 股票与 ETF数据状态' }),
  );
  expect(card.queryByText('暂无已知缺口')).toBeNull();
  expect(card.queryByText('无待重试')).toBeNull();
  expect(card.queryByText('无积压')).toBeNull();
});

it('separates outstanding MINI and SUMMARY receipts when the process is healthy', async () => {
  databentoPage({
    pending: 3,
    gaps: 3,
    next_retry_at: '2025-07-03T18:00:00Z',
    backlog_by_cause: { mini_missing: 2, daily_unavailable: 1 },
  });
  expect(
    await screen.findByRole('row', { name: /Databento 股票与 ETF/ }),
  ).toHaveTextContent('待核实');
  const card = within(
    await screen.findByRole('article', {
      name: 'Databento 股票与 ETF数据状态',
    }),
  );
  expect(card.getByText(/MINI 分钟 · 零回执，成交情况未知 2/)).toBeVisible();
  expect(card.getByText(/SUMMARY 日线 · 请求未完成 1/)).toBeVisible();
  expect(card.getByText('2025-07-03 18:00:00 UTC')).toBeVisible();
  expect(card.queryByText('无待重试')).toBeNull();
});

it('reports independent acquisition, archive retries and disk usage, then marks stale observations on refresh', async () => {
  const user = userEvent.setup();
  let snapshot = hostSnapshot;
  const { unexpected } = productionPage(() => Response.json(snapshot));
  const panel = within(await screen.findByRole('region', { name: '生产机' }));
  expect(panel.getByText('12,808')).toBeVisible();
  expect(panel.getByText('1.5 GiB / 8 GiB')).toBeVisible();
  expect(panel.getByText('385 MiB / 64 GiB')).toBeVisible();
  expect(field(panel, 'IB Gateway')).toHaveTextContent('待配置');
  expect(field(panel, 'Theta Terminal')).toHaveTextContent('运行中');
  expect(field(panel, '历史归档')).toHaveTextContent('等待重试');
  const row = within(panel.getByRole('row', { name: /期权流/ }));
  expect(row.getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
    '2000-01-03 – 2000-01-05',
    '117',
    '14',
    '5',
    '1',
    '97',
  ]);
  expect(panel.getByRole('row', { name: /宏观与财报/ })).toHaveTextContent(
    '待核实',
  );
  const local = panel.getByRole('link', { name: '打开本机配置' });
  expect(local).toHaveAttribute('href', 'http://127.0.0.1:8091/');
  expect(local).toHaveAttribute('rel', 'noopener noreferrer');
  expect(panel.getByRole('link', { name: '研究任务与结果' })).toHaveAttribute(
    'href',
    '/strategies?library=studies',
  );
  snapshot = { ...snapshot, state: 'stale' };
  await user.click(panel.getByRole('button', { name: '刷新状态' }));
  expect(await panel.findByRole('alert')).toHaveTextContent('状态已过期');
  expect(field(panel, 'Theta Terminal')).toHaveAttribute('data-state', 'stale');
  expect(unexpected).toEqual([]);
});

it.each([
  ['unconfigured', '等待生产机初始化'],
  ['invalid', '生产机状态校验失败'],
  ['error', '暂时无法读取生产机状态'],
])(
  'keeps integration management available while host status is %s',
  async (state, label) => {
    const { unexpected } = productionPage(() =>
      state === 'error'
        ? Response.json({}, { status: 503 })
        : Response.json({ state }),
    );
    expect(
      await screen.findByRole('region', { name: '新建配置' }),
    ).toBeVisible();
    expect(await screen.findByText(new RegExp(label))).toBeVisible();
    expect(
      screen.queryByRole('table', { name: '历史数据覆盖' }),
    ).not.toBeInTheDocument();
    expect(unexpected).toEqual([]);
  },
);

it('links only actual IBKR gap samples and keeps other products out of stock coverage', async () => {
  const row = hostSnapshot.detail!.coverage[0];
  const detail = {
    ...hostSnapshot.detail!,
    coverage: [
      {
        ...row,
        product: 'ibkr',
        sample_gap_symbols: ['6E-20260229', '6E-20261218', 'INDU'],
      },
      { ...row, product: 'theta', sample_gap_symbols: ['SPXW'] },
      { ...row, product: 'macro', sample_gap_symbols: ['MACRO'] },
      { ...row, product: 'flow' },
    ],
  };
  productionPage(() => Response.json({ ...hostSnapshot, detail }));
  const panel = within(await screen.findByRole('region', { name: '生产机' }));
  const links = panel
    .getAllByRole('link')
    .map((a) => a.getAttribute('href'))
    .filter((url) => url?.startsWith('/market/coverage'));
  expect(links).toEqual([
    '/market/coverage?symbol=6E-20261218',
    '/market/coverage?symbol=6E-20261218',
    '/market/coverage?symbol=INDU',
  ]);
  expect(panel.getByText('SPXW')).toBeVisible();
  expect(panel.getByText('MACRO')).toBeVisible();
  expect(panel.getByText('已记录缺口，暂无可用样本')).toBeVisible();
  expect(
    within(panel.getByRole('row', { name: /期权流/ })).getByText('5'),
  ).toBeVisible();
});

it('explains private root intent, separate data receipts and independent trading controls on a managed host', async () => {
  const { unexpected } = productionPage(() =>
    Response.json(hostSnapshot, {
      headers: { 'X-Fertile-Production-Console': 'v1' },
    }),
  );
  const host = within(await screen.findByRole('region', { name: '生产机' }));
  expect(host.getByText('定月期货与现金指数').parentElement).toHaveTextContent(
    'IBKR',
  );
  expect(
    host.queryByText('指定期货、参考指数与市场宽度'),
  ).not.toBeInTheDocument();
  const coreTriad = within(host.getByLabelText('生产机核心状态'));
  expect(coreTriad.getByText('服务状态')).toBeVisible();
  expect(coreTriad.getByText('最新行情')).toBeVisible();
  expect(coreTriad.getByText('历史缺口')).toBeVisible();
  expect(host.getByText(/不会移动持仓/)).toBeVisible();
  expect(host.getByText(/只读检查不会开启交易/)).toBeVisible();
  expect(unexpected).toEqual([]);
});
