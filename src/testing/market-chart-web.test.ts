import { afterEach, expect, it, vi } from 'vitest';
import {
  readMarketChartIndicators,
  readProjectedMarketChart,
} from '../api/marketChartWeb';
import type { Track } from '../api/marketWebModel';

const source = 'synthetic';
const product = 'synthetic-equity';
const instrument = 'SYNTH.XNAS';
const license = 'synthetic-display';
const track: Track = {
  kind: 'bar_closed',
  partition: { source, product, instrument_id: instrument, channel: 'bar-1m' },
  window: {
    records: [],
    durable: '0',
    observedAt: '2026-11-18T12:00:00Z',
    policy: {
      source,
      product,
      license,
      display_live: true,
      record_local: true,
      derive_non_display: false,
      backup_personal_drive: false,
    },
  },
};

afterEach(() => vi.unstubAllGlobals());

it('reads chart metadata from the versioned catalog endpoint independently of bars', async () => {
  const definition = {
    id: 'indicator.synthetic_flow@1.0.0',
    label: '合成流量',
    description: '合成测试用的双输出指标',
    parameters: [
      { name: 'period', rule: { type: 'period', min: 2, max: 2520 } },
    ],
    defaults: { period: 14 },
    pane: 'separate',
    outputs: ['value', 'signal'],
  };
  const fetch = vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    expect(url.origin).toBe(window.location.origin);
    expect(request.method).toBe('GET');
    expect(url.pathname).toBe('/api/v1/market/chart/indicators');
    expect(url.search).toBe('');
    return Response.json({ definitions: [definition] });
  });
  vi.stubGlobal('fetch', fetch);
  await expect(
    readMarketChartIndicators(new AbortController().signal),
  ).resolves.toEqual([definition]);
  expect(fetch).toHaveBeenCalledOnce();
});

it('reads finance indicator columns through the generated same-origin chart API', async () => {
  const exactPrice = '100.000000000000000001';
  const volume = '9007199254740993.000001';
  const fetch = vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    expect(url.origin).toBe(window.location.origin);
    expect(url.pathname).toBe('/api/v1/market/chart');
    expect(url.searchParams.get('timeframe')).toBe('1m');
    expect(url.searchParams.get('adjustment')).toBe('raw');
    const indicators = JSON.parse(url.searchParams.get('indicators')!);
    expect(indicators.map(({ use }: { use: string }) => use)).toEqual([
      'indicator.sma@1.0.0',
      'indicator.sma@1.0.0',
      'indicator.ema@1.0.0',
      'indicator.bollinger@1.0.0',
      'indicator.vwap@1.0.0',
      'indicator.rsi_wilder@1.0.0',
      'indicator.macd@1.0.0',
    ]);
    return Response.json({
      series: {
        source,
        product,
        instrument_id: instrument,
        timeframe: '1m',
        adjustment: 'raw',
      },
      provenance: {
        license,
        display: 'authorized_display',
        calendar_id: 'synthetic-test',
        market_timezone: 'UTC',
        delay_tier: 'replay',
      },
      as_of: track.window.observedAt,
      next_start: null,
      indicators,
      coverage: { returned_closed_bars: 1, returned_provisional: false },
      rows: [
        {
          bar: {
            open_ts: '2026-11-18T11:59:00Z',
            end_ts: '2026-11-18T12:00:00Z',
            open: exactPrice,
            high: exactPrice,
            low: exactPrice,
            close: exactPrice,
            volume,
          },
          provisional: false,
          indicator_values: indicators.map((_: unknown, index: number) =>
            index === 0
              ? { status: 'ready', values: { value: exactPrice } }
              : index === 3
                ? { status: 'warmup', values: {} }
                : { status: 'undefined', values: {} },
          ),
        },
      ],
    });
  });
  vi.stubGlobal('fetch', fetch);
  const signal = new AbortController().signal;
  const published = await readProjectedMarketChart(track, '1m', true, signal);
  expect(fetch).toHaveBeenCalledOnce();
  expect(published?.bars[0]).toMatchObject({ close: exactPrice, volume });
  expect(published?.indicators[0].points).toEqual([
    { status: 'ready', values: [exactPrice] },
  ]);
  expect(published?.indicators[3].points).toEqual([{ status: 'warmup' }]);
  expect(published?.indicators.slice(-2).map(({ pane }) => pane)).toEqual([
    2, 3,
  ]);
});
