import { QueryClientContext } from '@tanstack/react-query';
import { useContext, useState, type ReactNode } from 'react';
import {
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
  useMatch,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import type { OperationsAdapter } from '../../domain/operations';
import { webAlerts, webNotifications } from '../../api/notificationsWeb';
import { webIntegrations } from '../../api/integrationsWeb';
import { webRecovery } from '../../api/recoveryWeb';
import { Backtests } from '../../features/backtest/Backtests';
import { Blog } from '../../features/blog/Blog';
import {
  SystemOverview,
  SystemStatusStrip,
} from '../../features/dashboard/Dashboard';
import { Integrations } from '../../features/integrations/Integrations';
import { WebIntegrations } from '../../features/integrations/WebIntegrations';
import { Alerts } from '../../features/notifications/Alerts';
import { Notifications } from '../../features/notifications/Notifications';
import {
  SystemDetails,
  WebSystemDetails,
} from '../../features/system/SystemDetails';
import { WebRecovery } from '../../features/system/WebRecovery';
import { AdminProductAccess } from './AdminProductAccess';
import { MarketRoute, OptionsMarketRoute } from './MarketRoutes';
import {
  researchHref,
  type ResearchAdapter,
} from '../../domain/research/adapter';
import { webResearch } from '../../api/researchWeb';
import { FactorCatalog } from '../../features/research/FactorCatalog';
import {
  fixtureResearch,
  hasFixtureStrategy,
} from '../../features/research/fixtureAdapter';
import { RunWorkbench } from '../../features/research/RunWorkbench';
import { StrategyWorkbench } from '../../features/research/StrategyWorkbench';
import '../../features/research/research.css';
import {
  useRunSubmission,
  type RunSubmission,
} from '../../features/research/useRunSubmission';
import { Trading } from '../../features/trading/Trading';

import {
  navigation,
  navigationHref,
  routeIds,
  routeRegistry,
  showsSystemStatus,
  type RouteId,
} from './registry';

type ResearchProps = { adapter: ResearchAdapter; submission: RunSubmission };

function useResearchSubmission(adapter: ResearchAdapter) {
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useContext(QueryClientContext);
  return useRunSubmission(adapter, (run) => {
    void queryClient?.invalidateQueries({
      queryKey: ['research', adapter.source, 'runs'],
    });
    void navigate(
      researchHref(
        `${routeRegistry.backtests.path}?run=${encodeURIComponent(run)}`,
        search,
      ),
    );
  });
}

function FixtureStrategyDetail({ id }: { id: string }) {
  const submission = useResearchSubmission(fixtureResearch);
  return (
    <StrategyWorkbench
      adapter={fixtureResearch}
      routeId={id}
      submission={submission}
    />
  );
}

function StrategyDetail({
  adapter,
  submission,
  guarded,
}: ResearchProps & { guarded: boolean }) {
  const { id } = useParams();
  const [search] = useSearchParams();
  const fallback =
    guarded && id && hasFixtureStrategy(id, search.get('version')) ? (
      <FixtureStrategyDetail key={id} id={id} />
    ) : undefined;
  const workbench = (
    <StrategyWorkbench
      key={id}
      adapter={adapter}
      routeId={id}
      submission={submission}
      missingVersion={fallback}
    />
  );
  return guarded ? (
    <AdminProductAccess
      title="策略详情"
      product="strategy_research"
      deniedFallback={fallback}
    >
      {workbench}
    </AdminProductAccess>
  ) : (
    workbench
  );
}

function BacktestRoute({ adapter, submission }: ResearchProps) {
  const [search] = useSearchParams();
  const configured =
    !search.has('job') &&
    (search.has('run') || search.get('view') === 'strategy');
  return (
    <>
      <nav className="research-nav" aria-label="回测模式">
        <Link
          to={routeRegistry.backtests.path}
          aria-current={configured ? undefined : 'page'}
        >
          历史均线回测
        </Link>
        <Link
          to={researchHref(
            `${routeRegistry.backtests.path}?view=strategy`,
            search,
          )}
          aria-current={configured ? 'page' : undefined}
        >
          配置策略回测
        </Link>
      </nav>
      {configured ? (
        adapter === webResearch ? (
          <AdminProductAccess title="配置回测" product="strategy_research">
            <RunWorkbench adapter={adapter} submission={submission} />
          </AdminProductAccess>
        ) : (
          <RunWorkbench adapter={adapter} submission={submission} />
        )
      ) : (
        <Backtests />
      )}
    </>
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
  const [search] = useSearchParams();
  const example =
    useMatch(routeRegistry.strategyDetail.path)?.params.id === 'example' &&
    !search.has('version');
  const fixtureRun =
    useMatch(routeRegistry.backtests.path) &&
    !search.has('job') &&
    /^fixture-[1-9]\d*$/.test(search.get('run') ?? '');
  const replay =
    marketReplay ||
    search.get('research') === 'replay' ||
    example ||
    fixtureRun;
  const adapter = research ?? (replay ? fixtureResearch : webResearch);
  return (
    <TerminalRoutes
      key={adapter.source}
      research={adapter}
      guarded={!research && adapter.source === 'web'}
      operations={operations}
      marketReplay={marketReplay}
    />
  );
}

function TerminalRoutes({
  research,
  operations,
  marketReplay,
  guarded,
}: {
  research: ResearchAdapter;
  operations?: OperationsAdapter;
  marketReplay: boolean;
  guarded: boolean;
}) {
  const { pathname, search } = useLocation();
  const params = new URLSearchParams(search);
  const replay = marketReplay || params.get('market') === 'replay';
  const submission = useResearchSubmission(research);
  const [emailTestKey, setEmailTestKey] = useState<string | null>(null);

  const resetTest = () => setEmailTestKey(null);
  const alerts = (
    <Alerts
      adapter={operations?.alerts ?? webAlerts}
      fixture={Boolean(operations)}
    />
  );
  const notifications = (
    <Notifications
      adapter={operations?.notifications ?? webNotifications}
      fixture={Boolean(operations)}
      testKey={emailTestKey}
      setTestKey={setEmailTestKey}
    />
  );
  function researchAccess(title: string, body: ReactNode) {
    return guarded ? (
      <AdminProductAccess title={title} product="strategy_research">
        {body}
      </AdminProductAccess>
    ) : (
      body
    );
  }

  const dashboardHref = navigationHref(
    {
      path: routeRegistry.dashboard.path,
      ...routeRegistry.dashboard.navigation,
    },
    params,
  );
  const elements = {
    home: <Navigate to={dashboardHref} replace />,
    dashboard: (
      <>
        <h1 className="terminal-title">仪表盘</h1>
        <MarketRoute replay={replay} />
        <SystemOverview />
      </>
    ),
    trading: (
      <Trading>
        <MarketRoute replay={replay} trading />
      </Trading>
    ),
    optionFlow: <OptionsMarketRoute replay={replay} page="flow" />,
    optionExposure: <OptionsMarketRoute replay={replay} page="exposure" />,
    strategies: researchAccess(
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
    backtests: <BacktestRoute adapter={research} submission={submission} />,
    integrations: operations ? (
      <Integrations adapter={operations.integrations} fixture />
    ) : (
      <AdminProductAccess
        title="接口设置"
        product="integrations"
        resetTest={resetTest}
      >
        <WebIntegrations adapter={webIntegrations} />
      </AdminProductAccess>
    ),
    alerts: operations ? (
      alerts
    ) : (
      <AdminProductAccess
        title="事件"
        product="notifications"
        resetTest={resetTest}
      >
        {alerts}
      </AdminProductAccess>
    ),
    notifications: operations ? (
      notifications
    ) : (
      <AdminProductAccess
        title="通知设置"
        product="notifications"
        resetTest={resetTest}
      >
        {notifications}
      </AdminProductAccess>
    ),
    system: (
      <>
        <SystemOverview standalone />
        {operations ? (
          <SystemDetails read={operations.readSystem} fixture />
        ) : (
          <>
            <WebSystemDetails />
            <AdminProductAccess
              title="备份与采集质量"
              product="integrations"
              heading="h2"
              resetTest={resetTest}
            >
              <WebRecovery adapter={webRecovery} />
            </AdminProductAccess>
          </>
        )}
      </>
    ),
    blog: <Blog />,
    unknown: (
      <>
        <h1>页面不存在</h1>
        <Link to={routeRegistry.dashboard.path}>返回仪表盘</Link>
      </>
    ),
  } satisfies Record<RouteId, ReactNode>;

  return (
    <>
      <a className="skip-link" href="#workspace">
        跳至主要内容
      </a>
      <header className="masthead">
        <div className="masthead-inner">
          <Link
            to={routeRegistry.dashboard.path}
            className="brand"
            aria-label="Fertile 工作台首页"
          >
            <span className="brand-mark" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span lang="en">Fertile</span>
          </Link>
          <nav aria-label="主导航" className="navigation">
            {navigation.map((entry) => (
              <NavLink
                key={entry.path}
                to={navigationHref(entry, params)}
                className={({ isActive }) =>
                  isActive ? 'nav-link current' : 'nav-link'
                }
              >
                {entry.label}
              </NavLink>
            ))}
          </nav>
        </div>
        {showsSystemStatus(pathname) && <SystemStatusStrip />}
      </header>
      <main id="workspace" className="workspace" tabIndex={-1}>
        <Routes>
          {routeIds.map((id) => (
            <Route
              key={id}
              path={routeRegistry[id].path}
              element={elements[id]}
            />
          ))}
        </Routes>
      </main>
    </>
  );
}
