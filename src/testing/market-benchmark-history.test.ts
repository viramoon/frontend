import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type {
  MarketDataAdapter,
  MarketHistory,
} from '../domain/market/marketData';
import { usePublishedHistory } from '../features/market/marketChartOptions';
import { createWebMarketAdapter } from '../api/market';

// Synthetic prices and timestamps only. Exercise the real same-origin SDK.
const source = 'synthetic',
  product = 'synthetic-equity',
  license = 'synthetic-display';
const instrument_id = 'SPY.ARCA';
const access = {
  source,
  product,
  license,
  display_live: true,
  record_local: true,
  derive_non_display: false,
  backup_personal_drive: false,
};
const as_of = '2000-01-03T12:00:00Z';
const at = (minutes: number) =>
  new Date(Date.parse(as_of) + 60000 * minutes).toISOString();
const nanos = (time: string) => String(BigInt(Date.parse(time)) * 1_000_000n);
const price = '123.456789012345678901';
const values = {
  open: price,
  high: price,
  low: price,
  close: price,
  volume: '1.000000000000000001',
};
const error = (status: number) =>
  Response.json({ error: { code: 'synthetic_failure' } }, { status });
function chart(timeframe: string, count = 1, chartLicense = license) {
  const minutes = timeframe === '15m' ? 15 : 60;
  return Response.json({
    series: { source, product, instrument_id, timeframe, adjustment: 'raw' },
    provenance: {
      license: chartLicense,
      display: 'authorized_display',
      calendar_id: 'synthetic',
      market_timezone: 'UTC',
    },
    as_of,
    next_start: null,
    indicators: [],
    coverage: { returned_closed_bars: count, returned_provisional: false },
    rows: Array.from({ length: count }, (_, index) => ({
      bar: {
        ...values,
        open_ts: at(index * minutes),
        end_ts: at((index + 1) * minutes),
      },
      provisional: false,
      indicator_values: [],
    })),
  });
}

let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  stop = undefined;
  vi.unstubAllGlobals();
});

async function market(
  reply: (timeframe: string) => Response,
  channel = 'bars-1h',
) {
  const reads: string[] = [];
  const unknown: string[] = [];
  const now = nanos(as_of);
  vi.stubGlobal(
    'EventSource',
    class extends EventTarget {
      close() {}
    },
  );
  vi.stubGlobal('fetch', async (request: Request) => {
    const url = new URL(request.url);
    if (url.origin !== location.origin || request.method !== 'GET')
      throw Error('Unexpected request');
    const json = Response.json;
    switch (url.pathname) {
      case '/api/v1/market/subscriptions':
        return json({ web: { limit: 8, active: 0, available: 8 } });
      case '/api/v1/market/subscriptions/budget':
        return error(503);
      case '/api/v1/market/products':
        return json({ items: [access], as_of });
      case '/api/v1/market/instruments':
        return json({
          state: 'ready',
          source,
          items: [{ instrument: instrument_id, stale: false }],
        });
      case '/api/v1/watchlists/default':
        return json({ id: 'default', revision: 0, instrument_ids: [] });
      case '/api/v1/market/depth-focus':
        return json({ instrument_id: null });
      case '/api/v1/indicators':
        return json({ items: [] });
      case '/api/v1/market/projection/market-partitions':
        return json({
          access,
          as_of,
          projected_through: '1',
          next_after: null,
          items: [
            {
              instrument_id,
              channel,
              venue: 'ARCA',
              asset_kind: 'stock',
              kinds: ['bar_closed'],
              first_available_ts: now,
              last_available_ts: now,
              latest_position: '1',
              latest_snapshot_position: null,
            },
          ],
        });
      case '/api/v1/market/chart': {
        const period = url.searchParams.get('timeframe')!;
        reads.push('chart:' + period);
        return reply(period);
      }
      case '/api/v1/market/projection/market-partition-records':
        reads.push('native:' + url.searchParams.get('channel'));
        return json({
          access,
          as_of,
          through: '1',
          projected_through: '1',
          next_before: null,
          records: [
            {
              generation: '1',
              position: '1',
              event: {
                source,
                product,
                license,
                instrument_id,
                channel,
                venue: 'ARCA',
                asset_kind: 'stock',
                schema_version: '1.0',
                kind: 'bar_closed',
                epoch: '1',
                seq: '1',
                revision: '0',
                exchange_ts: now,
                receive_ts: now,
                first_available_ts: now,
                payload: { ...values, open_ts: nanos(at(-60)) },
              },
            },
          ],
        });
      default:
        unknown.push(url.pathname);
        return error(404);
    }
  });
  const adapter = createWebMarketAdapter();
  stop = adapter.start();
  await vi.waitFor(() => expect(adapter.web?.catalog).toBe('ready'));
  expect(unknown).toEqual([]);
  const request = {
    id: instrument_id,
    cryptoMarket: 'hyperliquid-perp' as const,
  };
  const read = (indicators = false, signal = new AbortController().signal) =>
    adapter.publishedHistory!(request, '1h', { indicators, signal });
  return { adapter, reads, read, request };
}

