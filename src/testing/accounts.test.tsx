import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';
import { accountsReplay } from '../features/portfolio/portfolioFixture';
import {
  cohorts,
  total,
  calendarDays,
  drawdowns,
  svgPoints,
  duration,
  compact,
} from '../features/portfolio/accountMath';

const path = '/portfolio?portfolio=replay&view=accounts';
const overview = accountsReplay.overview;
const [paper, spot, perp, old] = overview.accounts;
let client: QueryClient;
function mount(
  url: string,
  respond?: (u: URL) => Response | Promise<Response>,
) {
  const fetch = vi.fn(async (req: Request) => {
    const u = new URL(req.url);
    expect(u.origin).toBe(location.origin);
    expect(req.method).toBe('GET');
    expect(req.cache).toBe('no-store');
    if (!respond) throw new Error('Replay attempted a request');
    if (u.pathname === '/api/v1/me/capabilities')
      return Response.json({ subject: 'admin', products: ['portfolio'] });
    return respond(u);
  });
  vi.stubGlobal('fetch', fetch);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return fetch;
}
afterEach(() => {
  cleanup();
  client?.clear();
  vi.unstubAllGlobals();
});

it('sums only same-mode, same-currency, currently valued accounts, retaining precise and missing values', () => {
  const groups = cohorts([
    paper,
    old,
    spot,
    perp,
    { ...paper, mode: 'live' },
    { ...paper, id: 'extra', equity: '0.000000000000000001', realized: null },
    { ...paper, id: 'no-value', equity: null },
  ]);
  expect(groups.map((g) => g.key)).toEqual([
    'paper/USD',
    'live/USDT',
    'live/USDC',
    'live/USD',
  ]);
  expect(groups[0].ready).toBe(2);
  expect(groups[0].equity).toBe(paper.equity + '.000000000000000001');
  expect(groups[0].realized).toBeNull();
  expect(cohorts([old])[0].equity).toBeNull();
  expect(total(['0.1', '-0.10'])).toBe('0');
  expect(total(['1', null])).toBeNull();
  expect(compact('0.000001')).toBe('0.000001');
});

it('adjusts drawdown for transfers and refuses to infer the adjusted level across an unknown cash interval', () => {
  const base = paper.history[0];
  const history = [
    { ...base, equity: '100' },
    { ...base, equity: '590', pnl: '-10', external: '500' },
    { ...base, equity: '600', pnl: '10', external: '0' },
  ];
  const { rows, worst, complete } = drawdowns(history);
  expect(rows.map((r) => r.adjusted)).toEqual(['0', '-10', '0']);
  expect(worst).toBe('-10');
  expect(complete).toBe(true);
  for (const patch of [{ gap: true }, { pnl: null }]) {
    const interrupted = drawdowns([
      base,
      { ...history[1], ...patch },
      history[2],
    ]);
    expect(interrupted.worst).toBeNull();
    expect(interrupted.rows.at(-1)?.adjusted).toBeNull();
  }
  expect(drawdowns(paper.history).rows.at(-1)?.adjusted).toBe(paper.period_pnl);
  expect(svgPoints(['1', null, '1']).points.map((v) => v?.y)).toEqual([
    50,
    undefined,
    50,
  ]);
  expect(calendarDays('2024-02').at(-1)).toBe('2024-02-29');
  expect(duration(2000, 1000)).toBe('未知');
});

it('drills from a UTC date into the matching trade and exact costs, clears filters, pages and shows designated groups offline', async () => {
  const requests = mount(path);
  expect(await screen.findByText('合成回放 · 示例数据')).toBeVisible();
  const journal = within(
    screen.getByRole('region', { name: '成交与资金明细' }),
  );
  const click = (name: string | RegExp) =>
    fireEvent.click(journal.getByRole('button', { name }));
  click('下一页');
  expect(journal.getByText(/第 2 页 · 9 条/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /2026-11-02 \+38 USD/ }));
  expect(journal.getByLabelText('开始日期')).toHaveValue('2026-11-02');
  expect(journal.getByLabelText('结束日期')).toHaveValue('2026-11-02');
  click('ALPHA.XNYS');
  expect(journal.getByText('+38 USD')).toBeVisible();
  expect(journal.getByText('146 次')).toBeVisible();
  fireEvent.change(journal.getByLabelText('开始日期'), {
    target: { value: '2026-11-03' },
  });
  click('筛选');
  expect(journal.getByRole('alert')).toHaveTextContent(
    '开始日期不能晚于结束日期',
  );
  click('清除');
  click('组合归因');
  click('pair-01');
  expect(journal.getByText('+96 USD')).toBeVisible();
  click('资金流水');
  expect(journal.getByText(/5000/)).toBeVisible();
  click('Paper 对账');
  expect(journal.getByRole('region', { name: 'Paper 对账表' })).toBeVisible();
  expect(requests).not.toHaveBeenCalled();
});

