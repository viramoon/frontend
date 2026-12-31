import { objectRefHref } from '../domain/research/lineage';
import '@testing-library/jest-dom/vitest';
import { createHash, webcrypto } from 'node:crypto';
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
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';
import { canonicalJson, utc, type StudySpec } from '../domain/research/studies';
import {
  daily as spec,
  freshV4Example,
  driveEntry,
  driveSpec,
  matrixEntry,
  projection,
} from './studyFixture';
import { studiesWeb } from '../api/studiesWeb';

const path = '/api/v1/research/plans';
const planWrites: string[] = [];
const route = '/strategies?library=studies';
const precise = '0.1234567890123456789012345678900000';

function view(source: StudySpec = spec) {
  const canonical = JSON.stringify(source, Object.keys(source).sort());
  return {
    research_id: source.research_id,
    version: source.version,
    canonical,
    digest: createHash('sha256').update(canonical).digest('hex'),
    max_attempts: source.trials + 1 + source.retries,
    rounds: Math.ceil(source.trials / source.batch_size),
  };
}
function row(source = spec) {
  return {
    plan: view(source),
    state: 'active',
    revision: 0,
    actions: [],
    priority: source.priority,
    attempt_limit: 6,
  };
}
function finished() {
  return {
    ...row(),
    progress: {
      revision: 0,
      synced_at: 1740000000,
      status: 'complete',
      reason: 'none',
      attempts: 5,
      accepted: [2, 5, 10],
      pending: [],
      failures: 0,
      duplicates: 1,
      conflicts: 0,
      coverage: 'ready',
      paper: 'review',
      resource_trend: 'unknown',
      permission: 'generated',
      verdict: 'simulation',
      report: 'a'.repeat(64),
      finding: {
        chosen_lag: 5,
        at_boundary: false,
        tied: 1,
        rank_ic: null,
        net_return: precise,
        benchmark: '-3.10E-33',
        turnover: '2.0',
        drawdown: '-0.04',
      },
      sessions: [
        {
          session: 'a'.repeat(12),
          capability: 'cpu',
          availability: 'ready',
          attempts: 4,
          accepted: 3,
        },
        {
          session: 'b'.repeat(12),
          capability: 'gpu',
          availability: 'incompatible',
          attempts: 0,
          accepted: 0,
        },
      ],
    },
  };
}
const denied = (status: number) =>
  Response.json(
    { error: { code: 'sensitive-source', message: 'sensitive-detail' } },
    { status },
  );
type Method = (req: Request) => Response | Promise<Response>;
const clients: QueryClient[] = [];
function mount(handle: Method, admin = true, initial = route) {
  vi.stubGlobal('crypto', webcrypto);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  clients.push(client);
  const calls: {
    method: string;
    url: string;
    csrf: string | null;
    cache: string;
    credentials: string;
  }[] = [];
  let csrf = 'mock-csrf';
  vi.stubGlobal('fetch', async (req: Request) => {
    const url = new URL(req.url);
    expect(url.origin).toBe(window.location.origin);
    if (url.pathname === '/api/v1/me/capabilities') {
      return Response.json(
        admin
          ? {
              subject: 'admin',
              products: ['strategy_research'],
              csrf_token: csrf,
            }
          : { subject: 'anonymous', products: [] },
      );
    }
    if (url.pathname.startsWith(path) && req.method !== 'GET')
      planWrites.push(req.method + ' ' + url.pathname);
    calls.push({
      method: req.method,
      url: url.pathname,
      csrf: req.headers.get('X-CSRF-Token'),
      cache: req.cache,
      credentials: req.credentials,
    });
    return handle(req);
  });
  const app = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initial]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return {
    ...app,
    calls,
    replace: (granted = true) => {
      csrf = 'changed';
      admin = granted;
    },
    client,
  };
}
beforeAll(async () => {
  await import('../app/routes/ResearchRoutes');
});
afterEach(() => {
  cleanup();
  for (const c of clients.splice(0)) c.clear();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
  expect(planWrites.splice(0)).toEqual([]);
});
async function click(name: string) {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}
function expectReadOnly() {
  const panel = screen.getByRole('region', { name: '只读研究任务' });
  expect(
    within(panel).queryByRole('button', {
      name: /新建|合成示例|预览|确认登记|导入|暂停计划|恢复计划|取消计划|调整优先级|收紧预算|预填/,
    }),
  ).toBeNull();
  expect(
    panel.querySelector('form, textarea, input:not([type="search"]), select'),
  ).toBeNull();
  expect(screen.queryByLabelText('控制计划')).toBeNull();
  expect(screen.queryByLabelText('计划编辑')).toBeNull();
}

it.each([true, false])(
  'selects the exact study version after a same-name Drive task and older plan (digest supplied: %s)',
  async (withDigest) => {
    const research_id = driveSpec.task_id;
    const first = row({ ...spec, research_id, version: 1 });
    const target = row({ ...spec, research_id, version: 2 });
    const digest = withDigest ? '&ref_digest=sha256:' + target.plan.digest : '';
    mount(
      (req) =>
        new URL(req.url).pathname === path
          ? Response.json({ items: [driveEntry(), first, target] })
          : denied(404),
      true,
      route +
        '&ref_kind=study_plan&ref_id=' +
        research_id +
        '&ref_version=v2' +
        digest,
    );
    fireEvent.click(await screen.findByText('版本证据与规范内容'));
    expectReadOnly();
    expect(screen.getByText(target.plan.digest)).toBeVisible();
    expect(screen.queryByText(first.plan.digest)).toBeNull();
  },
);

it.each([
  ['missing version', 'study_plan', spec.research_id, 'v3', ''],
  [
    'missing id',
    'study_plan',
    'absent',
    'v1',
    row({ ...spec, version: 1 }).plan.digest,
  ],
  ['stale digest', 'study_plan', spec.research_id, 'v1', 'a'.repeat(64)],
  ['incomplete link', 'study_plan', spec.research_id, '', ''],
  ['wrong object type', 'study_run', spec.research_id, 'v1', ''],
  [
    'Drive projection',
    'study_plan',
    driveSpec.task_id,
    'v1',
    driveEntry().plan.digest,
  ],
])(
  'keeps study details closed on %s until explicit selection',
  async (_, kind, id, version, digest) => {
    const first = row({ ...spec, version: 1 });
    const ref = new URLSearchParams({
      ref_kind: kind,
      ref_id: id,
      ref_version: version,
    });
    if (digest) ref.set('ref_digest', 'sha256:' + digest);
    const { calls } = mount(
      (req) =>
        new URL(req.url).pathname === path
          ? Response.json({ items: [first, driveEntry()] })
          : denied(404),
      true,
      route + '&' + ref,
    );
    const list = await screen.findByRole('complementary', { name: '任务列表' });
    expect(list.querySelector('[aria-current]')).toBeNull();
    expect(
      screen.queryByRole('article', { name: /计划详情|任务详情/ }),
    ).toBeNull();
    expectReadOnly();
    await click('查看全部任务');
    expect(
      await screen.findByRole('article', { name: '计划详情' }),
    ).toBeVisible();
    expectReadOnly();
    expect(calls.every((call) => call.method === 'GET')).toBe(true);
  },
);

it('uses only private list reads with no CSRF, persisted content or draft route even with old parameters', async () => {
  const { calls } = mount(
    () => Response.json({ items: [row()] }),
    true,
    route + '&mode=simulation&draft=old&action=pause',
  );
  await screen.findByText('版本证据与规范内容');
  expect(
    screen.getByText(
      '研究任务统一通过 Google Drive 下发，本页仅提供只读进度与结果核对',
    ),
  ).toBeVisible();
  expectReadOnly();
  fireEvent.click(screen.getByText('版本证据与规范内容'));
  expect(screen.getByText(view().digest)).toBeVisible();
  await click('刷新列表');
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(Object.keys(studiesWeb)).toEqual(['list']);
  for (const c of calls) {
    expect(c).toMatchObject({
      method: 'GET',
      url: path,
      cache: 'no-store',
      credentials: 'same-origin',
      csrf: null,
    });
  }
  expect(sessionStorage.length + localStorage.length).toBe(0);
  expectReadOnly();
});

it('keeps an empty queue free of upload, registration or control options', async () => {
  const { calls } = mount(() => Response.json({ items: [] }));
  expect(await screen.findByText('暂无研究任务')).toBeVisible();
  expect(calls.map((c) => c.method)).toEqual(['GET']);
  expectReadOnly();
});

it('displays the exact original decimal cost and canonical content without an editor', async () => {
  const source = { ...spec, cost_bps: '3.0000000000000001' };
  mount(() => Response.json({ items: [row(source)] }));
  fireEvent.click(await screen.findByText('版本证据与规范内容'));
  expect(screen.getByText(source.cost_bps)).toBeVisible();
  expect(screen.getByText(view(source).canonical)).toBeVisible();
  expectReadOnly();
});

