import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';
import { MarketSession } from '../app/routes/MarketSession';
import { MarketRoute } from '../app/routes/MarketRoutes';
import { SymbolSession } from '../app/routes/SymbolSession';
import { instrumentHref } from '../app/routes/symbolNavigation';
import { SymbolBadge } from '../components/SymbolBadge';
import { useSymbolActions } from '../components/symbolActions';
import { readReplayWatchlist } from '../features/market/marketPreferences';
import { watchlistMembers } from '../domain/market/watchlist';

function Address() {
  const { pathname, search, hash } = useLocation();
  return <output aria-label="当前地址">{pathname + search + hash}</output>;
}

function mount(path: string, children = <AppRoutes />) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        {children}
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.setAttribute('open', '');
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.removeAttribute('open');
      },
    },
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('opens screen and routes replay flow to the matching underlying with Ctrl+K', async () => {
  const http = vi.fn(() => Promise.resolve(Response.json({}, { status: 403 })));
  vi.stubGlobal('fetch', http);
  const user = userEvent.setup();
  mount('/options/exposure?market=replay');
  await user.keyboard('{Control>}k{/Control}');
  const input = await screen.findByRole('combobox', {
    name: '标的代码、名称或类别',
  });
  await user.type(input, 'flow SPY');
  await screen.findByRole('option', { name: /SPY\.ARCA/ });
  await user.keyboard('{Enter}');
  expect(screen.getByLabelText('当前地址')).toHaveTextContent(
    '/options/flow?market=replay&instrument=SPY.ARCA',
  );
  expect(
    await screen.findByRole(
      'heading',
      { name: '观察与核验记录' },
      { timeout: 4000 },
    ),
  ).toBeVisible();
  await user.keyboard('{Control>}k{/Control}');
  await user.type(
    await screen.findByRole('combobox', { name: '标的代码、名称或类别' }),
    'screen{Enter}',
  );
  const address = new URL(
    screen.getByLabelText('当前地址').textContent ?? '',
    'https://frontend.invalid',
  );
  expect(address.pathname).toBe('/factors');
  expect(address.searchParams.get('view')).toBe('screener');
  expect(address.searchParams.get('market')).toBe('replay');
  expect(address.searchParams.get('research')).toBe('replay');
  expect(http).not.toHaveBeenCalled();
}, 10_000);

it('keeps replay membership in the existing preference record and exposes safe chart and backtest links', async () => {
  localStorage.setItem(
    'fertile.market.preferences.v1',
    JSON.stringify({ saved: ['BTC-USD'] }),
  );
  const http = vi.fn();
  vi.stubGlobal('fetch', http);
  const user = userEvent.setup();
  mount(
    '/factors?research=replay',
    <MarketSession>
      <SymbolSession replay>
        <SymbolBadge instrument="AAPL.XNAS" />
      </SymbolSession>
    </MarketSession>,
  );
  expect(screen.getByRole('link', { name: 'AAPL.XNAS' })).toHaveAttribute(
    'href',
    '/dashboard?research=replay&instrument=AAPL.XNAS&market=replay#market-chart',
  );
  await user.click(screen.getByRole('button', { name: 'AAPL.XNAS 快捷操作' }));
  const menu = screen.getByRole('button', {
    name: '加入默认自选',
  }).parentElement!;
  expect(within(menu).getByRole('link', { name: '准备回测' })).toHaveAttribute(
    'href',
    '/backtests?research=replay&instrument=AAPL.XNAS&market=replay&view=strategy',
  );
  await user.click(within(menu).getByRole('button', { name: '加入默认自选' }));
  expect(await within(menu).findByRole('status')).toHaveTextContent(
    '已加入默认自选',
  );
  expect(readReplayWatchlist('default')).toEqual(['BTC-USD', 'AAPL.XNAS']);
  await user.click(within(menu).getByRole('button', { name: '加入默认自选' }));
  expect(readReplayWatchlist('default')).toEqual(['BTC-USD', 'AAPL.XNAS']);
  await user.keyboard('{Escape}');
  expect(
    screen.getByRole('button', { name: 'AAPL.XNAS 快捷操作' }),
  ).toHaveFocus();
  expect(http).not.toHaveBeenCalled();
});

it('carries only supported route hints, keeps a contract within flow, and rejects oversized or informal live membership', () => {
  expect(
    instrumentHref('flow', 'SPY.ARCA', '?calendar=replay&unrelated=old', {
      contractId: 10,
    }),
  ).toBe('/options/flow?calendar=replay&instrument=SPY.ARCA&con_id=10');
  expect(() => watchlistMembers(['SPY'])).toThrow('完整行情标的');
  expect(() =>
    watchlistMembers(
      Array.from({ length: 65 }, (_, index) => `S${index}.XNAS`),
    ),
  ).toThrow('64');
});

it('updates a single strategy group and preserves the existing replay groups in the market view', async () => {
  localStorage.setItem(
    'fertile.market.preferences.v1',
    JSON.stringify({
      saved: ['SPY.ARCA'],
      replayGroups: { 'us-stocks': ['MSFT.XNAS'] },
    }),
  );
  const http = vi.fn();
  vi.stubGlobal('fetch', http);
  const user = userEvent.setup();

  function Candidates() {
    const { syncWatchlist } = useSymbolActions();
    return (
      <button
        type="button"
        onClick={() =>
          void syncWatchlist({
            id: 'strategy-synthetic',
            label: '策略 · 合成候选',
            instrumentIds: ['AAPL.XNAS'],
          })
        }
      >
        同步合成候选
      </button>
    );
  }

  mount(
    '/dashboard?market=replay',
    <MarketSession>
      <SymbolSession replay>
        <Candidates />
        <MarketRoute replay />
      </SymbolSession>
    </MarketSession>,
  );
  await user.click(screen.getByRole('button', { name: '同步合成候选' }));
  const strategyGroup = await screen.findByRole('tab', {
    name: '策略 · 合成候选',
  });
  await user.click(strategyGroup);
  expect(
    await screen.findByRole('button', { name: /AAPL\.XNAS/ }),
  ).toBeVisible();
  expect(
    screen.queryByRole('button', { name: /MSFT\.XNAS/ }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '同步合成候选' }));
  expect(screen.getAllByRole('tab', { name: '策略 · 合成候选' })).toHaveLength(
    1,
  );
  expect(readReplayWatchlist('strategy-synthetic')).toEqual(['AAPL.XNAS']);
  expect(readReplayWatchlist('us-stocks')).toEqual(['MSFT.XNAS']);
  expect(readReplayWatchlist('default')).toEqual(['SPY.ARCA']);
  expect(http).not.toHaveBeenCalled();
});

it('keeps a dated future intact in shortcuts and omits unrelated option destinations', async () => {
  const user = userEvent.setup();
  mount('/market/radar', <SymbolBadge instrument="6E-20261218" />);
  expect(screen.getByRole('link', { name: '6E-20261218' })).toHaveAttribute(
    'href',
    '/market/coverage?symbol=6E-20261218',
  );
  await user.click(
    screen.getByRole('button', { name: '6E-20261218 快捷操作' }),
  );
  expect(screen.getByRole('link', { name: '市场雷达' })).toHaveAttribute(
    'href',
    '/market/radar?symbol=6E-20261218',
  );
  expect(screen.queryByRole('link', { name: /期权|持仓对比|GEX/ })).toBeNull();
});
