import { useSearchParams } from 'react-router-dom';
import AccountWorkspace from './AccountWorkspace';
import { PortfolioPage } from './PortfolioPage';
import {
  portfolioFixture,
  portfolioFixtureSeed,
  accountsReplay,
} from './portfolioFixture';

export default function PortfolioReplay() {
  const [search] = useSearchParams();
  const view = search.get('view');
  if (view === 'accounts' || view === 'subaccounts') {
    return (
      <AccountWorkspace
        replay={accountsReplay}
        initialTab={view === 'subaccounts' ? 'subaccounts' : 'accounts'}
      />
    );
  }
  return (
    <PortfolioPage snapshot={portfolioFixture} replay={portfolioFixtureSeed} />
  );
}