it('distinguishes a verified result, missing observations and anonymous session contributions', async () => {
  mount(() => Response.json({ items: [finished()] }));
  expect(await screen.findByText(precise)).toBeVisible();
  expect(screen.getByText('-3.10E-33')).toBeVisible();
  expect(screen.getByText('合成演练')).toBeVisible();
  expect(screen.getByText('GPU · 不兼容')).toBeVisible();
  expect(screen.getByText('缺少观测')).toBeVisible();
  expect(screen.getByText('Rank IC').nextElementSibling).toHaveTextContent(
    '未知',
  );
  expect(screen.getByRole('progressbar', { name: '已验收候选' })).toHaveValue(
    3,
  );
  expectReadOnly();
});

it('rejects different contents at the same historical identity even if both digests are correct', async () => {
  const other = { ...spec, cost_bps: '7.01' };
  mount(() => Response.json({ items: [row(), row(other)] }));
  await screen.findByText(/已停止展示/);
  expect(screen.queryByText('7.01')).toBeNull();
  expectReadOnly();
});

it('replays all revisions and preserves the exact audit without exposing controls', async () => {
  const actions = [
    { action: 'pause', value: 0 },
    { action: 'resume', value: 0 },
    { action: 'priority', value: 3 },
    { action: 'lower_budget', value: 2 },
    { action: 'cancel', value: 0 },
  ].map((a, i) => ({ ...a, revision: i + 1, created: 1704067200 + i }));
  const stopped = {
    ...row(),
    actions,
    revision: actions.length,
    state: 'cancelled',
    priority: 3,
    attempt_limit: 2,
  };
  const { calls } = mount(() => Response.json({ items: [stopped] }));
  expect(await screen.findByText(/此版本已取消/)).toBeVisible();
  fireEvent.click(screen.getByText('控制历史 · 5'));
  for (const [i, label] of [
    '暂停',
    '恢复',
    '调整优先级 → 3',
    '收紧预算 → 2',
    '取消',
  ].entries())
    expect(screen.getByText('修订 ' + (i + 1) + ' · ' + label)).toBeVisible();
  expect(calls.map((c) => c.method)).toEqual(['GET']);
  expectReadOnly();
  for (const invalid of [
    { ...stopped, priority: 1 },
    { ...stopped, attempt_limit: 3 },
    { ...stopped, actions: actions.slice().reverse() },
    {
      ...stopped,
      actions: actions.map((a) =>
        a.action === 'lower_budget' ? { ...a, value: 6 } : a,
      ),
    },
    {
      ...stopped,
      actions: [
        ...actions,
        { ...actions[1], revision: 6, created: 1704067210 },
      ],
      revision: 6,
    },
  ]) {
    await expect(readIndex([invalid])).rejects.toThrow();
  }
});

it('only sees a new revision after a subsequent read and cannot resume a paused plan', async () => {
  let visible = false;
  const { calls } = mount(() =>
    Response.json({
      items: [
        visible
          ? {
              ...row(),
              state: 'paused',
              revision: 1,
              actions: [
                { action: 'pause', value: 0, revision: 1, created: 1800000000 },
              ],
            }
          : row(),
      ],
    }),
  );
  await screen.findByText('控制历史 · 0');
  visible = true;
  await click('刷新列表');
  await screen.findByText('控制历史 · 1');
  expect(screen.getByText('修订 1 · 暂停')).toBeInTheDocument();
  expect(calls.map((c) => c.method)).toEqual(['GET', 'GET']);
  expectReadOnly();
});

it('discards a previous login’s task and search on administrator replacement', async () => {
  let items = [driveEntry()];
  const { replace, client } = mount(() => Response.json({ items }));
  await screen.findByRole('article', { name: '任务详情' });
  fireEvent.change(screen.getByLabelText('查找任务'), {
    target: { value: 'demo' },
  });
  items = [];
  replace();
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['u4-access'] });
  });
  await screen.findByText('暂无研究任务');
  expect(screen.queryByText(driveSpec.task_id)).toBeNull();
  expect(screen.getByLabelText('查找任务')).toHaveValue('');
  expectReadOnly();
});

it('does not let a delayed list read replace another route or leak after unmount', async () => {
  let finish!: (v: Response) => void;
  let signal: AbortSignal | undefined;
  const gate = new Promise<Response>((r) => {
    finish = r;
  });
  const { unmount, calls, client } = mount((req) => {
    signal = req.signal;
    return gate;
  });
  await waitFor(() => expect(calls).toHaveLength(1));
  unmount();
  expect(signal?.aborted).toBe(true);
  await act(async () => {
    finish(Response.json({ items: [driveEntry()] }));
  });
  await waitFor(() =>
    expect(client.getQueryData(['research', 'web', 'studies'])).toBeUndefined(),
  );
});

it('never reads a plan for an anonymous session', async () => {
  const { calls } = mount(() => denied(403), false);
  await screen.findByText(/需要 web 管理员会话/);
  expect(calls).toHaveLength(0);
});

it('handles an older service without treating it as an empty queue or rendering an error payload', async () => {
  mount(() => denied(503));
  expect(await screen.findByText(/研究服务暂不可用/)).toBeVisible();
  expect(screen.queryByRole('button', { name: '创建合成示例' })).toBeNull();
  expect(screen.queryByText(/sensitive/)).toBeNull();
});

it('rejects corrupt receipts, nondecimal evidence, stale versions and unrecognized projection fields', async () => {
  vi.stubGlobal('crypto', webcrypto);
  for (const change of [
    { state: 'paused' },
    { plan: { ...view(), digest: 'b'.repeat(64) } },
    { progress: { ...finished().progress, reason: 'sensitive' } },
    { progress: { ...finished().progress, revision: 1 } },
    { progress: { ...finished().progress, permission: 'report_approved' } },
    { progress: { ...finished().progress, accepted: [2, 5, 11] } },
    {
      progress: {
        ...finished().progress,
        finding: { ...finished().progress.finding, net_return: 0.123 },
      },
    },
  ]) {
    vi.stubGlobal('fetch', async () =>
      Response.json({ items: [{ ...finished(), ...change }] }),
    );
    await expect(
      studiesWeb.list(new AbortController().signal),
    ).rejects.toThrow();
  }
});

it.each([401, 403])(
  'clears cached data on HTTP %i before a delayed response body and retains no controls',
  async (status) => {
    let reads = 0;
    const { client, calls } = mount(() =>
      ++reads === 1
        ? Response.json({ items: [driveEntry()] })
        : new Response(new ReadableStream(), { status }),
    );
    await screen.findByRole('article', { name: '任务详情' });
    await click('刷新列表');
    expect(await screen.findByText(/研究查看权限已失效/)).toBeVisible();
    expect(client.getQueryData(['research', 'web', 'studies'])).toBeUndefined();
    expect(screen.queryByRole('article', { name: '任务详情' })).toBeNull();
    expect(screen.queryByLabelText('查找任务')).toBeNull();
    expect(calls.map((c) => c.method)).toEqual(['GET', 'GET']);
  },
);

it('removes private summaries and cancels polling on loss of the administrator product', async () => {
  let allowed = true;
  const reads: { method: string; path: string; allowed: boolean }[] = [];
  const { client, replace } = mount((request) => {
    reads.push({
      method: request.method,
      path: new URL(request.url).pathname,
      allowed,
    });
    return Response.json({ items: [driveEntry()] });
  });
  await screen.findByRole('article', { name: '任务详情' });
  allowed = false;
  replace(false);
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['u4-access'] });
  });
  await screen.findByText(/需要 web 管理员会话/);
  expect(screen.queryByText(driveSpec.task_id)).toBeNull();
  expect(client.getQueryData(['research', 'web', 'studies'])).toBeUndefined();
  expect(reads).toEqual([{ method: 'GET', path, allowed: true }]);
});

it('keeps private reads disabled without a secure digest implementation', async () => {
  const { calls } = mount(() => Response.json({ items: [row()] }));
  vi.stubGlobal('crypto', {});
  await screen.findByText(/无法核对摘要/);
  expect(calls).toHaveLength(0);
});

it('withdraws a stale list when refresh fails and never interprets it as an empty list', async () => {
  let reads = 0;
  const { calls } = mount(() =>
    ++reads === 2 ? denied(503) : Response.json({ items: [driveEntry()] }),
  );
  await screen.findByRole('article', { name: '任务详情' });
  await click('刷新列表');
  await screen.findByText(/研究服务暂不可用/);
  expect(screen.queryByText('暂无研究任务')).toBeNull();
  expect(screen.queryByText(driveSpec.task_id)).toBeNull();
  expect(screen.queryByText(/sensitive/)).toBeNull();
  await click('刷新列表');
  await screen.findByRole('article', { name: '任务详情' });
  expect(calls.map((c) => c.method)).toEqual(['GET', 'GET', 'GET']);
  expectReadOnly();
});

