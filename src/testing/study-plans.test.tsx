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
import {
  freshExample,
  utc,
  utcInput,
  utcSeconds,
  ExpiredStudy,
  studyFile,
  type StudySpec,
} from '../domain/research/studies';
import { studiesWeb } from '../api/studiesWeb';

const path = '/api/v1/research/plans';
const spec = freshExample([], Date.UTC(2090, 0, 1));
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
type Method = (
  req: Request,
  body: Record<string, unknown>,
) => Response | Promise<Response>;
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
    body: Record<string, unknown>;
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
    const body = req.method === 'GET' ? {} : await req.clone().json();
    calls.push({
      method: req.method,
      url: url.pathname,
      csrf: req.headers.get('X-CSRF-Token'),
      cache: req.cache,
      credentials: req.credentials,
      body,
    });
    return handle(req, body);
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
    replace: () => {
      csrf = 'changed';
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
});
async function click(name: string) {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}
async function importText(text: string) {
  await click('新建计划');
  await click('导入 JSON');
  fireEvent.change(screen.getByLabelText('计划原文'), {
    target: { value: text },
  });
  await click('校验并预览');
}

it('uses one private generated client, preserves source bytes and validates a lost receipt by digest', async () => {
  let saved = false;
  const input = ' \n' + JSON.stringify(spec, null, 2) + '\n';
  const { calls } = mount((req) => {
    if (req.method === 'GET')
      return Response.json({ items: saved ? [row()] : [] });
    if (req.url.endsWith('/preview')) return Response.json(view());
    saved = true;
    return denied(504);
  });
  await importText(JSON.stringify({ content: input }));
  expect(await screen.findByText(view().digest)).toBeVisible();
  await click('确认登记此版本');
  expect(await screen.findByText(/已按摘要回读登记版本/)).toBeVisible();
  expect(calls.map((c) => [c.method, c.url])).toEqual([
    ['GET', path],
    ['POST', path + '/preview'],
    ['POST', path],
    ['GET', path],
  ]);
  expect(calls[1].body).toEqual({ content: input });
  expect(calls[2].body).toEqual({ content: view().canonical });
  for (const c of calls) {
    expect(c.cache).toBe('no-store');
    expect(c.credentials).toBe('same-origin');
    expect(c.csrf).toBe(c.method === 'GET' ? null : 'mock-csrf');
  }
  expect(sessionStorage.length + localStorage.length).toBe(0);
  expect(screen.queryByText(/sensitive/)).toBeNull();
});

it('retains duplicate inner keys and rejects oversized or ambiguous imports without a registration', async () => {
  const { calls } = mount((req) =>
    req.method === 'GET' ? Response.json({ items: [] }) : denied(422),
  );
  const duplicate = '{"seed":1,"seed":2}';
  expect(studyFile('{"content":"{}","content":"[]"}')).toBe(
    '{"content":"{}","content":"[]"}',
  );
  await importText(duplicate);
  expect(await screen.findByText(/未通过校验/)).toBeVisible();
  expect(calls[1].body.content).toBe(duplicate);
  fireEvent.change(screen.getByLabelText('计划原文'), {
    target: { value: '界'.repeat(6000) },
  });
  await click('校验并预览');
  expect(await screen.findByText(/请求过大/)).toBeVisible();
  expect(calls).toHaveLength(2);
  expect(screen.queryByText(/sensitive/)).toBeNull();
});

it('validates the synthetic form, preserves decimal strings and invalidates edited previews', async () => {
  const { calls } = mount((req, body) =>
    req.method === 'GET'
      ? Response.json({ items: [] })
      : Response.json(view(JSON.parse(String(body.content)))),
  );
  await click('创建合成示例');
  fireEvent.change(screen.getByLabelText('成本（基点）'), {
    target: { value: '3.0000000000000001' },
  });
  await click('校验并预览');
  await screen.findByRole('button', { name: '确认登记此版本' });
  expect(JSON.parse(String(calls[1].body.content)).cost_bps).toBe(
    '3.0000000000000001',
  );
  fireEvent.change(screen.getByLabelText('版本'), { target: { value: '2' } });
  expect(screen.queryByRole('button', { name: '确认登记此版本' })).toBeNull();
  expect(calls).toHaveLength(2);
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
  await click('以此版新建');
  expect(screen.getByLabelText('版本')).toHaveValue(2);
  expect(screen.getByLabelText('研究代号')).toHaveValue(spec.research_id);
});

