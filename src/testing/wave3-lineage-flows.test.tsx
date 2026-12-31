import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readResearchLineage } from '../api/researchLineageWeb';
import { createOperationsFixture } from '../api/operationsFixture';
import { AppRoutes } from '../app/routes/AppRoutes';
import { MarketSession } from '../app/routes/MarketSession';
import { SymbolSession } from '../app/routes/SymbolSession';
import { CausalLineageBar } from '../components/CausalLineageBar';
import {
  ObjectRefCapsule,
  StrategyRefCapsule,
} from '../components/EntityPopover';
import { SymbolBadge } from '../components/SymbolBadge';
import { buildSymbolDestinationHref } from '../domain/market/symbolNavigation';
import { alertInvestigationLinks } from '../domain/operations';
import {
  parseDependencyObjectRef,
  boundStrategyRef,
  parseStrategyRefString,
  requestedObjectRef,
  reviewJournalPrefillHref,
  strategyRefVerificationHref,
  subaccountPrepareBindHref,
} from '../domain/research/lineage';
import { LibrarySummaryPanel } from '../features/library/LibrarySummaryPanel';
import { VenueDepth } from '../features/options/web/VenueDepth';
import {
  syntheticSubaccountDetails,
  syntheticSubaccountOverview,
} from '../features/portfolio/subaccountSyntheticData';
import { ReviewJournal } from '../features/review/ReviewJournal';

let queryClient: QueryClient | undefined;

function LocationProbe() {
  const location = useLocation();
  return (
    <output aria-label="当前路由">
      {location.pathname + location.search + location.hash}
    </output>
  );
}

function mountWithRouter(
  initialUrl: string,
  ui = <AppRoutes />,
  clientOptions?: ConstructorParameters<typeof QueryClient>[0],
) {
  queryClient = new QueryClient(
    clientOptions ?? {
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    },
  );
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialUrl]}>
        {ui}
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeAll(async () => {
  await Promise.all([
    import('../features/trading/Trading'),
    import('../app/routes/MarketRoutes'),
    import('../app/routes/MarketReplay'),
    import('../app/routes/OptionsMarketRoute'),
    import('../app/routes/PortfolioRiskRoute'),
    import('../app/routes/RadarRoute'),
    import('../app/routes/ResearchRoutes'),
    import('../app/routes/BacktestRoute'),
    import('../app/routes/OperationsRoutes'),
    import('../features/research/FactorCatalog'),
    import('../features/research/fixtureAdapter'),
    import('../features/portfolio/PortfolioPage'),
    import('../features/portfolio/AccountWorkspace'),
    import('../features/portfolio/SubaccountControlCenter'),
    import('../features/portfolio/PortfolioStopBar'),
  ]);
});