it('keeps signed scientific zero and rejects last-digit violations without rounding', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const received = (fields: Record<string, string>) => {
    const base = finished();
    const finding = { ...base.progress.finding, ...fields };
    vi.stubGlobal('fetch', async () =>
      Response.json({
        items: [{ ...base, progress: { ...base.progress, finding } }],
      }),
    );
    return studiesWeb.list(new AbortController().signal);
  };
  const valid = {
    drawdown: '-00001.0E+0',
    net_return: '-1000E-3',
    benchmark: '1.0000000000000000000000000000000001',
    rank_ic: '-0.0000E-99999',
    turnover: '-0E+99999',
  };
  const rows = await received(valid);
  if (rows[0].kind !== 'history') throw new Error('Expected historical study');
  expect(rows[0].progress?.finding).toMatchObject(valid);
  for (const [name, value] of [
    ['net_return', '-1.0000000000000000000000000000000001'],
    ['turnover', '-1E-30'],
    ['rank_ic', '1.0000000000000000000000000000000001'],
    ['rank_ic', '-11E-1'],
    ['drawdown', '-1001E-3'],
    ['drawdown', '1E-30'],
    ['benchmark', '-25E-1'],
    ['benchmark', '0E000000'],
    ['net_return', '0'.repeat(41)],
  ])
    await expect(received({ [name]: value })).rejects.toThrow();
});

it('checks the fixed template even when the registered digest matches the response', async () => {
  vi.stubGlobal('crypto', webcrypto);
  for (const field of [
    { train: 12 },
    { validation: 0 },
    { train: 117 },
    { priority: 10 },
    { expires_at: 0 },
    { seed: 4000000000 },
    { cost_bps: '-25' },
    { cost_bps: '1E2' },
    { cost_bps: '1000.0000000000000001' },
    { cpu_fallback: true },
  ]) {
    const invalid = row({ ...spec, ...field });
    vi.stubGlobal('fetch', async () => Response.json({ items: [invalid] }));
    await expect(
      studiesWeb.list(new AbortController().signal),
    ).rejects.toThrow();
  }
});

it('rejects nested declarations, duplicate fields and oversized original bytes even at a matching digest', async () => {
  const base = row();
  for (const canonical of [
    JSON.stringify({ content: base.plan.canonical }),
    base.plan.canonical.replace('{', '{"seed":0,'),
    '界'.repeat(6000),
  ]) {
    const digest = createHash('sha256').update(canonical).digest('hex');
    await expect(
      readIndex([{ ...base, plan: { ...base.plan, digest, canonical } }]),
    ).rejects.toThrow();
  }
});

it('preserves full UTC dates including extended years in read-only evidence', async () => {
  for (const [seconds, date] of [
    [1, '1970-01-01 00:00:01 UTC'],
    [Date.UTC(9999, 11, 31, 23, 59, 59) / 1000, '9999-12-31 23:59:59 UTC'],
    [Date.UTC(10000, 0, 1) / 1000, '10000-01-01 00:00:00 UTC'],
    [2 ** 40, '36812-02-20 00:36:16 UTC'],
  ] as const)
    expect(utc(seconds)).toBe(date);
  const source = { ...spec, expires_at: 2 ** 40 };
  mount(() => Response.json({ items: [row(source)] }));
  fireEvent.click(await screen.findByText('版本证据与规范内容'));
  expect(screen.getByText(utc(source.expires_at))).toBeVisible();
  expectReadOnly();
});

it('checks the exact historical verdict, including missing ranks and near ties', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const approved = row({ ...spec, snapshot: 'a'.repeat(64) });
  const read = (
    rank_ic: string | null,
    net_return: string,
    benchmark: string,
    verdict: string,
  ) => {
    const p = finished().progress;
    const finding = { ...p.finding, rank_ic, net_return, benchmark };
    const progress = { ...p, permission: 'report_approved', finding, verdict };
    vi.stubGlobal('fetch', async () =>
      Response.json({ items: [{ ...approved, progress }] }),
    );
    return studiesWeb.list(new AbortController().signal);
  };
  for (const [ic, net, baseline, negative] of [
    [
      '0.4',
      '0.01234567890123456789012345678901235',
      '0.01234567890123456789012345678901234',
      false,
    ],
    ['0.4', '-1E-33', '-0.0000000000000000000000000000000009', true],
    [null, '-0.05', '-0.15', false],
    [null, '1.0', '10E-1', true],
    ['-0.0', '1', '-1', true],
    ['-1E-99999', '2', '1', true],
    ['1E-20', '1E99999', '99E99997', false],
    ['1', '1E-100', '1E-99', true],
  ] as const) {
    const same = negative ? 'rejected' : 'inconclusive';
    await expect(read(ic, net, baseline, same)).resolves.toHaveLength(1);
    await expect(
      read(ic, net, baseline, negative ? 'inconclusive' : 'rejected'),
    ).rejects.toThrow();
  }
});

it('never shows a verified projection from the future', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const impossible = finished();
  impossible.progress.synced_at = Math.floor(Date.now() / 1000) + 600;
  vi.stubGlobal('fetch', async () => Response.json({ items: [impossible] }));
  await expect(studiesWeb.list(new AbortController().signal)).rejects.toThrow();
});

async function readIndex(items: unknown[]) {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('fetch', async (request: Request) => {
    expect(request.method).toBe('GET');
    expect(new URL(request.url).pathname).toBe(path);
    return Response.json({ items });
  });
  return studiesWeb.list(new AbortController().signal);
}

it.each([
  ['DISCOVERED', 'none', '排队中'],
  ['CHECKING_DATA', 'none', '核对数据中'],
  ['PULLING_DATABENTO', 'none', '拉取 Databento 数据中'],
  ['PULLING_DATABENTO', 'resources', '等待低负载补数'],
  ['PULLING_IBKR', 'resources', '等待低负载补数'],
  ['PULLING_IBKR', 'none', '拉取 IBKR 数据中'],
  ['PULLING_THETADATA', 'resources', '等待低负载补数'],
  ['PULLING_THETADATA', 'none', '拉取 ThetaData 数据中'],
  ['PULLING_BOTH', 'none', '多来源补数中'],
  ['PULLING_BOTH', 'resources', '等待低负载补数'],
  ['SYNCING_CLOUD', 'none', '云端同步中'],
  ['READY_FOR_COLAB', 'none', '等待启动 Colab'],
  ['RUNNING_COLAB', 'none', '运行 Colab'],
  ['COMPLETED', 'none', '已完成'],
  ['BLOCKED', 'not_entitled', '已阻断'],
  ['FAILED', 'retry_exhausted', '执行失败'],
  ['CONFLICT', 'conflict', '任务冲突'],
  ['CANCELLED', 'cancelled', '已取消'],
  ['NEXT_STAGE', 'none', '未知阶段'],
])(
  'shows %s / %s as a safe read-only stage and never starts work',
  async (phase, reason, label) => {
    const task = driveEntry(
      phase,
      reason,
      ['READY_FOR_COLAB', 'RUNNING_COLAB', 'COMPLETED'].includes(phase)
        ? '6/6/0'
        : '0/0/0',
    );
    if (phase === 'COMPLETED') task.progress.report = 'b'.repeat(64);
    const { calls } = mount(() => Response.json({ items: [task] }));
    const detail = within(
      await screen.findByRole('article', { name: '任务详情' }),
    );
    expect(detail.getByText(label)).toBeVisible();
    if (phase === 'PULLING_BOTH' || phase === 'NEXT_STAGE') {
      expect(detail.queryByText(/IBKR|ThetaData|Databento/)).toBeNull();
    }
    expect(
      detail.getByRole('heading', { name: driveSpec.task_id }),
    ).toBeVisible();
    expect(detail.getByText('标的数量').nextElementSibling).toHaveTextContent(
      '3',
    );
    expect(detail.getByText('期权根数量').nextElementSibling).toHaveTextContent(
      '2',
    );
    expect(detail.getByText(/2025-11-26 至 2025-11-28/)).toHaveTextContent(
      '优先级 1000',
    );
    expect(detail.getByText(/CPU · 超时 600 秒/)).toBeVisible();
    if (phase === 'BLOCKED')
      expect(detail.getByText(/行情订阅未授权/)).toBeVisible();
    if (phase === 'FAILED')
      expect(detail.getByText(/补数重试已达上限/)).toBeVisible();
    if (phase === 'COMPLETED')
      expect(detail.getByText(task.progress.report)).toBeVisible();
    if (task.progress.coverage === '0/0/0') {
      expect(detail.getByText(/无法据此确认数据齐备/)).toBeVisible();
      expect(detail.queryByRole('progressbar')).toBeNull();
    }
    expect(screen.queryByText(/NEXT_STAGE/)).toBeNull();
    expect(
      screen.queryByText(/已验收候选|验收报告|假设被否定|证据不足/),
    ).toBeNull();
    expect(calls.map((c) => [c.method, c.url])).toEqual([['GET', path]]);
    expectReadOnly();
  },
);

