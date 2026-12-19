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
  if (search.get('view') === 'accounts')
    return <AccountWorkspace replay={accountsReplay} />;
  return (
    <PortfolioPage snapshot={portfolioFixture} replay={portfolioFixtureSeed} />
  );
}
