import '@testing-library/jest-dom/vitest';
import {
  render,
  screen,
  fireEvent,
  cleanup,
  within,
} from '@testing-library/react';
import { afterEach, it, expect } from 'vitest';
import {
  quantityUnit,
  quoteValue,
  SubaccountHoldings,
} from '../features/portfolio/HoldingUnits';

afterEach(cleanup);
it('uses native contract units and never doubles the broker amount', () => {
  const es = {
    quantity: '-1',
    asset: 'future',
    multiplier: '50',
    mark: '6000.25',
  };
  expect(quoteValue(es)).toBe('-300012.5');
  expect(quoteValue({ ...es, quantity: '0.5' })).toBeNull();
  expect(quoteValue({ ...es, mark: null })).toBeNull();
  expect(
    quoteValue({ ...es, asset: 'option', quantity: '2', mark: '1.25' }),
  ).toBe('125');
  expect(quoteValue({ ...es, asset: 'stock' })).toBeNull();
  expect(
    quoteValue({ ...es, asset: 'stock', multiplier: '1', quantity: '0.5' }),
  ).toBe('3000.125');
  expect(quoteValue({ ...es, asset: 'other' })).toBeNull();
  expect(quantityUnit('option', 'contract')).toBe('张');
  expect(quantityUnit('future', 'share')).toBe('未知');
  expect(quantityUnit('etf')).toBe('股');
});
it('separates signed quote amounts from cash equity and per-leg margin', () => {
  render(
    <SubaccountHoldings
      accounts={[
        {
          sub_account_id: 'alpha',
          positions: [
            {
              symbol: 'ES-20270319',
              currency: 'USD',
              quantity: '-1',
              quantity_unit: 'contract',
              asset: 'future',
              cost_basis: '-300000',
              multiplier: '50',
              mark_price: '6000.25',
              mark_amount: '-300012.5',
              market_value: null,
              unrealized_pnl: '-12.5',
            },
          ],
        },
      ]}
    />,
  );
  fireEvent.click(screen.getByText(/子账户持仓与数量单位/));
  const grid = within(screen.getByRole('region', { name: '子账户原币持仓' }));
  expect(grid.getByText('-1 手')).toBeVisible();
  expect(grid.getByText('-300012.5')).toBeVisible();
  expect(grid.getByText('—')).toBeVisible();
  expect(grid.getByText('未提供')).toBeVisible();
});
