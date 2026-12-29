import { afterEach, expect, it, vi } from 'vitest';
import { cancelBacktestJob } from '../api/backtestsWeb';
import { readDecisionSignals } from '../api/decisionSignalsWeb';
import { readSubaccountAudit } from '../api/subaccountsWeb';

import { readProjectedMarketChart } from '../api/marketChartWeb';
import type { Track } from '../api/marketWebModel';
import type { MarketHistory } from '../domain/market/marketData';
import {
  hasEarlierHistory,
  mergeMarketHistories,
} from '../features/market/marketChartOptions';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('round-trips an audit sequence and its cursor without rounding the int64', async () => {
  const id = '9223372036854775806';
  const urls: URL[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    urls.push(new URL(request.url));
    return new Response(
      '{"items":[{"audit_id":' + id + '}],"next_before":' + id + '}',
      { headers: { 'content-type': 'application/json' } },
    );
  });
  const first = await readSubaccountAudit();
  expect(first.items[0]?.audit_id).toBe(id);
  expect(first.next_before).toBe(id);
  await readSubaccountAudit({ before: first.next_before ?? undefined });
  expect(urls[1]?.searchParams.get('before')).toBe(id);
});

it('does not label an unknown route or a mismatched status as an unpublished decision plan', async () => {
  for (const [status, code] of [
    [404, 'route_unknown'],
    [503, 'decision_not_published'],
  ] as const) {
    vi.stubGlobal('fetch', async () =>
      Response.json({ error: { code } }, { status }),
    );
    await expect(readDecisionSignals()).rejects.toMatchObject({ status, code });
  }
});

it('checks a timed-out cancellation before sending another write and preserves its exact job ID', async () => {
  const id = '9007199254740993';
  const path = '/api/v1/backtests/' + id;
  let writes = 0;
  const events: string[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    const url = new URL(request.url);
    events.push(request.method + ' ' + url.pathname);
    if (url.pathname === '/api/v1/me/capabilities') {
      return Response.json({
        subject: 'admin',
        csrf_token: 'test',
        products: ['backtest_submission'],
      });
    }
    if (request.method === 'POST' && url.pathname === path + '/cancel') {
      writes++;
      return Response.json(
        { error: { code: 'upstream_timeout' } },
        { status: 504 },
      );
    }
    if (request.method === 'GET' && url.pathname === path) {
      const fields =
        writes === 0
          ? '"status":"running"'
          : '"status":"failed","error":"job_cancelled"';
      return new Response('{"id":' + id + ',"request":{},' + fields + '}', {
        headers: { 'content-type': 'application/json' },
      });
    }
    throw Error('Unexpected request');
  });
  await expect(cancelBacktestJob(id)).rejects.toMatchObject({ status: 504 });
  events.length = 0;
  await expect(cancelBacktestJob(id)).resolves.toMatchObject({
    id,
    error: 'job_cancelled',
  });
  expect(events).toContain('GET ' + path);
  expect(writes).toBe(1);
});

it('does not write after a failed read or confirmation for a mismatched or finished job', async () => {
  for (const response of [
    Response.json({}, { status: 403 }),
    Response.json({ id: 43, status: 'running', request: {} }),
    Response.json({ id: 42, status: 'succeeded', request: {} }),
  ]) {
    let writes = 0;
    vi.stubGlobal('fetch', async (request: Request) => {
      if (request.method === 'POST') writes++;
      return response;
    });
    await expect(
      cancelBacktestJob('42', { bearerToken: 'fixture' }),
    ).rejects.toThrow();
    expect(writes).toBe(0);
  }
});

function projection(day: string): MarketHistory {
  const bar = {
    time: day + 'T00:00:00Z',
    open: '1',
    high: '1',
    low: '1',
    close: '1',
    volume: '2',
  };
  return {
    bars: [bar],
    indicators: [],
    source: 'ibkr',
    adjustment: 'raw',
    coverage: 'historical',
    projected: true,
    delayTier: 'delayed',
    chartCoverage: {
      historyComplete: true,
      closedBars: 3,
      returnedClosedBars: 1,
      returnedProvisional: false,
      firstClosedOpenTs: '2026-10-01T00:00:00Z',
      lastClosedEndTs: '2026-10-04T00:00:00Z',
    },
  };
}
it('never presents other suppliers, adjustment bases, or delay tiers as one history', () => {
  const earlier = projection('2026-10-02');
  const latest = projection('2026-10-03');
  for (const change of [
    { source: 'other' },
    { adjustment: 'split' },
    { delayTier: 'realtime' as const },
  ]) {
    expect(() =>
      mergeMarketHistories({ ...earlier, ...change }, latest),
    ).toThrow();
  }
});
it('counts loaded closed bars once on an overlapping continuation and preserves the latest provisional bar', () => {
  const earlier = projection('2026-10-02');
  const latest = projection('2026-10-03');
  const preview = {
    ...latest.bars[0],
    time: '2026-10-04T00:00:00Z',
    provisional: true,
  };
  const result = mergeMarketHistories(
    { ...earlier, bars: [...earlier.bars, ...latest.bars] },
    { ...latest, bars: [...latest.bars, preview] },
  );
  expect(result.bars).toHaveLength(3);
  expect(result.chartCoverage).toMatchObject({
    returnedClosedBars: 2,
    returnedProvisional: true,
  });
});