it('matches the shared projection digest, isolates option-only intake and shows exact cloud counts', async () => {
  expect(driveEntry().plan.digest).toBe(
    'd53fe41ff29beddd46364c2f6ba7b521d735b751e9b24bfc77c1cf5fae5defbc',
  );
  const spec = {
    ...driveSpec,
    symbol_count: 0,
    allow_partial_symbols: true,
    task_id: 'Only_Options',
  };
  const task = driveEntry(
    'PULLING_THETADATA',
    'partial_symbols',
    '2/8/1',
    spec,
  );
  const { calls } = mount(() => Response.json({ items: [task] }));
  const detail = within(
    await screen.findByRole('article', { name: '任务详情' }),
  );
  expect(detail.getByText('标的数量').nextElementSibling).toHaveTextContent(
    '0',
  );
  expect(detail.getByText('已排除标的').nextElementSibling).toHaveTextContent(
    '1',
  );
  expect(
    detail.getByText('允许排除部分标的').nextElementSibling,
  ).toHaveTextContent('是');
  expect(detail.getByText(/尚有 6 个分区待核验/)).toBeVisible();
  const bar = detail.getByRole('progressbar', { name: '云端已核验分区' });
  expect(bar).toHaveValue(2);
  expect(bar).toHaveAttribute('max', '8');
  fireEvent.click(detail.getByText('核对任务摘要'));
  expect(
    detail.getByText(
      /标的数量和期权根数量仅反映任务范围。请按任务回执核对各分区的数据来源/,
    ),
  ).toBeVisible();
  expect(detail.getByText(/宏观数据由 Google Drive 单独维护/)).toBeVisible();
  expect(detail.getByText(spec.manifest_sha256)).toBeVisible();
  expect(detail.getByText(task.plan.digest)).toBeVisible();
  expect(calls).toHaveLength(1);
});

it('distinguishes conflicting manifests and a historical plan of the same name through search, selection and refresh', async () => {
  const task = driveEntry('PULLING_IBKR', 'none', '4/6/0');
  const conflict = driveEntry('CONFLICT', 'conflict', '0/0/0', {
    ...driveSpec,
    manifest_sha256: 'b'.repeat(64),
  });
  const old = row({ ...spec, research_id: driveSpec.task_id });
  let items = [task, conflict, old];
  const { calls } = mount(() => Response.json({ items }));
  await screen.findByRole('article', { name: '任务详情' });
  const search = screen.getByLabelText('查找任务');
  fireEvent.change(search, { target: { value: 'DEMO-ABC' } });
  expect(
    within(screen.getByLabelText('任务列表')).getAllByRole('button'),
  ).toHaveLength(3);
  fireEvent.click(screen.getByRole('button', { name: /任务冲突/ }));
  expect(screen.getByText(/同名任务的清单摘要不同/)).toBeVisible();
  items = [old, task, conflict];
  await click('刷新列表');
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(screen.getByRole('button', { name: /任务冲突/ })).toHaveAttribute(
    'aria-current',
    'true',
  );
  fireEvent.click(screen.getByRole('button', { name: /v1/ }));
  expect(screen.getByRole('article', { name: '计划详情' })).toBeVisible();
  items = [task];
  await click('刷新列表');
  expect(await screen.findByText('所选任务已不在列表中')).toBeVisible();
  expect(screen.queryByLabelText('任务详情')).toBeNull();
  await click('查看全部任务');
  expect(search).toHaveValue('');
  expect(screen.getByRole('article', { name: '任务详情' })).toBeVisible();
  fireEvent.change(search, { target: { value: 'nonexistent' } });
  expect(screen.getByText('没有匹配的任务')).toBeVisible();
  expectReadOnly();
  await expect(readIndex([task, conflict, old])).resolves.toHaveLength(3);
  await expect(readIndex([task, task])).rejects.toThrow();
  await expect(
    readIndex([
      task,
      driveEntry('DISCOVERED', 'none', '0/0/0', {
        ...driveSpec,
        task_id: 'other',
      }),
    ]),
  ).rejects.toThrow();
  await expect(readIndex(Array(65).fill(task))).rejects.toThrow();
});

it('marks expired declarations and stale active snapshots without inferring completion, failure or access', async () => {
  const task = driveEntry('RUNNING_COLAB', 'none', '5/5/0', {
    ...driveSpec,
    expires_at: 1,
  });
  task.progress.synced_at -= 301;
  const old = row({ ...spec, expires_at: 1 });
  mount(() => Response.json({ items: [task, old] }));
  const detail = within(
    await screen.findByRole('article', { name: '任务详情' }),
  );
  expect(detail.getByText(/上次 · 运行 Colab/)).toBeVisible();
  expect(detail.getByText(/声明已过期/)).toHaveTextContent(
    '进度超过 5 分钟未更新',
  );
  expect(detail.queryByText('执行失败')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /v1/ }));
  expect(screen.getByText(/声明已过期/)).toBeVisible();
  expectReadOnly();
});

it('rejects forged Drive declarations, extra payloads, malformed dates and invalid source boundaries even at a matching digest', async () => {
  for (const change of [
    { task_id: '' },
    { task_id: '_invalid' },
    { task_id: 'du' + '1'.repeat(4) },
    { task_id: 'U' + '0'.repeat(3) },
    { task_id: '../unsafe' },
    { task_id: 'x'.repeat(65) },
    { manifest_sha256: '0'.repeat(63) },
    { manifest_sha256: 'A'.repeat(64) },
    { start_date: '2006-12-31' },
    { end_date: '2101-01-01' },
    { start_date: '2025-02-29' },
    { start_date: '2025-12-01' },
    { start_date: '2025-1-01' },
    { frequency: '2m' },
    { hardware: 'other' },
    { timeout_seconds: 59 },
    { timeout_seconds: 86401 },
    { expires_at: 0 },
    { expires_at: 2 ** 40 + 1 },
    { option_count: 1.5 },
    { option_count: 501 },
    { symbol_count: -1 },
    { symbol_count: 501 },
    { symbol_count: 0, option_count: 0 },
    { allow_partial_symbols: 1 },
    { payload: 'private' },
    { schema: 'future' },
  ]) {
    const source = { ...driveSpec, ...change };
    const task = driveEntry();
    await expect(
      readIndex([
        {
          ...task,
          plan: {
            ...task.plan,
            research_id: source.task_id,
            ...projection(source),
          },
        },
      ]),
    ).rejects.toThrow();
  }
  const task = driveEntry();
  for (const canonical of [
    task.plan.canonical.replace('{', '{"task_id":"duplicate",'),
    task.plan.canonical.replace(
      '"option_count":2',
      '"option_count":2.00000000000000001',
    ),
    ' ' + task.plan.canonical,
    JSON.stringify(Object.fromEntries(Object.entries(driveSpec).reverse())),
  ]) {
    const digest = createHash('sha256').update(canonical).digest('hex');
    await expect(
      readIndex([{ ...task, plan: { ...task.plan, canonical, digest } }]),
    ).rejects.toThrow();
  }
});

it('accepts inclusive Drive limits, null findings and neutral future phases without retaining arbitrary phase text', async () => {
  const task = driveEntry('FUTURE_PHASE', 'none', '100000/100000/1000', {
    ...driveSpec,
    symbol_count: 500,
    option_count: 500,
    start_date: '2007-01-01',
    end_date: '2100-12-31',
    timeout_seconds: 86400,
    frequency: '1d',
    hardware: 'H100',
    allow_partial_symbols: true,
    task_id: 'z'.repeat(64),
    expires_at: 2 ** 40,
  });
  const [verified] = await readIndex([
    {
      ...task,
      progress: {
        ...task.progress,
        finding: null,
        event_finding: null,
        event_gaps: null,
      },
    },
  ]);
  expect(verified.kind).toBe('drive');
  expect(verified.progress).toMatchObject({
    status: 'UNKNOWN',
    verified: 100000,
    required: 100000,
    excluded: 1000,
  });
  expect(JSON.stringify(verified)).not.toContain('FUTURE_PHASE');
});

it('rejects unsafe statuses, invalid progress, duplicate revisions and private fields in Drive transport', async () => {
  const task = driveEntry();
  for (const change of [
    { digest: 'b'.repeat(64) },
    { research_id: 'other' },
    { version: 2 },
    { rounds: 2 },
    { max_attempts: 0 },
    { raw: 'sensitive' },
  ])
    await expect(
      readIndex([{ ...task, plan: { ...task.plan, ...change } }]),
    ).rejects.toThrow();
  for (const change of [
    { priority: 1001 },
    { priority: -1 },
    { revision: 1, actions: [{ action: 'pause' }] },
    { attempt_limit: 0 },
    { state: 'RUNNING_COLAB' },
    { progress: null },
    { location: 'sensitive' },
  ])
    await expect(readIndex([{ ...task, ...change }])).rejects.toThrow();
  for (const status of [
    '',
    '_BAD',
    'with space',
    'BAD/STATUS',
    'A'.repeat(33),
    'toString',
  ]) {
    await expect(
      readIndex([
        { ...task, state: status, progress: { ...task.progress, status } },
      ]),
    ).rejects.toThrow();
  }
  for (const change of [
    { status: 'COMPLETED' },
    { reason: 'sensitive' },
    { synced_at: 0 },
    { synced_at: Math.floor(Date.now() / 1000) + 600 },
    { revision: 1 },
    { report: 'bad' },
    { attempts: 2 },
    { failures: 2 },
    { conflicts: 2 },
    { duplicates: 1 },
    { accepted: [1] },
    { pending: [2] },
    { sessions: [{}] },
    { permission: 'generated' },
    { verdict: 'rejected' },
    { resource_trend: 'stable' },
    { paper: 'matched' },
    { finding: {} },
    { event_finding: {} },
    { event_gaps: {} },
    { payload: 'sensitive' },
    ...[
      '1/0/0',
      '-1/2/0',
      '1/02/0',
      '1/2/00',
      '1/2',
      '1/2/0/1',
      '0/1/6',
      '0/100001/0',
      '1/2/0.0',
      '1/2/0\n',
    ].map((coverage) => ({ coverage })),
  ])
    await expect(
      readIndex([{ ...task, progress: { ...task.progress, ...change } }]),
    ).rejects.toThrow();
});

