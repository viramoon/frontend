import { useViewportTiers } from '../../hooks/useViewportTiers';
import { QueryClientContext } from '@tanstack/react-query';
import {
  lazy,
  Suspense,
  useContext,
  useState,
  useMemo,
  type ReactNode,
} from 'react';
import { ResearchLinks, type ResearchTarget } from '../../hooks/useStudyLink';
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useMatch,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import { RouteErrorBoundary } from '../../components/RouteErrorBoundary';
import type { OperationsAdapter } from '../../domain/operations';
import { webResearch } from '../../api/researchWeb';
import {
  SystemOverview,
  SystemStatusStrip,
} from '../../features/dashboard/Dashboard';
import {
  researchHref,
  type ResearchAdapter,
} from '../../domain/research/adapter';
import { useRunSubmission } from '../../features/research/useRunSubmission';
import { AdminProductAccess } from './AdminProductAccess';
import { AdminSession } from './AdminSession';
import { useAdminSession } from '../../hooks/useAdminProduct';
import { InstrumentSearch } from './InstrumentSearch';
import { MarketRoute } from './MarketRoutes';
import { MarketSession } from './MarketSession';
import { PortfolioRoute } from './PortfolioRoute';
import { ContextSubBar } from './ContextSubBar';
import {
  FirstScreenHealthDeck,
  useHealthDeckCollapsed,
} from './FirstScreenHealthDeck';
import { ResearchReplayRedirect } from './ResearchReplayRedirect';
import { RouteSkeleton } from './RouteSkeleton';
import { SessionCapsule } from './SessionCapsule';
import { SymbolSession } from './SymbolSession';
import { TerminalNavigation } from './TerminalNavigation';
import {
  routeIds,
  routeRegistry,
  showsSystemStatus,
  terminalHref,
  type RouteId,
} from './registry';

const loadResearchRoutes = () => import('./ResearchRoutes');
const StrategyWorkbench = lazy(() =>
  loadResearchRoutes().then(({ StrategyWorkbench }) => ({
    default: StrategyWorkbench,
  })),
);
const StrategyDetail = lazy(() =>
  loadResearchRoutes().then(({ StrategyDetail }) => ({
    default: StrategyDetail,
  })),
);
const FactorCatalog = lazy(() =>
  import('../../features/research/FactorCatalog').then(({ FactorCatalog }) => ({
    default: FactorCatalog,
  })),
);
const StrategyLab = lazy(() => import('../../features/research/StrategyLab'));
const BacktestRoute = lazy(() => import('./BacktestRoute'));

const loadOperationsRoutes = () => import('./OperationsRoutes');
const IntegrationsRoute = lazy(() =>
  loadOperationsRoutes().then(({ IntegrationsRoute }) => ({
    default: IntegrationsRoute,
  })),
);
const AlertsRoute = lazy(() =>
  loadOperationsRoutes().then(({ AlertsRoute }) => ({ default: AlertsRoute })),
);
const NotificationsRoute = lazy(() =>
  loadOperationsRoutes().then(({ NotificationsRoute }) => ({
    default: NotificationsRoute,
  })),
);
const SystemRoute = lazy(() =>
  loadOperationsRoutes().then(({ SystemRoute }) => ({ default: SystemRoute })),
);

const HeatmapRoute = lazy(() => import('./HeatmapRoute'));
const RadarRoute = lazy(() => import('./RadarRoute'));
const CoverageRoute = lazy(() => import('./CoverageRoute'));
const InterestRoute = lazy(() => import('./InterestRoute'));
const OptionsMarketRoute = lazy(() =>
  import('./OptionsMarketRoute').then(({ OptionsMarketRoute }) => ({
    default: OptionsMarketRoute,
  })),
);
const PortfolioRiskRoute = lazy(() =>
  import('./PortfolioRiskRoute').then(({ PortfolioRiskRoute }) => ({
    default: PortfolioRiskRoute,
  })),
);
const Trading = lazy(() =>
  import('../../features/trading/Trading').then(({ Trading }) => ({
    default: Trading,
  })),
);
const loadBlog = () => import('../../features/blog/Blog');
const Blog = lazy(() => loadBlog().then(({ Blog }) => ({ default: Blog })));
const BlogPost = lazy(() =>
  loadBlog().then(({ BlogPost }) => ({ default: BlogPost })),
);
const CalendarRoute = lazy(() =>
  import('./CalendarRoutes').then(({ CalendarRoute }) => ({
    default: CalendarRoute,
  })),
);

