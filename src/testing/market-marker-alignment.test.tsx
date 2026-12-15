import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MarketChart } from '../components/MarketChart';
import type { ChartBar } from '../domain/market/chart';
import type { MarketPeriod } from '../domain/market/marketData';
import { useBacktestMarkers } from '../features/market/marketChartOptions';

const setMarkers = vi.hoisted(() => vi.fn());
vi.mock('lightweight-charts', async (load) => ({
  ...(await load<typeof import('lightweight-charts')>()),
  createChart: () => ({
    addSeries: () => ({
      getPane: () => ({ setStretchFactor: vi.fn() }),
      setData: vi.fn(),
      update: vi.fn(),
    }),
    timeScale: () => ({ fitContent: vi.fn() }),
    subscribeCrosshairMove: vi.fn(),
    remove: vi.fn(),
  }),
  createSeriesMarkers: () => ({ setMarkers }),
}));

const instrument = 'SYNTH.XNYS';
const epoch = Date.UTC(2000, 0, 3, 12);
const at = (minute: number) => new Date(epoch + minute * 60_000).toISOString();
function bar(minute: number, end?: number): ChartBar {
  return {
    time: at(minute),
    end: end === undefined ? undefined : at(end),
    open: '100',
    high: '110',
    low: '90',
    close: '101',
    volume: '1',
  };
}
function fill(minute: number, delta = 0n, side = 'buy') {
  return {
    instrument_id: instrument,
    fill_ts: String(BigInt(epoch + minute * 60_000) * 1_000_000n + delta),
    side,
    price: '9007199254740993.000100',
    quantity: '0.000000012300',
  };
}
function reply(fills: ReturnType<typeof fill>[], id = 42) {
  return Response.json({
    id,
    request: {},
    status: 'succeeded',
    summary: { currency: 'USD', strategy_report: { fills } },
  });
}
function serve(...fills: ReturnType<typeof fill>[]) {
  const read = vi.fn(async () => reply(fills));
  vi.stubGlobal('fetch', read);
  return read;
}
function useMarkers(
  bars: readonly ChartBar[],
  period: MarketPeriod = '1m',
  id = '42',
) {
  return useBacktestMarkers(id, instrument, 'USD', bars, period, true);
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('matches half-open bars, excludes gaps and keeps simultaneous fills in source order', async () => {
  const bars = [bar(0, 1), bar(1, 2), bar(3, 4)];
  serve(
    fill(1),
    fill(0),
    fill(1, -1n),
    fill(1, 0n, 'sell'),
    fill(2),
    fill(0, -1n),
    fill(4),
    fill(4, -1n),
  );
  const { result } = renderHook(() => useMarkers(bars));
  await waitFor(() => expect(result.current.markers).toHaveLength(5));
  expect(
    result.current.markers?.map((m) => [m.id, m.barTime, m.label]),
  ).toEqual([
    ['42/1', at(0), '模拟买入'],
    ['42/2', at(0), '模拟买入'],
    ['42/0', at(1), '模拟买入'],
    ['42/3', at(1), '模拟卖出'],
    ['42/7', at(3), '模拟买入'],
  ]);
  expect(result.current.markers?.[1]).toMatchObject({
    price: '9007199254740993.000100',
    quantity: '0.000000012300',
    time: '2000-01-03T12:00:59.999999999Z',
  });
});

it('prefers the first covering input across overlaps, duplicate starts and different precisions', async () => {
  const duplicate = { ...bar(1, 5), time: at(1).replace('.000Z', 'Z') };
  const bars = [bar(0, 2), bar(1, 4), duplicate, bar(3, 6)];
  serve(fill(1), fill(2), fill(4), fill(5));
  const { result } = renderHook(() => useMarkers(bars));
  await waitFor(() =>
    expect(result.current.markers?.map((m) => m.barTime)).toEqual([
      at(0),
      at(1),
      duplicate.time,
      at(3),
    ]),
  );
});

it('keeps input precedence and the full valid extent for out-of-order bars', async () => {
  const bars = [bar(3, 4), bar(0, 5), bar(2, 6), bar(1, 2)];
  serve(fill(3), fill(0), fill(4), fill(5), fill(6));
  const { result } = renderHook(() => useMarkers(bars));
  await waitFor(() =>
    expect(result.current.markers?.map((m) => m.barTime)).toEqual([
      at(0),
      at(3),
      at(0),
      at(2),
    ]),
  );
});

it.each([
  ['1m', 1],
  ['5m', 5],
  ['15m', 15],
  ['1h', 60],
  ['4h', 240],
] as const)(
  'infers the %s close without losing sub-millisecond precision',
  async (period, minutes) => {
    const time = at(0).replace('.000Z', '.000000123Z');
    const bars = [{ ...bar(0), time }];
    serve(
      fill(0, 122n),
      fill(0, 123n),
      fill(minutes, 122n),
      fill(minutes, 123n),
    );
    const { result } = renderHook(() => useMarkers(bars, period));
    await waitFor(() =>
      expect(result.current.markers?.map((m) => [m.id, m.barTime])).toEqual([
        ['42/1', time],
        ['42/2', time],
      ]),
    );
  },
);

it.each([
  { period: '1d', bars: [bar(0, 1), bar(1)] },
  { period: '1w', bars: [bar(0)] },
  { period: '1m', bars: [] },
  { period: '1m', bars: [{ ...bar(0), time: '2000-02-31T00:00:00Z' }, bar(1)] },
  {
    period: '1m',
    bars: [{ ...bar(0), end: '2000-01-03T12:01:00.1234567890Z' }],
  },
  { period: '1h', bars: [{ ...bar(0), time: 'invalid' }] },
  { period: '1m', bars: [{ ...bar(0), end: 'invalid' }] },
  { period: '1m', bars: [bar(1, 1)] },
  { period: '1m', bars: [bar(1, 0)] },
] satisfies { period: MarketPeriod; bars: ChartBar[] }[])(
  'does not fetch a window without verifiable boundaries %#',
  ({ period, bars }) => {
    const read = serve(fill(0));
    const { result } = renderHook(() => useMarkers(bars, period));
    expect(result.current).toEqual({
      status: '当前周期缺少可核验的成交标记范围',
    });
    expect(read).not.toHaveBeenCalled();
  },
);

it.each(['1d', '1w'] as const)(
  'skips an incomplete first %s session without hiding later verified bars',
  async (period) => {
    const bars = [bar(0), bar(1440, 1830)];
    const read = serve(fill(0), fill(1440), fill(1830));
    const { result } = renderHook(() => useMarkers(bars, period));
    await waitFor(() =>
      expect(result.current.markers?.map((marker) => marker.id)).toEqual([
        '42/1',
      ]),
    );
    expect(read).toHaveBeenCalledOnce();
  },
);

it('includes fills covered by an earlier, longer bar past the final close', async () => {
  const bars = [bar(0, 8), bar(1, 2), bar(4, 5)];
  serve(fill(7), fill(2), fill(5), fill(8));
  const { result } = renderHook(() => useMarkers(bars));
  await waitFor(() =>
    expect(
      result.current.markers?.map(({ id, barTime }) => [id, barTime]),
    ).toEqual([
      ['42/1', at(0)],
      ['42/2', at(0)],
      ['42/0', at(0)],
    ]),
  );
});

it('does not inspect bars while disabled or without a selected job', () => {
  const inspect = vi.fn(() => at(1));
  const bars = [
    {
      ...bar(0),
      get end() {
        return inspect();
      },
    },
  ];
  const read = serve(fill(0));
  const { result, rerender } = renderHook(
    (enabled: boolean) =>
      useBacktestMarkers(
        enabled ? '' : '42',
        instrument,
        'USD',
        bars,
        '1m',
        enabled,
      ),
    { initialProps: false },
  );
  expect(result.current).toEqual({});
  rerender(true);
  expect(result.current).toEqual({});
  expect(inspect).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it('leaves incomplete interior sessions unmatched and recalculates corrected bars without a second read', async () => {
  const bars = [bar(0, 1), bar(1), bar(2, 3)];
  const read = serve(fill(1));
  const { result, rerender } = renderHook(
    (rows: ChartBar[]) => useMarkers(rows, '1d'),
    { initialProps: bars },
  );
  await waitFor(() =>
    expect(result.current.status).toBe('所选回测在当前标的和时间范围无成交'),
  );
  rerender([bars[0], bar(1, 2), bars[2]]);
  expect(result.current.markers?.[0].barTime).toBe(at(1));
  expect(read).toHaveBeenCalledOnce();
});

it('bounds interval reads for dense charts and reuses the same marker array on quote renders', async () => {
  let ends = 0;
  const bars = Array.from({ length: 750 }, (_, i) => {
    const row = bar(i, i + 1);
    return {
      ...row,
      get end() {
        ends++;
        return row.end;
      },
    };
  });
  const read = serve(...Array.from({ length: 250 }, (_, i) => fill(i * 3 + 1)));
  const { result, rerender } = renderHook(() => useMarkers(bars));
  await waitFor(() => expect(result.current.markers).toHaveLength(250));
  expect(ends).toBeLessThanOrEqual(bars.length * 3);
  const initial = ends;
  const markers = result.current.markers;
  rerender();
  expect(ends).toBe(initial);
  expect(result.current.markers).toBe(markers);
  expect(read).toHaveBeenCalledOnce();
});

it('does not resend unchanged markers to the canvas and clears them when disabled', async () => {
  vi.stubGlobal('ResizeObserver', class {});
  vi.stubGlobal('CanvasRenderingContext2D', class {});
  const bars = [bar(0, 1), bar(1, 2)];
  const read = serve(fill(1));
  function Panel({
    quote,
    enabled = true,
  }: {
    quote: string;
    enabled?: boolean;
  }) {
    const overlay = useBacktestMarkers(
      '42',
      instrument,
      'USD',
      bars,
      '1m',
      enabled,
    );
    return (
      <>
        <span>{quote}</span>
        <MarketChart
          instrument={instrument}
          currency="USD"
          bars={bars}
          markers={overlay.markers}
        />
      </>
    );
  }
  const panel = render(<Panel quote="100" />);
  await waitFor(() => expect(setMarkers).toHaveBeenCalledOnce());
  expect(setMarkers).toHaveBeenLastCalledWith([
    expect.objectContaining({
      text: '模拟买入',
      time: Date.parse(at(1)) / 1000,
    }),
  ]);
  panel.rerender(<Panel quote="101" />);
  expect(setMarkers).toHaveBeenCalledOnce();
  panel.rerender(<Panel quote="102" enabled={false} />);
  expect(setMarkers).toHaveBeenCalledTimes(2);
  expect(setMarkers).toHaveBeenLastCalledWith([]);
  expect(read).toHaveBeenCalledOnce();
});

it('reuses the active tooltip lookup across quotes but refreshes it on selection or marker changes', () => {
  const bars = [bar(0, 1), bar(1, 2)];
  const readTime = vi.fn(() => at(1));
  const markers = [
    {
      id: '42/0',
      time: at(1),
      label: '模拟买入',
      get barTime() {
        return readTime();
      },
    },
  ];
  const props = { bars, instrument, currency: 'USD', markers };
  const chart = render(<MarketChart {...props} />);
  expect(chart.getByRole('list', { name: 'K 线标记' }).textContent).toContain(
    '模拟买入',
  );
  const initial = readTime.mock.calls.length;
  chart.rerender(<MarketChart {...props} />);
  expect(readTime).toHaveBeenCalledTimes(initial);
  fireEvent.change(chart.getByRole('slider'), { target: { value: '0' } });
  expect(chart.queryByRole('list', { name: 'K 线标记' })).toBeNull();
  chart.rerender(
    <MarketChart
      {...props}
      markers={[
        { ...markers[0], time: at(0), barTime: at(0), label: '模拟卖出' },
      ]}
    />,
  );
  expect(chart.getByRole('list', { name: 'K 线标记' }).textContent).toContain(
    '模拟卖出',
  );
});

it('aborts a superseded read and never presents late or cleared results as current', async () => {
  const pending: { signal: AbortSignal; resolve(response: Response): void }[] =
    [];
  vi.stubGlobal(
    'fetch',
    (request: Request) =>
      new Promise<Response>((resolve) => {
        pending.push({ signal: request.signal, resolve });
      }),
  );
  const bars = [bar(0, 1)];
  const { result, rerender } = renderHook(
    (id: string) => useMarkers(bars, '1m', id),
    { initialProps: '42' },
  );
  expect(result.current.status).toBe('正在读取已有回测成交…');
  await waitFor(() => expect(pending).toHaveLength(1));
  rerender('43');
  await waitFor(() => expect(pending).toHaveLength(2));
  expect(pending[0].signal.aborted).toBe(true);
  await act(async () => pending[1].resolve(reply([fill(0)], 43)));
  await waitFor(() => expect(result.current.markers?.[0].id).toBe('43/0'));
  await act(async () => pending[0].resolve(reply([fill(0)])));
  expect(result.current.markers?.[0].id).toBe('43/0');
  rerender('');
  expect(result.current).toEqual({});
  rerender('43');
  expect(result.current).toEqual({ status: '正在读取已有回测成交…' });
  await waitFor(() => expect(pending).toHaveLength(3));
  await act(async () => pending[2].resolve(Response.json({}, { status: 503 })));
  await waitFor(() =>
    expect(result.current).toEqual({ status: '无法读取所选回测的成交' }),
  );
});
