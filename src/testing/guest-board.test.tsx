import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, it, expect, vi } from 'vitest';
import { Entry } from '../app/routes/Audience';

afterEach(() => {
  cleanup();
  document.querySelector('meta[name="fertile-guest-board"]')?.remove();
  vi.unstubAllGlobals();
});
function mount(path: string) {
  const mode = document.createElement('meta');
  mode.name = 'fertile-guest-board';
  mode.content = 'v1';
  document.head.append(mode);
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  cache.setQueryData(['portfolio', 'web', 'private'], 'private-only');
  render(
    <QueryClientProvider client={cache}>
      <MemoryRouter initialEntries={[path]}>
        <Entry />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return cache;
}
it.each([
  '/',
  '/market/radar?market=replay',
  '/backtests/1',
  '/settings/publication',
])('guest direct visit to %s never starts the terminal', async (path) => {
  const requests: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (arg: Request) => {
      const endpoint = new URL(arg.url).pathname;
      requests.push(endpoint);
      if (endpoint === '/api/v1/me/capabilities')
        return Response.json({ subject: 'anonymous', products: [] });
      if (endpoint === '/public/board')
        return Response.json({
          accounts: [
            {
              currency: 'USD',
              valued_at: '2026-01-01T12:00:00Z',
              equity: '1125.00',
              days: [
                { day: '2025-12-31', percent: null, pnl: null },
                { day: '2026-01-01', percent: '0', pnl: '0' },
              ],
            },
          ],
          strategies: [
            [{ opened: '2025-12-29', closed: '2026-01-01', percent: '2.12' }],
          ],
          kol: ['公开观点'],
          events: [],
        });
      throw new Error('Private request');
    }),
  );
  const cache = mount(path);
  expect(await screen.findByText('1125.00')).toBeVisible();
  expect(screen.getByText('0%')).toBeVisible();
  expect(screen.getByText('无数据')).toBeVisible();
  expect(cache.getQueryData(['portfolio', 'web', 'private'])).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: '管理' }));
  expect(screen.queryByText(/行情|回放|自选/)).toBeNull();
  expect(screen.getByText('2025-12-29 → 2026-01-01')).toBeInTheDocument();
  expect(new Set(requests)).toEqual(
    new Set(['/api/v1/me/capabilities', '/public/board']),
  );
});
it('allows the holder to revoke publication and hides the picks on expiry', async () => {
  let holder = true;
  let submitted: unknown;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (req: Request) => {
      if (new URL(req.url).pathname === '/api/v1/me/capabilities')
        return Response.json(
          holder
            ? {
                subject: 'admin',
                products: ['portfolio'],
                csrf_token: 'synthetic',
              }
            : { subject: 'anonymous', products: [] },
        );
      if (req.method === 'PUT') {
        expect(req.headers.get('X-CSRF-Token')).toBe('synthetic');
        submitted = await req.json();
        return new Response(null, { status: 204 });
      }
      if (new URL(req.url).pathname === '/public/board')
        return Response.json({
          accounts: [],
          strategies: [],
          events: [],
          kol: [],
        });
      return Response.json({
        current: { accounts: { selected: ['program'] }, kol: [] },
        choices: { selected: ['program'] },
      });
    }),
  );
  mount('/settings/publication');
  const target = await screen.findByLabelText('selected');
  expect(target).toBeChecked();
  fireEvent.click(target);
  fireEvent.click(screen.getByRole('button', { name: '保存公开范围' }));
  await waitFor(() => expect(submitted).toEqual({ accounts: {}, kol: [] }));
  holder = false;
  fireEvent.focus(window);
  expect(await screen.findByText('暂无公开账户。')).toBeVisible();
  expect(screen.queryByText('selected')).toBeNull();
});