const MarketWorkspaceRoute = lazy(() => import('./MarketWorkspaceRoute'));

type TerminalProps = { operations?: OperationsAdapter; marketReplay: boolean };

const ReplayRoutes = lazy(async () => {
  const { fixtureResearch } = await import(
    '../../features/research/fixtureAdapter'
  );
  return {
    default: (props: TerminalProps) => (
      <TerminalRoutes {...props} research={fixtureResearch} guarded={false} />
    ),
  };
});

const ResearchLibraryPage = lazy(
  () => import('../../features/library/ResearchLibraryPage'),
);
const ReviewJournal = lazy(() =>
  import('../../features/review/ReviewJournal').then(({ ReviewJournal }) => ({
    default: ReviewJournal,
  })),
);

function useResearchSubmission(adapter: ResearchAdapter) {
  const { key } = useLocation();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useContext(QueryClientContext);
  function accept(run: string) {
    void queryClient?.invalidateQueries({
      queryKey: ['research', adapter.source, 'runs'],
    });
    void navigate(
      researchHref(
        `${routeRegistry.backtests.path}?run=${encodeURIComponent(run)}`,
        search,
      ),
    );
  }
  return useRunSubmission(adapter, accept, key);
}

function SessionProviders({ children }: { children: ReactNode }) {
  return (
    <AdminSession>
      <MarketSession>{children}</MarketSession>
    </AdminSession>
  );
}

function Workspace({
  children,
  expanded,
}: {
  children: ReactNode;
  expanded: boolean;
}) {
  const viewport = useViewportTiers();
  return (
    <main
      id="workspace"
      className="workspace"
      tabIndex={-1}
      data-wide-layout={expanded || undefined}
      {...viewport}
    >
      {children}
    </main>
  );
}

