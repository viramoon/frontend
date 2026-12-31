import '@testing-library/jest-dom/vitest';
import { createHash, webcrypto } from 'node:crypto';
import {
  focusManager,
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
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';

const root = '/api/v1/paper-strategies';
const route = '/strategies?library=paper';
const lookup = root + '/test.minute/versions/1.0.0';
const input = 'kind: PaperStrategy\n';
const failure = (status: number, code: string) =>
  Response.json({ error: { code, message: code } }, { status });

function view(title = '合成场景', verified: number | null = null) {
  const metadata = { id: 'test.minute', version: '1.0.0', title };
  const risk = {
    max_shares: 2,
    max_position_usd: '1234567890.01',
    max_entries_per_session: 5,
    max_drawdown_bps: 40,
    flatten_before_close: 3,
    open_delay_bars: 0,
    min_volume: '104.00000001',
    max_range_bps: 25,
    max_gap_bps: 50,
  };
  const instrument = { asset: 'etf', instrument_id: 'TEST.ARCA' };
  const canonical = JSON.stringify({
    apiVersion: 'fertile.finance/paper-strategy/v1',
    kind: 'PaperStrategy',
    metadata,
    spec: {
      ...instrument,
      factors: { x: { use: 'return_bps', bars: 11 } },
      sleeves: [
        {
          id: 'sample',
          shares: 1,
          entry: {
            at_least: 2,
            rules: [
              { factor: 'x', op: 'cross_up', threshold: '-0.00000001' },
              { factor: 'x', op: 'lt', threshold: '100' },
            ],
          },
          exit: {
            at_least: 1,
            rules: [{ factor: 'x', op: 'gte', threshold: '101' }],
          },
          stop_bps: 15,
          trail_bps: 25,
          take_bps: 120,
          max_hold_bars: 65,
          cooldown_bars: 0,
        },
      ],
      risk,
    },
  });
  const strategy = {
    ...metadata,
    ...instrument,
    factor_count: 1,
    sleeve_count: 1,
    warmup_bars: 13,
    max_shares: risk.max_shares,
    max_position_usd: risk.max_position_usd,
    verified_at_ms: verified,
    content_sha256: createHash('sha256').update(canonical).digest('hex'),
  };
  return { canonical, strategy };
}

const clients: QueryClient[] = [];
function mount(
  handler: (request: Request, path: string) => Response | Promise<Response>,
  admin = true,
  hasWebCrypto = true,
  initial = route,
) {
  let csrf = 'synthetic';
  let nextAccess: Promise<void> | undefined;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  clients.push(client);
  vi.stubGlobal('crypto', hasWebCrypto ? webcrypto : {});
  const calls: {
    method: string;
    path: string;
    cache: string;
    csrf: string | null;
    credentials: string;
    body: unknown;
  }[] = [];
  vi.stubGlobal('fetch', async (req: Request) => {
    const path = new URL(req.url).pathname;
    if (path === '/api/v1/me/capabilities') {
      const gate = nextAccess;
      nextAccess = undefined;
      if (gate) await gate;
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
    calls.push({
      method: req.method,
      path,
      cache: req.cache,
      csrf: req.headers.get('X-CSRF-Token'),
      credentials: req.credentials,
      body: req.method === 'POST' ? await req.clone().json() : null,
    });
    return handler(req, path);
  });
  const app = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initial]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return {
    calls,
    ...app,
    replaceSession: () => {
      csrf = 'replacement';
    },
    delayNextAccess: () => {
      let resume!: () => void;
      nextAccess = new Promise<void>((finish) => {
        resume = finish;
      });
      return resume;
    },
  };
}
beforeAll(async () => {
  await import('../app/routes/ResearchRoutes');
});
afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});

async function validate() {
  fireEvent.change(await screen.findByLabelText('策略正文'), {
    target: { value: input },
  });
  fireEvent.click(screen.getByRole('button', { name: '校验策略' }));
  await screen.findByRole('button', { name: '登记此版本' });
}

function delayedResponse() {
  let resolve!: (value: Response) => void;
  const pending = new Promise<Response>((finish) => {
    resolve = finish;
  });
  return { resolve, pending };
}

it('reads only the exact Paper version and digest linked from another page', async () => {
  const plan = view();
  const { calls } = mount(
    (_, path) =>
      path === root
        ? Response.json({ items: [plan.strategy] })
        : path === lookup
          ? Response.json(plan)
          : failure(404, 'unavailable'),
    true,
    true,
    route +
      '&ref_kind=paper_strategy&ref_id=test.minute&ref_version=v1.0.0&ref_digest=sha256:' +
      plan.strategy.content_sha256,
  );
  const preview = within(
    await screen.findByRole('region', { name: '版本核对' }),
  );
  expect(await preview.findByText('本机已登记')).toBeVisible();
  expect(preview.getByText(plan.strategy.content_sha256)).toBeVisible();
  expect(calls.filter((call) => call.path === lookup)).toHaveLength(1);
  expect(calls.every((call) => call.method === 'GET')).toBe(true);
});

it.each([
  'paper_id=test.minute&paper_version=2.0.0',
  'ref_kind=paper_strategy&ref_id=test.minute&ref_version=1.0.0&ref_digest=' +
    'a'.repeat(64),
  'paper_id=test.minute&paper_version=1.0.0&ref_kind=paper_strategy&ref_id=test.minute&ref_version=2.0.0',
])('never auto-reads a different Paper version for %s', async (params) => {
  const { calls } = mount(
    (_, path) =>
      path === root
        ? Response.json({ items: [view().strategy] })
        : failure(404, 'unavailable'),
    true,
    true,
    route + '&' + params,
  );
  expect(
    await screen.findByText(/未找到与链接相符的分钟策略版本/),
  ).toBeVisible();
  expect(calls.some((call) => call.path === lookup)).toBe(false);
  expect(
    screen.getByRole('button', { name: '查看 test.minute@1.0.0' }),
  ).toBeEnabled();
});

it('submits exact canonical bytes once and keeps the signed-in version list private', async () => {
  let saved = false;
  const { calls } = mount((req, path) => {
    if (path === root + '/validate') return Response.json(view());
    if (path === lookup) return Response.json(view('合成场景', 1800000000000));
    if (req.method === 'GET')
      return Response.json({
        items: saved ? [view('合成场景', 1800000000000).strategy] : [],
      });
    saved = true;
    return Response.json(view().strategy);
  });
  await validate();
  expect(screen.getByText('1234567890.01 USD')).toBeVisible();
  expect(screen.getByText(view().strategy.content_sha256)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '登记此版本' }));
  expect(await screen.findByText('本机已登记')).toBeVisible();
  const results = within(screen.getByRole('region', { name: '分钟策略目录' }));
  const inspect = await results.findByRole('button', {
    name: '查看 test.minute@1.0.0',
  });
  expect(results.getByText(/上次核验/)).toBeVisible();
  const preview = within(screen.getByRole('region', { name: '版本核对' }));
  expect(await preview.findByText(/上次核验/)).toBeVisible();
  fireEvent.click(inspect);
  await waitFor(() => expect(screen.getAllByText(/上次核验/)).toHaveLength(2));
  expect(
    calls.every(
      (c) =>
        c.path.startsWith(root) &&
        c.cache === 'no-store' &&
        c.credentials === 'same-origin',
    ),
  ).toBe(true);
  expect(
    calls
      .filter((c) => c.method === 'POST')
      .map(({ path, csrf, body }) => ({ path, csrf, body })),
  ).toEqual([
    {
      path: root + '/validate',
      csrf: 'synthetic',
      body: { format: 'yaml', content: input },
    },
    {
      path: root,
      csrf: 'synthetic',
      body: { format: 'json', content: view().canonical },
    },
  ]);
  expect(JSON.stringify([sessionStorage, localStorage])).not.toContain(
    'test.minute',
  );
  expect(screen.queryByRole('button', { name: '登记此版本' })).toBeNull();
});

