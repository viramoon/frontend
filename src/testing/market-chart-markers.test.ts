import { afterEach, expect, it, vi } from 'vitest';
import { readBacktestChartMarkers } from '../api/marketChartMarkers';

const jobId = '9007199254740993';
const window = {
  jobId,
  instrument: 'SYN.XNYS',
  currency: 'USD',
  from: '2026-11-10T15:00:00Z',
  until: '2026-11-10T16:00:00Z',
};

function reply(summary: Record<string, unknown>, status = 'succeeded') {
  const fetch = vi.fn((request: Request) => {
    expect(request.method).toBe('GET');
    expect(request.credentials).toBe('same-origin');
    expect(new URL(request.url).pathname).toBe(`/api/v1/backtests/${jobId}`);
    const body = JSON.stringify({ request: {}, summary, status });
    return new Response(`{"id":${jobId},${body.slice(1)}`, {
      headers: { 'content-type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

it('reads only an explicit completed run and bounds exact matching fills by nanosecond time', async () => {
  const first = BigInt(Date.parse(window.from)) * 1_000_000n;
  const end = BigInt(Date.parse(window.until)) * 1_000_000n;
  const fill = {
    instrument_id: window.instrument,
    side: 'buy',
    price: '9007199254740993.000100',
    quantity: '0.000000012300',
  };
  const fetch = reply({
    instrument: 'PORTFOLIO',
    currency: 'USD',
    strategy_report: {
      fills: [
        { ...fill, fill_ts: String(end) },
        { ...fill, fill_ts: String(first + 123n) },
        { ...fill, fill_ts: String(first - 1n) },
        { ...fill, fill_ts: String(first), instrument_id: 'SYN.OTHER' },
        { ...fill, fill_ts: String(first), side: 'unknown' },
        { ...fill, fill_ts: String(first), price: 101 },
      ],
    },
  });
  expect(await readBacktestChartMarkers(window)).toEqual([
    {
      id: `${jobId}/1`,
      kind: 'backtest',
      time: '2026-11-10T15:00:00.000000123Z',
      side: 'buy',
      price: fill.price,
      quantity: fill.quantity,
    },
  ]);
  expect(fetch).toHaveBeenCalledOnce();
});

it('uses the timestamp and executed shares from existing legacy fills', async () => {
  reply({
    instrument: window.instrument,
    currency: 'USD',
    research: {
      audit: {
        recent_fills: [
          {
            side: 'sell',
            executed_at: '2026-11-10T15:30:00.02Z',
            price: '101.0500',
            shares: 12,
          },
        ],
      },
    },
  });
  expect(await readBacktestChartMarkers(window)).toEqual([
    {
      id: `${jobId}/0`,
      kind: 'backtest',
      time: '2026-11-10T15:30:00.020000000Z',
      side: 'sell',
      price: '101.0500',
      quantity: '12',
    },
  ]);
});

it('skips bad IDs and time windows without requesting any run, and ignores incomplete runs', async () => {
  const fetch = reply(
    { instrument: window.instrument, currency: 'USD' },
    'running',
  );
  expect(await readBacktestChartMarkers({ ...window, jobId: '' })).toEqual([]);
  expect(
    await readBacktestChartMarkers({ ...window, until: window.from }),
  ).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
  expect(await readBacktestChartMarkers(window)).toEqual([]);
  expect(fetch).toHaveBeenCalledOnce();
});