it('blocks injected Drive fields and untrusted details before any private rendering', async () => {
  const task = driveEntry();
  mount(() =>
    Response.json({
      items: [{ ...task, progress: { ...task.progress, reason: 'sensitive' } }],
    }),
  );
  await screen.findByText(/已停止展示/);
  expect(screen.queryByText(/sensitive/)).toBeNull();
  expect(screen.queryByText(driveSpec.task_id)).toBeNull();
  expectReadOnly();
});

it.each(['READY_FOR_COLAB', 'RUNNING_COLAB', 'COMPLETED'])(
  'refuses a %s projection without complete, nonempty cloud verification',
  async (state) => {
    for (const coverage of ['0/0/0', '0/1/0', '1/2/0']) {
      await expect(
        readIndex([driveEntry(state, 'none', coverage)]),
      ).rejects.toThrow();
    }
    await expect(
      readIndex([driveEntry(state, 'none', '1/1/0')]),
    ).resolves.toHaveLength(1);
  },
);

it.each([375, 1280])(
  'keeps the selected identity, long digest and read-only interface at %i px when polling reorders results',
  async (width) => {
    vi.stubGlobal('innerWidth', width);
    const title = 'demo_' + 'X'.repeat(59);
    const task = driveEntry('PULLING_BOTH', 'none', '5/8/0', {
      ...driveSpec,
      task_id: title,
    });
    const other = driveEntry('DISCOVERED', 'none', '0/0/0', {
      ...driveSpec,
      manifest_sha256: 'e'.repeat(64),
    });
    let items = [task, other];
    const { client, calls } = mount(() => Response.json({ items }));
    const detail = within(
      await screen.findByRole('article', { name: '任务详情' }),
    );
    expect(detail.getByRole('heading', { name: title })).toBeVisible();
    fireEvent.click(detail.getByText('核对任务摘要'));
    expect(detail.getByText(task.plan.digest)).toBeVisible();
    items = [other, task];
    await act(async () => {
      await client.invalidateQueries({
        queryKey: ['research', 'web', 'studies'],
      });
    });
    const list = within(screen.getByLabelText('任务列表'));
    await waitFor(() =>
      expect(list.getAllByRole('button')[0]).toHaveTextContent(
        other.plan.research_id,
      ),
    );
    expect(list.getAllByRole('button')[1]).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(detail.getByText(task.plan.digest)).toBeVisible();
    expectReadOnly();
    expect(calls.map((c) => c.method)).toEqual(['GET', 'GET']);
  },
);

it('separates matrix history from Drive progress and daily results without caching unsupported evidence', async () => {
  const historical = matrixEntry();
  const task = driveEntry('PULLING_THETADATA', 'none', '2/6/0');
  const matrix = {
    ...historical,
    progress: {
      revision: 0,
      matrix_finding: { primary_metric_value: 'sensitive-metric' },
    },
  };
  const { client, calls } = mount(() =>
    Response.json({ items: [matrix, task, finished()] }),
  );
  const detail = within(
    await screen.findByRole('article', { name: '任务详情' }),
  );
  expect(detail.getByText('拉取 ThetaData 数据中')).toBeVisible();
  expect(screen.getByText(/有 1 条 research.v4 历史记录/)).toBeVisible();
  expect(
    screen.getByText('已完成', { selector: 'dt' }).nextElementSibling,
  ).toHaveTextContent('1');
  expect(
    within(screen.getByLabelText('任务列表')).getAllByRole('button'),
  ).toHaveLength(2);
  const cached = client.getQueryData<unknown[]>(['research', 'web', 'studies']);
  expect(cached?.[0]).toEqual({ kind: 'matrix' });
  expect(JSON.stringify(cached)).not.toContain(historical.plan.request_id);
  expect(screen.queryByText(/sensitive-metric|synthetic-matrix/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /simulation · v1/ }));
  expect(await screen.findByText(precise)).toBeVisible();
  expect(calls.map((c) => c.method)).toEqual(['GET']);
  expectReadOnly();
});

it('labels a matrix-only response without staging a report or implying an empty queue', async () => {
  mount(() => Response.json({ items: [matrixEntry()] }));
  expect(
    await screen.findByText(/更新客户端后核对矩阵进度和报告/),
  ).toBeVisible();
  expect(screen.queryByText('暂无研究任务')).toBeNull();
  expect(screen.queryByRole('article')).toBeNull();
  expect(screen.queryByRole('progressbar')).toBeNull();
  expectReadOnly();
});

it('keeps canonical size, identity and audit verification separate for the matrix notice', async () => {
  const entry = matrixEntry();
  const plan = entry.plan;
  const replace = (canonical: string) => ({
    ...entry,
    plan: {
      ...plan,
      canonical,
      digest: createHash('sha256').update(canonical).digest('hex'),
    },
  });
  const doc = JSON.parse(plan.canonical);
  doc.search_space.param_grid = Object.fromEntries(
    Array.from({ length: 24 }, (_, i) => [
      'parameter' + String(i).padStart(2, '0'),
      Array.from({ length: 10 }, (_, j) => '7'.repeat(75) + j),
    ]),
  );
  const large = JSON.stringify(doc);
  expect(large.length).toBeGreaterThan(16 * 1024);
  expect(await readIndex([replace(large)])).toEqual([{ kind: 'matrix' }]);
  const sibling = row({
    ...spec,
    research_id: plan.research_id,
    version: plan.version,
  });
  await expect(readIndex([entry, sibling])).rejects.toThrow();
  for (const invalid of [
    { ...entry, priority: 0 },
    { ...entry, attempt_limit: 0 },
    { ...entry, lifecycle_stage: 'draft' },
    { ...entry, progress: { revision: 1 } },
    { ...entry, progress: { revision: 0, finding: {} } },
    ...[
      { digest: 'e'.repeat(64) },
      { schema_version: 'research.v3' },
      { request_id: 'changed' },
      { task_type: 'deep_learning_factor' },
      { lifecycle_stage: 'unsafe' },
      { version: 2 },
      { research_id: 'other' },
      { rounds: 2 },
      { max_attempts: 1 },
    ].map((fields) => ({ ...entry, plan: { ...plan, ...fields } })),
    replace(
      plan.canonical.replace('synthetic_matrix_request', 'unsafe/request'),
    ),
    replace(plan.canonical.replace('synthetic-matrix', 'bad id')),
    replace(
      plan.canonical.replace(
        '8,"max_compute_units"',
        '8.0,"max_compute_units"',
      ),
    ),
    replace(
      plan.canonical.replace('{"expires_at"', '{"priority":1,"expires_at"'),
    ),
    replace(
      plan.canonical.replace('synthetic_matrix_request', 'a'.repeat(65536)),
    ),
    replace(JSON.stringify({ ...doc, unexpected: true })),
    replace(' ' + plan.canonical),
    { ...sibling, plan: { ...sibling.plan, schema_version: 'research.v4' } },
    { ...finished(), progress: { ...finished().progress, matrix_finding: {} } },
    { ...driveEntry(), lifecycle_stage: 'registered' },
  ])
    await expect(readIndex([invalid])).rejects.toThrow();
});

it('reads exact-decimal matrix history with string references and isolates unsupported mixed revisions', async () => {
  const historical = matrixEntry();
  const doc = JSON.parse(historical.plan.canonical);
  const entry = () => {
    const canonical = JSON.stringify(doc);
    return {
      ...historical,
      plan: {
        ...historical.plan,
        canonical,
        digest: createHash('sha256').update(canonical).digest('hex'),
      },
    };
  };
  doc.universe_ref.version = '1.0.0';
  expect(await readIndex([entry()])).toEqual([{ kind: 'matrix' }]);
  doc.dataset_refs[0].version = '1.0.0';
  expect(await readIndex([entry()])).toMatchObject([
    { kind: 'history', plan: { spec: { schema: 'research.v4' } } },
  ]);
  doc.matrix_mode.verification_policy.abs_tol = '0.01';
  await expect(readIndex([entry()])).rejects.toThrow();
});

