import { expect, it } from 'vitest';
import { cashSymbol } from '../app/routes/coverageLinks';
import {
  seriesIdentity,
  futureExpiry,
  validMarketRoot,
  listingUnderlying,
  morningSeries,
  historicalIndex,
} from '../domain/market/reference';
import { cashUnderlyingSymbol } from '../domain/market/watchlist';

it('keeps exact listed names and routes the underlying independently', () => {
  for (const [root, cash] of [
    ['SPXW', 'SPX'],
    ['SPXQ', 'SPX'],
    ['SPXPM', 'SPX'],
    ['VIXW', 'VIX'],
    ['RUTW', 'RUT'],
    ['NDXP', 'NDX'],
  ]) {
    expect(seriesIdentity(root)).toEqual({
      listing_root: root,
      underlying_id: cash,
      asset_class: 'index',
    });
    expect(cashSymbol(root)).toBe(cash);
    expect(cashUnderlyingSymbol(root)).toBe(cash);
  }
  expect(morningSeries('SPX')).toBe(true);
  expect(morningSeries('SPXW')).toBe(false);
  expect(listingUnderlying('QQQ1')).toBe('QQQ1');
  expect(seriesIdentity('QQQ1')?.asset_class).toBe('unknown');
  expect(seriesIdentity('SYN')?.asset_class).toBe('equity');
  expect(seriesIdentity('BRK.B')?.underlying_id).toBe('BRK.B');
  expect(seriesIdentity('BRK-B')?.underlying_id).toBe('BRK-B');
  expect(seriesIdentity('BRK B')).toBeUndefined();
  expect(historicalIndex('TICK-NYSE')).toBe(true);
  expect(seriesIdentity('TICK-NYSE')).toBeUndefined();
});
it('keeps independently dated families out of stock and option routes', () => {
  for (const root of [
    '6B',
    '6J',
    'ZT',
    'ZF',
    'SI',
    'HG',
    'NG',
    'ES',
    'NQ',
    'VX',
  ]) {
    const date = root + '-20270319';
    expect(futureExpiry(date)).toBe('2027-03-19');
    expect(seriesIdentity(date)).toBeUndefined();
    expect(validMarketRoot(root + '-20270229')).toBe(false);
    expect(validMarketRoot(root + '-202703')).toBe(false);
  }
  for (const bad of ['SYN-20270319', 'DU3333', '..', 'SYN-'])
    expect(seriesIdentity(bad)).toBeUndefined();
});

import { associatedCash } from '../domain/market/optionSeries';
it('clears previous links when the new contract does not establish a cash venue', () => {
  expect(associatedCash('MSFT', 'AAPL.XNAS')).toBe('MSFT.XNAS');
  expect(associatedCash('SPXW', 'SPX.INDEX')).toBe('SPX.INDEX');
  expect(associatedCash('SPX', 'SPX.INDEX')).toBe('SPX.INDEX');
  expect(associatedCash('SPXW', 'QQQ.XNAS')).toBeUndefined();
  expect(associatedCash('QQQ1', 'QQQ.XNAS')).toBeUndefined();
  expect(associatedCash('QQQ1', 'QQQ1.XNAS')).toBeUndefined();
  expect(associatedCash('BRK.B', 'BRK-B.XNYS')).toBeUndefined();
});