it('drops the private editor and its draft when the holder session is replaced or goes offline', async () => {
  let session = 'one';
  vi.stubGlobal('fetch', async (req: Request) => {
    const path = new URL(req.url).pathname;
    if (path === '/api/v1/me/capabilities')
      return Response.json({
        subject: 'admin',
        products: ['portfolio'],
        csrf_token: session,
      });
    if (path === '/manage/publication')
      return Response.json({
        choices: { [session]: [] },
        current: { accounts: {}, kol: [] },
      });
    if (path === '/public/board')
      return Response.json({
        accounts: [],
        strategies: [],
        events: [],
        kol: [],
      });
    throw new Error('Unexpected request');
  });
  const cache = mount('/settings/publication');
  fireEvent.click(await screen.findByLabelText('one'));
  cache.setQueryData(['trading', 'web', 'private'], 'private');
  session = 'two';
  fireEvent.focus(window);
  expect(await screen.findByLabelText('two')).not.toBeChecked();
  expect(screen.queryByLabelText('one')).toBeNull();
  expect(cache.getQueryData(['trading', 'web', 'private'])).toBeUndefined();
  fireEvent(window, new Event('offline'));
  expect(
    await screen.findByText('网络离线，请恢复连接后核对公开内容。'),
  ).toBeVisible();
  expect(screen.queryByLabelText('two')).toBeNull();
  session = 'three';
  fireEvent(window, new Event('online'));
  expect(await screen.findByLabelText('three')).not.toBeChecked();
});

it('confirms an interrupted opt-out by reading the saved scope without a second write', async () => {
  let saves = 0;
  let reads = 0;
  vi.stubGlobal('fetch', async (req: Request) => {
    const path = new URL(req.url).pathname;
    if (path === '/api/v1/me/capabilities')
      return Response.json({
        subject: 'admin',
        products: ['portfolio'],
        csrf_token: 'one',
      });
    if (path !== '/manage/publication') throw new Error('Unexpected request');
    if (req.method === 'PUT') {
      saves++;
      return Response.json({}, { status: 504 });
    }
    reads++;
    return Response.json({
      choices: { selected: [] },
      current: { accounts: saves ? {} : { selected: [] }, kol: [] },
    });
  });
  mount('/settings/publication');
  fireEvent.click(await screen.findByLabelText('selected'));
  fireEvent.click(screen.getByRole('button', { name: '保存公开范围' }));
  expect(await screen.findByText('已保存公开范围。')).toBeVisible();
  expect(saves).toBe(1);
  expect(reads).toBe(2);
});

it('binds a publication draft to its original revision and rejects conflicts without replaying the write', async () => {
  const versions: (string | null)[] = [];
  let current = '"one"';
  vi.stubGlobal('fetch', async (req: Request) => {
    const path = new URL(req.url).pathname;
    if (path === '/api/v1/me/capabilities')
      return Response.json({
        subject: 'admin',
        products: ['portfolio'],
        csrf_token: 'synthetic',
      });
    if (path !== '/manage/publication') throw new Error('Unexpected request');
    if (req.method === 'PUT') {
      versions.push(req.headers.get('If-Match'));
      if (versions.at(-1) !== current)
        return new Response(null, { status: 409 });
      current = '"two"';
      return new Response(null, { status: 204, headers: { etag: current } });
    }
    return Response.json(
      { choices: { selected: [] }, current: { accounts: {}, kol: [] } },
      { headers: { etag: current } },
    );
  });
  const client = mount('/settings/publication');
  const field = await screen.findByRole('textbox');
  const save = screen.getByRole('button', { name: '保存公开范围' });
  fireEvent.change(field, { target: { value: '合'.repeat(241) } });
  fireEvent.click(save);
  expect(await screen.findByText(/请去掉链接/)).toBeVisible();
  expect(versions).toEqual([]);
  fireEvent.change(field, { target: { value: '合'.repeat(240) } });
  fireEvent.click(save);
  expect(await screen.findByText('已保存公开范围。')).toBeVisible();
  expect(versions).toEqual(['"one"']);
  fireEvent.click(screen.getByLabelText('selected'));
  current = '"three"';
  await client.refetchQueries({ queryKey: ['private', 'publication'] });
  fireEvent.click(save);
  expect(
    await screen.findByText('公开范围已在其他页面更新，请重新核对。'),
  ).toBeVisible();
  expect(versions).toEqual(['"one"', '"two"']);
  expect(save).toBeDisabled();
  expect(
    screen.getByRole('button', { name: '重新核对公开范围' }),
  ).toBeEnabled();
});