function pinnedPlan(request_id: string) {
  const spec = { ...freshV4Example([], Date.UTC(2030, 0, 1)), request_id };
  const canonical = canonicalJson(spec);
  const digest = createHash('sha256').update(canonical).digest('hex');
  return {
    object_ref: {
      kind: 'study_plan',
      id: 'plans/' + spec.research_id + '/' + request_id,
      version: String(spec.version),
      digest: 'sha256:' + digest,
    },
    plan: {
      research_id: spec.research_id,
      version: spec.version,
      digest,
      canonical,
      max_attempts: spec.budget.max_attempts,
      rounds: Math.ceil(
        spec.search_space.trials / spec.search_space.batch_size,
      ),
      schema_version: spec.schema,
      task_type: spec.task_type,
      request_id,
    },
    state: 'active',
    revision: 0,
    actions: [],
    priority: spec.budget.priority,
    attempt_limit: spec.budget.max_attempts,
  };
}

it('chooses an embedded request-specific plan without modifying its signed canonical value', async () => {
  const previous = pinnedPlan('first-request'),
    target = pinnedPlan('second-request');
  mount(
    (req) =>
      new URL(req.url).pathname === path
        ? Response.json({ items: [previous, target] })
        : denied(404),
    true,
    objectRefHref(target.object_ref),
  );
  fireEvent.click(await screen.findByText('版本证据与规范内容'));
  expect(screen.getByText(target.plan.digest)).toBeVisible();
  expect(screen.getByText(target.plan.canonical)).toBeVisible();
  expect(screen.getByRole('link', { name: /固定此计划版本/ })).toHaveAttribute(
    'href',
    objectRefHref(target.object_ref),
  );
  expect(screen.queryByText(previous.plan.digest)).toBeNull();
});

it('rejects an embedded plan reference from another request even with a valid old canonical digest', async () => {
  vi.stubGlobal('crypto', webcrypto);
  const item = pinnedPlan('first-request');
  item.object_ref.id = pinnedPlan('second-request').object_ref.id;
  vi.stubGlobal('fetch', async () => Response.json({ items: [item] }));
  await expect(studiesWeb.list(new AbortController().signal)).rejects.toThrow();
});

it('does not guess between request-specific versions on an ambiguous legacy link', async () => {
  const items = ['first-request', 'second-request'].map((id) => {
    const item = pinnedPlan(id);
    return {
      plan: item.plan,
      actions: item.actions,
      state: item.state,
      priority: item.priority,
      revision: item.revision,
      attempt_limit: item.attempt_limit,
    };
  });
  const first = items[0].plan;
  mount(
    (req) =>
      new URL(req.url).pathname === path
        ? Response.json({ items })
        : denied(404),
    true,
    objectRefHref({
      kind: 'study_plan',
      id: first.research_id,
      version: String(first.version),
      digest: '',
    }),
  );
  const list = await screen.findByRole('complementary', { name: '任务列表' });
  expect(list.querySelector('[aria-current]')).toBeNull();
  expect(screen.queryByRole('article', { name: '计划详情' })).toBeNull();
});

it('shows only explicit Drive source coverage when some legacy partitions have no supplied route', async () => {
  const item = driveEntry('PULLING_BOTH', 'none', '3/6/0');
  const count = driveSpec.symbol_count + driveSpec.option_count;
  Object.assign(item.progress, {
    frequency: driveSpec.frequency,
    start_date: driveSpec.start_date,
    end_date: driveSpec.end_date,
    instrument_count: count,
    source_coverage: [
      {
        source: 'databento',
        required: 2,
        verified: 2,
        state: 'ready',
        code: 'verified',
      },
      {
        source: 'thetadata',
        required: 2,
        verified: 1,
        state: 'partial',
        code: 'syncing',
      },
      {
        source: 'drive_macro',
        required: 1,
        verified: 0,
        state: 'blocked',
        code: 'permission',
      },
    ],
  });
  mount(() => Response.json({ items: [item] }));
  const table = within(
    await screen.findByRole('region', { name: '分源分区进度明细' }),
  );
  expect(table.getByText('Databento')).toBeVisible();
  expect(table.getByText('部分核验')).toBeVisible();
  expect(table.getByText('受阻')).toBeVisible();
  expect(table.queryByText('IBKR 参考数据')).toBeNull();
  expect(
    screen.getByText('标的和期权根合计').nextElementSibling,
  ).toHaveTextContent(String(count));
  expectReadOnly();
});

it.each([
  { instrument_count: 987654321 },
  { start_date: '2008-12-02' },
  {
    source_coverage: [
      { source: 'unlisted_feed', state: 'ready', required: 1, verified: 1 },
    ],
  },
  {
    source_coverage: [
      { source: 'thetadata', state: 'ready', required: 3, verified: 3 },
    ],
  },
  {
    source_coverage: [
      { source: 'thetadata', state: 'pending', required: 1, verified: 0 },
      { source: 'thetadata', state: 'pending', required: 1, verified: 0 },
    ],
  },
  {
    source_coverage: [
      { source: 'databento', state: 'pending', required: 5, verified: 0 },
    ],
  },
  {
    source_coverage: [
      {
        source: 'drive_macro',
        state: 'blocked',
        required: 1,
        verified: 0,
        code: 'undisclosed',
      },
    ],
  },
])('rejects invalid source coverage or scope %o', async (fields) => {
  const item = driveEntry('PULLING_BOTH', 'none', '2/5/0');
  Object.assign(item.progress, fields);
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('fetch', async () => Response.json({ items: [item] }));
  await expect(studiesWeb.list(new AbortController().signal)).rejects.toThrow();
});

it('opens only the linked plan digest and preserves the Chinese envelope, parent and reciprocal study link', async () => {
  const parent = pinnedPlan('previous');
  const current = {
    ...pinnedPlan('current'),
    title: '市场切换期的稳健性',
    hypothesis_summary: '调整后能否保持原有排序？',
    study_id: 'trend-study',
    round_number: 3,
    parent_plan_digest: parent.plan.digest,
  };
  mount(
    (req) =>
      new URL(req.url).pathname === path
        ? Response.json({ items: [parent, current] })
        : denied(404),
    true,
    route + '&plan_digest=' + current.plan.digest,
  );
  const detail = within(
    await screen.findByRole('article', { name: '计划详情' }),
  );
  expect(
    detail.getByRole('heading', { name: /市场切换期的稳健性/ }),
  ).toBeVisible();
  expect(detail.getByText(current.hypothesis_summary)).toBeVisible();
  expect(
    detail.getByRole('link', { name: /核对课题 trend-study 第 3 轮/ }),
  ).toHaveAttribute(
    'href',
    '/strategies?library=lab&view=research&study=trend-study&number=3&plan_digest=' +
      current.plan.digest,
  );
  fireEvent.click(detail.getByText('版本证据与规范内容'));
  expect(detail.getByText(current.plan.canonical)).toBeVisible();
  fireEvent.click(detail.getByRole('link', { name: /回看上一份计划/ }));
  await waitFor(() =>
    expect(screen.queryByText(current.hypothesis_summary)).toBeNull(),
  );
  fireEvent.click(await screen.findByText('版本证据与规范内容'));
  expect(screen.getByText(parent.plan.digest)).toBeVisible();
});

it.each([
  { title: ' 过长空白' },
  { title: '界'.repeat(161) },
  { title: '个人路径 /private/data' },
  { title: '自定义 DU1234567' },
  { hypothesis_summary: '指标\n不应换行' },
  { hypothesis_summary: '甲'.repeat(513) },
  { hypothesis_summary: 'token=redacted' },
  { study_id: 'trend-study' },
  { round_number: 2 },
  { study_id: 'trend-study', round_number: 0 },
  { study_id: 'trend-study', round_number: 1000000 },
  { study_id: 'ambiguous.id', round_number: 2 },
  { parent_plan_digest: 'a'.repeat(63) },
])('rejects a malformed linked plan envelope %o', async (fields) => {
  vi.stubGlobal('crypto', webcrypto);
  const item = { ...row(), ...fields };
  vi.stubGlobal('fetch', async () => Response.json({ items: [item] }));
  await expect(studiesWeb.list(new AbortController().signal)).rejects.toThrow();
});

function measuredPlan() {
  const plan = pinnedPlan('measured');
  const now = Math.floor(Date.now() / 1000);
  const object_ref = {
    kind: 'factor_panel',
    id: 'synthetic/output',
    version: '1.0.0',
    digest: 'sha256:' + 'a'.repeat(64),
  };
  const score = '0.09403575672401354599094938705282117';
  return {
    ...plan,
    stage_timestamps: [
      { stage: 'registered', at: now - 60 },
      { stage: 'claimed', at: now - 33 },
      { stage: 'verified_complete', at: now - 33 },
    ],
    dispositions: [
      { object_ref, status: 'rejected_counterexample', reviewed_at: now },
    ],
    progress: {
      synced_at: now,
      revision: 0,
      status: 'complete',
      reason: 'none',
      observed_trials: 2,
      accepted: [1, 4],
      pending: [],
      attempts: 2,
      failures: 0,
      duplicates: 0,
      conflicts: 0,
      permission: 'generated',
      coverage: 'ready',
      paper: 'matched',
      resource_trend: 'stable',
      verdict: 'simulation',
      report: '3'.repeat(64),
      sessions: [],
      completed_shards: 4,
      total_shards: 4,
      failed_shards: 0,
      matrix_finding: {
        schema: 'research-v4-result.v1',
        task_type: plan.plan.task_type,
        request_digest: plan.plan.digest,
        total_shards: 4,
        completed_shards: 4,
        verification_mode: 'seeded_cpu_spotcheck',
        verification_passed: true,
        max_abs_error: '0.00001',
        max_rel_error: '0.00025',
        allocated_tier: 'L4',
        estimated_vram_mb: 1024,
        peak_vram_mb: 512,
        compute_units_charged: '0.300',
        wall_seconds: 27,
        degradation_reason: 'none',
        execution_verification: 'hardware_verified',
        primary_metric_name: 'rank_ic',
        primary_metric_value: '0.094035756724',
        emitted_refs: [object_ref],
        trial_score_histogram: [{ lower: score, upper: score, count: 2 }],
        top_trials: [1, 4].map((trial_index) => ({
          trial_index,
          score,
          parameters: { lookback: '20' },
        })),
      },
    },
  };
}