export function AppRoutes({
  research,
  operations,
  marketReplay = false,
}: {
  research?: ResearchAdapter;
  operations?: OperationsAdapter;
  marketReplay?: boolean;
} = {}) {
  const { pathname, search: query } = useLocation();
  const [search] = useSearchParams();
  const example =
    useMatch(routeRegistry.strategyDetail.path)?.params.id === 'example' &&
    !search.has('version');
  const fixtureRun =
    useMatch(routeRegistry.backtests.path) &&
    !search.has('job') &&
    /^fixture-[1-9]\d*$/.test(search.get('run') ?? '');
  const replay = search.get('research') === 'replay';
  const researchPage = /^\/(?:strategies|factors|backtests)(?:\/|$)/i.test(
    pathname,
  );
  const publicBlog = /^\/blog(?:\/|$)/i.test(pathname);
  const replayResearch =
    !publicBlog && !research && (replay || (marketReplay && researchPage));
  const actionReplay =
    marketReplay ||
    search.get('market') === 'replay' ||
    (researchPage && (replayResearch || research?.source === 'fixture'));
  const wideLayout =
    researchPage ||
    /^\/(?:dashboard|trading|workspace|portfolio|research-library|market\/(?:radar|coverage)|options|alerts|system)(?:\/|$)/i.test(
      pathname,
    );
  return (
    <SessionProviders>
      <SymbolSession replay={actionReplay}>
        <a className="skip-link" href="#workspace">
          跳至主要内容
        </a>
        <TerminalNavigation
          wideLayout={wideLayout}
          actions={
            <>
              {!publicBlog && <InstrumentSearch replay={actionReplay} />}
              <SessionCapsule
                replay={
                  actionReplay ||
                  search.get('portfolio') === 'replay' ||
                  search.get('calendar') === 'replay'
                }
              />
            </>
          }
        />
        {!publicBlog && (
          <SystemStatusStrip
            wideLayout={wideLayout}
            autoFetch={showsSystemStatus(pathname)}
            links={{
              systemHref: terminalHref(routeRegistry.system.path, query),
              alertsHref: terminalHref(routeRegistry.alerts.path, query),
              coverageHref: terminalHref(routeRegistry.coverage.path, query),
            }}
          />
        )}
        <Workspace expanded={wideLayout}>
          <ContextSubBar
            researchReplay={replayResearch || research?.source === 'fixture'}
          />
          <Suspense
            key={replayResearch ? 'replay' : 'live'}
            fallback={<RouteSkeleton />}
          >
            {!research && !replay && (example || fixtureRun) ? (
              <ResearchReplayRedirect />
            ) : replayResearch ? (
              <RouteErrorBoundary resetKey={pathname + query}>
                <ReplayRoutes
                  operations={operations}
                  marketReplay={marketReplay}
                />
              </RouteErrorBoundary>
            ) : (
              <TerminalRoutes
                key={research?.source ?? 'web'}
                research={research ?? webResearch}
                guarded={!research}
                operations={operations}
                marketReplay={marketReplay}
              />
            )}
          </Suspense>
        </Workspace>
      </SymbolSession>
    </SessionProviders>
  );
}

function DashboardPage({
  replay,
  search,
}: {
  replay: boolean;
  search: string;
}) {
  const { collapsed, toggle } = useHealthDeckCollapsed(replay);
  return (
    <>
      <div className="market-workspace-entry">
        <h1 className="terminal-title">仪表盘</h1>
        <div className="market-dashboard-actions">
          <Link
            aria-label="市场雷达"
            to={terminalHref(routeRegistry.radar.path, search)}
          >
            <span className="market-action-wide">市场</span>雷达
          </Link>
          <Link
            aria-label="分钟空洞图"
            to={terminalHref(routeRegistry.coverage.path, search)}
          >
            <span className="market-action-wide">分钟</span>空洞图
          </Link>
          <Link
            aria-label="期权热力图"
            to={terminalHref(routeRegistry.optionHeatmap.path, search)}
          >
            <span className="market-action-wide">期权</span>热力图
          </Link>
          <Link
            aria-label="0DTE · 持仓量对比"
            to={terminalHref(routeRegistry.optionInterest.path, search)}
          >
            0DTE<span className="market-action-wide"> · 持仓量对比</span>
          </Link>
          <Link
            aria-label="打开多面板工作台"
            to={terminalHref(routeRegistry.workspace.path, search)}
          >
            <span className="market-action-wide">打开多面板</span>工作台
          </Link>
        </div>
      </div>
      <FirstScreenHealthDeck
        replay={replay}
        collapsed={collapsed}
        onToggleCollapsed={toggle}
      />
      <MarketRoute replay={replay} quietAccess={!replay} />
      <SystemOverview hideServices={!collapsed} />
    </>
  );
}