it('supports 4-tier pure-BigInt heatmap intensity, roving keyboard navigation, SVG curve keyboard inspection, and human equity badge without forbidden terms', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (arg: Request) => {
      const endpoint = new URL(arg.url).pathname;
      if (endpoint === '/api/v1/me/capabilities')
        return Response.json({ subject: 'anonymous', products: [] });
      if (endpoint === '/public/board')
        return Response.json({
          accounts: [
            {
              currency: 'USD',
              valued_at: '2026-12-28T09:55:00Z',
              equity: '125430.55',
              days: [
                { day: '2026-12-20', percent: '0.35', pnl: '40.00' },
                { day: '2026-12-21', percent: '1.20', pnl: '140.00' },
                { day: '2026-12-22', percent: '2.40', pnl: '280.00' },
                { day: '2026-12-23', percent: '3.65', pnl: '430.00' },
                { day: '2026-12-24', percent: '-0.25', pnl: '-30.00' },
                { day: '2026-12-25', percent: '-2.10', pnl: '-240.00' },
                { day: '2026-12-26', percent: '0', pnl: '0' },
                { day: '2026-12-27', percent: null, pnl: null },
                { day: '2026-12-28', percent: '0.90', pnl: '105.00' },
              ],
            },
          ],
          strategies: [
            [
              { opened: '2026-12-10', closed: '2026-12-15', percent: '2.12' },
              { opened: '2026-12-16', closed: '2026-12-20', percent: '-0.65' },
            ],
          ],
          kol: ['公开研究摘要一'],
          events: [['2026-12-30T13:30:00Z', '宏观利率决议']],
        });
      throw new Error('Private request');
    }),
  );
  mount('/');
  expect(await screen.findByText('125430.55')).toBeVisible();
  expect(screen.getByText('125,430.55 USD')).toBeInTheDocument();
  expect(screen.getByText('2026-12-28 09:55 UTC')).toBeVisible();
  expect(screen.getByText('盈利 5 日')).toBeVisible();
  expect(screen.getByText('亏损 2 日')).toBeVisible();
  expect(screen.getByText('平盘 1 日')).toBeVisible();
  expect(screen.getByText('缺失 1 日')).toBeVisible();
  expect(screen.getByText('盈利 1 笔')).toBeVisible();
  expect(screen.getByText('2026-12-30 13:30 UTC')).toBeVisible();

  const tier1 = screen.getByTitle('2026-12-20 · 0.35%');
  const tier2 = screen.getByTitle('2026-12-21 · 1.20%');
  const tier3 = screen.getByTitle('2026-12-22 · 2.40%');
  const tier4 = screen.getByTitle('2026-12-23 · 3.65%');
  const missingCell = screen.getByTitle('2026-12-27 · 无数据');
  expect(tier1).toHaveAttribute('data-intensity', '1');
  expect(tier2).toHaveAttribute('data-intensity', '2');
  expect(tier3).toHaveAttribute('data-intensity', '3');
  expect(tier4).toHaveAttribute('data-intensity', '4');
  expect(missingCell).toHaveAttribute('data-tone', 'missing');

  // Roving tabindex: only 1 cell per heatmap has tabIndex=0
  const allCells = document.querySelectorAll('[data-heat-cell="true"]');
  const tabbableCells = [...allCells].filter(
    (el) => el.getAttribute('tabindex') === '0',
  );
  expect(tabbableCells).toHaveLength(1);

  tier1.focus();
  fireEvent.keyDown(tier1, { key: 'ArrowRight' });
  expect(tier2).toHaveFocus();
  expect(
    screen.getByText('检视日期：2026-12-21（日收益 1.20%）'),
  ).toBeVisible();

  fireEvent.keyDown(tier2, { key: 'ArrowDown' });
  const day28 = screen.getByTitle('2026-12-28 · 0.90%');
  expect(day28).toHaveFocus();
  expect(
    screen.getByText('检视日期：2026-12-28（日收益 0.90%）'),
  ).toBeVisible();

  fireEvent.keyDown(day28, { key: 'Escape' });
  expect(screen.queryByText(/检视日期：/)).toBeNull();

  // SVG curve keyboard navigation
  const dailyCurve = screen.getByRole('img', { name: '每日收益率' });
  dailyCurve.focus();
  fireEvent.keyDown(dailyCurve, { key: 'ArrowRight' });
  expect(
    screen.getByText('检视节点：2026-12-20（收益率 0.35%）'),
  ).toBeVisible();
  fireEvent.keyDown(dailyCurve, { key: 'Escape' });
  expect(screen.queryByText(/检视节点：/)).toBeNull();

  expect(document.body.textContent).not.toMatch(/行情|自选|回放|选股/);
});