it.each(['confirmed', 'different', 'unknown'] as const)(
  'checks an ambiguous write without repeating it (%s)',
  async (result) => {
    let reads = 0;
    const { calls } = mount((req, path) => {
      if (path === root + '/validate') return Response.json(view());
      if (path === lookup) {
        reads++;
        if (result === 'unknown' && reads === 1)
          return failure(404, 'paper_version_missing');
        return Response.json(result === 'different' ? view('另一份') : view());
      }
      if (req.method === 'GET') return Response.json({ items: [] });
      return result === 'different'
        ? failure(409, 'paper_version_conflict')
        : failure(504, 'timeout');
    });
    await validate();
    const button = screen.getByRole('button', { name: '登记此版本' });
    fireEvent.click(button);
    fireEvent.click(button);
    if (result === 'unknown') {
      expect(await screen.findByText(/暂未查到/)).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: '再次核对版本' }));
    }
    await screen.findByText(
      result === 'different' ? /同一版本已有其他内容/ : /确认本机登记成功/,
    );
    expect(reads).toBe(result === 'unknown' ? 2 : 1);
    expect(
      calls.filter((c) => c.method === 'POST' && c.path === root),
    ).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '登记此版本' })).toBeNull();
  },
);

it('rejects oversized UTF-8, invalid files and stale or mismatched previews', async () => {
  let bad = false;
  const { calls } = mount((_req, path) =>
    path === root
      ? Response.json({ items: [] })
      : Response.json(
          bad ? { ...view(), canonical: view().canonical + ' ' } : view(),
        ),
  );
  const editor = await screen.findByLabelText('策略正文');
  const file = screen.getByLabelText('本地文件');
  fireEvent.change(editor, { target: { value: input } });
  fireEvent.change(file, {
    target: { files: [new File([new Uint8Array([255])], 'bad.json')] },
  });
  expect(await screen.findByText(/文件无法读取/)).toBeVisible();
  expect(editor).toHaveValue(input);
  fireEvent.change(editor, { target: { value: '界'.repeat(11000) } });
  expect(screen.getByRole('button', { name: '校验策略' })).toBeDisabled();
  expect(calls.some((c) => c.method === 'POST')).toBe(false);
  fireEvent.change(file, {
    target: { files: [new File([view().canonical], 'valid.json')] },
  });
  await waitFor(() => expect(editor).toHaveValue(view().canonical));
  expect(screen.getByText('valid.json')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '校验策略' }));
  await screen.findByRole('button', { name: '登记此版本' });
  expect(calls.at(-1)?.body).toEqual({
    format: 'json',
    content: view().canonical,
  });
  fireEvent.change(editor, { target: { value: '{}' } });
  expect(screen.queryByRole('button', { name: '登记此版本' })).toBeNull();
  bad = true;
  fireEvent.click(screen.getByRole('button', { name: '校验策略' }));
  expect(await screen.findByText(/无法核对服务返回的策略/)).toBeVisible();
  expect(screen.queryByRole('button', { name: '登记此版本' })).toBeNull();
});

it('explains missing Web Crypto before requesting any private strategy data', async () => {
  const { calls } = mount(() => failure(500, 'unexpected'), true, false);
  expect(await screen.findByText(/无法核对策略摘要/)).toHaveTextContent(
    'HTTPS',
  );
  expect(screen.queryByLabelText('策略正文')).toBeNull();
  expect(calls).toHaveLength(0);
});

it('does not read the private catalog without strategy research access', async () => {
  const { calls } = mount(() => failure(403, 'forbidden'), false);
  await screen.findByRole('heading', { name: '策略' });
  expect(screen.queryByLabelText('策略正文')).toBeNull();
  expect(calls).toHaveLength(0);
});

it('updates the displayed verification only after reading the matching digest', async () => {
  let time: number | null = null;
  mount((_, path) => {
    const current = view('合成场景', time);
    return Response.json(
      path === lookup ? current : { items: [current.strategy] },
    );
  });
  fireEvent.click(
    await screen.findByRole('button', { name: '查看 test.minute@1.0.0' }),
  );
  const preview = within(screen.getByRole('region', { name: '版本核对' }));
  expect(await preview.findByText('待核验')).toBeVisible();
  time = 1800000000000;
  fireEvent.click(screen.getByRole('button', { name: '刷新目录' }));
  expect(await preview.findByText(/上次核验/)).toBeVisible();
  expect(preview.queryByText('待核验')).toBeNull();
});

it('shows ordered conditions and exact thresholds with risk and hold limits', async () => {
  mount((_, path) => Response.json(path === root ? { items: [] } : view()));
  await validate();
  fireEvent.click(screen.getByText('开盘与行情限制'));
  expect(screen.getByText(/分钟成交量低于 104.00000001/)).toBeVisible();
  fireEvent.click(screen.getByText('子策略优先级与票数'));
  expect(
    screen.getByText(/止损 15 bp · 移动止损 25 bp · 止盈 120 bp/),
  ).toBeVisible();
  expect(screen.getByText(/最长持有 65 分钟 · 冷却 0 分钟/)).toBeVisible();
  fireEvent.click(screen.getByText('入场 2 / 2 票'));
  const first = screen.getByText('x 上穿 -0.00000001 bp');
  expect(first).toBeVisible();
  const second = screen.getByText('x < 100 bp');
  expect(
    first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  fireEvent.click(screen.getByText('退出 1 / 1 票'));
  expect(screen.getByText('x ≥ 101 bp')).toBeVisible();
  expect(screen.getAllByText('return_bps · 11 分钟')).toHaveLength(3);
});

it('retains exact bytes when a valid title contains only invisible formatting', async () => {
  const doc = view('\uFEFF');
  mount((_, path) =>
    Response.json(path === lookup ? doc : { items: [doc.strategy] }),
  );
  fireEvent.click(
    await screen.findByRole('button', { name: '查看 test.minute@1.0.0' }),
  );
  const preview = within(screen.getByRole('region', { name: '版本核对' }));
  expect(
    await preview.findByRole('heading', { name: 'test.minute' }),
  ).toBeVisible();
  expect(preview.getByText(doc.strategy.content_sha256)).toBeVisible();
});

it('pauses registration on a conflicting catalog and permits a fresh read', async () => {
  let conflict = true;
  const { calls } = mount((req) => {
    if (req.method === 'GET')
      return conflict
        ? failure(409, 'paper_version_conflict')
        : Response.json({ items: [] });
    return Response.json(view());
  });
  expect(await screen.findByText(/请暂停发布/)).toBeVisible();
  await validate();
  const save = screen.getByRole('button', { name: '登记此版本' });
  expect(save).toBeDisabled();
  conflict = false;
  fireEvent.click(screen.getByRole('button', { name: '重新读取' }));
  await waitFor(() => expect(save).toBeEnabled());
  expect(
    calls.filter((c) => c.method === 'POST' && c.path === root),
  ).toHaveLength(0);
});

it.each(['truncated', 'contradictory'] as const)(
  'checks an ambiguous HTTP success once without losing the approved preview (%s)',
  async (kind) => {
    const doc = view();
    const { calls } = mount((request, path) => {
      if (path === root + '/validate' || path === lookup)
        return Response.json(doc);
      if (request.method === 'GET')
        return Response.json({ items: [doc.strategy] });
      return kind === 'truncated'
        ? new Response('{"id":', {
            headers: { 'Content-Type': 'application/json' },
          })
        : Response.json({
            ...doc.strategy,
            instrument_id: 'OTHER.NYSE',
            max_shares: 123,
            max_position_usd: '11.22',
          });
    });
    await validate();
    fireEvent.click(screen.getByRole('button', { name: '登记此版本' }));
    await screen.findByText(/确认本机登记成功/);
    expect(screen.getByText('1234567890.01 USD')).toBeVisible();
    expect(screen.queryByText(/OTHER.NYSE/)).toBeNull();
    expect(calls.filter((c) => c.path === lookup)).toHaveLength(1);
    expect(
      calls.filter((c) => c.path === root && c.method === 'POST'),
    ).toHaveLength(1);
  },
);

it('does not confirm an old document with the replacement session when preflight is revoked', async () => {
  const { calls, replaceSession } = mount((_, path) =>
    Response.json(path === root ? { items: [] } : view()),
  );
  await validate();
  replaceSession();
  fireEvent.click(screen.getByRole('button', { name: '登记此版本' }));
  await waitFor(() =>
    expect(screen.getByLabelText('策略正文')).toHaveValue(''),
  );
  expect(
    calls.filter((c) => c.path === root && c.method === 'POST'),
  ).toHaveLength(0);
  expect(calls.filter((c) => c.path === lookup)).toHaveLength(0);
});

it('requires a successful catalog after conflict, pending retry and service error', async () => {
  const retry = delayedResponse();
  let reads = 0;
  const { calls } = mount((req) => {
    if (req.method === 'POST') return Response.json(view());
    reads++;
    if (reads === 1) return failure(409, 'paper_version_conflict');
    if (reads === 2) return retry.pending;
    return Response.json({ items: [] });
  });
  await screen.findByText(/请暂停发布/);
  await validate();
  const save = screen.getByRole('button', { name: '登记此版本' });
  fireEvent.click(screen.getByRole('button', { name: '重新读取' }));
  await screen.findByText('正在读取本机版本…');
  expect(save).toBeDisabled();
  fireEvent.click(save);
  retry.resolve(failure(503, 'unavailable'));
  await screen.findByText('分钟策略目录读取失败。');
  expect(save).toBeDisabled();
  fireEvent.click(save);
  expect(
    calls.filter((c) => c.path === root && c.method === 'POST'),
  ).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: '重新读取' }));
  await waitFor(() => expect(save).toBeEnabled());
});