it.each(['missing', 'empty'])(
  'uses one %s chart response before reading the same-period partition',
  async (outcome) => {
    const { read, reads } = await market((period) =>
      outcome === 'missing' ? error(404) : chart(period, 0),
    );
    const result = await read();
    expect(result?.bars[0]).toMatchObject(values);
    expect(reads).toEqual(['chart:1h', 'native:bars-1h']);
  },
);
it('checks a new comparison again and prefers an available publication', async () => {
  let published = false;
  const { read, reads } = await market((period) =>
    published ? chart(period) : error(404),
  );
  expect((await read())?.projected).toBeUndefined();
  published = true;
  expect((await read())?.projected).toBe(true);
  expect(reads).toEqual(['chart:1h', 'native:bars-1h', 'chart:1h']);
});
it('can still aggregate a distinct finer publication when no native hour exists', async () => {
  const { read, reads } = await market(
    (period) => (period === '15m' ? chart(period, 4) : error(404)),
    'bars-1d',
  );
  const result = await read();
  expect(reads).toEqual(['chart:1h', 'chart:15m']);
  expect(result?.aggregation).toBe('15m');
  expect(result?.bars[0]).toMatchObject({
    close: price,
    volume: '4.000000000000000004',
  });
});
it.each([401, 403, 429, 500, 503])(
  'reports HTTP %i without a duplicate probe or lower priority read',
  async (status) => {
    const { adapter, read, reads } = await market(() => error(status));
    await expect(read()).rejects.toMatchObject({ status });
    expect(adapter.web?.catalog).toBe(status === 401 ? 'denied' : 'ready');
    expect(reads).toEqual(['chart:1h']);
  },
);
it('does not convert a connectivity failure into an empty chart', async () => {
  const { read, reads } = await market(() => {
    throw new TypeError('offline');
  });
  await expect(read()).rejects.toBeDefined();
  expect(reads).toEqual(['chart:1h']);
});
it('does not continue after cancellation even when a late 404 is delivered', async () => {
  const caller = new AbortController();
  const { read, reads } = await market(() => {
    caller.abort();
    return error(404);
  });
  await expect(read(false, caller.signal)).rejects.toBeDefined();
  expect(reads).toEqual(['chart:1h']);
});
it('never fills missing published indicators from a raw partition', async () => {
  const { read, reads } = await market(() => error(404));
  await expect(read(true)).resolves.toBeUndefined();
  expect(reads).toEqual(['chart:1h']);
});
it('still checks the projection when loading a primary chart', async () => {
  const { adapter, request, reads } = await market((period) => chart(period));
  const detach = adapter.watch!(request, {
    period: '1h',
    pinned: [],
    follow: null,
  });
  try {
    await vi.waitFor(() =>
      expect(adapter.history(request, '1h')?.projected).toBe(true),
    );
    expect(reads).toEqual(['chart:1h']);
  } finally {
    detach();
  }
});

it.each([0, 1])(
  'does not replace a projection with mismatched provenance (%i rows)',
  async (count) => {
    const { read, reads } = await market((period) =>
      chart(period, count, 'wrong-license'),
    );
    await expect(read()).rejects.toThrow('Market chart provenance changed');
    expect(reads).toEqual(['chart:1h']);
  },
);

it.each([403, 503])(
  'propagates a finer publication error (%i) instead of reporting no bars',
  async (status) => {
    const { read, reads } = await market(
      (period) => (period === '1h' ? error(404) : error(status)),
      'bars-1d',
    );
    await expect(read()).rejects.toMatchObject({ status });
    expect(reads).toEqual(['chart:1h', 'chart:15m']);
  },
);

it('stops probing finer periods after an aborted 404', async () => {
  const caller = new AbortController();
  const { read, reads } = await market((period) => {
    if (period === '15m') caller.abort();
    return error(404);
  }, 'bars-1d');
  await expect(read(false, caller.signal)).rejects.toBeDefined();
  expect(reads).toEqual(['chart:1h', 'chart:15m']);
});

it('drops a disabled comparison, ignores late responses and reports a fresh read failure', async () => {
  const pending: Array<{
    resolve(history: MarketHistory): void;
    reject(error: Error): void;
  }> = [];
  const published = vi.fn<NonNullable<MarketDataAdapter['publishedHistory']>>(
    () =>
      new Promise<MarketHistory>((resolve, reject) => {
        pending.push({ resolve, reject });
      }),
  );
  const adapter = { ...createWebMarketAdapter(), publishedHistory: published };
  const hook = renderHook(
    (enabled: boolean) =>
      usePublishedHistory(
        adapter,
        instrument_id,
        'hyperliquid-perp',
        '1h',
        enabled,
        false,
      ),
    { initialProps: true },
  );
  const history = {
    bars: [],
    indicators: [],
    source,
    adjustment: 'raw',
    coverage: 'synthetic',
  };
  try {
    await act(async () => pending[0].resolve(history));
    expect(hook.result.current?.history).toBe(history);
    hook.rerender(false);
    hook.rerender(true);
    expect(hook.result.current).toBeUndefined();
    hook.rerender(false);
    expect(published.mock.calls[1][2].signal.aborted).toBe(true);
    hook.rerender(true);
    await act(async () => pending[1].resolve(history));
    expect(hook.result.current).toBeUndefined();
    await act(async () => pending[2].reject(Error('synthetic failure')));
    expect(hook.result.current?.failed).toBe(true);
    expect(hook.result.current?.history).toBeUndefined();
  } finally {
    hook.unmount();
  }
});
