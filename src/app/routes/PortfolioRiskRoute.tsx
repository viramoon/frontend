import { PortfolioRisk } from '../../features/portfolio-risk/PortfolioRisk';
import { AdminProductAccess } from './AdminProductAccess';

export function PortfolioRiskRoute() {
  return (
    <AdminProductAccess title="组合风险" product="portfolio">
      <PortfolioRisk />
    </AdminProductAccess>
  );
}