it.each(['inspect', 'confirm'] as const)(
  'requires a new catalog after a version read conflict (%s)',
  async (action) => {
    const stale = delayedResponse();
    let reads = 0;
    const { calls } = mount((request, path) => {
      if (path === lookup) return failure(409, 'paper_version_conflict');
      if (path === root + '/validate') return Response.json(view());
      if (request.method === 'POST') return failure(504, 'timeout');
      if (++reads === 2 && action === 'inspect') return stale.pending;
      return Response.json({ items: [view().strategy] });
    });
    const inspect = await screen.findByRole('button', {
      name: '查看 test.minute@1.0.0',
    });
    const refresh = screen.getByRole('button', { name: '刷新目录' });
    if (action === 'inspect') {
      fireEvent.click(refresh);
      await waitFor(() => expect(reads).toBe(2));
      fireEvent.click(inspect);
    } else {
      await validate();
      fireEvent.click(screen.getByRole('button', { name: '登记此版本' }));
    }
    await screen.findByText(/请暂停发布/);
    if (action === 'inspect') {
      stale.resolve(Response.json({ items: [] }));
      await screen.findByText('还没有登记的分钟策略。');
    }
    await validate();
    const save = screen.getByRole('button', { name: '登记此版本' });
    expect(save).toBeDisabled();
    fireEvent.click(refresh);
    await waitFor(() => expect(save).toBeEnabled());
    expect(
      calls.filter((c) => c.path === root && c.method === 'POST'),
    ).toHaveLength(action === 'inspect' ? 0 : 1);
  },
);

it('keeps registration disabled through the first catalog load', async () => {
  const first = delayedResponse();
  let reads = 0;
  mount((request, path) => {
    if (path === root + '/validate') return Response.json(view());
    if (request.method === 'POST') return Response.json(view().strategy);
    if (++reads === 1) return first.pending;
    return Response.json({ items: [view().strategy] });
  });
  await validate();
  const save = screen.getByRole('button', { name: '登记此版本' });
  expect(save).toBeDisabled();
  first.resolve(Response.json({ items: [] }));
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await screen.findByRole('button', { name: '查看 test.minute@1.0.0' });
  expect(reads).toBe(2);
});

it('rejects warmup metadata inconsistent with the canonical crossing rules', async () => {
  const doc = view();
  doc.strategy.warmup_bars = 12;
  mount((_, path) => Response.json(path === root ? { items: [] } : doc));
  fireEvent.change(await screen.findByLabelText('策略正文'), {
    target: { value: input },
  });
  fireEvent.click(screen.getByRole('button', { name: '校验策略' }));
  await screen.findByText(/无法核对服务返回的策略/);
  expect(screen.queryByRole('button', { name: '登记此版本' })).toBeNull();
});

it('keeps a newer detail receipt when an earlier catalog arrives late', async () => {
  const old = delayedResponse();
  let reads = 0;
  mount((_, path) => {
    if (path === lookup) return Response.json(view('合成场景', 1800000000000));
    if (++reads === 1) return Response.json({ items: [view().strategy] });
    return old.pending;
  });
  const inspect = await screen.findByRole('button', {
    name: '查看 test.minute@1.0.0',
  });
  const refresh = screen.getByRole('button', { name: '刷新目录' });
  fireEvent.click(refresh);
  await waitFor(() => expect(reads).toBe(2));
  fireEvent.click(inspect);
  const preview = within(screen.getByRole('region', { name: '版本核对' }));
  await preview.findByText(/上次核验/);
  old.resolve(Response.json({ items: [view().strategy] }));
  await waitFor(() => expect(refresh).toBeEnabled());
  expect(preview.getByText(/上次核验/)).toBeVisible();
  expect(preview.queryByText('待核验')).toBeNull();
});

it.each(['verified', 'missing'] as const)(
  'honors a newer catalog on focus while a detail read is pending (%s)',
  async (status) => {
    const detail = delayedResponse();
    const prior = view(
      '合成场景',
      status === 'verified' ? null : 1800000000000,
    );
    let reads = 0;
    const { calls } = mount((_, path) => {
      if (path === lookup) return detail.pending;
      if (++reads === 1) return Response.json({ items: [prior.strategy] });
      return Response.json({
        items:
          status === 'missing'
            ? []
            : [view('合成场景', 1800000000000).strategy],
      });
    });
    fireEvent.click(
      await screen.findByRole('button', { name: '查看 test.minute@1.0.0' }),
    );
    await waitFor(() =>
      expect(calls.some((c) => c.path === lookup)).toBe(true),
    );
    try {
      act(() => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });
      const catalog = within(
        screen.getByRole('region', { name: '分钟策略目录' }),
      );
      await catalog.findByText(
        status === 'missing' ? /还没有登记/ : /上次核验/,
      );
      detail.resolve(Response.json(prior));
      const preview = within(screen.getByRole('region', { name: '版本核对' }));
      await preview.findByText(
        status === 'missing' ? /未找到预览版本/ : /上次核验/,
      );
      expect(preview.queryByText('待核验')).toBeNull();
      if (status === 'missing') {
        expect(preview.queryByText('本机已登记')).toBeNull();
        expect(preview.queryByText(/上次核验/)).toBeNull();
        expect(
          preview.getByRole('button', { name: '下载规范 JSON' }),
        ).toBeDisabled();
      }
    } finally {
      focusManager.setFocused(undefined);
    }
  },
);

