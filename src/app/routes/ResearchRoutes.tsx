import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Backtests } from '../../features/backtest/Backtests';
import { FactorCatalog } from '../../features/research/FactorCatalog';
import { RunWorkbench } from '../../features/research/RunWorkbench';
import { StrategyWorkbench } from '../../features/research/StrategyWorkbench';
import {
  researchHref,
  type ResearchAdapter,
} from '../../domain/research/adapter';
import { isLegacyStrategyLink } from '../../features/research/legacyStrategyLinks';
import '../../features/research/research.css';
import type { RunSubmission } from '../../features/research/useRunSubmission';
import { AdminProductAccess } from './AdminProductAccess';
import { ResearchReplayRedirect } from './ResearchReplayRedirect';
import { routeRegistry } from './registry';

type ResearchProps = { adapter: ResearchAdapter; submission: RunSubmission };

export function StrategyDetail({
  adapter,
  submission,
  guarded,
}: ResearchProps & { guarded: boolean }) {
  const { id } = useParams();
  const [search] = useSearchParams();
  const fallback =
    guarded && id && isLegacyStrategyLink(id, search.get('version')) ? (
      <ResearchReplayRedirect />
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

export { FactorCatalog, StrategyWorkbench };

export function BacktestRoute({
  adapter,
  submission,
  guarded,
}: ResearchProps & { guarded: boolean }) {
  const [search] = useSearchParams();
  const configured =
    !search.has('job') &&
    (search.has('run') || search.get('view') === 'strategy');
  const preparedInstrument =
    configured && !search.has('run') ? search.get('instrument') : null;
  const workbench = <RunWorkbench adapter={adapter} submission={submission} />;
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
      {preparedInstrument && (
        <p className="job-note">
          回测准备 · {preparedInstrument}。配置策略使用登记的股票池。
        </p>
      )}
      {configured ? (
        guarded ? (
          <AdminProductAccess title="配置回测" product="strategy_research">
            {workbench}
          </AdminProductAccess>
        ) : (
          workbench
        )
      ) : (
        <Backtests />
      )}
    </>
  );
}
