import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebRequestError } from '../api';
import { SymbolActionsContext } from '../components/symbolActions';
import type { ResearchAdapter } from '../domain/research/adapter';
import { objectRefHref } from '../domain/research/lineage';
import { FactorCatalog } from '../features/research/FactorCatalog';
import { fixtureResearch } from '../features/research/fixtureAdapter';
import { closeReturnScreener } from '../features/research/fixtures/factorScreener';

afterEach(cleanup);

function mount(
  adapter: ResearchAdapter,
  view = '?research=replay&view=screener',
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const addToWatchlist = vi
    .fn<() => Promise<void>>()
    .mockResolvedValue(undefined);
  const actions = {
    href: (_destination: string, instrument: string) =>
      `/dashboard?market=replay&research=replay&instrument=${instrument}#market-chart`,
    addToWatchlist,
    syncWatchlist: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    strategyGroups: [],
    replayList: () => undefined,
    writeReplayList: () => {},
  };
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/factors${view}`]}>
        <SymbolActionsContext.Provider value={actions}>
          <FactorCatalog adapter={adapter} />
        </SymbolActionsContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return addToWatchlist;
}

describe('因子筛选与排行', () => {
  it('sorts exact decimals, filters the selected universe and adds only matching instruments', async () => {
    const user = userEvent.setup();
    const addToWatchlist = mount(fixtureResearch);
    const table = await screen.findByRole('table', { name: '已发布因子排行' });
    const ranks = within(table);
    expect(ranks.getByText('0.123456789012345678902')).toBeVisible();
    expect(ranks.getByText('1.12345678901234567890%')).toBeVisible();
    expect(ranks.getAllByText('未提供')).toHaveLength(2);
    expect(ranks.getByText('陈旧')).toBeVisible();
    expect(ranks.getByText('时效未知')).toBeVisible();

    const sort = ranks.getByRole('button', { name: '因子原值' });
    await user.click(sort);
    expect(sort.closest('th')).toHaveAttribute('aria-sort', 'descending');
    expect(ranks.getAllByRole('row')[1]).toHaveTextContent(
      '0.123456789012345678902',
    );
    await user.click(sort);
    expect(ranks.getAllByRole('row')[1]).toHaveTextContent('-0.0050');

    await user.click(screen.getByRole('checkbox', { name: '排除陈旧行情' }));
    await user.click(screen.getByRole('checkbox', { name: '仅看正向信号' }));
    expect(ranks.getAllByRole('row')).toHaveLength(4);
    const amount = screen.getByLabelText('最小成交额（USD）');
    await user.click(amount);
    await user.paste('500000.000000000000000002');
    expect(ranks.getAllByRole('row')).toHaveLength(2);
    expect(ranks.getByRole('link', { name: /NVDA/ })).toHaveAttribute(
      'href',
      '/dashboard?market=replay&research=replay&instrument=NVDA.XNAS#market-chart',
    );
    await user.click(screen.getByRole('button', { name: '批量加入默认自选' }));
    expect(addToWatchlist).toHaveBeenCalledExactlyOnceWith(['NVDA.XNAS']);
    expect(
      await screen.findByText('已同步 1 个标的到默认自选。'),
    ).toBeVisible();

    await user.selectOptions(screen.getByLabelText('标的池'), 'fixture.us-etf');
    expect(screen.getByText('没有标的符合所选条件。')).toBeVisible();
    expect(
      screen.getByRole('button', { name: '批量加入默认自选' }),
    ).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: '仅看正向信号' }));
    expect(await screen.findByRole('link', { name: /SPY/ })).toBeVisible();
  });

  it('shares the view URL with replay and keeps the evaluation tab available', async () => {
    const user = userEvent.setup();
    mount(fixtureResearch, '?research=replay&market=replay');
    const nav = within(screen.getByRole('navigation', { name: '因子视图' }));
    expect(nav.getByRole('link', { name: '定义与评价' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const screening = nav.getByRole('link', { name: '筛选与排行' });
    expect(screening).toHaveAttribute(
      'href',
      '/factors?research=replay&market=replay&view=screener',
    );
    await user.click(screening);
    expect(
      await screen.findByRole('table', { name: '已发布因子排行' }),
    ).toBeVisible();
    const factor = screen.getByLabelText('因子版本');
    await user.selectOptions(factor, 'research.synthetic-reversal@1.0.0');
    expect(await screen.findByText('该因子版本暂无已发布截面。')).toBeVisible();
    expect(
      screen.queryByRole('table', { name: '已发布因子排行' }),
    ).not.toBeInTheDocument();
  });

  it('labels the published horizons in history even when there is no one-session IC', async () => {
    const user = userEvent.setup();
    const factor = (await fixtureResearch.listFactors())[0];
    const report = (await fixtureResearch.factorReport(factor))!;
    const decay = [2, 7, 13, 37].map((sessions) => ({
      sessions,
      observations: 1500,
      rankIc: '0.' + '0'.repeat(32) + sessions,
      icir: null,
    }));
    mount(
      {
        ...fixtureResearch,
        listFactorEvaluations: async () => ({
          asOf: null,
          nextCursor: null,
          items: [
            {
              evaluationId: 'synthetic-review',
              dataVersion: 'syn',
              costBps: '0.15',
              quantileCount: 5,
              peerFactors: [],
              report: { ...report, windows: [{ ...report.windows[0], decay }] },
            },
          ],
        }),
      },
      '?research=replay',
    );
    await user.click(
      await screen.findByRole('button', { name: '对比历史多轮评估' }),
    );
    const row = (await screen.findByText('synthetic-review')).closest('tr');
    expect(
      screen.getByRole('region', { name: '历史评估批次明细' }),
    ).toHaveAttribute('tabindex', '0');
    for (const { sessions, rankIc } of decay)
      expect(row).toHaveTextContent(sessions + ' 会话 ' + rankIc);
    expect(screen.queryByText(/窗口 1日 Rank IC/)).toBeNull();
  });

  it('reads the exact panel reference on a direct link without substituting a definition or another digest', async () => {
    const panel = {
      kind: 'factor_panel',
      id: 'synthetic/panel',
      version: '1',
      digest: 'sha256:' + 'b'.repeat(64),
    };
    const read = vi.fn(async () => null);
    const report = vi.fn();
    const path = objectRefHref(panel);
    expect(path).toContain('view=screener');
    mount(
      {
        ...fixtureResearch,
        source: 'web',
        listFactors: async () => [],
        factorScreener: read,
        factorReport: report,
      },
      path.slice('/factors'.length),
    );
    expect(await screen.findByText('该因子版本暂无已发布截面。')).toBeVisible();
    expect(read).toHaveBeenCalledExactlyOnceWith(
      panel,
      expect.any(AbortSignal),
    );
    expect(report).not.toHaveBeenCalled();
    expect(screen.queryByText(/未找到链接中的因子版本/)).toBeNull();
  });

  it('leaves the live list without a ranking read or an evaluation fallback', async () => {
    const factorReport = vi.fn();
    mount(
      {
        ...fixtureResearch,
        source: 'web',
        factorScreener: undefined,
        factorReport,
      },
      '?view=screener',
    );
    expect(
      await screen.findByText(/排行不可用.*尚未提供可读取的最新横截面排名/),
    ).toBeVisible();
    expect(screen.getByLabelText('因子版本')).toBeEnabled();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(factorReport).not.toHaveBeenCalled();
  });

  it('distinguishes an empty published universe from an unavailable snapshot', async () => {
    mount({
      ...fixtureResearch,
      async factorScreener() {
        return {
          ...closeReturnScreener,
          universes: [{ ...closeReturnScreener.universes[0], rows: [] }],
        };
      },
    });
    expect(
      await screen.findByText('此标的池的已发布截面没有排行记录。'),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: '批量加入默认自选' }),
    ).toBeDisabled();
  });

  it('does not show rank data or retry controls when access is denied', async () => {
    mount({
      ...fixtureResearch,
      async factorScreener() {
        throw new WebRequestError(403, 'forbidden');
      },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '没有权限读取此因子截面。',
    );
    expect(
      screen.queryByRole('button', { name: '重新读取' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

it('retains the full published histogram through local filters and clears it on a universe change', async () => {
  const user = userEvent.setup();
  const [first, second] = closeReturnScreener.universes;
  const histogramBins = Array.from({ length: 32 }, (_, i) => ({
    lower: i === 0 ? '-0.01' : '0.' + String(i - 1).padStart(2, '0'),
    upper: '0.' + String(i).padStart(2, '0'),
    count: i === 13 ? 2 : [0, 1, 3].includes(i) ? 1 : 0,
  }));
  mount({
    ...fixtureResearch,
    async factorScreener() {
      return {
        ...closeReturnScreener,
        universes: [{ ...first, histogramBins }, second],
      };
    },
  });
  await user.click(await screen.findByText('全截面分布（筛选前）'));
  const distribution = screen.getByRole('region', {
    name: first.label + '全截面分布',
  });
  expect(distribution).toHaveAttribute('data-sample-count', '5');
  await user.click(screen.getByRole('checkbox', { name: '仅看正向信号' }));
  expect(distribution).toBeVisible();
  expect(distribution).toHaveAttribute('data-sample-count', '5');
  await user.selectOptions(screen.getByLabelText('标的池'), second.id);
  expect(screen.queryByText('全截面分布（筛选前）')).toBeNull();
});