it.each([true, false])(
  'orders a detail GET after a catalog fetched during its access check (verified=%s)',
  async (verified) => {
    const stamp = 1800000000000;
    const row = view('合成场景', verified ? null : stamp);
    const { calls, delayNextAccess } = mount((_, path) => {
      if (path === lookup)
        return Response.json(view('合成场景', verified ? stamp : null));
      return Response.json({ items: [row.strategy] });
    });
    const inspect = await screen.findByRole('button', {
      name: '查看 test.minute@1.0.0',
    });
    const resume = delayNextAccess();
    fireEvent.click(inspect);
    await screen.findByText('正在读取版本…');
    try {
      act(() => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });
      await waitFor(() =>
        expect(calls.filter((c) => c.path === root)).toHaveLength(2),
      );
      expect(calls.some((c) => c.path === lookup)).toBe(false);
      resume();
      const preview = within(screen.getByRole('region', { name: '版本核对' }));
      await preview.findByText(verified ? /上次核验/ : '待核验');
      expect(preview.queryByText(verified ? '待核验' : /上次核验/)).toBeNull();
      const catalog = within(
        screen.getByRole('region', { name: '分钟策略目录' }),
      );
      expect(catalog.getByText(verified ? /上次核验/ : '待核验')).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: '清空' }));
      expect(catalog.getByText(verified ? /上次核验/ : '待核验')).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: '刷新目录' }));
      await catalog.findByText(verified ? '待核验' : /上次核验/);
    } finally {
      resume();
      focusManager.setFocused(undefined);
    }
  },
);

it('keeps the latest receipt across failure and withdraws it when the document changes or disappears', async () => {
  const doc = view('合成场景', 1800000000000);
  let reads = 0;
  mount((_, path) => {
    if (path === lookup) return Response.json(doc);
    reads++;
    if (reads === 1) return Response.json({ items: [doc.strategy] });
    if (reads === 2) return Response.json({ items: [view().strategy] });
    if (reads === 3) return failure(503, 'unavailable');
    if (reads === 4) return Response.json({ items: [view('其他').strategy] });
    return Response.json({ items: [] });
  });
  fireEvent.click(
    await screen.findByRole('button', { name: '查看 test.minute@1.0.0' }),
  );
  const preview = within(screen.getByRole('region', { name: '版本核对' }));
  const refresh = screen.getByRole('button', { name: '刷新目录' });
  await preview.findByText(/上次核验/);
  fireEvent.click(refresh);
  await preview.findByText('待核验');
  fireEvent.click(refresh);
  await preview.findByText(/目录刷新失败/);
  expect(preview.getByText('待核验')).toBeVisible();
  expect(preview.queryByText(/上次核验/)).toBeNull();
  fireEvent.click(refresh);
  await preview.findByText(/与预览不符/);
  expect(preview.queryByText('本机已登记')).toBeNull();
  expect(preview.queryByText('待核验')).toBeNull();
  expect(preview.getByRole('button', { name: '下载规范 JSON' })).toBeDisabled();
  fireEvent.click(refresh);
  await preview.findByText(/未找到预览版本/);
  expect(preview.queryByText('本机已登记')).toBeNull();
  expect(preview.queryByText(/上次核验/)).toBeNull();
});

it('preserves explicit replay modes without carrying unrelated search parameters between libraries', async () => {
  mount(
    () => Response.json({ items: [] }),
    true,
    true,
    route + '&market=replay&calendar=replay&version=ignored',
  );
  const nav = within(
    await screen.findByRole('navigation', { name: '策略用途' }),
  );
  expect(nav.getByRole('link', { name: '日线回测' })).toHaveAttribute(
    'href',
    '/strategies?market=replay&calendar=replay',
  );
  expect(nav.getByRole('link', { name: 'Paper 分钟' })).toHaveAttribute(
    'href',
    route + '&market=replay&calendar=replay',
  );
});

it.each(['inspect', 'after-write'] as const)(
  'rechecks the cookie before sending a document identifier (%s)',
  async (action) => {
    const { calls, replaceSession } = mount((request, path) => {
      if (path === root + '/validate' || path === lookup)
        return Response.json(view());
      if (request.method === 'GET')
        return Response.json({ items: [view().strategy] });
      // Simulate a second tab signing in after the first tab sent its POST.
      replaceSession();
      return failure(504, 'timeout');
    });
    if (action === 'inspect') {
      const inspect = await screen.findByRole('button', {
        name: '查看 test.minute@1.0.0',
      });
      fireEvent.change(screen.getByLabelText('策略正文'), {
        target: { value: input },
      });
      replaceSession();
      fireEvent.click(inspect);
    } else {
      await validate();
      fireEvent.click(screen.getByRole('button', { name: '登记此版本' }));
    }
    await waitFor(() =>
      expect(screen.getByLabelText('策略正文')).toHaveValue(''),
    );
    expect(
      calls.filter((c) => c.path === root && c.method === 'POST'),
    ).toHaveLength(action === 'inspect' ? 0 : 1);
    expect(calls.filter((c) => c.path === lookup)).toHaveLength(0);
    expect(screen.queryByText(/确认本机登记成功/)).toBeNull();
  },
);

it.each(['different', 'unavailable', 'missing'] as const)(
  'requires a fresh catalog before a revalidated draft can be registered after an unresolved write (%s)',
  async (result) => {
    const { calls } = mount((request, path) => {
      if (path === root + '/validate') return Response.json(view());
      if (path === lookup) {
        if (result === 'different') return Response.json(view('其他'));
        if (result === 'missing') return failure(404, 'paper_version_missing');
        return failure(503, 'unavailable');
      }
      if (request.method === 'GET') return Response.json({ items: [] });
      return result === 'missing'
        ? failure(504, 'timeout')
        : failure(409, 'paper_version_conflict');
    });
    await validate();
    fireEvent.click(screen.getByRole('button', { name: '登记此版本' }));
    await screen.findByText(result === 'different' ? '版本冲突' : '登记待核对');
    await validate();
    const save = screen.getByRole('button', { name: '登记此版本' });
    expect(save).toBeDisabled();
    fireEvent.click(save);
    fireEvent.click(screen.getByRole('button', { name: '刷新目录' }));
    await waitFor(() => expect(save).toBeEnabled());
    expect(
      calls.filter((c) => c.path === root && c.method === 'POST'),
    ).toHaveLength(1);
    expect(calls.filter((c) => c.path === lookup)).toHaveLength(1);
  },
);

function renderCanonical(value: unknown) {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const obj = v as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(obj)
          .sort()
          .map((k) => [k, obj[k]]),
      );
    }
    return v;
  });
}
function paperTemplate(verified: number | null = 1800000000000) {
  const base = view('研究模板', verified);
  const data = JSON.parse(base.canonical);
  const spec = {
    inputs: { target: 'etf', market: 'stock', level: 'index' },
    risk: data.spec.risk,
    factors: {
      x: { use: 'return_bps', bars: 11, input: 'market' },
      y: { use: 'return_bps', bars: 7, input: 'level' },
    },
    sleeves: data.spec.sleeves,
  };
  spec.sleeves[0].entry.rules[1].factor = 'y';
  const spec_sha256 = createHash('sha256')
    .update(renderCanonical(spec))
    .digest('hex');
  const instruments = {
    target: 'TEST.ARCA',
    market: 'MOCK.XNAS',
    level: 'VIX.INDEX',
  };
  const run = {
    id: 'report',
    kind: 'historical',
    partition: 'out_of_sample',
    start: '2025-01-03',
    end: '2025-01-06',
    spec_sha256,
    data_sha256: 'a'.repeat(64),
    instruments,
    metrics: {
      bars: 119,
      fills: 3,
      initial_cash_usd: '9000.00',
      fees_usd: '0.00000009',
      turnover_usd: '11.11111111',
      net_return_bps: '-0.00000015',
      max_drawdown_bps: '0.12340000',
      slippage_bps: '0.44444444',
      sharpe: '-0.00000003',
    },
  };
  const evidence = {
    development: Object.values(instruments),
    backtests: [
      run,
      {
        ...run,
        id: 'sample',
        kind: 'synthetic',
        partition: 'stress',
        instruments: { ...instruments, market: 'SAMPLE.XNAS' },
      },
    ],
  };
  const doc = {
    apiVersion: 'fertile.finance/paper-strategy/v2',
    kind: 'PaperStrategy',
    metadata: data.metadata,
    spec,
    evidence,
  };
  const canonical = renderCanonical(doc);
  const strategy = {
    ...base.strategy,
    instrument_id: undefined,
    spec_sha256,
    reference_count: 2,
    backtest_count: 2,
    factor_count: 2,
    content_sha256: createHash('sha256').update(canonical).digest('hex'),
  };
  return {
    doc,
    response: { strategy, canonical, supported_index_roots: ['VIX', 'SPX'] },
  };
}