afterEach(() => {
  cleanup();
  queryClient?.clear();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe('Wave 3 · 五类核心实体胶囊与渐进上下文小菜单', () => {
  it.each([
    ['TEST.B.XNYS', 'TEST.B', 'TEST.B'],
    ['TEST.B', 'TEST.B', 'TEST.B'],
    ['SPXW.INDEX', 'SPX', 'SPXW'],
    ['6E-20261218.CME', '6E-20261218', '6E-20261218'],
    ['3ABC.XNAS', '3ABC', '3ABC'],
    ['BTC-USD', 'BTC', 'BTC'],
    ['TEST.ZZ', 'TEST.ZZ', 'TEST.ZZ'],
  ])(
    'retains the correct root when navigating from %s',
    (symbol, cash, root) => {
      expect(buildSymbolDestinationHref('radar', symbol, '')).toBe(
        `/market/radar?symbol=${cash}`,
      );
      expect(buildSymbolDestinationHref('coverage', symbol, '')).toBe(
        `/market/coverage?symbol=${cash}`,
      );
      expect(buildSymbolDestinationHref('heatmap', symbol, '')).toBe(
        `/options/heatmap?root=${root}`,
      );
    },
  );

  it('supports bare ticker and full InstrumentId in SymbolBadge with all 10 destinations, live strategy backtest fix, and keyboard navigation', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(Response.json({ subject: 'anonymous', products: [] })),
      ),
    );

    expect(buildSymbolDestinationHref('backtest', 'AAPL.XNAS', '')).toBe(
      '/backtests?instrument=AAPL.XNAS&view=strategy',
    );
    expect(buildSymbolDestinationHref('radar', 'AAPL.XNAS', '')).toBe(
      '/market/radar?symbol=AAPL',
    );
    expect(buildSymbolDestinationHref('heatmap', 'NVDA', '')).toBe(
      '/options/heatmap?root=NVDA',
    );

    mountWithRouter(
      '/portfolio',
      <MarketSession>
        <SymbolSession replay={false}>
          <SymbolBadge instrument="NVDA" />
          <SymbolBadge instrument="AAPL.XNAS" />
        </SymbolSession>
      </MarketSession>,
    );

    const nvdaLink = screen.getByRole('link', { name: 'NVDA' });
    expect(nvdaLink).toHaveAttribute(
      'href',
      '/dashboard?instrument=NVDA.XNAS#market-chart',
    );

    const trigger = screen.getByRole('button', { name: 'NVDA 快捷操作' });
    await user.click(trigger);

    const menu = screen.getByLabelText('NVDA 快捷操作', { selector: 'div' });
    const links = within(menu).getAllByRole('link');
    expect(links).toHaveLength(10);
    expect(
      within(menu).getByRole('link', { name: 'K 线主面板' }),
    ).toHaveAttribute('href', '/dashboard?instrument=NVDA.XNAS#market-chart');
    expect(
      within(menu).getByRole('link', { name: '交易盯盘' }),
    ).toHaveAttribute('href', '/trading?instrument=NVDA.XNAS');
    expect(
      within(menu).getByRole('link', { name: '市场雷达' }),
    ).toHaveAttribute('href', '/market/radar?symbol=NVDA');
    expect(
      within(menu).getByRole('link', { name: '分钟空洞图' }),
    ).toHaveAttribute('href', '/market/coverage?symbol=NVDA');
    expect(
      within(menu).getByRole('link', { name: '期权流水' }),
    ).toHaveAttribute('href', '/options/flow?instrument=NVDA.XNAS');
    expect(
      within(menu).getByRole('link', { name: 'GEX 敞口' }),
    ).toHaveAttribute('href', '/options/exposure?instrument=NVDA.XNAS');
    expect(
      within(menu).getByRole('link', { name: '期权热力图' }),
    ).toHaveAttribute('href', '/options/heatmap?root=NVDA');
    expect(
      within(menu).getByRole('link', { name: '0DTE 持仓对比' }),
    ).toHaveAttribute('href', '/options/interest?instrument=NVDA.XNAS');
    expect(
      within(menu).getByRole('link', { name: '准备回测' }),
    ).toHaveAttribute('href', '/backtests?instrument=NVDA.XNAS&view=strategy');
    expect(
      within(menu).getByRole('link', { name: '写入复盘日志' }),
    ).toHaveAttribute(
      'href',
      '/review-journal?kind=market&reference=NVDA.XNAS',
    );

    // Keyboard navigation: ArrowDown / ArrowUp / End / Home / Escape
    const items = Array.from(
      menu.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]'),
    );
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(items[1]).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'End' });
    expect(items[items.length - 1]).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'Home' });
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(items[items.length - 1]).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(
      screen.queryByLabelText('NVDA 快捷操作', { selector: 'div' }),
    ).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('parses versioned ObjectRefs & strategy refs and navigates ObjectRefCapsule / StrategyRefCapsule popovers via keyboard', async () => {
    const user = userEvent.setup();
    expect(parseDependencyObjectRef('factor.close_return@1.0.0')).toEqual({
      kind: 'factor_definition',
      id: 'factor.close_return',
      version: '1.0.0',
      digest: '',
    });
    expect(
      parseStrategyRefString(
        'paper:orb_intraday@v1.0.0',
        'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
      ),
    ).toMatchObject({
      id: 'orb_intraday',
      version: 'v1.0.0',
      isPaper: true,
    });
    expect(
      strategyRefVerificationHref('paper:orb_intraday@v1.0.0', {
        digest:
          'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
      }),
    ).toContain('library=paper');
    expect(
      subaccountPrepareBindHref({
        strategyId: 'momentum_orb',
        version: 'v2',
        digest: 'sha256:abcd1234',
      }),
    ).toBe(
      '/portfolio?portfolio=subaccounts&tab=bind&bind_strategy=momentum_orb&bind_version=v2&bind_digest=abcd1234',
    );
    expect(
      reviewJournalPrefillHref({
        kind: 'run',
        reference: 'run-77',
        instrument: 'AAPL.XNAS',
      }),
    ).toBe('/review-journal?kind=run&reference=run-77&instrument=AAPL.XNAS');

    mountWithRouter(
      '/strategies',
      <div>
        <ObjectRefCapsule
          objectRef={{
            kind: 'factor_definition',
            id: 'factor.close_return',
            version: '1.0.0',
            digest: 'sha256:112233445566',
          }}
          replay
        />
        <StrategyRefCapsule
          strategyRef="momentum_orb@v2"
          digest="cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
        />
      </div>,
    );

    const factorTrigger = screen.getByRole('button', {
      name: /factor\.close_return@1\.0\.0.*投研对象操作/,
    });
    await user.click(factorTrigger);
    const factorPopover = screen.getByLabelText(
      /factor\.close_return@1\.0\.0.*投研对象操作/,
      { selector: 'div' },
    );
    expect(
      within(factorPopover).getByRole('link', { name: '在因子工作台打开 ↗' }),
    ).toHaveAttribute(
      'href',
      expect.stringContaining(
        '/factors?research=replay&ref_kind=factor_definition',
      ),
    );
    await user.keyboard('{Escape}');
    expect(factorTrigger).toHaveFocus();

    const stratTrigger = screen.getByRole('button', {
      name: 'momentum_orb@v2 策略版本操作',
    });
    await user.click(stratTrigger);
    const stratPopover = screen.getByLabelText('momentum_orb@v2 策略版本操作', {
      selector: 'div',
    });
    expect(
      within(stratPopover).getByRole('link', { name: '核验日线策略详情 ↗' }),
    ).toHaveAttribute('href', '/strategies/momentum_orb?version=v2');
    expect(
      within(stratPopover).getByRole('link', { name: '去子账户准备绑定 ↗' }),
    ).toHaveAttribute(
      'href',
      expect.stringContaining(
        '/portfolio?portfolio=subaccounts&tab=bind&bind_strategy=momentum_orb',
      ),
    );
  });
});