it('compares old fields but blocks registering different content at an immutable version', async () => {
  const other = { ...spec, cost_bps: '7.01' };
  mount((req) =>
    req.method === 'GET'
      ? Response.json({ items: [row()] })
      : Response.json(view(other)),
  );
  await importText(JSON.stringify(other));
  expect(await screen.findByText(/此代号和版本已绑定其他内容/)).toBeVisible();
  const diff = within(screen.getByRole('region', { name: '已校验的预览' }));
  expect(diff.getByText('7.01')).toBeVisible();
  expect(screen.queryByRole('button', { name: '确认登记此版本' })).toBeNull();
});

it('binds all controls to a reviewed revision, lowers ceilings and never restores a cancelled row', async () => {
  const actions: {
    action: string;
    revision: number;
    value: number;
    created: number;
  }[] = [];
  let state = 'active',
    priority = spec.priority,
    attempt_limit = 6;
  const current = () => ({
    ...row(),
    actions,
    revision: actions.length,
    state,
    priority,
    attempt_limit,
  });
  const { calls } = mount((req, body) => {
    if (req.method === 'GET') return Response.json({ items: [current()] });
    const action = String(body.action),
      value = Number(body.value);
    if (action === 'pause') state = 'paused';
    if (action === 'resume') state = 'active';
    if (action === 'cancel') state = 'cancelled';
    if (action === 'priority') priority = value;
    if (action === 'lower_budget') attempt_limit = value;
    actions.push({
      action,
      value,
      created: 1800000000,
      revision: actions.length + 1,
    });
    return Response.json(current());
  });
  await screen.findByText('控制计划');
  fireEvent.change(screen.getByLabelText('新的总尝试上限'), {
    target: { value: '6' },
  });
  expect(screen.getByRole('button', { name: '收紧预算' })).toBeDisabled();
  for (const [open, confirmation, action, value] of [
    ['暂停计划', '暂停', 'pause', 0],
    ['恢复计划', '恢复', 'resume', 0],
    ['调整优先级', '调整优先级', 'priority', 3],
    ['收紧预算', '收紧预算', 'lower_budget', 2],
    ['取消计划', '取消', 'cancel', 0],
  ] as const) {
    if (action === 'priority')
      fireEvent.change(screen.getByLabelText('新优先级'), {
        target: { value: '3' },
      });
    if (action === 'lower_budget')
      fireEvent.change(screen.getByLabelText('新的总尝试上限'), {
        target: { value: '2' },
      });
    const before = actions.length;
    await click(open);
    expect(actions).toHaveLength(before);
    await click('确认' + confirmation);
    await screen.findByText(
      '已回读控制记录 · ' + confirmation + '。以同修订的同步进度为准。',
    );
    const post = calls.filter((c) => c.method === 'POST').at(-1);
    expect(post?.url).toBe(path + '/control');
    expect(post?.body).toEqual({
      action,
      value,
      digest: view().digest,
      expected_revision: before,
    });
  }
  expect(await screen.findByText(/此版本已取消/)).toBeVisible();
  expect(screen.queryByRole('button', { name: '恢复计划' })).toBeNull();
});

it('keeps uncertain writes stopped until a fresh matching audit is observed', async () => {
  let visible = false;
  const { calls } = mount((req) => {
    if (req.method === 'POST') return denied(504);
    return Response.json({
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
    });
  });
  await click('暂停计划');
  await click('确认暂停');
  expect(await screen.findByText(/列表中未找到匹配/)).toBeVisible();
  expect(screen.getByRole('button', { name: '暂停计划' })).toBeDisabled();
  visible = true;
  await click('回读确认');
  expect(await screen.findByText(/已回读控制记录/)).toBeVisible();
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  expect(screen.getByRole('button', { name: '恢复计划' })).toBeVisible();
});

it('checks the new admin generation before sending a previous draft', async () => {
  const { calls, replace } = mount((req) =>
    req.method === 'GET' ? Response.json({ items: [] }) : Response.json(view()),
  );
  await importText(JSON.stringify(spec));
  await screen.findByRole('button', { name: '确认登记此版本' });
  replace();
  await click('确认登记此版本');
  await waitFor(() => expect(screen.queryByText(view().digest)).toBeNull());
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
});