function interceptJson() {
  const files: Blob[] = [];
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL(file: Blob) {
        files.push(file);
        return 'blob:test';
      }
      static revokeObjectURL() {}
    },
  );
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => {});
  async function read(file: Blob) {
    const reader = new FileReader();
    const contents = new Promise<string>((done, fail) => {
      reader.onload = () => done(String(reader.result));
      reader.onerror = () => fail(new Error('blob'));
    });
    reader.readAsText(file);
    return JSON.parse(await contents);
  }
  return { files, click, read };
}

async function inspectTemplate() {
  fireEvent.click(
    await screen.findByRole('button', { name: '查看 test.minute@1.0.0' }),
  );
  const region = within(
    await screen.findByRole('region', { name: '准备运行绑定' }),
  );
  const select = region.getByLabelText('复用回测组合');
  const download = region.getByRole('button', { name: '下载绑定请求' });
  const change = (box: HTMLElement, value: string) =>
    fireEvent.change(box, { target: { value } });
  return { region, select, download, change };
}

it('renders all v2 evidence with exact metrics, then binds an explicitly selected complete assignment', async () => {
  const { doc, response } = paperTemplate();
  const { files, read, click } = interceptJson();
  try {
    const { calls } = mount((_, path) =>
      Response.json(path === root ? { items: [response.strategy] } : response),
    );
    const { select, download, change } = await inspectTemplate();
    expect(screen.getByText(/包含指数参考，仅支持历史回放/)).toBeVisible();
    expect(download).toBeDisabled();
    const evidence = within(screen.getByRole('region', { name: '研究记录' }));
    expect(
      evidence.getByText('TEST.ARCA · MOCK.XNAS · VIX.INDEX'),
    ).toBeVisible();
    fireEvent.click(evidence.getByText(/历史 · 样本外 · report/));
    expect(evidence.getAllByText('0.00000009 USD')[0]).toBeVisible();
    expect(evidence.getAllByText('-0.00000015 bp')[0]).toBeVisible();
    expect(evidence.getAllByText('-0.00000003')[0]).toBeVisible();
    expect(evidence.getAllByText('VIX.INDEX')[0]).toBeVisible();
    expect(evidence.getByText(/合成 · 压力测试 · sample/)).toBeVisible();
    change(select, 'report');
    expect(download).toBeEnabled();
    fireEvent.click(download);
    await waitFor(() => expect(files).toHaveLength(1));
    expect(await read(files[0])).toEqual({
      apiVersion: 'fertile.finance/paper-binding/v1',
      kind: 'PaperBinding',
      id: response.strategy.id,
      version: response.strategy.version,
      strategy_sha256: response.strategy.content_sha256,
      instruments: doc.evidence.backtests[0].instruments,
      backtest_id: 'report',
    });
    expect(calls.filter((r) => r.path === lookup)).toHaveLength(2);
    expect(calls.every((r) => r.method === 'GET')).toBe(true);
    expect(localStorage.length + sessionStorage.length).toBe(0);
  } finally {
    click.mockRestore();
  }
});

it('invalidates synthetic confirmation and the evidence ID on any role edit, including a duplicate ticker', async () => {
  const { response } = paperTemplate();
  const { files, read, click } = interceptJson();
  try {
    mount((_, path) =>
      Response.json(path === root ? { items: [response.strategy] } : response),
    );
    const { region, select, change, download } = await inspectTemplate();
    change(select, 'sample');
    expect(download).toBeDisabled();
    const ok = region.getByRole('checkbox');
    fireEvent.click(ok);
    fireEvent.click(download);
    await waitFor(() => expect(files).toHaveLength(1));
    expect((await read(files[0])).backtest_id).toBe('sample');
    const market = region.getByLabelText(/只读参考 · market/);
    change(market, 'TEST.NYSE');
    expect(ok).not.toBeChecked();
    expect(ok).toBeDisabled();
    expect(download).toBeDisabled();
    change(market, 'other.xnas');
    expect(select).toHaveValue('');
    expect(download).toBeDisabled();
    fireEvent.click(ok);
    fireEvent.click(download);
    await waitFor(() => expect(files).toHaveLength(2));
    expect(await read(files[1])).toMatchObject({
      instruments: { market: 'OTHER.XNAS' },
      backtest_id: null,
    });
  } finally {
    click.mockRestore();
  }
});

it.each(['stale', 'conflict', 'session', 'refresh'] as const)(
  'blocks draft export when the version or session changes during verification (%s)',
  async (fault) => {
    const { response } = paperTemplate();
    let reads = 0;
    let catalogs = 0;
    const refresh = delayedResponse();
    const pending = delayedResponse();
    const { files, click } = interceptJson();
    try {
      const { replaceSession } = mount((_, path) => {
        if (path === root)
          return ++catalogs === 1
            ? Response.json({ items: [response.strategy] })
            : refresh.pending;
        return ++reads === 1 ? Response.json(response) : pending.pending;
      });
      const { select, change, download } = await inspectTemplate();
      change(select, 'report');
      fireEvent.click(download);
      await waitFor(() => expect(reads).toBe(2));
      if (fault === 'session') replaceSession();
      if (fault === 'refresh') {
        act(() => {
          focusManager.setFocused(false);
          focusManager.setFocused(true);
        });
        await waitFor(() =>
          expect(
            screen.queryByRole('region', { name: '准备运行绑定' }),
          ).toBeNull(),
        );
        refresh.resolve(Response.json({ items: [response.strategy] }));
        const after = await screen.findByLabelText('复用回测组合');
        expect(after).toHaveValue('');
        expect(after).toBeDisabled();
      }
      pending.resolve(
        fault === 'conflict'
          ? failure(409, 'paper_version_conflict')
          : Response.json(
              fault === 'stale' ? paperTemplate(null).response : response,
            ),
      );
      await waitFor(() =>
        expect(screen.queryByText('正在复核绑定版本…')).toBeNull(),
      );
      expect(files).toHaveLength(0);
      if (fault !== 'refresh')
        expect(
          screen.queryByRole('region', { name: '准备运行绑定' }),
        ).toBeNull();
      else {
        expect(await screen.findByText(/目录正在更新/)).toBeVisible();
        expect(
          screen.getByRole('button', { name: '下载绑定请求' }),
        ).toBeDisabled();
      }
    } finally {
      click.mockRestore();
      focusManager.setFocused(undefined);
    }
  },
);