describe('Wave 3 · 投研证据链深链自动聚焦、资料卡血缘与复盘零存储泄漏预填', () => {
  it('distinguishes an unlinked catalog from incomplete and ambiguous references', () => {
    const params = new URLSearchParams('library=studies');
    expect(requestedObjectRef(params)).toBeUndefined();
    params.set('ref_id', 'alpha');
    expect(requestedObjectRef(params)).toBeNull();
    params.set('ref_kind', 'study_plan');
    params.set('ref_version', 'v2');
    expect(requestedObjectRef(params)?.version).toBe('v2');
    params.append('ref_version', 'v1');
    expect(requestedObjectRef(params)).toBeNull();
    params.set('ref_version', 'v2');
    params.set('ref_digest', ' ');
    expect(requestedObjectRef(params)).toBeNull();
  });

  function mockResearchReplay() {
    vi.stubGlobal(
      'fetch',
      vi.fn((req: Request) => {
        const url = new URL(req.url);
        if (url.pathname === '/api/v1/system/status')
          return Promise.resolve(Response.json({}, { status: 503 }));
        if (url.pathname === '/api/v1/backtests/sample')
          return Promise.resolve(Response.json({}, { status: 404 }));
        return Promise.resolve(Response.json({}, { status: 404 }));
      }),
    );
  }

  it('auto-selects the target factor on /factors via URL ObjectRef params', async () => {
    mockResearchReplay();
    mountWithRouter(
      '/factors?research=replay&ref_kind=factor_definition&ref_id=research.synthetic-reversal&ref_version=1.0.0',
    );
    expect(
      await screen.findByText(
        '对最近 5 个会话的收盘收益率取负，形成反转研究得分。',
      ),
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'research.synthetic-reversal@1.0.0' }),
    ).toBeVisible();
  });

  it('auto-selects the strategy on /strategies and exposes dependency capsules via URL ObjectRef params', async () => {
    mockResearchReplay();
    const user = userEvent.setup();
    mountWithRouter(
      '/strategies?research=replay&ref_kind=strategy_template&ref_id=example.equity-top-five&ref_version=1.0.0',
    );
    const strategySelect = await screen.findByLabelText('登记版本');
    expect(strategySelect).toHaveValue('example.equity-top-five@1.0.0');
    await user.click(screen.getByRole('button', { name: '预览登记版本' }));
    const preview = within(
      await screen.findByRole('region', { name: '编译预览' }),
    );
    expect(preview.getByText('日线动量前五等权')).toBeVisible();
    // Dependency capsule in PlanPreview
    expect(
      screen.getByRole('link', { name: 'factor.close_return@1.0.0' }),
    ).toHaveAttribute(
      'href',
      expect.stringContaining(
        '/factors?research=replay&ref_kind=factor_definition&ref_id=factor.close_return',
      ),
    );
    // Subaccount prepare-bind jump
    const bindLinks = screen.getAllByRole('link', {
      name: '去子账户准备绑定 ↗',
    });
    expect(bindLinks.length).toBeGreaterThan(0);
    expect(bindLinks[0]).toHaveAttribute(
      'href',
      expect.stringContaining('bind_strategy=example.equity-top-five'),
    );
  });

  it('does not preselect a same-name factor or strategy when the linked version is missing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json({}, { status: 404 }))),
    );
    const factorView = mountWithRouter(
      '/factors?research=replay&ref_kind=factor_definition&ref_id=research.synthetic-reversal&ref_version=9.0.0',
    );
    expect(await screen.findByText(/未找到链接中的因子版本/)).toBeVisible();
    expect(
      screen.queryByText('对最近 5 个会话的收盘收益率取负，形成反转研究得分。'),
    ).toBeNull();
    factorView.unmount();
    mountWithRouter(
      '/strategies?research=replay&ref_kind=strategy_template&ref_id=example.equity-top-five&ref_version=9.0.0',
    );
    const strategySelect = await screen.findByLabelText('登记版本');
    expect(strategySelect).toHaveValue('');
    const preview = screen.getByRole('button', { name: '预览登记版本' });
    expect(preview).toBeDisabled();
    fireEvent.change(strategySelect, {
      target: { value: 'example.equity-top-five@1.0.0' },
    });
    expect(preview).toBeEnabled();
  });

  it('rejects a stale strategy digest even when the registered version exists', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json({}, { status: 404 }))),
    );
    mountWithRouter(
      '/strategies?research=replay&ref_kind=strategy_template&ref_id=example.equity-top-five&ref_version=1.0.0&ref_digest=sha256:' +
        '0'.repeat(64),
    );
    expect(await screen.findByLabelText('登记版本')).toHaveValue('');
    expect(screen.getByRole('button', { name: '预览登记版本' })).toBeDisabled();
  });

  function prepareRun() {
    sessionStorage.setItem(
      'fertile.fixture-strategy-runs.v1',
      JSON.stringify([
        {
          id: 'fixture-1',
          key: 'idem-key-1',
          created: Date.now() - 10_000,
          request: {
            revision: {
              id: 'example.equity-momentum',
              version: '1.0.0',
              contentSha256:
                '605b4867eda1d9f5116f3f981ebb403cc40d4e250ab0ba2111719a6573e1922a',
            },
            datasetId: 'fixture.us-equity-daily@1.0.0',
            start: '2024-03-04',
            end: '2024-03-16',
          },
        },
      ]),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json({}, { status: 404 }))),
    );
  }

  it('auto-focuses target backtest run and exposes 1-click K-line overlay & review prefill actions on /backtests?view=strategy', async () => {
    prepareRun();
    mountWithRouter(
      '/backtests?research=replay&view=strategy&ref_kind=backtest_run&ref_id=fixture-1&ref_version=1.0.0',
    );

    expect(
      await screen.findByRole('heading', { name: '配置作业 fixture-1' }),
    ).toBeVisible();
    const overlayLink = await screen.findByRole('link', {
      name: '在行情终端 K 线叠加成交 ↗',
    });
    expect(overlayLink).toHaveAttribute(
      'href',
      expect.stringContaining('backtest_job=fixture-1'),
    );
    const reviewLink = screen.getByRole('link', {
      name: '带参预填写入复盘日志 ↗',
    });
    expect(reviewLink).toHaveAttribute(
      'href',
      expect.stringContaining('/review-journal?kind=run&reference=fixture-1'),
    );
  });

  it('does not select a backtest by strategy name when its revision is missing', async () => {
    prepareRun();
    const staleLink = mountWithRouter(
      '/backtests?research=replay&view=strategy&ref_kind=strategy_template&ref_id=example.equity-momentum&ref_version=9.0.0',
    );
    const listed = await screen.findByRole('link', { name: 'fixture-1' });
    expect(listed).not.toHaveAttribute('aria-current');
    expect(
      screen.queryByRole('heading', { name: '配置作业 fixture-1' }),
    ).toBeNull();
    staleLink.unmount();
  });

  it('exposes card lineage and study-plan jump in LibrarySummaryPanel with zero Web Storage writes', async () => {
    const user = userEvent.setup();
    const onOpenEntry = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn((req: Request) => {
        const url = new URL(req.url);
        if (url.pathname === '/api/v1/research/library/summary') {
          return Promise.resolve(
            Response.json({
              version: 2,
              as_of: '2026-11-19T00:00:00Z',
              published_at: '2026-11-19T01:00:00Z',
              document_count: 1,
              table_count: 0,
              card_count: 1,
              source_count: 1,
              documents: [],
              tables: [],
              sources: [],
              cards: [
                {
                  research_id: 'card-alpha-1',
                  version: 2,
                  template: 'prediction-audit-v1',
                  hypothesis: '合成截面动量卡假设',
                  card_digest: 'sha256:abcdef0123456789',
                  study_ready: true,
                  documents: ['doc-1'],
                  tables: [],
                },
              ],
            }),
          );
        }
        if (url.pathname === '/api/v1/research/catalog') {
          return Promise.resolve(Response.json({ items: [] }));
        }
        if (url.pathname === '/api/v1/research/lineage') {
          return Promise.resolve(Response.json({}, { status: 404 }));
        }
        return Promise.resolve(Response.json({}, { status: 404 }));
      }),
    );

    mountWithRouter(
      '/research-library?summary=1',
      <LibrarySummaryPanel onOpenEntry={onOpenEntry} />,
    );

    expect(await screen.findByText('合成截面动量卡假设')).toBeVisible();
    const studyJump = screen.getByRole('link', { name: '跳至研究计划 ↗' });
    expect(studyJump).toHaveAttribute(
      'href',
      expect.stringContaining(
        '/strategies?library=studies&ref_kind=study_plan&ref_id=card-alpha-1',
      ),
    );

    await user.click(screen.getByRole('button', { name: '查看卡片血缘' }));
    const lineageRegion = screen.getByRole('region', {
      name: '研究对象全血缘与期权叠加',
    });
    expect(within(lineageRegion).getByText('投研证据链')).toBeVisible();
    expect(within(lineageRegion).getByText(/card-alpha-1@2/)).toBeVisible();
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  it.each([
    ['job', '9223372036854775806', '/backtests?job=9223372036854775806'],
    ['run', '901', '/backtests?run=901'],
    [
      'object',
      'factor_definition:test.momentum@1.0.0#sha256:' + 'a'.repeat(64),
      '/factors?ref_kind=factor_definition&ref_id=test.momentum&ref_version=1.0.0&ref_digest=sha256%3A' +
        'a'.repeat(64),
    ],
  ] as const)(
    'preserves the %s reference when saving locally',
    async (kind, reference, href) => {
      const user = userEvent.setup();
      mountWithRouter(
        reviewJournalPrefillHref({ kind, reference, title: '合成引用' }),
        <ReviewJournal />,
      );
      expect(localStorage.length).toBe(0);
      const form = within(screen.getByRole('form', { name: '新增复盘' }));
      await user.type(form.getByLabelText('复盘内容'), '本地复盘');
      await user.click(form.getByRole('button', { name: '保存复盘' }));
      expect(screen.getByRole('link', { name: reference })).toHaveAttribute(
        'href',
        href,
      );
    },
  );

  it('sends exactly one SHA-256 prefix and omits genuinely absent digests', async () => {
    const sent: (string | null)[] = [];
    vi.stubGlobal('fetch', async (request: Request) => {
      sent.push(new URL(request.url).searchParams.get('digest'));
      return Response.json({}, { status: 409 });
    });
    for (const digest of ['a'.repeat(64), 'sha256:' + 'a'.repeat(64), '']) {
      await expect(
        readResearchLineage({
          kind: 'study_plan',
          id: 'example',
          version: 'v1',
          digest,
        }),
      ).rejects.toThrow();
    }
    expect(sent).toEqual([
      'sha256:' + 'a'.repeat(64),
      'sha256:' + 'a'.repeat(64),
      null,
    ]);
  });

  it('prefills ReviewJournal from URL query params without writing Web Storage until save and renders SymbolBadge on market refs', async () => {
    const user = userEvent.setup();
    mountWithRouter(
      '/review-journal?run=run-9001&instrument=NVDA&title=合成回测复盘记录',
      <ReviewJournal />,
    );

    const form = within(screen.getByRole('form', { name: '新增复盘' }));
    expect(form.getByLabelText('标题')).toHaveValue('合成回测复盘记录');
    expect(form.getByLabelText('关联类型')).toHaveValue('run');
    expect(form.getByLabelText('回测 Run ID')).toHaveValue('run-9001');
    // Zero Web Storage writes before explicit user save
    expect(localStorage.length + sessionStorage.length).toBe(0);

    // Switch to market reference, which carries over ?instrument=NVDA
    await user.selectOptions(form.getByLabelText('关联类型'), 'market');
    expect(form.getByLabelText('标的 ID')).toHaveValue('NVDA');
    await user.type(
      form.getByLabelText('快照时间（本地）'),
      '2026-11-19T15:30',
    );
    await user.type(form.getByLabelText('复盘内容'), '盘后复盘验证');
    await user.click(form.getByRole('button', { name: '保存复盘' }));

    expect(localStorage.length).toBe(1);
    expect(screen.getByRole('button', { name: 'NVDA 快捷操作' })).toBeVisible();
  });
});

