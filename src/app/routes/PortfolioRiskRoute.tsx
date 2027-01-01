import { Link, useSearchParams } from 'react-router-dom';
import { PortfolioRisk } from '../../features/portfolio-risk/PortfolioRisk';
import { AdminProductAccess } from './AdminProductAccess';
import { routeRegistry, terminalHref } from './registry';

export function PortfolioRiskRoute() {
  const [search] = useSearchParams();
  // Navigation preserves the portfolio replay flag. This route has no
  // fixture, so stop before mounting the live access check or order controls.
  if (search.get('portfolio') === 'replay') {
    return (
      <section className="portfolio-risk" aria-labelledby="risk-replay-title">
        <h1 id="risk-replay-title">组合风险</h1>
        <p role="status">
          组合风险暂不提供合成回放。此页未读取正式账户，也不提供停单操作。
        </p>
        <div className="risk-actions">
          <Link
            to={terminalHref(
              routeRegistry.portfolio.path + '?portfolio=replay&view=accounts',
              search.toString(),
            )}
          >
            返回合成账户
          </Link>
          <Link to={routeRegistry.portfolioRisk.path}>
            退出回放并查看正式组合风险
          </Link>
        </div>
      </section>
    );
  }

  return (
    <AdminProductAccess title="组合风险" product="portfolio">
      <PortfolioRisk />
    </AdminProductAccess>
  );
}
