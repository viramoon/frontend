import { it, expect } from 'vitest';
import { priceCoverage, cellCoverage } from '../domain/market/amounts';
import {
  tradePremium,
  combine,
  sum,
  amount,
  matrix,
  syntheticDate,
} from '../features/options/heatmap/model';
import {
  printsSample,
  matrixSample,
} from '../features/options/heatmap/fixture';

const q = { root: 'QQQ1', session_date: syntheticDate };
it('requires terms bound to the exact print, never borrows a session multiplier', () => {
  const raw = printsSample(q).rows[0];
  const row = {
    ...raw,
    expiry: '2027-03-19',
    strike: '230.125',
    right: 'P',
    native_id: 'QQQ1:2027-03-19:230125:P',
    spec_version: 'a'.repeat(64),
    contract_id: 'synthetic.adjusted',
    underlying_id: 'synthetic.equity',
  };
  const fill = { price: '1.25', size: '2' };
  expect(
    tradePremium(
      q.root,
      { ...row, multiplier: null, amount_reason: 'unknown_multiplier' },
      fill,
    ),
  ).toBeNull();
  const proved = { ...row, multiplier: 50 };
  expect(tradePremium(q.root, proved, fill)).toBe('125');
  expect(tradePremium('QQQ', proved, fill)).toBeNull();
  expect(
    tradePremium(q.root, { ...proved, spec_version: null }, fill),
  ).toBeNull();
  expect(tradePremium(q.root, { ...proved, right: 'C' }, fill)).toBeNull();
  expect(tradePremium(q.root, { ...proved, multiplier: 100 }, fill)).toBe(
    '250',
  );
  expect(tradePremium(q.root, proved, { ...fill, price: 'bad' })).toBeNull();
  expect(
    tradePremium(q.root, proved, { ...fill, price: '9007199254740993.000001' }),
  ).toBe('900719925474099300.0001');
});
it('reports partial totals and excludes unpriced members from weighted ratios', () => {
  expect(sum(['0', 'not-a-number'])).toBeNull();
  const map = matrixSample(q);
  const t = matrix(map)[0][0];
  const c = { ...t.C!, premium: null, unpriced: '2', known_premium: '125' };
  expect(amount({ ...t, C: c }, 'premium', 'both')).toBeNull();
  expect(priceCoverage('2', '2', '125', 'unknown_multiplier')).toContain(
    '已知小计 125',
  );
  expect(cellCoverage('4', '2', '125', 'unknown_multiplier')).toContain(
    '未计价 2 张',
  );
  expect(cellCoverage('2', '2', null, 'unknown_multiplier')).not.toContain(
    '小计',
  );
  const a = map.report!.comparisons[0];
  const audit = combine([a, { ...a, premium: null, unpriced: 1 }]);
  expect(audit.premium).toBeNull();
  expect(audit.agreedPremium).toBeNull();
  expect(audit.unpriced).toBe('1');
});