it('uses a left window for an earlier read even if the current page has a forward cursor', async () => {
  const latest = projection('2026-10-03');
  expect(hasEarlierHistory(latest)).toBe(true);
  const nextStart = '2026-10-04T00:00:00Z';
  expect(hasEarlierHistory({ ...projection('2026-10-01'), nextStart })).toBe(
    false,
  );
  const beforeTime = latest.bars[0].time;
  const track = {
    partition: {
      instrument_id: 'SPY.ARCA',
      source: 'ibkr',
      product: 'us_equities_l1',
    },
    indexed: { lastAvailable: nextStart },
  } as unknown as Track;
  const requests: URL[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    requests.push(new URL(request.url));
    return Response.json({}, { status: 404 });
  });
  await readProjectedMarketChart(
    track,
    '1w',
    false,
    new AbortController().signal,
    { beforeTime, nextStart },
  );
  expect(requests[0].searchParams.get('end')).toBe(beforeTime);
  expect(Date.parse(requests[0].searchParams.get('start')!)).toBeLessThan(
    Date.parse(beforeTime),
  );
});
it('rejects invalid audit sequences and cursors before they can be used', async () => {
  for (const id of ['0', '-1', '1.25', '9223372036854775808']) {
    let count = 0;
    vi.stubGlobal('fetch', async () => {
      count++;
      return new Response('{"items":[],"next_before":' + id + '}', {
        headers: { 'content-type': 'application/json' },
      });
    });
    await expect(readSubaccountAudit()).rejects.toThrow();
    await expect(readSubaccountAudit({ before: id })).rejects.toThrow();
    expect(count).toBe(1);
  }
});
it('uses the same isolated bearer context for read and write, and rejects a mismatched reply', async () => {
  const calls: Request[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    calls.push(request);
    return Response.json(
      request.method === 'GET'
        ? { id: 42, status: 'queued', request: {} }
        : { id: 43, status: 'failed', error: 'job_cancelled', request: {} },
    );
  });
  await expect(
    cancelBacktestJob('42', { bearerToken: 'fixture' }),
  ).rejects.toThrow('无法确认取消结果');
  expect(calls.map((r) => r.method)).toEqual(['GET', 'POST']);
  for (const request of calls) {
    expect(request.credentials).toBe('omit');
    expect(request.headers.get('Authorization')).toBe('Bearer fixture');
    expect(request.headers.has('X-CSRF-Token')).toBe(false);
  }
});

it('offers only intraday and daily Finance v1 projection periods, keeping weekly replay', async () => {
  const { projectedPeriods, periods } = await import(
    '../domain/market/marketData'
  );
  expect(projectedPeriods.map((p) => p.id)).toEqual([
    '1m',
    '5m',
    '15m',
    '1h',
    '4h',
    '1d',
  ]);
  expect(periods.some((p) => p.id === '1w')).toBe(true);
});
it('walks left past weekend closures until the coverage edge', async () => {
  const start = '2026-11-13T20:59:00Z';
  const beforeTime = '2026-11-16T14:30:00Z';
  const partition = {
    instrument_id: 'TEST.XNAS',
    source: 'ibkr',
    product: 'us_equities_l1',
  };
  const track = {
    partition,
    window: { policy: { license: 'fixture' } },
    indexed: { lastAvailable: beforeTime },
  } as unknown as Track;
  const requests: URL[] = [];
  vi.stubGlobal('fetch', async (r: Request) => {
    const url = new URL(r.url);
    requests.push(url);
    const hit = Date.parse(url.searchParams.get('start')!) <= Date.parse(start);
    return Response.json({
      series: { ...partition, timeframe: '1m', adjustment: 'raw' },
      provenance: { license: 'fixture', display: 'authorized_display' },
      indicators: [],
      coverage: { first_closed_open_ts: start },
      rows: hit
        ? [
            {
              bar: {
                open_ts: start,
                end_ts: '2026-11-13T21:00:00Z',
                open: '1',
                close: '1',
                high: '1',
                low: '1',
                volume: '1',
              },
              provisional: false,
            },
          ]
        : [],
    });
  });
  const result = await readProjectedMarketChart(
    track,
    '1m',
    false,
    new AbortController().signal,
    { beforeTime },
  );
  expect(requests.length).toBeGreaterThan(1);
  requests
    .slice(1)
    .forEach((url, i) =>
      expect(url.searchParams.get('end')).toBe(
        requests[i].searchParams.get('start'),
      ),
    );
  expect(result?.bars[0].time).toBe(start);
  expect(hasEarlierHistory(result!)).toBe(false);
});
it('aligns displaced indicators after merging any page boundary and excludes provisional origins', async () => {
  const { alignChartStudyPoints } = await import(
    '../domain/market/chartStudies'
  );
  const lines = [0, 0, 26, 26, -26].map((displacement) => ({
    label: 'test',
    color: 'black',
    displacement,
  }));
  const points = Array.from({ length: 900 }, (_, i) => ({
    status: 'ready' as const,
    values: lines.map((_, c) => String(1000 + 10 * i + c)),
  }));
  function page(first: number, last: number): MarketHistory {
    const base = projection('2026-11-16');
    const rawPoints = points.slice(first, last);
    const bars = rawPoints.map((_, i) => ({
      ...base.bars[0],
      time: new Date(Date.UTC(2026, 10, 16, 0, i + first)).toISOString(),
      provisional: i + first === 899,
    }));
    return {
      ...base,
      bars,
      indicators: [
        {
          id: 'ichi',
          label: 'ichi',
          pane: 0,
          lines,
          rawPoints,
          points: alignChartStudyPoints(rawPoints, lines, 899 - first),
        },
      ],
    };
  }
  for (const edge of [1, 149, 500, 899]) {
    const merged = mergeMarketHistories(page(0, edge), page(edge, 900));
    expect(merged.indicators[0].points).toEqual(
      alignChartStudyPoints(points, lines, 899),
    );
  }
});