it.each([
  'logic',
  'count',
  'record',
  'assignment',
  'cost',
  'date',
  'development',
  'input',
] as const)(
  'refuses mismatched research evidence even with a fresh document hash (%s)',
  async (fault) => {
    const { response, doc } = paperTemplate();
    const run = doc.evidence.backtests[0];
    if (fault === 'logic') response.strategy.spec_sha256 = '0'.repeat(64);
    if (fault === 'count') response.strategy.reference_count = 0;
    if (fault === 'record') run.spec_sha256 = '0'.repeat(64);
    if (fault === 'assignment') run.instruments.market = 'TEST.XNAS';
    if (fault === 'cost') run.metrics.fees_usd = '-2.0';
    if (fault === 'date') run.end = '2025-02-29';
    if (fault === 'development') doc.evidence.development.push('MOCK.XNAS');
    if (fault === 'input') {
      doc.spec.factors.y.input = 'missing';
      const logic = createHash('sha256')
        .update(renderCanonical(doc.spec))
        .digest('hex');
      response.strategy.spec_sha256 = logic;
      for (const report of doc.evidence.backtests) report.spec_sha256 = logic;
    }
    response.canonical = renderCanonical(doc);
    response.strategy.content_sha256 = createHash('sha256')
      .update(response.canonical)
      .digest('hex');
    mount((_, path) =>
      Response.json(path === root ? { items: [response.strategy] } : response),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: '查看 test.minute@1.0.0' }),
    );
    expect(await screen.findByText(/无法核对服务返回的策略/)).toBeVisible();
    expect(screen.queryByText(/MOCK.XNAS/)).toBeNull();
    expect(screen.queryByRole('button', { name: '下载绑定请求' })).toBeNull();
  },
);

it('registers the canonical template and only offers a binding after a successful receipt', async () => {
  let saved = false;
  let receipt = false;
  const { response } = paperTemplate(null);
  const { calls } = mount((req, path) => {
    if (path === root + '/validate') return Response.json(response);
    if (req.method === 'POST') {
      saved = true;
      return Response.json(response.strategy);
    }
    return Response.json({
      items: saved
        ? [receipt ? paperTemplate().response.strategy : response.strategy]
        : [],
    });
  });
  await validate();
  expect(screen.queryByRole('button', { name: '下载绑定请求' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '登记此版本' }));
  await screen.findByRole('button', { name: '查看 test.minute@1.0.0' });
  expect(screen.queryByRole('button', { name: '下载绑定请求' })).toBeNull();
  expect(
    calls.find((r) => r.method === 'POST' && r.path === root)?.body,
  ).toEqual({ format: 'json', content: response.canonical });
  receipt = true;
  fireEvent.click(screen.getByRole('button', { name: '刷新目录' }));
  expect(
    await screen.findByRole('button', { name: '下载绑定请求' }),
  ).toBeDisabled();
});

it.each([401, 403])(
  'drops a draft and both downloads after detail denial even when preflight passed (%s)',
  async (status) => {
    const { response } = paperTemplate();
    const { files, click } = interceptJson();
    let reads = 0;
    try {
      mount((_, path) =>
        path === root
          ? Response.json({ items: [response.strategy] })
          : ++reads === 1
            ? Response.json(response)
            : failure(status, 'forbidden'),
      );
      const { select, change, download } = await inspectTemplate();
      change(select, 'report');
      fireEvent.click(download);
      await screen.findByText(/已清除私有内容/);
      expect(reads).toBe(2);
      expect(screen.queryByLabelText('策略正文')).toBeNull();
      expect(screen.queryByText(/研究模板/)).toBeNull();
      expect(
        screen.queryByRole('button', { name: '下载规范 JSON' }),
      ).toBeNull();
      expect(screen.queryByLabelText('复用回测组合')).toBeNull();
      expect(
        clients[0].getQueryData(['research', 'web', 'paper-strategies']),
      ).toBeUndefined();
      expect(files).toHaveLength(0);
    } finally {
      click.mockRestore();
    }
  },
);

it('does not keep the approved document if confirmation of a timed-out write is forbidden', async () => {
  const { calls } = mount((request, path) => {
    if (path === root + '/validate') return Response.json(view());
    if (path === lookup) return failure(403, 'forbidden');
    if (request.method === 'GET') return Response.json({ items: [] });
    return failure(504, 'timeout');
  });
  await validate();
  fireEvent.click(screen.getByRole('button', { name: '登记此版本' }));
  await screen.findByText(/已清除私有内容/);
  expect(
    calls.filter((c) => c.path === root && c.method === 'POST'),
  ).toHaveLength(1);
  expect(calls.filter((c) => c.path === lookup)).toHaveLength(1);
  expect(screen.queryByLabelText('策略正文')).toBeNull();
  expect(screen.queryByRole('button', { name: '下载规范 JSON' })).toBeNull();
  expect(screen.queryByRole('button', { name: '再次核对版本' })).toBeNull();
});

it('revokes the whole private view on a forbidden catalog refresh', async () => {
  const { response } = paperTemplate();
  let catalogs = 0;
  mount((_, path) =>
    path !== root
      ? Response.json(response)
      : ++catalogs === 1
        ? Response.json({ items: [response.strategy] })
        : failure(403, 'forbidden'),
  );
  await inspectTemplate();
  fireEvent.click(screen.getByRole('button', { name: '刷新目录' }));
  await screen.findByText(/已清除私有内容/);
  expect(screen.queryByRole('button', { name: '下载规范 JSON' })).toBeNull();
  expect(screen.queryByLabelText('复用回测组合')).toBeNull();
  expect(catalogs).toBe(2);
});

it('rechecks the current administrator before downloading canonical bytes', async () => {
  const { response } = paperTemplate();
  const { files, click } = interceptJson();
  try {
    const { replaceSession } = mount((_, path) =>
      Response.json(path === root ? { items: [response.strategy] } : response),
    );
    await inspectTemplate();
    replaceSession();
    fireEvent.click(screen.getByRole('button', { name: '下载规范 JSON' }));
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: '下载规范 JSON' }),
      ).toBeNull(),
    );
    expect(files).toHaveLength(0);
  } finally {
    click.mockRestore();
  }
});

it.each([
  'missing',
  'conflict',
  'replaced',
  'roots',
  'unsupported',
  'malformed',
  'unreachable',
] as const)(
  'withdraws the verified preview when binding recheck finds %s',
  async (fault) => {
    const { response } = paperTemplate();
    let reads = 0;
    const { files, click } = interceptJson();
    try {
      mount((_, path) => {
        if (path === root) return Response.json({ items: [response.strategy] });
        if (++reads === 1) return Response.json(response);
        if (fault === 'missing') return failure(404, 'not_found');
        if (fault === 'conflict') return failure(409, 'paper_version_conflict');
        if (fault === 'roots')
          return Response.json({ ...response, supported_index_roots: ['VIX'] });
        if (fault === 'unsupported')
          return Response.json({ ...response, supported_index_roots: ['SPX'] });
        if (fault === 'malformed')
          return Response.json({
            ...response,
            supported_index_roots: ['VIX', 'VIX'],
          });
        if (fault === 'unreachable') return failure(503, 'unavailable');
        const next = paperTemplate();
        next.doc.evidence.backtests[0].metrics.fees_usd = '0.4';
        next.response.canonical = renderCanonical(next.doc);
        next.response.strategy.content_sha256 = createHash('sha256')
          .update(next.response.canonical)
          .digest('hex');
        return Response.json(next.response);
      });
      const { select, change, download } = await inspectTemplate();
      change(select, 'report');
      fireEvent.click(download);
      const preview = within(screen.getByRole('region', { name: '版本核对' }));
      await preview.findByText(
        fault === 'missing'
          ? '目录中缺少此版本'
          : ['unsupported', 'malformed', 'unreachable'].includes(fault)
            ? '版本待重新核对'
            : '版本冲突',
      );
      expect(preview.queryByText(/上次核验/)).toBeNull();
      expect(preview.queryByLabelText('复用回测组合')).toBeNull();
      expect(
        preview.getByRole('button', { name: '下载规范 JSON' }),
      ).toBeDisabled();
      expect(files).toHaveLength(0);
    } finally {
      click.mockRestore();
    }
  },
);

