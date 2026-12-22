import { lazy, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DataState } from '../../components/TerminalStates';
import { AdminProductAccess } from './AdminProductAccess';

// Resolve the mode before fetching a page. The replay must remain behind its
// explicit URL and the live workspace must stay behind the product check.
const WebPortfolio = lazy(() =>
  import('../../features/portfolio/PortfolioPage').then(({ WebPortfolio }) => ({
    default: WebPortfolio,
  })),
);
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
