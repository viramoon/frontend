import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { it, afterEach, expect, vi } from 'vitest';
import { readRadarOptionOverlay } from '../api/researchLineageWeb';
import { SeriesSurface } from '../components/SeriesSurface';

import { access, query, sample } from './syntheticSeries';

function setup(reply: unknown) {
  const fetch = vi
    .fn<(request: Request) => Promise<Response>>()
    .mockImplementation(async () => Response.json(reply));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('binds a weekly listing to the entitled cash index and renders only observed native points', async () => {
  const fetch = setup(sample());
  const data = await readRadarOptionOverlay(query);
  const [[request]] = fetch.mock.calls;
  expect(request.credentials).toBe('same-origin');
  const url = new URL(request.url);
  expect(url.pathname).toBe('/api/v1/market/radar/option-overlay');
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    symbol: 'SPXW',
    listing_root: 'SPXW',
    underlying_id: 'SPX',
    asset_class: 'index',
    minute: '575',
  });
  expect(data.referenceSource).toBe('ibkr.index');
  expect(data.activitySummary).toMatchObject({
    knownPremium: null,
    callPremium: null,
    unpriced: '2',
  });
  expect(data.chain[0].contractId).toBe('SPXW:2025-12-19:410000:C');
  render(<SeriesSurface data={data} />);
  expect(screen.getAllByRole('img')).toHaveLength(2);
  fireEvent.click(screen.getByText(/查看原始曲面点/u));
  expect(
    screen.getAllByText('SPXW:2025-12-19:410000:C', { selector: 'code' }),
  ).toHaveLength(2);
  fireEvent.change(screen.getByRole('combobox'), {
    target: { value: '2026-01-16' },
  });
  expect(
    screen.getAllByText('SPXW:2026-01-16:410000:P', { selector: 'code' }),
  ).toHaveLength(2);
  expect(
    screen.getAllByText('SPXW:2025-12-19:410000:C', { selector: 'code' }),
  ).toHaveLength(1);
});
it('keeps adjusted roots distinct when a proven spot or multiplier is unavailable', async () => {
  const fetch = setup(sample('QQQ1'));
  const data = await readRadarOptionOverlay({ ...query, symbol: 'QQQ1' });
  expect(
    Object.fromEntries(new URL(fetch.mock.calls[0][0].url).searchParams),
  ).toMatchObject({
    listing_root: 'QQQ1',
    underlying_id: 'QQQ1',
    asset_class: 'unknown',
  });
  expect(data.underlyingBar).toBeNull();
  expect(data.skewSummary.referenceSpot).toBeNull();
  expect(data.chain[0].knownPremium).toBeNull();
  render(<SeriesSurface data={data} />);
  expect(screen.getByText(/无法选取平值合约/u)).toBeVisible();
  expect(screen.getAllByRole('img')).toHaveLength(1);
});
it('requests MINI for an ETF and rejects an IB equity response', async () => {
  const fetch = setup(sample('SPY'));
  const q = { ...query, symbol: 'SPY' };
  const data = await readRadarOptionOverlay(q);
  expect(data.assetClass).toEqual('etf');
  expect(
    new URL(fetch.mock.calls[0][0].url).searchParams.get('asset_class'),
  ).toBe('equity');
  setup({ ...sample('SPY'), underlying_access: access('ibkr', 'underlying') });
  await expect(readRadarOptionOverlay(q)).rejects.toThrow();
});
it('refuses an unauthorized or inconsistent series before it enters a chart', async () => {
  const v = sample();
  for (const delta of [
    { symbol: 'SPX' },
    { listing_root: 'SPX' },
    { underlying_id: 'SPXW' },
    { asset_class: 'stock' },
    { bar_open_ns: v.bar_open_ns - 60e9 },
    { bar_close_ns: v.bar_close_ns + 60e9 },
    { reference_available_ns: v.bar_close_ns + 1e6 },
    { reference_source: 'ibkr.equity' },
    { underlying_access: { ...v.underlying_access, display_live: false } },
    { options_access: { ...v.options_access, derive_non_display: false } },
    { term_structure: [{ ...v.term_structure[0], atm_iv: '0.1' }] },
    { smile_points: [...v.smile_points, ...v.smile_points] },
    { chain: [{ ...v.chain[0], contract_id: 'SPX:2025-12-19:410000:C' }] },
    { activity_summary: { ...v.activity_summary, known_premium: '250' } },
    { activity_summary: { ...v.activity_summary, call_premium: '0' } },
    {
      activity_summary: {
        ...v.activity_summary,
        priced_contracts: '2',
        unpriced_contracts: '0',
        amount_reason: null,
        call_premium: '125',
        known_premium: '250',
      },
    },
  ]) {
    setup({ ...v, ...delta });
    await expect(readRadarOptionOverlay(query)).rejects.toThrow();
  }
  const unknown = sample('QQQ1');
  setup({ ...unknown, skew_summary: { reference_spot: '410.8' } });
  await expect(
    readRadarOptionOverlay({ ...query, symbol: 'QQQ1' }),
  ).rejects.toThrow();
});

it('keeps old archives isolated and rejects stripped metadata, wrong sources or explicit denials', async () => {
  const q = { ...query, symbol: 'SPY' };
  const current = sample('SPY');
  const mixed = {
    ...current,
    listing_root: null,
    underlying_id: null,
    asset_class: null,
    reference_source: null,
    underlying_access: access('ibkr', 'underlying'),
  };
  setup(mixed);
  await expect(readRadarOptionOverlay(q)).rejects.toThrow();
  const older = {
    ...mixed,
    reference_available_ns: null,
    chain: [],
    term_structure: [],
    smile_points: [],
    activity_summary: {
      ...current.activity_summary,
      priced_contracts: null,
      unpriced_contracts: null,
      known_premium: null,
      amount_reason: null,
      call_premium: '250',
    },
  };
  setup(older);
  const archive = await readRadarOptionOverlay(q);
  expect(archive.missingReason).toEqual('legacy_archive');
  expect(archive.activitySummary.callPremium).toBeNull();
  expect(archive.skewSummary.referenceSpot).toBeNull();
  for (const delta of [
    { underlying_access: access('databento', 'equs.mini') },
    { options_access: access('ibkr', 'underlying') },
    { options_access: { ...older.options_access, derive_non_display: false } },
    { underlying_access: { ...older.underlying_access, display_live: false } },
    { chain: current.chain },
  ]) {
    setup({ ...older, ...delta });
    await expect(readRadarOptionOverlay(q)).rejects.toThrow();
  }
});
