import { lazy } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  researchHref,
  type ResearchAdapter,
} from '../../domain/research/adapter';
import '../../features/research/research.css';
import type { RunSubmission } from '../../features/research/useRunSubmission';
import { AdminProductAccess } from './AdminProductAccess';
import { routeRegistry } from './registry';

const RunWorkbench = lazy(() =>
  import('../../features/research/RunWorkbench').then(({ RunWorkbench }) => ({
    default: RunWorkbench,
  })),
);

const Backtests = lazy(() =>
  import('../../features/backtest/Backtests').then(({ Backtests }) => ({
    default: Backtests,
  })),
);

export default function BacktestRoute({
  adapter,
  submission,
  guarded,
}: {
  adapter: ResearchAdapter;
  submission: RunSubmission;
  guarded: boolean;
}) {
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
