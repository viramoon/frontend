// Hand-authored synthetic account values, independent of any broker or production snapshot.
import type { PortfolioSnapshot } from '../../api/generated/types.gen';

export const portfolioFixtureSeed = 'account-portfolio-synthetic-v1';

export const portfolioFixture: PortfolioSnapshot = {
  as_of: '2026-11-19T21:00:00Z',
  session_date: '2026-11-19',
  currency: 'USD',
  equity: '200000.000000000000000001',
  balances: {
    cash: '100000.000000000000000001',
    margin_used: '6250.0000',
    margin_available: '93750.0000',
  },
  daily_pnl: { realized: '120.0100', unrealized: '-50.606000000000000001' },
  cumulative_pnl: { realized: '951.0500', unrealized: '2250.0000' },
  equity_history: [
    { at: '2026-11-16T21:00:00Z', equity: '195000.000000' },
    {
      at: '2026-11-17T21:00:00Z',
      equity: '197700.125000',
      daily_pnl: { realized: '17.0000', unrealized: '2600.0000' },
    },
    {
      at: '2026-11-18T21:00:00Z',
      equity: '196600.500000',
      daily_pnl: { realized: '0.0000', unrealized: '-1100.0000' },
    },
    {
      at: '2026-11-19T21:00:00Z',
      equity: '200000.000000000000000001',
      daily_pnl: { realized: '120.0100', unrealized: '-50.606000000000000001' },
    },
  ],
  positions: [
    {
      instrument_id: 'SIM-STOCK',
      asset_class: 'stock',
      sector: '科技',
      quantity: '1000',
      quote_currency: 'USD',
      average_cost: '48.75000',
      mark_price: '50.00000',
      market_value: '50000.00000',
      weight_pct: '25.000',
      realized_pnl: '250.0300',
      unrealized_pnl: '1250.0000',
    },
    {
      instrument_id: 'SIM-ETF',
      asset_class: 'etf',
      sector: '跨行业',
      quantity: '500',
      quote_currency: 'USD',
      average_cost: '71.00000',
      mark_price: '70.00000',
      market_value: '35000.00000',
      weight_pct: '17.500',
      realized_pnl: '501.0200',
      unrealized_pnl: '-500.0000',
    },
    {
      instrument_id: 'SIM-CRYPTO',
      asset_class: 'crypto',
      quantity: '0.40000000',
      quote_currency: 'USD',
      average_cost: '47500.00000',
      mark_price: '50000.00000',
      market_value: '20000.00000',
      weight_pct: '10.000',
      realized_pnl: '0.0000',
      unrealized_pnl: '1000.0000',
    },
    {
      instrument_id: 'SIM-OPTION',
      asset_class: 'option',
      sector: '科技',
      quantity: '-10',
      quote_currency: 'USD',
      average_cost: '5.50000',
      mark_price: '5.00000',
      market_value: '-5000.00000',
      weight_pct: '-2.500',
      realized_pnl: '200.0000',
      unrealized_pnl: '500.0000',
      greeks: {
        delta: '0.4200',
        gamma: '0.028000',
        theta: '-0.09100',
        vega: '0.19400',
      },
    },
  ],
  exposure: {
    asset_classes: [
      {
        asset_class: 'stock',
        market_value: '50000.00000',
        weight_pct: '25.000',
      },
      { asset_class: 'etf', market_value: '35000.00000', weight_pct: '17.500' },
      {
        asset_class: 'crypto',
        market_value: '20000.00000',
        weight_pct: '10.000',
      },
      {
        asset_class: 'option',
        market_value: '-5000.00000',
        weight_pct: '-2.500',
      },
    ],
    sectors: [
      { sector: '科技', market_value: '45000.00000', weight_pct: '22.500' },
      { sector: '跨行业', market_value: '35000.00000', weight_pct: '17.500' },
      { market_value: '20000.00000', weight_pct: '10.000' },
    ],
  },
};