function integerOutput() {
  const item = measuredPlan();
  const ref = item.dispositions[0].object_ref;
  ref.version = '1';
  const spec = JSON.parse(item.plan.canonical);
  spec.universe_ref.version = 1;
  const canonical = canonicalJson(spec);
  const digest = createHash('sha256').update(canonical).digest('hex');
  return {
    ...item,
    object_ref: { ...item.object_ref, digest: 'sha256:' + digest },
    plan: { ...item.plan, canonical, digest },
    progress: {
      ...item.progress,
      matrix_finding: {
        ...item.progress.matrix_finding,
        request_digest: digest,
        emitted_refs: [{ ...ref, version: 1 }],
      },
    },
  };
}

it('preserves integer plan references and verifies the separately published review', async () => {
  const item = integerOutput();
  const { client } = mount((req) =>
    new URL(req.url).pathname === path
      ? Response.json({ items: [item] })
      : denied(404),
  );
  const reviews = within(
    await screen.findByRole('region', { name: '产出审核回执' }),
  );
  expect(reviews.getByText('反例证伪')).toBeVisible();
  expect(reviews.getByRole('link')).toHaveAttribute(
    'href',
    objectRefHref(item.dispositions[0].object_ref),
  );
  expect(screen.getAllByText(/（整数版本）/)).toHaveLength(2);
  for (const code of screen.getAllByText(/（整数版本）/)) {
    expect(code).toHaveTextContent('sha256:');
    expect(code.closest('a')).toBeNull();
  }
  const cache = client.getQueryData(['research', 'web', 'studies']);
  expect(cache).toMatchObject([
    {
      kind: 'history',
      plan: {
        canonical: item.plan.canonical,
        spec: { universe_ref: { version: 1 } },
      },
      progress: { matrix_finding: { emitted_refs: [{ version: 1 }] } },
    },
  ]);
  expect(screen.getByRole('region', { name: '领先试验' })).toHaveTextContent(
    item.progress.matrix_finding.top_trials[0].score,
  );
  expectReadOnly();
});

it('rejects ambiguous review mappings, incorrect digests and out-of-range integer references', async () => {
  const item = integerOutput();
  const output = item.progress.matrix_finding.emitted_refs[0];
  const replaceOutputs = (emitted_refs: unknown[]) => ({
    ...item,
    progress: {
      ...item.progress,
      matrix_finding: { ...item.progress.matrix_finding, emitted_refs },
    },
  });
  for (const refs of [
    [output, item.dispositions[0].object_ref],
    [{ ...output, digest: 'sha256:' + 'b'.repeat(64) }],
    [output, { ...output, version: 0 }],
    [output, { ...output, version: 2147483648 }],
    [output, { ...output, version: 1.1 }],
  ])
    await expect(readIndex([replaceOutputs(refs)])).rejects.toThrow();
  const { object_ref, ...legacy } = item;
  expect(object_ref.kind).toBe('study_plan');
  expect(await readIndex([legacy])).toEqual([{ kind: 'matrix' }]);
});

it('links reported stage times, observed trials and exact reviewed outputs without inferring acceptance', async () => {
  const item = measuredPlan();
  mount((req) =>
    new URL(req.url).pathname === path
      ? Response.json({ items: [item] })
      : denied(404),
  );
  const stages = within(
    await screen.findByRole('region', { name: '实测阶段时间' }),
  );
  expect(stages.getByText('27')).toBeVisible();
  expect(stages.getByText('0')).toBeVisible();
  expect(stages.queryByText('发布')).toBeNull();
  const reviews = within(screen.getByRole('region', { name: '产出审核回执' }));
  expect(reviews.getByText('反例证伪')).toBeVisible();
  expect(reviews.queryByText('已采信进入验证')).toBeNull();
  expect(reviews.getByRole('link')).toHaveAttribute(
    'href',
    objectRefHref(item.dispositions[0].object_ref),
  );
  expect(screen.getByText(/实际观测 2 次，搜索预算 4 次/)).toBeVisible();
  expect(screen.getByRole('region', { name: '领先试验' })).toHaveTextContent(
    item.progress.matrix_finding.top_trials[0].score,
  );
  expectReadOnly();
});

it.each([
  'stages',
  'reason',
  'count',
  'identity',
  'metric',
  'metric name',
  'shards',
  'legacy',
  'lease',
])(
  'rejects invalid stage times, trial statistics, shard or review evidence (%s)',
  async (mode) => {
    const item = measuredPlan();
    const p = item.progress;
    if (mode === 'stages') item.stage_timestamps.reverse();
    if (mode === 'reason')
      Object.assign(item, { held_reasons: ['unpublished_code'] });
    if (mode === 'count') p.observed_trials = 3;
    if (mode === 'identity')
      item.dispositions[0].object_ref = {
        ...item.dispositions[0].object_ref,
        digest: 'sha256:' + 'b'.repeat(64),
      };
    if (mode === 'metric') p.matrix_finding.primary_metric_value = '0.095';
    if (mode === 'metric name')
      p.matrix_finding.primary_metric_name = 'validation_huber_loss';
    if (mode === 'shards') p.failed_shards = 1;
    if (mode === 'legacy') Reflect.deleteProperty(p, 'observed_trials');
    if (mode === 'lease')
      Object.assign(p, {
        active_venue_tier: 'L4',
        lease_expires_at: p.synced_at + 120,
      });
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('fetch', async () => Response.json({ items: [item] }));
    await expect(
      studiesWeb.list(new AbortController().signal),
    ).rejects.toThrow();
  },
);

it('shows only stated held reasons and expires running leases without waiting for a refresh', async () => {
  const item = measuredPlan();
  item.dispositions = [];
  item.stage_timestamps.pop();
  Object.assign(item, {
    held_reasons: ['resources', 'monitoring_24h_node_leases'],
  });
  const p = item.progress;
  Object.assign(p, {
    completed_shards: 1,
    failed_shards: 1,
    active_venue_tier: 'T4',
    lease_expires_at: p.synced_at + 60,
    status: 'running',
    verdict: 'unknown',
    report: '',
    matrix_finding: undefined,
    observed_trials: undefined,
  });
  const { calls } = mount((req) =>
    new URL(req.url).pathname === path
      ? Response.json({ items: [item] })
      : denied(404),
  );
  expect(await screen.findByText(/当前运行档位 T4/)).toBeVisible();
  expect(screen.getByText('等待资源')).toBeVisible();
  expect(screen.getByText('等待常驻节点租约')).toBeVisible();
  expect(screen.queryByRole('region', { name: '产出审核回执' })).toBeNull();
  const clock = vi
    .spyOn(Date, 'now')
    .mockReturnValue((p.synced_at + 61) * 1000);
  try {
    fireEvent.focus(window);
    expect(screen.queryByText(/当前运行档位 T4/)).toBeNull();
    expect(
      calls.filter((call) => call.url.includes('/api/v1/research/plans')),
    ).toHaveLength(1);
  } finally {
    clock.mockRestore();
  }
});

function publishedPlan(id: string) {
  return {
    ...pinnedPlan(id),
    title: '已核对方案 ' + id,
    study_id: 'study-demo',
    round_number: 2,
  };
}

// A dispatcher can publish one machine receipt for several independent
// shards before any score is approved for display.
function cpuReceipt(direction: string = 'minimize', threshold = precise) {
  const row = pinnedPlan('cpu-receipt');
  const spec = JSON.parse(row.plan.canonical);
  spec.compute = 'cpu';
  spec.cpu_fallback = false;
  spec.gpu_policy.estimated_vram_mb = 0;
  spec.gpu_policy.preferred_tiers = [];
  spec.budget.max_attempts = 1;
  spec.objective = {
    primary_metric: 'validation_huber_loss',
    direction,
    min_accept_threshold: threshold,
    weights: { validation_huber_loss: '1' },
  };
  const canonical = canonicalJson(spec);
  const digest = createHash('sha256').update(canonical).digest('hex');
  return {
    ...row,
    attempt_limit: 1,
    object_ref: { ...row.object_ref, digest: 'sha256:' + digest },
    plan: { ...row.plan, canonical, digest, max_attempts: 1 },
    progress: {
      revision: 0,
      synced_at: Math.floor(Date.now() / 1000),
      status: 'review',
      reason: 'no_score',
      report: '',
      attempts: 4,
      completed_shards: 4,
      total_shards: 4,
      failed_shards: 0,
      accepted: [],
      pending: [],
      failures: 0,
      duplicates: 0,
      conflicts: 0,
      coverage: 'unknown',
      paper: 'unknown',
      resource_trend: 'unknown',
      permission: 'unknown',
      verdict: 'unknown',
      sessions: [],
    },
  };
}

