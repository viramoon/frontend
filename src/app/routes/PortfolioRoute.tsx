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
const AccountWorkspace = lazy(
  () => import('../../features/portfolio/AccountWorkspace'),
);
// An explicit binding link needs both modules. Start them together only
// after the holder passes the portfolio check, without loading a snapshot.
const SubaccountWorkspace = lazy(async () => {
  const [{ default: Workspace }, { SubaccountControlCenter }] =
    await Promise.all([
      import('../../features/portfolio/AccountWorkspace'),
      import('../../features/portfolio/SubaccountControlCenter'),
    ]);
  return {
    default: ({ initial }: { initial?: string }) => (
      <Workspace
        initial={initial}
        initialTab="subaccounts"
        Control={SubaccountControlCenter}
      />
    ),
  };
});

export function PortfolioRoute() {
  const [search] = useSearchParams();
  const view = search.get('portfolio');
  if (view === 'replay') {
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
      {view === 'subaccounts' ? (
        <SubaccountWorkspace initial={search.get('account') || undefined} />
      ) : view === 'accounts' ? (
        <AccountWorkspace initial={search.get('account') || undefined} />
      ) : (
        <WebPortfolio />
      )}
    </AdminProductAccess>
  );
}
