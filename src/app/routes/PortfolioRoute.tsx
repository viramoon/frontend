import { lazy, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DataState } from '../../components/TerminalStates';
import { WebPortfolio } from '../../features/portfolio/PortfolioPage';
import { AdminProductAccess } from './AdminProductAccess';

const ReplayPortfolio = lazy(
  () => import('../../features/portfolio/PortfolioReplay'),
);

export function PortfolioRoute() {
  const [search] = useSearchParams();
  if (search.get('portfolio') === 'replay') {
    return (
      <Suspense
        fallback={<DataState kind="loading" title="正在加载合成组合" />}
      >
        <ReplayPortfolio />
      </Suspense>
    );
  }

  return (
    <AdminProductAccess title="账户与组合" product="portfolio">
      <WebPortfolio />
    </AdminProductAccess>
  );
}