it('separates the CPU request, shard attempts and loss ceiling from an approved score', async () => {
  const item = cpuReceipt();
  mount((req) =>
    new URL(req.url).pathname === path
      ? Response.json({ items: [item] })
      : denied(404),
  );
  const detail = await screen.findByRole('article', { name: '计划详情' });
  expect(detail).toHaveTextContent('托管 Colab · CPU');
  expect(detail).not.toHaveTextContent('托管 Colab GPU');
  expect(detail).toHaveTextContent('最小化 ≤ ' + precise);
  expect(screen.getByText(/待核对评分/)).toBeVisible();
  const progress = within(detail).getByRole('region', { name: '研究进度' });
  expect(progress).toHaveTextContent('累计尝试4');
  expect(progress).toHaveTextContent('每分片尝试上限1');
  expect(progress).toHaveTextContent('计算回执未提供验收评分');
  expect(progress).not.toHaveTextContent(/有效样本不足|4 \/ 1|未列入本轮/);
  expectReadOnly();
});

it('preserves the maximizing threshold and treats observed reports independently of retries', async () => {
  const item = measuredPlan();
  mount((req) =>
    new URL(req.url).pathname === path
      ? Response.json({ items: [item] })
      : denied(404),
  );
  expect(await screen.findByText('已观测试验')).toBeVisible();
  expect(screen.getByRole('progressbar', { name: '已观测候选' })).toHaveValue(
    2,
  );
  expect(screen.getByText(/已观测只表示报告/)).toBeVisible();
  expect(screen.queryByText(/已验收/)).toBeNull();
  expect(
    screen.getByText(/最大化 ≥ 0.0200/, { selector: 'code' }),
  ).toBeVisible();
  expect(screen.queryByText(/累计尝试/)).toBeNull();
  expectReadOnly();
});

it('refuses invalid directions and thresholds before labeling an objective', async () => {
  for (const item of [
    cpuReceipt('unknown'),
    cpuReceipt('minimize', 'not-a-number'),
  ])
    await expect(readIndex([item])).rejects.toThrow();
});

it('explains the independent publication of a linked plan when only the round exists', async () => {
  const digest = '3'.repeat(64);
  mount(
    (req) =>
      new URL(req.url).pathname === path
        ? Response.json({ items: [publishedPlan('unrelated')] })
        : denied(404),
    true,
    route + '&plan_digest=' + digest,
  );
  expect(await screen.findByText(/计划需单独发布/)).toBeVisible();
  expect(screen.queryByRole('article')).toBeNull();
  expectReadOnly();
});

it('filters by outer state, schema and study, retaining the selected request when the two-page list refreshes', async () => {
  const first = publishedPlan('first');
  const second = publishedPlan('second');
  const cursor = 'd'.repeat(64);
  const replacement = 'c'.repeat(64);
  const searches: URLSearchParams[] = [];
  let failed = false;
  let refreshed = false;
  mount((req) => {
    const url = new URL(req.url);
    if (url.pathname !== path) return denied(404);
    const q = url.searchParams;
    searches.push(q);
    if (!q.size) return Response.json({ items: [driveEntry()] });
    if (q.has('after')) {
      if (!failed) {
        failed = true;
        return denied(503);
      }
      return Response.json({ items: [second] });
    }
    return Response.json({
      items: [first],
      next_cursor: refreshed ? replacement : cursor,
    });
  });
  await screen.findByRole('article', { name: '任务详情' });
  await click('筛选服务端列表');
  expectReadOnly();
  const id = screen.getByLabelText('课题编号');
  fireEvent.change(id, { target: { value: '../invalid' } });
  expect(screen.getByText('应用筛选')).toBeDisabled();
  fireEvent.change(id, { target: { value: 'study-demo' } });
  fireEvent.click(screen.getByRole('button', { name: '矩阵研究' }));
  fireEvent.click(screen.getByRole('button', { name: /已登记 · active/ }));
  fireEvent.click(screen.getByRole('button', { name: '16' }));
  expect(searches).toHaveLength(1);
  await click('应用筛选');
  const detail = within(
    await screen.findByRole('article', { name: '计划详情' }),
  );
  expect(detail.getByRole('heading', { name: /方案 first/ })).toBeVisible();
  await click('加载更多任务');
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '已保留核对过的记录',
  );
  expect(detail.getByRole('heading', { name: /方案 first/ })).toBeVisible();
  await click('重试加载更多任务');
  fireEvent.click(await screen.findByRole('button', { name: /方案 second/ }));
  const current = within(screen.getByRole('article', { name: '计划详情' }));
  expect(current.getByRole('heading', { name: /方案 second/ })).toBeVisible();
  refreshed = true;
  await click('刷新列表');
  await waitFor(() => expect(searches).toHaveLength(6));
  const params = {
    schema: 'research.v4',
    state: 'active',
    study_id: 'study-demo',
    limit: '16',
  };
  expect(searches.map((q) => Object.fromEntries(q))).toEqual([
    {},
    params,
    { ...params, after: cursor },
    { ...params, after: cursor },
    params,
    { ...params, after: replacement },
  ]);
  expect(current.getByRole('heading', { name: /方案 second/ })).toBeVisible();
  await click('清除服务端筛选');
  expect(
    await screen.findByRole('article', { name: '任务详情' }),
  ).toBeVisible();
  expect(searches.at(-1)?.size).toBe(0);
  expectReadOnly();
  expect(sessionStorage.length + localStorage.length).toBe(0);
});

it('follows an exact plan on a later short page without guessing a different sibling', async () => {
  const first = publishedPlan('first');
  const second = publishedPlan('second');
  const cursor = 'd'.repeat(64);
  const { calls } = mount(
    (req) => {
      const url = new URL(req.url);
      if (url.pathname !== path) return denied(404);
      return url.searchParams.get('after') === cursor
        ? Response.json({ items: [second] })
        : Response.json({ items: [first], next_cursor: cursor });
    },
    true,
    route + '&plan_digest=' + second.plan.digest,
  );
  expect(await screen.findByText(/请继续加载更多任务/)).toBeVisible();
  expect(screen.queryByRole('article')).toBeNull();
  await click('加载更多任务');
  expect(
    await screen.findByRole('heading', { name: /方案 second/ }),
  ).toBeVisible();
  expect(calls.map((c) => c.url)).toEqual([path, path]);
  expectReadOnly();
});

it.each([401, 403, 409, 'duplicate', 'repeated'] as const)(
  'protects loaded study pages from a %s continuation',
  async (mode) => {
    const first = publishedPlan('first');
    const second = publishedPlan('second');
    const cursor = 'd'.repeat(64);
    const { client } = mount((req) => {
      const url = new URL(req.url);
      if (url.pathname !== path) return denied(404);
      if (!url.searchParams.has('after'))
        return Response.json({ items: [first], next_cursor: cursor });
      if (typeof mode === 'number') return denied(mode);
      return mode === 'duplicate'
        ? Response.json({ items: [first] })
        : Response.json({ items: [second], next_cursor: cursor });
    });
    await click('加载更多任务');
    const alert = await screen.findByRole('alert');
    expect(screen.queryByText('sensitive-detail')).toBeNull();
    if (mode === 401 || mode === 403) {
      expect(alert).toHaveTextContent('已清除私有内容');
      expect(screen.queryByText(/方案 first/)).toBeNull();
      expect(
        client.getQueriesData({ queryKey: ['research', 'web', 'studies'] }),
      ).toEqual([]);
    } else {
      expect(alert).toHaveTextContent('游标已过期或记录冲突');
      expect(screen.getByRole('heading', { name: /方案 first/ })).toBeVisible();
      expect(screen.queryByText(/方案 second/)).toBeNull();
      expect(screen.queryByText('加载更多任务')).toBeNull();
      await click('刷新列表');
      expect(await screen.findByText('加载更多任务')).toBeVisible();
    }
  },
);
it('accepts an independently verified Drive envelope with a fixed reference and retains the immutable projection', async () => {
  const task = driveEntry('DISCOVERED', 'none', '0/0/0', {
    ...driveSpec,
    task_id: 'Case_Sensitive',
  });
  const item = {
    ...task,
    object_ref: {
      kind: 'study_plan',
      id: 'drive/' + task.plan.digest,
      version: '1',
      digest: 'sha256:' + task.plan.digest,
    },
    title: '合成补数任务',
  };
  mount(() => Response.json({ items: [item] }));
  expect(
    await screen.findByRole('heading', { name: /合成补数任务/ }),
  ).toBeVisible();
  expectReadOnly();
});
