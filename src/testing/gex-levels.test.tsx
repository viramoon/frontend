import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { OptionExposureResponse } from '../api/generated/types.gen';
import { MarketTerminal } from '../features/market/MarketTerminal';
import { fixtureAdapter } from '../features/market/fixtureAdapter';
import { projectGexLevels } from '../features/market/useGexLevels';
import type { MarketDataAdapter } from '../domain/market/marketData';

const now = Date.parse('2026-11-19T14:00:00Z');
const asOf = '2026-11-19T13:59:59Z';
const lower = '302.123456789012345';
const upper = '303.987654321012345';
const positive = '305.000000000000001';
const negative = '300.000000000000009';
const view = {
  by_expiry: [],
  by_strike: [],
  totals: { absolute: '20', gex: '2' },
  coverage: {
    candidate_contracts: 2,
    valid_contracts: 2,
    partial: false,
    universe_complete: true,
    eligible_open_interest: '8',
    total_open_interest: '8',
    open_interest_dates: ['2026-11-18'],
    unconfirmed_open_interest_dates: 0,
    observed: { earliest: asOf, latest: asOf },
    exclusions: {
      missing_gamma: 0,
      missing_open_interest: 0,
      spot_gamma_skew: 0,
      stale_gamma: 0,
      stale_spot: 0,
    },
  },
  flip: {
    status: 'crossings',
    crossings: [{ lower_spot: lower, upper_spot: upper }],
  },
  walls: {
    largest_absolute: { strike: '999', exposure: '30' },
    largest_positive: { strike: positive, exposure: '12' },
    most_negative: { strike: negative, exposure: '-10' },
  },
} satisfies OptionExposureResponse['report']['all'];

function snapshot(instrument: string): OptionExposureResponse {
  return {
    access: {
      source: 'ibkr',
      product: 'opra',
      license: 'fixture.synthetic',
      display_live: true,
      record_local: false,
      derive_non_display: true,
      backup_personal_drive: false,
    },
    report: {
      underlying_id: instrument,
      scenario: 'call_long_put_short',
      model_version: 'synthetic-gex-v1',
      as_of: asOf,
      session_date: '2026-11-19',
      spot: { value: '303', observed_at: asOf },
      timing: {
        max_gamma_age_seconds: 300,
        max_spot_age_seconds: 60,
        max_spot_gamma_skew_seconds: 60,
      },
      all: view,
      later: view,
      zero_dte: view,
    },
  };
}

const liveLike: MarketDataAdapter = {
  ...fixtureAdapter,
  fixture: undefined,
  web: {
    catalog: 'ready',
    busy: false,
    saved: [],
    refresh: () => undefined,
    save: async () => undefined,
    setFocus: async () => undefined,
  },
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('keeps both exact flip bounds and signed net walls and distinguishes invalid or unavailable projections', () => {
  const sample = snapshot('AAPL.XNAS');
  const result = projectGexLevels('AAPL.XNAS', sample, now);
  expect(result).toMatchObject({
    status: 'ready',
    levels: [
      { label: 'Gamma Flip 下界', price: lower, tone: 'neutral' },
      { label: 'Gamma Flip 上界', price: upper, tone: 'neutral' },
      { label: '最大正净 GEX wall', price: positive, tone: 'up' },
      { label: '最大负净 GEX wall', price: negative, tone: 'down' },
    ],
  });
  expect(projectGexLevels('SPY.ARCA', sample, now).status).toBe('failed');
  expect(projectGexLevels('AAPL.XNAS', sample, now + 60_000).status).toBe(
    'stale',
  );
  expect(
    projectGexLevels(
      'AAPL.XNAS',
      {
        ...sample,
        access: { ...sample.access, display_live: false },
      },
      now,
    ).status,
  ).toBe('denied');
  expect(
    projectGexLevels(
      'AAPL.XNAS',
      {
        ...sample,
        report: {
          ...sample.report,
          all: { ...view, coverage: { ...view.coverage, partial: true } },
        },
      },
      now,
    ).status,
  ).toBe('partial');
  expect(
    projectGexLevels(
      'AAPL.XNAS',
      {
        ...sample,
        report: {
          ...sample.report,
          all: { ...view, walls: {}, flip: { status: 'no_flip' } },
        },
      },
      now,
    ).status,
  ).toBe('empty');
});

it('reads GEX on demand for the current chart and drops lines when the symbol changes or the user turns it off', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(now);
  let release: ((response: Response) => void) | undefined;
  const http = vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    expect(url.origin).toBe(location.origin);
    expect(url.pathname).toBe('/api/v1/options/exposure');
    expect(url.searchParams.get('scenario')).toBe('call_long_put_short');
    expect(request.credentials).toBe('same-origin');
    expect(request.cache).toBe('no-store');
    expect(request.method).toBe('GET');
    const instrument = url.searchParams.get('underlying_id');
    if (instrument === 'AAPL.XNAS') return Response.json(snapshot(instrument));
    expect(instrument).toBe('SPY.ARCA');
    return new Promise<Response>((resolve) => {
      release = resolve;
    });
  });
  vi.stubGlobal('fetch', http);
  const rendered = render(
    <MarketTerminal adapter={liveLike} instrument="AAPL.XNAS" />,
  );
  expect(http).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('叠加与标记'));
  fireEvent.click(screen.getByRole('checkbox', { name: '叠加 GEX 关键位' }));
  const levels = await screen.findByRole('list', { name: '叠加关键位' });
  expect(within(levels).getByText(positive)).toBeVisible();
  expect(within(levels).getByText(lower)).toBeVisible();

  rendered.rerender(
    <MarketTerminal adapter={liveLike} instrument="SPY.ARCA" />,
  );
  expect(screen.queryByRole('list', { name: '叠加关键位' })).toBeNull();
  expect(await screen.findByText('正在读取 GEX 关键位…')).toBeVisible();
  expect(http).toHaveBeenCalledTimes(2);
  await act(async () => release?.(Response.json(snapshot('AAPL.XNAS'))));
  expect(await screen.findByText('无法读取该标的 GEX 关键位')).toBeVisible();
  expect(screen.queryByRole('list', { name: '叠加关键位' })).toBeNull();

  rendered.rerender(
    <MarketTerminal adapter={liveLike} instrument="AAPL.XNAS" />,
  );
  expect(await screen.findByRole('list', { name: '叠加关键位' })).toBeVisible();
  fireEvent.click(screen.getByRole('checkbox', { name: '叠加 GEX 关键位' }));
  expect(screen.queryByRole('list', { name: '叠加关键位' })).toBeNull();
  expect(http).toHaveBeenCalledTimes(3);
});

it('keeps the explicit replay isolated from live GEX reads', () => {
  const http = vi.fn();
  vi.stubGlobal('fetch', http);
  render(<MarketTerminal adapter={fixtureAdapter} instrument="AAPL.XNAS" />);
  fireEvent.click(screen.getByText('叠加与标记'));
  fireEvent.click(screen.getByRole('checkbox', { name: '叠加 GEX 关键位' }));
  expect(screen.getByText('显式行情回放暂无 GEX 关键位')).toBeVisible();
  expect(http).not.toHaveBeenCalled();
});