describe('Wave 3 · 子账户策略绑定下拉、权限门控、四步安全确认流与双层风控双向互跳', () => {
  const approvals = '/api/v1/strategy-lab/account-strategies';
  function mountSubaccounts(
    url: string,
    products: string[],
    status = 200,
    extras: unknown[] = [],
  ) {
    const requestedPaths: string[] = [];
    const writes: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (req: Request) => {
        const u = new URL(req.url);
        requestedPaths.push(u.pathname);
        if (req.method !== 'GET') writes.push(u.pathname);
        if (u.pathname === approvals)
          return Response.json(
            {
              schema: 'account-strategies.v1',
              strategies: [
                ...extras,
                {
                  strategy_id: 'alpha.breakout',
                  strategy_version: '2.1.0',
                  strategy_digest: '12'.repeat(32),
                  title: '日线突破二号',
                  instrument: 'ALPHA.XNYS',
                  inputs: ['ALPHA.XNYS'],
                  kind: 'declaration',
                  frequency: '1d',
                  holding_bars: 5,
                },
                {
                  strategy_id: 'paper.orb_live',
                  strategy_version: '1.2.0',
                  strategy_digest: '34'.repeat(32),
                  title: 'Paper 分钟突破',
                  instrument: 'BETA.XNAS',
                  inputs: ['BETA.XNAS'],
                  kind: 'minute',
                  frequency: '1m',
                  holding_bars: null,
                },
              ],
              receipts: [],
            },
            { status },
          );
        if (u.pathname === '/api/v1/me/capabilities') {
          return Response.json({
            subject: 'admin',
            products,
            csrf_token: 'csrf-wave3',
          });
        }
        if (u.pathname === '/api/v1/system/status')
          return Response.json({}, { status: 503 });
        if (u.pathname === '/api/v1/backtests/sample')
          return Response.json({}, { status: 404 });
        if (u.pathname === '/api/v1/accounts/subaccounts')
          return Response.json(syntheticSubaccountOverview);
        if (u.pathname.startsWith('/api/v1/accounts/subaccounts/')) {
          const accountId = decodeURIComponent(u.pathname.split('/')[5]);
          return Response.json(
            syntheticSubaccountDetails[accountId] ?? {
              error: { code: 'not_found' },
            },
            { status: syntheticSubaccountDetails[accountId] ? 200 : 404 },
          );
        }
        if (u.pathname === '/api/v1/strategies') {
          return Response.json({
            items: [
              {
                id: 'alpha.breakout',
                version: '2.1.0',
                title: '日线突破二号',
                content_sha256:
                  '1212121212121212121212121212121212121212121212121212121212121212',
              },
            ],
          });
        }
        if (u.pathname === '/api/v1/paper-strategies') {
          return Response.json({
            items: [
              {
                id: 'paper.orb_live',
                version: '1.2.0',
                title: 'Paper 分钟突破',
                content_sha256:
                  '3434343434343434343434343434343434343434343434343434343434343434',
              },
            ],
          });
        }
        if (u.pathname === '/api/v1/portfolio') {
          return Response.json({
            state: 'ready',
            accounts: [],
            positions: [],
            totals: {
              currency: 'USD',
              net_liquidation: '100000.00',
              cash: '20000.00',
              unrealized_pnl: '0.00',
              realized_pnl: '0.00',
            },
          });
        }
        return Response.json({}, { status: 404 });
      }),
    );

    const view = mountWithRouter(url);
    return { requestedPaths, writes, view };
  }

  it('never fires /api/v1/strategies when session holds only portfolio capability', async () => {
    const user = userEvent.setup();
    const { requestedPaths } = mountSubaccounts(
      '/portfolio?portfolio=subaccounts&tab=bind',
      ['portfolio'],
      404,
    );

    await waitFor(() =>
      expect(requestedPaths).toContain('/api/v1/accounts/subaccounts'),
    );
    expect(
      await screen.findByRole('region', { name: '策略与版本化风控绑定表单' }),
    ).toBeVisible();
    expect(
      await screen.findByText('尚未核验账户策略，不能新增绑定或换绑。'),
    ).toBeVisible();
    expect(requestedPaths).toContain(approvals);
    expect(screen.queryByLabelText('从已登记策略选择')).toBeNull();
    expect(requestedPaths).not.toContain('/api/v1/strategies');
    expect(requestedPaths).not.toContain('/api/v1/paper-strategies');

    // Top 3-level stop bar and Chain 2 CausalLineageBar are present
    expect(
      screen.getByRole('region', { name: '资金风控与五桶归因脉络' }),
    ).toBeVisible();
    await user.click(
      screen.getByRole('button', { name: '3. 配置 / 信号 / 委托三分离控制' }),
    );
    expect(screen.getByText('① 预检摘要')).toBeVisible();
    expect(screen.getByText('④ 504 超时恢复')).toBeVisible();
  });

  it('keeps an approved account digest on a binding link but not on Paper file verification', async () => {
    const key = '34'.repeat(32);
    mountWithRouter(
      '/portfolio',
      <StrategyRefCapsule
        paper
        strategyRef="paper.orb_live@1.2.0"
        approvedPlanDigest={key}
      />,
    );
    const name = 'paper.orb_live@1.2.0 策略版本操作';
    await userEvent.setup().click(screen.getByRole('button', { name }));
    const menu = within(screen.getByLabelText(name, { selector: 'div' }));
    expect(
      menu.getByRole('link', { name: '去子账户准备绑定 ↗' }),
    ).toHaveAttribute('href', expect.stringContaining('bind_digest=' + key));
    expect(
      menu
        .getByRole('link', { name: '核验 Paper 分钟策略 ↗' })
        .getAttribute('href'),
    ).not.toContain(key);
  });

  it('uses a Paper URL only as a version filter, allowing an explicit choice among approved plans', async () => {
    const url = subaccountPrepareBindHref({
      paper: true,
      strategyId: 'paper.orb_live',
      version: '1.2.0',
      digest: 'ff'.repeat(32),
    });
    expect(url).toContain('bind_kind=paper');
    expect(url).not.toContain('bind_digest');
    const candidate = {
      strategy_id: 'paper.orb_live',
      strategy_version: '1.2.0',
      strategy_digest: '67'.repeat(32),
      title: '第二个运行方案',
      instrument: 'DELTA.XNAS',
      inputs: ['DELTA.XNAS', 'BETA.XNAS'],
      kind: 'minute',
      frequency: '1m',
      holding_bars: null,
    };
    // Old Paper links included a file digest. It must never select a plan.
    const { writes } = mountSubaccounts(
      url + '&bind_digest=' + '34'.repeat(32),
      ['portfolio', 'strategy_research'],
      200,
      [
        candidate,
        {
          ...candidate,
          strategy_version: '1.2.1',
          strategy_digest: '89'.repeat(32),
        },
        {
          ...candidate,
          inputs: ['DELTA.XNAS', 'VIX.INDEX'],
          strategy_digest: 'cd'.repeat(32),
        },
      ],
    );
    const form = within(
      await screen.findByRole('region', { name: '策略与版本化风控绑定表单' }),
    );
    const select = await form.findByLabelText('从已登记策略选择');
    await within(select).findByRole('option', { name: /第二个运行方案/ });
    expect(within(select).getAllByRole('option')).toHaveLength(3);
    expect(select).toHaveValue('');
    expect(form.getByLabelText('策略内容摘要')).toHaveValue('');
    await userEvent
      .setup()
      .selectOptions(
        select,
        'paper.orb_live@v1.2.0#' + candidate.strategy_digest,
      );
    expect(form.getByLabelText('策略内容摘要')).toHaveValue(
      candidate.strategy_digest,
    );
    expect(within(select).getAllByRole('option')).toHaveLength(3);
    expect(writes).toEqual([]);
  });

  it('keeps the Paper request unselected if only other versions are approved', async () => {
    const { writes } = mountSubaccounts(
      subaccountPrepareBindHref({
        paper: true,
        strategyId: 'paper.orb_live',
        version: '2.0.0',
      }),
      ['portfolio', 'strategy_research'],
    );
    const form = within(
      await screen.findByRole('region', { name: '策略与版本化风控绑定表单' }),
    );
    expect(await form.findByText(/暂无可绑定的已批准方案/)).toBeVisible();
    expect(form.getByLabelText('从已登记策略选择')).toBeDisabled();
    await userEvent
      .setup()
      .click(form.getByRole('button', { name: '查看全部已批准方案' }));
    expect(form.getByLabelText('从已登记策略选择')).toHaveValue('');
    expect(form.getByLabelText('从已登记策略选择')).toBeEnabled();
    expect(writes).toEqual([]);
  });

  it('uses exact catalog identity for Paper binding and reverses only the ledger separator', async () => {
    const user = userEvent.setup();
    mountSubaccounts('/portfolio?portfolio=subaccounts&tab=bind', [
      'portfolio',
      'strategy_research',
    ]);
    const form = within(
      await screen.findByRole('region', { name: '策略与版本化风控绑定表单' }),
    );
    const select = await form.findByLabelText('从已登记策略选择');
    await within(select).findByRole('option', { name: /Paper 分钟突破/ });
    await user.selectOptions(
      select,
      'paper.orb_live@v1.2.0#' + '34'.repeat(32),
    );
    expect(form.getByLabelText('策略标识')).toHaveValue('paper.orb_live');
    expect(form.getByLabelText('策略版本')).toHaveValue('1.2.0');
    expect(form.getByLabelText('策略内容摘要')).toHaveValue('34'.repeat(32));
    expect(
      strategyRefVerificationHref(boundStrategyRef('test.daily@v1.0.0')),
    ).toBe('/strategies/test.daily?version=1.0.0');
    const paper = strategyRefVerificationHref(
      boundStrategyRef('test.minute@vv1.0.0'),
      { forcePaper: true },
    );
    expect(paper).toContain('paper_version=v1.0.0');
    expect(paper).toContain('ref_version=v1.0.0');
  });

  it('auto-populates version and 64-char SHA-256 digest from registered strategy selector when strategy_research is also granted, without auto-enabling execution', async () => {
    const user = userEvent.setup();
    const { requestedPaths } = mountSubaccounts(
      '/portfolio?portfolio=subaccounts&bind_strategy=prefill.strat&bind_version=1.0.0',
      ['portfolio', 'strategy_research'],
    );

    await waitFor(() =>
      expect(requestedPaths).toContain('/api/v1/accounts/subaccounts'),
    );
    const form = within(
      await screen.findByRole('region', { name: '策略与版本化风控绑定表单' }),
    );
    expect(form.getByLabelText('策略标识')).toHaveValue('prefill.strat');
    expect(form.getByLabelText('策略版本')).toHaveValue('1.0.0');

    const selector = await form.findByLabelText('从已登记策略选择');
    await waitFor(() =>
      expect(within(selector).getAllByRole('option').length).toBeGreaterThan(2),
    );
    expect(selector).toHaveValue('');
    expect(form.getByLabelText('策略内容摘要')).toHaveValue('');
    expect(form.getByText(/指定版本或摘要未获核验/)).toBeVisible();
    expect(form.getByRole('button', { name: /预检校验/ })).toBeDisabled();
    expect(form.getByRole('button', { name: '确认保存绑定' })).toBeDisabled();
    expect(requestedPaths.filter((x) => x === approvals)).toHaveLength(1);
    expect(requestedPaths).not.toContain('/api/v1/strategies');
    // Only the historical lineage capsule may consult the Paper directory.
    expect(requestedPaths).toContain('/api/v1/paper-strategies');

    await user.selectOptions(
      selector,
      'alpha.breakout@v2.1.0#' + '12'.repeat(32),
    );
    expect(form.getByLabelText('策略标识')).toHaveValue('alpha.breakout');
    expect(form.getByLabelText('策略版本')).toHaveValue('2.1.0');
    expect(form.getByLabelText('策略内容摘要')).toHaveValue(
      '1212121212121212121212121212121212121212121212121212121212121212',
    );
    // No POST write fired automatically on URL prefill or dropdown selection
    expect(
      requestedPaths.filter(
        (p) => p.includes('/binding') || p.includes('/execution'),
      ),
    ).toHaveLength(0);
  });

  it.each([404, 503])(
    'never offers legacy entries or enables orders after approval read returns %s, but still permits shutdown',
    async (status) => {
      const user = userEvent.setup();
      const { requestedPaths, writes } = mountSubaccounts(
        '/portfolio?portfolio=subaccounts&tab=bind&bind_strategy=paper.orb_live&bind_version=1.2.0&bind_digest=' +
          '34'.repeat(32),
        ['portfolio', 'strategy_research'],
        status,
      );
      const form = within(
        await screen.findByRole('region', { name: '策略与版本化风控绑定表单' }),
      );
      expect(
        await form.findByText('尚未核验账户策略，不能新增绑定或换绑。'),
      ).toBeVisible();
      expect(form.queryByLabelText('从已登记策略选择')).toBeNull();
      expect(form.getByLabelText('策略内容摘要')).toHaveValue('');
      expect(form.getByRole('button', { name: /预检校验/ })).toBeDisabled();
      expect(form.getByRole('button', { name: '确认保存绑定' })).toBeDisabled();
      await user.click(
        screen.getByRole('button', { name: '3. 配置 / 信号 / 委托三分离控制' }),
      );
      expect(screen.getByRole('button', { name: /确认切换为/ })).toBeEnabled();
      await user.click(
        screen.getByRole('button', { name: /开启委托（需核对预检摘要）/ }),
      );
      expect(screen.getByText(/不能开启委托。/)).toBeVisible();
      expect(
        screen.getByRole('button', { name: '核对预检摘要并确认开启委托' }),
      ).toBeDisabled();
      expect(requestedPaths.filter((x) => x === approvals)).toHaveLength(1);
      expect(requestedPaths).not.toContain('/api/v1/strategies');
      expect(writes).toEqual([]);
    },
  );

  it('links blocked pre-order risk audit rows back to subaccount binding & risk adjustment view', async () => {
    mountSubaccounts('/portfolio/risk?view=preorder', ['portfolio']);

    expect(
      await screen.findByRole('region', { name: '资金风控与五桶归因脉络' }),
    ).toBeVisible();
    const adjustLinks = await screen.findAllByRole('link', {
      name: /调整.*风控 ↗/,
    });
    expect(adjustLinks.length).toBeGreaterThan(0);
    expect(adjustLinks[0]).toHaveAttribute(
      'href',
      expect.stringContaining('/portfolio?portfolio=subaccounts'),
    );
  });
});

