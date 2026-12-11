import '@testing-library/jest-dom/vitest';
import { webcrypto } from 'node:crypto';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WebRequestError } from '../api';
import { SymbolActionsContext } from '../components/symbolActions';
import type { ResearchAdapter, Strategy } from '../domain/research/adapter';
import { fixtureResearch } from '../features/research/fixtureAdapter';
import { legacyStrategies } from '../features/research/legacyStrategyLinks';
import { StrategyCandidates } from '../features/research/StrategyCandidates';

const syncWatchlist = vi.fn();
const strategy: Strategy = {
  ...legacyStrategies.topFive,
  title: '日线动量前五等权',
  kind: 'backtest',
};
const clients: QueryClient[] = [];

function mount(adapter: ResearchAdapter, selection: Strategy = strategy) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SymbolActionsContext.Provider
          value={{
            href: (_destination, instrument, hint) =>
              `/dashboard?instrument=${encodeURIComponent(instrument)}${hint?.replay ? '&market=replay' : ''}#market-chart`,
            addToWatchlist: vi.fn(),
            syncWatchlist,
            strategyGroups: [],
            replayList: () => undefined,
            writeReplayList: vi.fn(),
          }}
        >
          <StrategyCandidates adapter={adapter} strategy={selection} />
        </SymbolActionsContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  syncWatchlist.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
  vi.unstubAllGlobals();
});

it('shows live candidate data as unavailable when no strategy-scoped read exists', () => {
  const http = vi.fn();
  vi.stubGlobal('fetch', http);
  mount({ ...fixtureResearch, source: 'web', latestCandidates: undefined });

  expect(
    screen.getByText(/当前接口未提供可关联到此策略版本的已发布信号/),
  ).toBeVisible();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: '同步为自选分组' }),
  ).not.toBeInTheDocument();
  expect(http).not.toHaveBeenCalled();
});

it('leaves research-only versions outside the candidate read and sync flow', () => {
  const read = vi.fn(fixtureResearch.latestCandidates);
  mount(
    { ...fixtureResearch, latestCandidates: read },
    {
      ...legacyStrategies.factorMomentum,
      title: '月频因子动量',
      kind: 'research_only',
      definition: '合成历史研究说明',
      conclusion: '仅供查阅',
    },
  );

  expect(screen.getByText('此版本仅供历史研究，候选池不可用。')).toBeVisible();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect(read).not.toHaveBeenCalled();
});

it('shows exact fixture data and repeats the sync to the same legal group', async () => {
  vi.stubGlobal('crypto', webcrypto);
  mount(fixtureResearch);

  expect(await screen.findByText(/合成回放 · 已发布/)).toBeVisible();
  expect(screen.getByText('0.123456789012345678')).toBeVisible();
  expect(screen.getAllByText('0.200000000000000000')).toHaveLength(3);
  expect(screen.getByText('持有')).toBeVisible();
  expect(screen.getByRole('link', { name: 'AAPL.XNAS' })).toHaveAttribute(
    'href',
    '/dashboard?instrument=AAPL.XNAS&market=replay#market-chart',
  );

  const user = userEvent.setup();
  const sync = screen.getByRole('button', { name: '同步为自选分组' });
  await user.click(sync);
  expect(
    await screen.findByText('已同步至 策略 · 日线动量前五等权。'),
  ).toBeVisible();
  await user.click(sync);
  await waitFor(() => expect(syncWatchlist).toHaveBeenCalledTimes(2));
  const [first, second] = syncWatchlist.mock.calls.map(([group]) => group);
  expect(first).toEqual({
    id: expect.stringMatching(/^strategy-[a-f0-9]{48}$/),
    label: '策略 · 日线动量前五等权',
    instrumentIds: ['AAPL.XNAS', 'MSFT.XNAS', 'GOOGL.XNAS'],
  });
  expect(second).toEqual(first);
});

it('keeps a stale replay snapshot and missing fields distinct from unpublished', async () => {
  mount(fixtureResearch, { ...strategy, ...legacyStrategies.momentum });
  expect(await screen.findByText(/合成回放 · 候选池数据陈旧/)).toBeVisible();
  expect(screen.getAllByText('不可用')).toHaveLength(2);
  expect(screen.getByRole('table')).toBeVisible();
});

it('requests the selected version and does not show another version’s snapshot', async () => {
  const read = vi.fn(fixtureResearch.latestCandidates);
  mount(
    { ...fixtureResearch, latestCandidates: read },
    { ...strategy, version: '2.0.0' },
  );

  expect(await screen.findByText('此策略版本尚未发布候选池。')).toBeVisible();
  expect(read).toHaveBeenCalledWith(
    { id: strategy.id, version: '2.0.0' },
    expect.any(AbortSignal),
  );
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
});

it('distinguishes an empty publication from an unauthorized read', async () => {
  const current = mount({
    ...fixtureResearch,
    async latestCandidates() {
      return {
        state: 'published',
        asOf: '2026-11-18T12:00:00Z',
        freshness: 'unknown',
        candidates: [],
      };
    },
  });
  expect(await screen.findByText('此截面没有入选或持有标的。')).toBeVisible();
  expect(screen.getByText(/候选池数据时效未知/)).toBeVisible();
  current.unmount();

  mount({
    ...fixtureResearch,
    source: 'web',
    async latestCandidates() {
      throw new WebRequestError(403, 'forbidden');
    },
  });
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '当前会话无权读取策略候选池。',
  );
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
});

it('keeps oversized candidate pools visible without writing a partial watchlist', async () => {
  mount({
    ...fixtureResearch,
    async latestCandidates() {
      return {
        state: 'published',
        asOf: '2026-11-18T12:00:00Z',
        freshness: 'current',
        candidates: Array.from({ length: 65 }, (_, index) => ({
          instrument: `SYN-${index}.XNYS`,
          signal: 'entry',
          score: null,
          targetWeight: null,
        })),
      };
    },
  });
  const sync = await screen.findByRole('button', { name: '同步为自选分组' });
  expect(sync).toBeDisabled();
  expect(screen.getByRole('link', { name: 'SYN-64.XNYS' })).toBeVisible();
  await userEvent.click(sync);
  expect(syncWatchlist).not.toHaveBeenCalled();
});