it.each(['before', 'after'] as const)(
  'orders a catalog started %s the binding detail GET and always blocks the original download',
  async (order) => {
    const { response } = paperTemplate();
    const detail = delayedResponse();
    const { files, click } = interceptJson();
    let reads = 0;
    let lists = 0;
    const { delayNextAccess } = mount((_, path) => {
      if (path === root) {
        lists++;
        return Response.json({ items: [response.strategy] });
      }
      return ++reads === 1 ? Response.json(response) : detail.pending;
    });
    const { select, download, change } = await inspectTemplate();
    change(select, 'report');
    const resume = order === 'before' ? delayNextAccess() : undefined;
    try {
      fireEvent.click(download);
      await screen.findByText('正在复核绑定版本…');
      if (!resume) await waitFor(() => expect(reads).toBe(2));
      act(() => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });
      await waitFor(() => expect(lists).toBe(2));
      await waitFor(() =>
        expect(screen.getByLabelText('复用回测组合')).toHaveValue(''),
      );
      if (resume) {
        expect(reads).toBe(1);
        resume();
      }
      await waitFor(() => expect(reads).toBe(2));
      detail.resolve(Response.json(paperTemplate(null).response));
      await screen.findByText(/目录正在更新/);
      expect(files).toHaveLength(0);
      const preview = within(screen.getByRole('region', { name: '版本核对' }));
      const catalog = within(
        screen.getByRole('region', { name: '分钟策略目录' }),
      );
      const stamp = order === 'before' ? '待核验' : /上次核验/;
      expect(preview.getByText(stamp)).toBeVisible();
      expect(catalog.getByText(stamp)).toBeVisible();
      if (order === 'before')
        expect(screen.queryByLabelText('复用回测组合')).toBeNull();
      else
        expect(
          screen.getByRole('button', { name: '下载绑定请求' }),
        ).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: '清空' }));
      expect(catalog.getByText(stamp)).toBeVisible();
    } finally {
      resume?.();
      click.mockRestore();
      focusManager.setFocused(undefined);
    }
  },
);

it.each([404, 409])(
  'keeps an invalidated receipt out of the catalog after clearing the preview (%s)',
  async (status) => {
    const { response } = paperTemplate();
    let reads = 0;
    let lists = 0;
    mount((_, path) => {
      if (path === root) {
        lists++;
        return Response.json({ items: [response.strategy] });
      }
      return ++reads === 1
        ? Response.json(response)
        : failure(
            status,
            status === 404 ? 'not_found' : 'paper_version_conflict',
          );
    });
    const { select, download, change } = await inspectTemplate();
    change(select, 'report');
    fireEvent.click(download);
    const catalog = within(
      screen.getByRole('region', { name: '分钟策略目录' }),
    );
    await catalog.findByText('待重新核对');
    fireEvent.click(screen.getByRole('button', { name: '清空' }));
    expect(catalog.getByText('待重新核对')).toBeVisible();
    expect(catalog.queryByText(/上次核验/)).toBeNull();
    expect(lists).toBe(1);
    expect(reads).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: '刷新目录' }));
    await catalog.findByText(/上次核验/);
    expect(catalog.queryByText('待重新核对')).toBeNull();
    expect(lists).toBe(2);
  },
);

it('keeps an earlier v2 preview readable without inferring compiler support', async () => {
  const { response } = paperTemplate();
  mount((_, path) =>
    Response.json(
      path === root
        ? { items: [response.strategy] }
        : { ...response, supported_index_roots: undefined },
    ),
  );
  fireEvent.click(
    await screen.findByRole('button', { name: '查看 test.minute@1.0.0' }),
  );
  await screen.findByText(/服务未提供指数类型范围/);
  expect(screen.getByRole('region', { name: '研究记录' })).toBeVisible();
  expect(screen.queryByLabelText('复用回测组合')).toBeNull();
});

it('uses compiler capabilities for index roles, equity reservations and unsupported contracts', async () => {
  const { response } = paperTemplate();
  mount((_, path) =>
    Response.json(path === root ? { items: [response.strategy] } : response),
  );
  const { region, select, change, download } = await inspectTemplate();
  change(select, 'report');
  const ack = () => region.getByRole('checkbox');
  const level = region.getByLabelText(/只读参考 · level/);
  const target = region.getByLabelText(/交易目标 · target/);
  for (const value of ['DEMO.INDEX', 'VX-20251217.INDEX', 'VIX.NYSE']) {
    change(level, value);
    expect(ack()).toBeDisabled();
    expect(download).toBeDisabled();
  }
  change(level, 'VIX.INDEX');
  change(target, 'SPX.XNYS');
  expect(ack()).toBeDisabled();
  change(target, 'TEST.ARCA');
  change(level, 'SPX.INDEX');
  expect(ack()).toBeEnabled();
  fireEvent.click(ack());
  expect(download).toBeEnabled();
});

it.each([401, 403])(
  'never restarts a denied catalog when refreshed as the preview appears (%s)',
  async (status) => {
    const { response } = paperTemplate();
    let listed = false;
    const { calls } = mount((_, path) => {
      if (path === lookup) return Response.json(response);
      if (listed) return failure(status, 'forbidden');
      listed = true;
      return Response.json({ items: [response.strategy] });
    });
    const inspect = await screen.findByRole('button', {
      name: '查看 test.minute@1.0.0',
    });
    const refresh = screen.getByRole('button', { name: '刷新目录' });
    // Click at DOM commit, before the preview's pending query effect runs.
    // Waiting for findByRole here can miss the race.
    const observer = new MutationObserver(() => {
      if (!screen.queryByLabelText('复用回测组合')) return;
      observer.disconnect();
      fireEvent.click(refresh);
    });
    try {
      observer.observe(document.body, { childList: true, subtree: true });
      fireEvent.click(inspect);
      await screen.findByText(/已清除私有内容/);
      expect(calls.map((c) => c.path)).toEqual([root, lookup, root]);
      expect(
        clients[0].getQueryState(['research', 'web', 'paper-strategies']),
      ).toBeUndefined();
      expect(screen.queryByLabelText('策略正文')).toBeNull();
      expect(screen.queryByText(/研究模板/)).toBeNull();
      expect(screen.queryByRole('button', { name: /下载/ })).toBeNull();
    } finally {
      observer.disconnect();
    }
  },
);