it('separates stale balances, sources and live wallets without falling back to an unrelated ledger', async () => {
  const requests = mount(path);
  const table = within(await screen.findByRole('region', { name: '账户对比' }));
  fireEvent.click(table.getByRole('button', { name: /trial-old/ }));
  expect(screen.getByRole('alert')).toHaveTextContent('已从总额中排除');
  fireEvent.change(screen.getByLabelText('平台'), {
    target: { value: 'Binance' },
  });
  expect(screen.getByRole('heading', { name: 'spot-wallet' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Paper 对账' })).toBeNull();
  fireEvent.change(screen.getByLabelText('交易环境'), {
    target: { value: 'paper' },
  });
  expect(screen.getByText('没有匹配当前筛选的账户。')).toBeVisible();
  expect(screen.queryByRole('region', { name: '选中账户' })).toBeNull();
  expect(requests).not.toHaveBeenCalled();
});

it('scopes the authenticated journal, detail and risk links to the selected alias even when its source becomes unavailable', async () => {
  let stale = false;
  const calls: URL[] = [];
  const requests = mount('/portfolio', (u) => {
    calls.push(u);
    if (u.pathname === '/api/v1/portfolio')
      return Response.json({
        state: 'disconnected',
        reason: 'account_selection_required',
      });
    if (u.pathname === '/api/v1/accounts')
      return Response.json(
        stale
          ? { ...overview, accounts: [{ ...paper, state: 'stale' }, spot] }
          : overview,
      );
    if (u.pathname === '/api/v1/accounts/activity')
      return Response.json({
        state: stale ? 'stale' : 'ready',
        as_of_ms: paper.as_of_ms,
        account: u.searchParams.get('account'),
        view_id: overview.accounts.find(
          (a) => a.id === u.searchParams.get('account'),
        )?.view_id,
        items: [],
        next_cursor: null,
      });
    throw new Error('Unexpected path');
  });
  expect(await screen.findByRole('link', { name: /组合风险/ })).toHaveAttribute(
    'href',
    '/portfolio/risk?account=trial-core',
  );
  expect(screen.getByRole('link', { name: '持仓与敞口' })).toHaveAttribute(
    'href',
    '/portfolio?portfolio=detail&account=trial-core',
  );
  fireEvent.click(screen.getByRole('button', { name: /2026-11-02 \+38 USD/ }));
  await waitFor(() =>
    expect(calls.some((u) => u.searchParams.has('from_ms'))).toBe(true),
  );
  const query = calls.find((u) => u.searchParams.has('from_ms'))!.searchParams;
  expect(query.get('account')).toBe('trial-core');
  expect(query.get('kind')).toBe('trade');
  expect(query.get('from_ms')).toBe(String(Date.UTC(2026, 10, 2)));
  expect(query.get('until_ms')).toBe(String(Date.UTC(2026, 10, 3)));
  stale = true;
  fireEvent.click(await screen.findByRole('button', { name: '刷新总览' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('已从总额中排除');
  expect(screen.getByRole('heading', { name: 'trial-core' })).toBeVisible();
  expect(screen.queryByRole('link', { name: /组合风险/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /spot-wallet/ }));
  await waitFor(() =>
    expect(
      calls.some((u) => u.searchParams.get('account') === 'spot-wallet'),
    ).toBe(true),
  );
  expect(requests.mock.calls.every(([req]) => req.method === 'GET')).toBe(true);
});

it('discards an old second page on ledger switch and rejects a mismatched activity response', async () => {
  const trade = accountsReplay.events[paper.id].find(
    (e) => e.kind === 'trade',
  )!;
  let current = paper;
  let mismatch = false;
  const cursors: Array<string | null> = [];
  mount('/portfolio?portfolio=accounts', (u) => {
    if (u.pathname === '/api/v1/accounts')
      return Response.json({ ...overview, accounts: [current] });
    const cursor = u.searchParams.get('cursor');
    cursors.push(cursor);
    const symbol =
      current === paper ? (cursor ? 'OLDPAPER' : 'OLDONE') : 'NEWLIVE';
    return Response.json({
      account: current.id,
      view_id: mismatch ? paper.view_id : current.view_id,
      state: 'ready',
      as_of_ms: current.as_of_ms,
      items: [{ ...trade, symbol }],
      next_cursor: cursor ? null : 'second',
    });
  });
  await screen.findByRole('button', { name: 'OLDONE' });
  fireEvent.click(screen.getByRole('button', { name: '下一页' }));
  await screen.findByRole('button', { name: 'OLDPAPER' });
  current = { ...paper, view_id: 'e'.repeat(32), mode: 'live' };
  mismatch = true;
  await act(async () => {
    await client.refetchQueries({ queryKey: ['portfolio', 'web', 'accounts'] });
  });
  await screen.findByText(/账户来源已变化/);
  expect(screen.queryByText('OLDPAPER')).toBeNull();
  expect(screen.queryByText('NEWLIVE')).toBeNull();
  expect(cursors).toEqual([null, 'second', null]);
  mismatch = false;
  fireEvent.click(screen.getByRole('button', { name: '刷新总览' }));
  await screen.findByRole('button', { name: 'NEWLIVE' });
  expect(screen.queryByText('OLDPAPER')).toBeNull();
});

it('ignores a late activity response from the same alias and mode on another data root', async () => {
  const trade = accountsReplay.events[paper.id].find(
    (e) => e.kind === 'trade',
  )!;
  let current = paper;
  let deliver: (() => void) | undefined;
  mount('/portfolio?portfolio=accounts', (u) => {
    if (u.pathname === '/api/v1/accounts')
      return Response.json({ ...overview, accounts: [current] });
    const response = Response.json({
      account: current.id,
      view_id: current.view_id,
      state: 'ready',
      as_of_ms: current.as_of_ms,
      items: [{ ...trade, symbol: current === paper ? 'LATEOLD' : 'CURRENT' }],
    });
    return current === paper
      ? new Promise<Response>((resolve) => {
          deliver = () => resolve(response);
        })
      : response;
  });
  await waitFor(() => expect(deliver).toBeDefined());
  current = { ...paper, view_id: 'e'.repeat(32) };
  await act(async () => {
    await client.refetchQueries({ queryKey: ['portfolio', 'web', 'accounts'] });
  });
  await screen.findByRole('button', { name: 'CURRENT' });
  await act(async () => {
    deliver!();
  });
  expect(screen.queryByText('LATEOLD')).toBeNull();
  expect(screen.getByRole('button', { name: 'CURRENT' })).toBeVisible();
});

it('does not fetch the default ledger when a requested alias disappeared', async () => {
  const requests = mount('/portfolio?portfolio=accounts&account=removed', () =>
    Response.json(overview),
  );
  expect(
    await screen.findByText('所选账户已不可用，请重新选择。'),
  ).toBeVisible();
  expect(requests).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('region', { name: '选中账户' })).toBeNull();
});

it('keeps a manually selected live wallet after an unavailable overview and a successful retry', async () => {
  let outage = false;
  const journals: string[] = [];
  mount('/portfolio?portfolio=accounts', (u) => {
    if (u.pathname === '/api/v1/accounts')
      return outage
        ? Response.json({}, { status: 503 })
        : Response.json(overview);
    if (u.pathname === '/api/v1/accounts/activity') {
      const account = u.searchParams.get('account')!;
      journals.push(account);
      return Response.json({
        account,
        view_id: overview.accounts.find((a) => a.id === account)?.view_id,
        state: 'ready',
        as_of_ms: paper.as_of_ms,
        items: [],
      });
    }
    throw new Error('Unexpected path');
  });
  fireEvent.click(await screen.findByRole('button', { name: /perp-wallet/ }));
  await waitFor(() => expect(journals.at(-1)).toBe('perp-wallet'));
  outage = true;
  fireEvent.click(await screen.findByRole('button', { name: '刷新总览' }));
  expect(await screen.findByText('账户总览暂不可用')).toBeVisible();
  expect(screen.queryByRole('region', { name: '选中账户' })).toBeNull();
  journals.length = 0;
  outage = false;
  fireEvent.click(await screen.findByRole('button', { name: '刷新总览' }));
  expect(
    await screen.findByRole('heading', { name: 'perp-wallet' }),
  ).toBeVisible();
  await waitFor(() => expect(journals).toEqual(['perp-wallet']));
});

it('propagates the deadline signal to portfolio, account and activity reads', async () => {
  const { readAccounts, readAccountEvents, readPortfolio } = await import(
    '../api/portfolioWeb'
  );
  const timeout = new AbortController();
  const calls: Request[] = [];
  const clock = vi
    .spyOn(AbortSignal, 'timeout')
    .mockReturnValue(timeout.signal);
  try {
    vi.stubGlobal('fetch', async (req: Request) => {
      calls.push(req);
      return Response.json({});
    });
    const source = new AbortController();
    await readPortfolio(source.signal);
    await readAccounts(source.signal);
    await readAccountEvents({ account: 'demo', kind: 'trade' }, source.signal);
    expect(clock).toHaveBeenCalledWith(15000);
    expect(calls).toHaveLength(3);
    timeout.abort();
    expect(calls.every((r) => r.signal.aborted)).toBe(true);
    expect(source.signal.aborted).toBe(false);
  } finally {
    clock.mockRestore();
  }
});