describe('Wave 3 · 期权链点击免手填 ConId、VenueDepth 自定义标的、/trading K 线切换与告警紧凑表格', () => {
  const syntheticAccess = {
    source: 'ibkr',
    product: 'opra',
    license: 'synthetic',
    display_live: true,
    record_local: false,
    derive_non_display: true,
    backup_personal_drive: false,
  };

  it('selects option contract directly from Chain on live /options/exposure without manually typing ConId', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn((req: Request) => {
        const u = new URL(req.url);
        if (u.pathname === '/api/v1/me/capabilities') {
          return Promise.resolve(
            Response.json({
              subject: 'admin',
              products: ['restricted_market_data'],
              csrf_token: 'csrf-opt',
            }),
          );
        }
        if (u.pathname === '/api/v1/options/chain') {
          return Promise.resolve(
            Response.json({
              access: syntheticAccess,
              underlying_con_id: 265598,
              next_after_con_id: null,
              items: [
                {
                  con_id: 9001,
                  symbol: 'AAPL',
                  expiry: '2026-11-19',
                  multiplier: '100',
                  primary_exchange: 'CBOE',
                  right: 'call',
                  strike: '225.00',
                },
                {
                  con_id: 9002,
                  symbol: 'AAPL',
                  expiry: '2026-11-19',
                  multiplier: '100',
                  primary_exchange: 'CBOE',
                  right: 'put',
                  strike: '220.00',
                },
              ],
            }),
          );
        }
        return Promise.resolve(Response.json({}, { status: 404 }));
      }),
    );

    const exposureView = mountWithRouter(
      '/options/exposure?instrument=AAPL.XNAS',
    );
    const chainRegion = await screen.findByRole('region', { name: '期权链' });
    // Pre-filled AAPL ConId 265598 from ?instrument=AAPL.XNAS without typing ConId!
    await user.click(
      within(chainRegion).getByRole('button', { name: '读取期权链' }),
    );
    const pick9002 = await within(chainRegion).findByRole('button', {
      name: '选择流水合约 9002',
    });
    await user.click(pick9002);
    expect(
      within(chainRegion).getByRole('button', { name: '选择流水合约 9002' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('link', { name: '查看该合约期权流水 ↗' }),
    ).toHaveAttribute('href', '/options/flow?con_id=9002&instrument=AAPL.XNAS');
    exposureView.unmount();
  });

  it('allows custom ticker lookup beyond the 8 preset options in VenueDepth', async () => {
    const user = userEvent.setup();
    const requestedSymbols: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((req: Request) => {
        const u = new URL(req.url);
        if (u.pathname === '/api/v1/market/depth') {
          const sym = u.searchParams.get('symbol') ?? '';
          requestedSymbols.push(sym);
          return Promise.resolve(
            Response.json({
              access: { ...syntheticAccess, product: 'nasdaq-totalview' },
              symbol: sym,
              venue: 'XNAS',
              state: 'inactive',
              received_at: null,
              market_data_type: null,
              permissions: {
                equity_l1_confirmed: true,
                totalview_confirmed: true,
                eds_confirmed: true,
              },
              requested_rows: 5,
              returned_rows: 0,
              bids: [],
              asks: [],
            }),
          );
        }
        return Promise.resolve(Response.json({}, { status: 404 }));
      }),
    );

    mountWithRouter(
      '/options/exposure',
      <VenueDepth initialInstrument="PLTR.XNAS" />,
    );

    const quickLoad = screen.getByRole('button', {
      name: '读取关联标的 PLTR 场所深度',
    });
    await user.click(quickLoad);
    await waitFor(() => expect(requestedSymbols).toContain('PLTR'));

    const customInput = screen.getByLabelText('自定义深度标的代号');
    await user.clear(customInput);
    await user.type(customInput, 'smci');
    await user.click(screen.getByRole('button', { name: '查询该标的深度' }));
    await waitFor(() => expect(requestedSymbols).toContain('SMCI'));
  });

  it('toggles between pure book/prints and compact K-line + book/prints on /trading', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json({}, { status: 404 }))),
    );

    mountWithRouter('/trading?market=replay');
    expect(await screen.findByRole('heading', { name: '交易' })).toBeVisible();
    const pureBtn = await screen.findByRole('button', { name: '纯盘口逐笔' });
    const withChartBtn = screen.getByRole('button', {
      name: 'K 线+盘口+逐笔',
    });
    expect(pureBtn).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.queryByRole('region', { name: '主 K 线与成交量' }),
    ).toBeNull();

    await user.click(withChartBtn);
    expect(withChartBtn).toHaveAttribute('aria-pressed', 'true');
    expect(
      await screen.findByRole('region', { name: '主 K 线与成交量' }),
    ).toBeVisible();
  });

  it('switches /alerts between card view and compact table view with investigation links, CausalLineageBar, and actionable unauthorized guidance', async () => {
    const user = userEvent.setup();
    expect(alertInvestigationLinks('option_premium_spike')[0]).toEqual({
      label: '调查期权流水 ↗',
      to: '/options/flow',
    });
    expect(alertInvestigationLinks('gamma_flip_touch')[0]).toEqual({
      label: '调查 GEX 关键位 ↗',
      to: '/options/exposure',
    });

    const fixture = createOperationsFixture();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json({}, { status: 404 }))),
    );
    const alertsView = mountWithRouter(
      '/alerts',
      <AppRoutes operations={fixture} />,
    );

    expect(
      await screen.findByRole('region', { name: '数据采集供给链' }),
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: '配置通知规则与静默 ↗' }),
    ).toHaveAttribute('href', '/settings/notifications');

    const tableBtn = await screen.findByRole('button', { name: '紧凑表格' });
    await user.click(tableBtn);
    expect(tableBtn).toHaveAttribute('aria-pressed', 'true');
    const table = screen.getByRole('table', { name: '告警事件列表' });
    expect(within(table).getByText('Nasdaq 盘口权限失败')).toBeVisible();
    expect(
      within(table).getAllByRole('link', { name: '查看源水位与恢复 ↗' })[0],
    ).toHaveAttribute('href', '/system');
    alertsView.unmount();

    // Expandable CausalLineageBar deep view
    const barView = mountWithRouter(
      '/system',
      <CausalLineageBar
        ariaLabel="测试因果条"
        chainName="测试因果链"
        upstream={{ stageLabel: '上游', title: '源头' }}
        focus={{ stageLabel: '当前', title: '焦点' }}
        downstream={{ stageLabel: '下游', title: '消费' }}
      >
        <p>按需展开的深度血缘明细</p>
      </CausalLineageBar>,
    );
    expect(screen.queryByText('按需展开的深度血缘明细')).toBeNull();
    await user.click(screen.getByRole('button', { name: '展开深度血缘' }));
    expect(screen.getByText('按需展开的深度血缘明细')).toBeVisible();
    barView.unmount();

    // Anonymous protected route shows actionable guidance links without unauthorized API fetches
    const anonCalls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((req: Request) => {
        const p = new URL(req.url).pathname;
        anonCalls.push(p);
        if (p === '/api/v1/me/capabilities') {
          return Promise.resolve(
            Response.json({ subject: 'anonymous', products: [] }),
          );
        }
        return Promise.resolve(Response.json({}, { status: 404 }));
      }),
    );
    mountWithRouter('/market/radar');
    expect(
      await screen.findByText('此页面需要 web 管理员会话。'),
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: '查看系统与源水位 ↗' }),
    ).toHaveAttribute('href', '/system');
    expect(
      screen.getByRole('link', { name: '切合成回放预览 ↗' }),
    ).toHaveAttribute('href', '/market/radar?market=replay');
    expect(anonCalls).not.toContain('/api/v1/market/radar');
  });
});
