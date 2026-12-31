// @vitest-environment-options {"url":"https://production.example.test/"}
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';
import { accountsReplay } from '../features/portfolio/portfolioFixture';

const link = { name: '接入 IBKR Paper / Live ↗' };
let client: QueryClient;

function mount(path: string, consoleEnabled: boolean, populated = false) {
  const calls: string[] = [];
  const account = {
    ...accountsReplay.overview.accounts[0],
    source: 'ibkr',
    account_type: 'unknown',
  };
  vi.stubGlobal('fetch', async (req: Request) => {
    const { origin, pathname } = new URL(req.url);
    expect(origin).toBe('https://production.example.test');
    expect(req.method).toBe('GET');
    calls.push(pathname);
    switch (pathname) {
      case '/api/v1/me/capabilities':
        return Response.json({ subject: 'admin', products: ['portfolio'] });
      case '/api/v1/portfolio':
        return Response.json({
          state: 'disconnected',
          reason: 'account_source_unconfigured',
        });
      case '/api/v1/accounts':
        return Response.json({
          ...accountsReplay.overview,
          state: populated ? 'available' : 'disconnected',
          accounts: populated ? [account] : [],
        });
      case '/api/v1/accounts/activity':
        return Response.json({
          account: account.id,
          view_id: account.view_id,
          state: 'ready',
          as_of_ms: account.as_of_ms,
          items: [],
        });
      case '/api/v1/accounts/subaccounts':
        return Response.json({
          state: 'disconnected',
          generated_ms: 1798286400000,
          global_fence: null,
          entities: [],
        });
      case '/api/v1/system/production':
        return Response.json(
          { state: 'unconfigured' },
          {
            headers: consoleEnabled
              ? { 'x-fertile-production-console': 'v1' }
              : {},
          },
        );
      default:
        return Response.json({}, { status: 404 });
    }
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return calls;
}

afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

it.each([
  '/portfolio',
  '/portfolio?portfolio=accounts',
  '/portfolio?portfolio=subaccounts',
])(
  'offers only the same-site IBKR setup link on an empty managed %s',
  async (path) => {
    const calls = mount(path, true);
    expect(await screen.findByRole('link', link)).toHaveAttribute(
      'href',
      '/manage/production/#channels',
    );
    expect(document.querySelector('input[type=password]')).toBeNull();
    expect(calls).not.toContain('/manage/production/action');
  },
);

it('keeps non-managed account pages independent of the local console', async () => {
  const calls = mount('/portfolio', false);
  await waitFor(() => expect(calls).toContain('/api/v1/system/production'));
  expect(screen.queryByRole('link', link)).toBeNull();
  expect(document.querySelector('a[href*="127.0.0.1"]')).toBeNull();
});

it('shows an unverified IBKR account type without inferring margin', async () => {
  mount('/portfolio?portfolio=accounts', true, true);
  expect(await screen.findByRole('cell', { name: '性质待核实' })).toBeVisible();
  expect(screen.queryByRole('cell', { name: '保证金' })).toBeNull();
});