it('aborts binding export before a slow recheck and only reloads for a new session', async () => {
  const { response } = paperTemplate();
  const detail = delayedResponse();
  const { files, click } = interceptJson();
  let pending: AbortSignal | undefined;
  let catalogs = 0;
  let reads = 0;
  const { calls, delayNextAccess, replaceSession } = mount((request, path) => {
    if (path === lookup) {
      if (++reads === 1) return Response.json(response);
      pending = request.signal;
      return detail.pending;
    }
    if (++catalogs === 1) return Response.json({ items: [response.strategy] });
    if (catalogs === 2) return failure(403, 'forbidden');
    return Response.json({ items: [view('新会话版本').strategy] });
  });
  const client = clients[0];
  const catalog = ['research', 'web', 'paper-strategies'];
  const access = ['u4-access', 'strategy_research'];
  let resume: (() => void) | undefined;
  try {
    fireEvent.change(await screen.findByLabelText('策略正文'), {
      target: { value: input },
    });
    const { select, change, download } = await inspectTemplate();
    change(select, 'report');
    fireEvent.click(download);
    await waitFor(() => expect(pending?.aborted).toBe(false));
    resume = delayNextAccess();
    void client.refetchQueries({ queryKey: catalog });
    await screen.findByText(/已清除私有内容/);
    expect(client.getQueryState(access)?.fetchStatus).toBe('fetching');
    expect(client.getQueryState(catalog)).toBeUndefined();
    expect(pending?.aborted).toBe(true);
    expect(screen.queryByLabelText('策略正文')).toBeNull();
    expect(screen.queryByLabelText('复用回测组合')).toBeNull();
    expect(screen.queryByRole('button', { name: /下载/ })).toBeNull();

    detail.resolve(Response.json(response));
    resume();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    expect(screen.getByText(/已清除私有内容/)).toBeVisible();
    expect(calls.map((c) => c.path)).toEqual([root, lookup, lookup, root]);
    expect(client.getQueryState(catalog)).toBeUndefined();
    expect(files).toHaveLength(0);

    replaceSession();
    await client.refetchQueries({ queryKey: access });
    expect(await screen.findByText('新会话版本')).toBeVisible();
    expect(screen.getByLabelText('策略正文')).toHaveValue('');
    expect(screen.queryByText(/研究模板/)).toBeNull();
    expect(catalogs).toBe(3);
  } finally {
    resume?.();
    click.mockRestore();
    focusManager.setFocused(undefined);
  }
});

it('keeps the preview and allows a manual retry after a temporary catalog outage', async () => {
  const { response } = paperTemplate();
  let catalogs = 0;
  mount((_, path) => {
    if (path === lookup) return Response.json(response);
    if (++catalogs === 2) return failure(503, 'unavailable');
    return Response.json({ items: [response.strategy] });
  });
  await inspectTemplate();
  fireEvent.click(screen.getByRole('button', { name: '刷新目录' }));
  await screen.findByText(/目录刷新失败/);
  expect(screen.getByText(response.strategy.content_sha256)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '重新读取' }));
  expect(await screen.findByLabelText('复用回测组合')).toBeVisible();
  expect(catalogs).toBe(3);
});

it.each([401, 403])(
  'keeps a denied catalog closed across reconnect and page restoration (%s)',
  async (status) => {
    let catalogs = 0;
    const { replaceSession } = mount(() => {
      if (++catalogs === 2) return failure(status, 'forbidden');
      return Response.json({ items: [view('合成版本').strategy] });
    });
    const blocked = async () => {
      await screen.findByText(/已清除私有内容/);
      expect(catalogs).toBe(2);
      expect(screen.queryByLabelText('策略正文')).toBeNull();
      expect(
        clients[0].getQueryState(['research', 'web', 'paper-strategies']),
      ).toBeUndefined();
    };
    await screen.findByText('合成版本');
    fireEvent.click(screen.getByRole('button', { name: '刷新目录' }));
    await blocked();
    try {
      fireEvent(window, new Event('offline'));
      await screen.findByText(/网络离线/);
    } finally {
      fireEvent(window, new Event('online'));
    }
    await blocked();
    fireEvent(window, new PageTransitionEvent('pagehide', { persisted: true }));
    expect(screen.queryByText(/已清除私有内容/)).toBeNull();
    fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }));
    await blocked();
    replaceSession();
    fireEvent(window, new Event('visibilitychange'));
    await screen.findByText('合成版本');
    expect(catalogs).toBe(3);
  },
);

it.each(
  [401, 403].flatMap((status) =>
    ['catalog', 'detail', 'validate', 'register'].map((operation) => ({
      status,
      operation,
    })),
  ),
)(
  'remembers $operation denial ($status) before the body arrives and after a failed capability poll',
  async ({ status, operation }) => {
    // Keep DOM notification timers real. Advance only the capability interval.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { response } = paperTemplate();
    let trigger: MutationObserver | undefined;
    let denied: AbortSignal | undefined;
    let outage = false;
    let finish: (() => void) | undefined;
    let catalogs = 0;
    const { calls, unmount } = mount((request, path) => {
      if (path === root && request.method === 'GET' && ++catalogs === 1)
        return Response.json({ items: [response.strategy] });
      if (operation === 'catalog' && path === lookup)
        return Response.json(response);
      if (path === root + '/validate' && operation === 'register')
        return Response.json(view());
      denied = request.signal;
      outage = true;
      return new Response(
        new ReadableStream({
          start(controller) {
            finish = () => controller.close();
          },
        }),
        { status },
      );
    });
    const synthetic = fetch;
    vi.stubGlobal('fetch', (request: Request) => {
      if (outage && new URL(request.url).pathname === '/api/v1/me/capabilities')
        return Promise.resolve(failure(503, 'unavailable'));
      return synthetic(request);
    });
    try {
      const inspect = await screen.findByRole('button', {
        name: '查看 test.minute@1.0.0',
      });
      if (operation === 'catalog') {
        // Let a 401 recheck fail while the preview's query effect is pending.
        const refresh = screen.getByRole('button', { name: '刷新目录' });
        trigger = new MutationObserver(() => {
          if (!screen.queryByLabelText('复用回测组合')) return;
          trigger?.disconnect();
          fireEvent.click(refresh);
        });
        trigger.observe(document.body, { childList: true, subtree: true });
        fireEvent.click(inspect);
      } else if (operation === 'detail') fireEvent.click(inspect);
      else if (operation === 'register') {
        await validate();
        fireEvent.click(screen.getByRole('button', { name: '登记此版本' }));
      } else {
        fireEvent.change(screen.getByLabelText('策略正文'), {
          target: { value: input },
        });
        fireEvent.click(screen.getByRole('button', { name: '校验策略' }));
      }
      await screen.findByText('读取状态失败');
      expect(denied?.aborted).toBe(true);
      expect(screen.queryByLabelText('策略正文')).toBeNull();
      const requests = calls.length;
      expect(catalogs).toBe(operation === 'catalog' ? 2 : 1);
      outage = false;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(await screen.findByText(/已清除私有内容/)).toBeVisible();
      expect(calls).toHaveLength(requests);
      expect(
        clients[0].getQueryState(['research', 'web', 'paper-strategies']),
      ).toBeUndefined();
    } finally {
      trigger?.disconnect();
      finish?.();
      unmount();
      vi.useRealTimers();
    }
  },
);

it.each([200, 401, 403])(
  'ignores a cancelled catalog response (%s) after another login changes access',
  async (status) => {
    const delayed = delayedResponse();
    let pending: AbortSignal | undefined;
    let catalogs = 0;
    const { replaceSession } = mount((request) => {
      if (++catalogs === 1) return Response.json({ items: [] });
      if (catalogs === 2) {
        pending = request.signal;
        return delayed.pending;
      }
      return status === 200
        ? failure(403, 'forbidden')
        : Response.json({ items: [view('新会话目录').strategy] });
    });
    await screen.findByText('还没有登记的分钟策略。');
    fireEvent.click(screen.getByRole('button', { name: '刷新目录' }));
    await waitFor(() => expect(pending?.aborted).toBe(false));
    replaceSession();
    await clients[0].refetchQueries({ queryKey: ['u4-access'] });
    const expected = status === 200 ? /已清除私有内容/ : '新会话目录';
    await screen.findByText(expected);
    expect(pending?.aborted).toBe(true);
    await act(async () => {
      delayed.resolve(
        status === 200
          ? Response.json({ items: [view('旧会话目录').strategy] })
          : failure(status, 'forbidden'),
      );
    });
    expect(screen.getByText(expected)).toBeVisible();
    expect(screen.queryByText('旧会话目录')).toBeNull();
    expect(catalogs).toBe(3);
  },
);
