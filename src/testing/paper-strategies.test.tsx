import '@testing-library/jest-dom/vitest';
import { createHash, webcrypto } from 'node:crypto';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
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
) {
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
      return Response.json(
        admin
          ? {
              subject: 'admin',
              products: ['strategy_research'],
              csrf_token: 'synthetic',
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
      <MemoryRouter initialEntries={[route]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { calls, ...app };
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