function TerminalRoutes({
  research,
  operations,
  marketReplay,
  guarded,
}: TerminalProps & { research: ResearchAdapter; guarded: boolean }) {
  const { pathname, search } = useLocation();
  const params = new URLSearchParams(search);
  const replay = marketReplay || params.get('market') === 'replay';
  const submission = useResearchSubmission(research);
  const generation = useAdminSession()?.generation;
  const links = useMemo(() => new Map<string, ResearchTarget>(), [generation]);
  const [emailTest, setEmailTest] = useState<{
    generation?: number;
    key: string;
  }>();
  const emailTestKey =
    emailTest?.generation === generation ? (emailTest?.key ?? null) : null;
  function setEmailTestKey(key: string | null) {
    setEmailTest(key ? { generation, key } : undefined);
  }

  const operationsProps = { operations };
  function researchAccess(title: string, body: ReactNode) {
    return guarded ? (
      <AdminProductAccess title={title} product="strategy_research">
        {body}
      </AdminProductAccess>
    ) : (
      body
    );
  }

  const dashboardHref = terminalHref(routeRegistry.dashboard.path, search);
  const elements = {
    home: <Navigate to={dashboardHref} replace />,
    dashboard: <DashboardPage replay={replay} search={search} />,
    trading: (
      <Trading>
        <MarketRoute replay={replay} trading />
      </Trading>
    ),
    portfolio: <PortfolioRoute />,
    portfolioRisk: <PortfolioRiskRoute />,
    workspace: <MarketWorkspaceRoute replay={replay} />,
    radar: <RadarRoute replay={replay} />,
    coverage: <CoverageRoute replay={replay} />,
    optionHeatmap: <HeatmapRoute replay={replay} />,
    optionInterest: <InterestRoute replay={replay} />,
    optionFlow: <OptionsMarketRoute replay={replay} page="flow" />,
    optionExposure: <OptionsMarketRoute replay={replay} page="exposure" />,
    strategies:
      guarded && params.get('library') === 'lab'
        ? researchAccess('策略实验室', <StrategyLab />)
        : researchAccess(
            '策略',
            <StrategyWorkbench adapter={research} submission={submission} />,
          ),
    strategyDetail: (
      <StrategyDetail
        adapter={research}
        submission={submission}
        guarded={guarded}
      />
    ),
    factors: researchAccess('因子', <FactorCatalog adapter={research} />),
    backtests: (
      <BacktestRoute
        adapter={research}
        submission={submission}
        guarded={research === webResearch}
      />
    ),
    integrations: <IntegrationsRoute {...operationsProps} />,
    alerts: <AlertsRoute {...operationsProps} />,
    calendar: <CalendarRoute replay={params.get('calendar') === 'replay'} />,
    notifications: (
      <NotificationsRoute
        {...operationsProps}
        testKey={emailTestKey}
        setTestKey={setEmailTestKey}
      />
    ),
    system: (
      <>
        <SystemOverview standalone />
        <div className="market-dashboard-actions">
          <Link to={terminalHref(routeRegistry.coverage.path, search)}>
            查看分钟空洞图 ↗
          </Link>
        </div>
        <Suspense fallback={<RouteSkeleton />}>
          <SystemRoute {...operationsProps} />
        </Suspense>
      </>
    ),
    reviewJournal: (
      <AdminProductAccess title="复盘日志" product="strategy_research">
        <ReviewJournal />
      </AdminProductAccess>
    ),
    researchLibrary: (
      <AdminProductAccess title="研究与战绩" product="strategy_research">
        <ResearchLibraryPage />
      </AdminProductAccess>
    ),
    blog: <Blog />,
    blogPost: <BlogPost />,
    unknown: (
      <>
        <h1>页面不存在</h1>
        <Link to={dashboardHref}>返回仪表盘</Link>
      </>
    ),
  } satisfies Record<RouteId, ReactNode>;

  return (
    <ResearchLinks.Provider value={links}>
      <Suspense
        key={pathname.split('/')[1]?.toLowerCase()}
        fallback={<RouteSkeleton />}
      >
        <Routes>
          {routeIds.map((id) => (
            <Route
              key={id}
              path={routeRegistry[id].path}
              element={
                <RouteErrorBoundary resetKey={`${id}:${pathname}${search}`}>
                  {elements[id]}
                </RouteErrorBoundary>
              }
            />
          ))}
        </Routes>
      </Suspense>
    </ResearchLinks.Provider>
  );
}