it('does not let a delayed preview replace another route or leak after unmount', async () => {
  let finish!: (v: Response) => void;
  const gate = new Promise<Response>((r) => {
    finish = r;
  });
  const { unmount, calls, client } = mount((req) =>
    req.method === 'GET' ? Response.json({ items: [] }) : gate,
  );
  await importText(JSON.stringify(spec));
  await waitFor(() => expect(calls).toHaveLength(2));
  unmount();
  await act(async () => {
    finish(Response.json(view()));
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

it('clears the selected file and retires a previous preview on invalid UTF-8 or oversized replacement', async () => {
  const { calls } = mount((req) =>
    req.method === 'GET' ? Response.json({ items: [] }) : Response.json(view()),
  );
  await click('新建计划');
  await click('导入 JSON');
  const upload = (content: BlobPart) =>
    fireEvent.change(screen.getByLabelText('选择 JSON 文件'), {
      target: {
        files: [
          new File([content], 'synthetic.json', { type: 'application/json' }),
        ],
      },
    });
  const text = JSON.stringify(spec);
  upload(JSON.stringify({ content: text }));
  await waitFor(() =>
    expect(screen.getByLabelText('计划原文')).toHaveValue(text),
  );
  await click('校验并预览');
  await screen.findByRole('button', { name: '确认登记此版本' });
  upload(new Uint8Array([255, 254, 255]));
  await screen.findByText(/文件编码或文档格式有误/);
  expect(screen.getByLabelText('计划原文')).toHaveValue('');
  expect(screen.queryByRole('button', { name: '确认登记此版本' })).toBeNull();
  upload('界'.repeat(6000));
  await screen.findByText(/文件过大/);
  expect(calls).toHaveLength(2);
});

it.each(['list', 'register', 'readback'])(
  'revokes all private data if %s is denied with unchanged capabilities',
  async (step) => {
    let reads = 0;
    const { client, calls } = mount((req) => {
      if (req.method === 'GET')
        return ++reads === 1 ? Response.json({ items: [] }) : denied(403);
      if (req.url.endsWith('/preview')) return Response.json(view());
      return denied(step === 'register' ? 403 : 504);
    });
    await importText(JSON.stringify(spec));
    await screen.findByRole('button', { name: '确认登记此版本' });
    await click(step === 'list' ? '刷新列表' : '确认登记此版本');
    await screen.findByText(/研究管理权限已失效/);
    expect(screen.queryByText(view().digest)).toBeNull();
    expect(screen.queryByLabelText('计划原文')).toBeNull();
    expect(screen.queryByText(/操作待确认/)).toBeNull();
    expect(client.getQueryData(['research', 'web', 'studies'])).toBeUndefined();
    expect(
      calls.filter((c) => c.method === 'POST' && c.url === path),
    ).toHaveLength(step === 'list' ? 0 : 1);
    expect(reads).toBe(step === 'register' ? 1 : 2);
  },
);

it('requires another read instead of resending after a write timeout and unavailable readback', async () => {
  let reads = 0;
  const { calls } = mount((req) => {
    if (req.method === 'POST')
      return req.url.endsWith('/preview') ? Response.json(view()) : denied(504);
    if (++reads === 2) return denied(503);
    return Response.json({ items: reads === 1 ? [] : [row()] });
  });
  await importText(JSON.stringify(spec));
  await click('确认登记此版本');
  await screen.findByText(/研究服务暂不可用/);
  expect(screen.getByRole('button', { name: '新建计划' })).toBeDisabled();
  await click('回读确认');
  await screen.findByText(/已按摘要回读登记版本/);
  expect(
    calls.filter((c) => c.method === 'POST' && c.url === path),
  ).toHaveLength(1);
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

it('does not unwrap a nested local tool document on successive file and form reads', () => {
  const doc = JSON.stringify({ content: JSON.stringify(spec) });
  expect(studyFile(doc)).toBe(JSON.stringify(spec));
  expect(() => studyFile(JSON.stringify({ content: doc }))).toThrow();
});

it('preserves an unsubmitted draft across an unavailable list without permitting writes', async () => {
  let reads = 0;
  const { calls } = mount(() =>
    ++reads === 2 ? denied(503) : Response.json({ items: [] }),
  );
  await click('新建计划');
  await click('导入 JSON');
  const draft = JSON.stringify(spec);
  fireEvent.change(screen.getByLabelText('计划原文'), {
    target: { value: draft },
  });
  await click('刷新列表');
  await screen.findByText(/研究服务暂不可用/);
  expect(screen.getByRole('button', { name: '校验并预览' })).toBeDisabled();
  expect(screen.queryByLabelText('版本列表')).toBeNull();
  await click('刷新列表');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: '校验并预览' })).toBeEnabled(),
  );
  expect(screen.getByLabelText('计划原文')).toHaveValue(draft);
  expect(calls.map((c) => c.method)).toEqual(['GET', 'GET', 'GET']);
});

it.each(['恢复', '调整优先级'])(
  'rechecks expiry at confirmation of %s and keeps cancellation available',
  async (name) => {
    const paused = name === '恢复';
    const actions = paused
      ? [{ action: 'pause', value: 0, created: 1800000000, revision: 1 }]
      : [];
    const record = {
      ...row(),
      actions,
      revision: actions.length,
      state: paused ? 'paused' : 'active',
    };
    const { calls } = mount(() => Response.json({ items: [record] }));
    await screen.findByText('控制计划');
    if (!paused)
      fireEvent.change(screen.getByLabelText('新优先级'), {
        target: { value: '4' },
      });
    await click(paused ? '恢复计划' : '调整优先级');
    const now = vi.spyOn(Date, 'now').mockReturnValue(spec.expires_at * 1000);
    try {
      await click('确认' + name);
      expect(await screen.findByText(/该计划已过期/)).toBeVisible();
      await click('取消计划');
      expect(screen.getByRole('button', { name: '确认取消' })).toBeEnabled();
      expect(calls.map((c) => c.method)).toEqual(['GET']);
    } finally {
      now.mockRestore();
    }
  },
);

it('checks expiry after an asynchronous administrator recheck without sending an expired write', async () => {
  const clock = vi.spyOn(Date, 'now');
  let writes = 0;
  try {
    vi.stubGlobal('fetch', async (req: Request) => {
      if (req.method === 'POST') writes++;
      clock.mockReturnValue(spec.expires_at * 1000);
      return Response.json({
        subject: 'admin',
        products: ['strategy_research'],
        csrf_token: 'synthetic',
      });
    });
    const signal = new AbortController().signal;
    await expect(
      studiesWeb.control(
        {
          digest: view().digest,
          expected_revision: 1,
          action: 'resume',
          value: 0,
        },
        signal,
        spec.expires_at,
      ),
    ).rejects.toThrow(ExpiredStudy);
    clock.mockReturnValue(spec.expires_at * 1000 - 1);
    await expect(
      studiesWeb.register({ ...view(), spec }, signal),
    ).rejects.toThrow(ExpiredStudy);
    expect(writes).toBe(0);
  } finally {
    clock.mockRestore();
  }
});

it('round-trips the full approved UTC range when copying an existing version', async () => {
  for (const seconds of [
    1,
    Date.UTC(9999, 11, 31, 23, 59, 59) / 1000,
    Date.UTC(10000, 0, 1) / 1000,
    2 ** 40,
  ])
    expect(utcSeconds(utcInput(seconds))).toBe(seconds);
  const source = { ...spec, expires_at: 2 ** 40 };
  expect(utc(source.expires_at)).toBe('36812-02-20 00:36:16 UTC');
  const { calls } = mount((req, body) =>
    req.method === 'GET'
      ? Response.json({ items: [row(source)] })
      : Response.json(view(JSON.parse(String(body.content)))),
  );
  await click('以此版新建');
  expect(screen.getByLabelText('到期时间（UTC）')).toHaveValue(
    '36812-02-20T00:36:16.000',
  );
  await click('校验并预览');
  await screen.findByRole('button', { name: '确认登记此版本' });
  expect(JSON.parse(String(calls[1].body.content))).toMatchObject({
    version: 2,
    expires_at: 2 ** 40,
  });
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
