import { PortfolioPage } from './PortfolioPage';
import { portfolioFixture, portfolioFixtureSeed } from './portfolioFixture';

export default function PortfolioReplay() {
  return (
    <PortfolioPage snapshot={portfolioFixture} replay={portfolioFixtureSeed} />
  );
}
