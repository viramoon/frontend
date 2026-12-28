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
