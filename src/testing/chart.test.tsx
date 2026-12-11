import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LineStyle } from 'lightweight-charts';
import { MarketChart } from '../components/MarketChart';
import type {
  ChartBar,
  ChartIndicator,
  ChartMarker,
  ChartPriceLevel,
} from '../domain/market/chart';
import { DataState, SourceDetails } from '../components/TerminalStates';

const chartMock = vi.hoisted(() => {
  const chartSeries = () => {
    const pane = { setStretchFactor: vi.fn() };
    return {
      setData: vi.fn(),
      update: vi.fn(),
      getPane: () => pane,
      createPriceLine: vi.fn((options: unknown) => ({ options })),
      removePriceLine: vi.fn(),
      applyOptions: vi.fn(),
    };
  };
  const candle = chartSeries();
  const volume = chartSeries();
  const indicator = chartSeries();
  const setMarkers = vi.fn();
  const timescale = { fitContent: vi.fn(), getVisibleLogicalRange: vi.fn() };
  const chart = {
    addSeries: vi.fn((_series, _options, pane?: number) =>
      pane === undefined ? candle : pane === 1 ? volume : indicator,
    ),
    remove: vi.fn(),
    setCrosshairPosition: vi.fn(),
    subscribeCrosshairMove:
      vi.fn<(callback: (event: { time: number }) => void) => void>(),
    timeScale: () => timescale,
  };
  return {
    candle,
    volume,
    indicator,
    timescale,
    chart,
    setMarkers,
    create: vi.fn(() => chart),
  };
});

vi.mock('lightweight-charts', async (load) => ({
  ...(await load<typeof import('lightweight-charts')>()),
  createChart: chartMock.create,
  createSeriesMarkers: () => ({ setMarkers: chartMock.setMarkers }),
}));

const bars: readonly ChartBar[] = [
  {
    time: '2026-11-03T12:00:00Z',
    open: '12345678901234567890.12345678',
    high: '12345678901234567890.12345680',
    low: '12345678901234567890.12345677',
    close: '12345678901234567890.12345679',
    volume: '9007199254740993.00000100',
  },
  {
    time: '2026-11-03T13:00:00Z',
    open: '22.60000000',
    high: '22.62000000',
    low: '21.96000000',
    close: '21.96800000',
    volume: '560.0000',
  },
];

const chartIndicator: ChartIndicator = {
  id: 'fixture-measure',
  label: '合成指标',
  pane: 2,
  lines: [{ label: '合成值', color: '#ba9de1', histogram: true }],
  points: [{ status: 'warmup' }, { status: 'ready', values: ['20.123456789'] }],
};

function enableCanvas() {
  vi.stubGlobal('ResizeObserver', class ResizeObserver {});
  vi.stubGlobal('CanvasRenderingContext2D', class CanvasRenderingContext2D {});
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('终端图表', () => {
  it('adds dashed price levels and removes them independently from candlestick data', () => {
    enableCanvas();
    const levels: readonly ChartPriceLevel[] = [
      { label: 'Gamma Flip', price: '22.345678901234567890', tone: 'neutral' },
    ];
    const chart = render(
      <MarketChart bars={bars} instrument="SYN" currency="USD" />,
    );
    chart.rerender(
      <MarketChart
        bars={bars}
        instrument="SYN"
        currency="USD"
        priceLevels={levels}
      />,
    );
    expect(chartMock.candle.createPriceLine).toHaveBeenCalledWith(
      expect.objectContaining({
        price: Number(levels[0].price),
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
      }),
    );
    expect(screen.getByText(levels[0].price)).toBeVisible();
    chart.rerender(<MarketChart bars={bars} instrument="SYN" currency="USD" />);
    expect(chartMock.candle.removePriceLine).toHaveBeenCalledTimes(1);
    expect(chartMock.candle.setData).toHaveBeenCalledTimes(1);
    expect(chartMock.create).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('list', { name: '叠加关键位' })).toBeNull();
  });

  it('keeps exact OHLCV and directions available through the labeled range when canvas is unavailable', () => {
    render(
      <MarketChart
        bars={bars}
        instrument="DEMO"
        currency="USD"
        quantityUnit="股"
      />,
    );

    expect(screen.getByText(/当前环境无法绘制图表/)).toBeVisible();
    expect(chartMock.create).not.toHaveBeenCalled();
    expect(screen.getByText(bars[1].close)).toBeVisible();
    expect(screen.getByText('收跌')).toBeVisible();

    const slider = screen.getByRole('slider', { name: 'K 线时间' });
    expect(slider).toHaveAttribute(
      'aria-valuetext',
      `2026-11-03 13:00:00 UTC，收盘 ${bars[1].close} USD`,
    );
    fireEvent.change(slider, { target: { value: '0' } });

    const values = within(screen.getByLabelText('K 线精确读数'));
    for (const raw of [
      bars[0].open,
      bars[0].high,
      bars[0].low,
      bars[0].close,
      bars[0].volume,
    ]) {
      expect(values.getByText(raw)).toBeVisible();
    }
    expect(values.getByText('成交量（股）')).toBeVisible();
    expect(screen.getByText('收涨')).toBeVisible();
    expect(slider).toHaveAttribute(
      'aria-valuetext',
      `2026-11-03 12:00:00 UTC，收盘 ${bars[0].close} USD`,
    );
    expect(
      screen.getByRole('link', { name: /Lightweight Charts.*TradingView/ }),
    ).toHaveAttribute('href', 'https://www.tradingview.com/');
    expect(screen.getByRole('link', { name: '许可与署名' })).toHaveAttribute(
      'href',
      expect.stringContaining('third-party/lightweight-charts/NOTICE'),
    );
  });

  it('renders both approximate canvas series and resolves crosshair readings from the exact source strings', () => {
    vi.stubGlobal('ResizeObserver', class ResizeObserver {});
    vi.stubGlobal(
      'CanvasRenderingContext2D',
      class CanvasRenderingContext2D {},
    );
    const view = render(
      <MarketChart bars={bars} instrument="DEMO" currency="USD" />,
    );

    const firstTime = Date.parse(bars[0].time) / 1000;
    const secondTime = Date.parse(bars[1].time) / 1000;
    expect(chartMock.candle.setData).toHaveBeenCalledWith([
      expect.objectContaining({
        time: firstTime,
        close: Number(bars[0].close),
      }),
      expect.objectContaining({
        time: secondTime,
        close: Number(bars[1].close),
      }),
    ]);
    expect(chartMock.volume.setData).toHaveBeenCalledWith([
      expect.objectContaining({
        time: firstTime,
        value: Number(bars[0].volume),
      }),
      expect.objectContaining({
        time: secondTime,
        value: Number(bars[1].volume),
      }),
    ]);
    expect(chartMock.chart.addSeries.mock.calls[1][2]).toBe(1);
    expect(chartMock.candle.getPane().setStretchFactor).toHaveBeenCalledWith(3);
    expect(chartMock.volume.getPane().setStretchFactor).toHaveBeenCalledWith(1);

    const onCrosshairMove =
      chartMock.chart.subscribeCrosshairMove.mock.calls[0][0];
    act(() => onCrosshairMove({ time: firstTime }));
    expect(screen.getByText(bars[0].close)).toBeVisible();
    expect(screen.getByText(bars[0].volume)).toBeVisible();

    fireEvent.change(screen.getByRole('slider'), { target: { value: '1' } });
    expect(chartMock.chart.setCrosshairPosition).toHaveBeenCalledWith(
      Number(bars[1].close),
      secondTime,
      chartMock.candle,
    );
    view.unmount();
    expect(chartMock.chart.remove).toHaveBeenCalledOnce();
  });

  it('draws an indicator pane with gaps and retains exact provisional indicator text', () => {
    vi.stubGlobal('ResizeObserver', class ResizeObserver {});
    vi.stubGlobal(
      'CanvasRenderingContext2D',
      class CanvasRenderingContext2D {},
    );

    const value = '-9007199254740993.000000000001';
    render(
      <MarketChart
        bars={[bars[0], { ...bars[1], provisional: true }]}
        instrument="DEMO"
        currency="USD"
        indicator={{
          id: 'demo',
          label: '演示指标',
          pane: 2,
          lines: [{ label: '柱值', color: '#ba9de1', histogram: true }],
          points: [
            { status: 'undefined' },
            { status: 'ready', values: [value] },
          ],
        }}
      />,
    );

    expect(chartMock.chart.addSeries.mock.calls[2][2]).toBe(2);
    expect(chartMock.indicator.setData).toHaveBeenCalledWith([
      { time: Date.parse(bars[0].time) / 1000 },
      { time: Date.parse(bars[1].time) / 1000, value: Number(value) },
    ]);
    expect(screen.getByText(value)).toBeVisible();
    expect(screen.getByText('未闭合预览')).toBeVisible();
    fireEvent.change(screen.getByRole('slider'), { target: { value: '0' } });
    expect(screen.getByText('指标不可用')).toBeVisible();
    expect(screen.queryByText(value)).toBeNull();
  });

  it('uses the chart color token for the canvas and exact indicator label', () => {
    enableCanvas();
    const stylesheet = document.createElement('style');
    stylesheet.textContent =
      '.market-chart-canvas { --chart-line-primary: #91b8f6; }';
    document.head.append(stylesheet);
    try {
      render(
        <MarketChart
          bars={bars}
          instrument="DEMO"
          currency="USD"
          indicator={{
            ...chartIndicator,
            lines: [{ label: '主题颜色', color: '--chart-line-primary' }],
          }}
        />,
      );

      expect(chartMock.chart.addSeries).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ color: '#91b8f6' }),
        2,
      );
      expect(screen.getByText('主题颜色')).toHaveStyle({
        color: 'var(--chart-line-primary)',
      });
    } finally {
      stylesheet.remove();
    }
  });

  it('updates only the changed or appended tail and retains the prior historical reading', () => {
    vi.stubGlobal('ResizeObserver', class ResizeObserver {});
    vi.stubGlobal(
      'CanvasRenderingContext2D',
      class CanvasRenderingContext2D {},
    );
    const view = render(
      <MarketChart bars={bars} instrument="DEMO" currency="USD" />,
    );
    fireEvent.change(screen.getByRole('slider'), { target: { value: '0' } });
    const revised = { ...bars[1], close: '21.96800001' };
    view.rerender(
      <MarketChart
        bars={[bars[0], revised]}
        instrument="DEMO"
        currency="USD"
      />,
    );
    expect(chartMock.candle.update).toHaveBeenCalledTimes(1);
    expect(chartMock.candle.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ close: Number(revised.close) }),
    );
    const appended = { ...bars[1], time: '2026-11-03T14:00:00Z' };
    view.rerender(
      <MarketChart
        bars={[bars[0], revised, appended]}
        instrument="DEMO"
        currency="USD"
      />,
    );
    expect(chartMock.candle.update).toHaveBeenCalledTimes(2);
    expect(chartMock.volume.update).toHaveBeenCalledTimes(2);
    expect(chartMock.candle.setData).toHaveBeenCalledOnce();
    expect(chartMock.create).toHaveBeenCalledOnce();
    expect(chartMock.chart.remove).not.toHaveBeenCalled();
    expect(screen.getByText(bars[0].close)).toBeVisible();
  });

  it('updates the latest candle, volume and sparse indicator, then appends without refitting', () => {
    enableCanvas();
    const props = { instrument: 'DEMO', currency: 'USD' };
    const view = render(
      <MarketChart {...props} bars={bars} indicator={chartIndicator} />,
    );
    const firstTime = Date.parse(bars[0].time) / 1000;
    const latestTime = Date.parse(bars[1].time) / 1000;
    const crosshair = chartMock.chart.subscribeCrosshairMove.mock.calls[0][0];
    act(() => crosshair({ time: firstTime }));

    const revised = {
      ...bars[1],
      close: '22.50000000000000001',
      volume: '561.12500',
    };
    const revisedBars = [bars[0], revised];
    const sparse = {
      ...chartIndicator,
      points: [chartIndicator.points[0], { status: 'undefined' } as const],
    };
    view.rerender(
      <MarketChart {...props} bars={revisedBars} indicator={sparse} />,
    );
    expect(chartMock.candle.update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        time: latestTime,
        close: Number(revised.close),
      }),
    );
    expect(chartMock.volume.update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        time: latestTime,
        value: Number(revised.volume),
      }),
    );
    expect(chartMock.indicator.update).toHaveBeenCalledExactlyOnceWith({
      time: latestTime,
    });
    expect(screen.getByText(bars[0].close)).toBeVisible();
    act(() => crosshair({ time: latestTime }));
    expect(screen.getByText(revised.close)).toBeVisible();
    expect(screen.getByText('指标不可用')).toBeVisible();

    view.rerender(
      <MarketChart
        {...props}
        bars={revisedBars.map((bar) => ({ ...bar }))}
        indicator={{
          ...sparse,
          lines: sparse.lines.map((line) => ({ ...line })),
          points: sparse.points.map((point) => ({ ...point })),
        }}
      />,
    );
    for (const series of [
      chartMock.candle,
      chartMock.volume,
      chartMock.indicator,
    ])
      expect(series.update).toHaveBeenCalledTimes(1);

    const appended = {
      ...revised,
      time: '2026-11-03T14:00:00Z',
      close: '22.551000000000000001',
    };
    const appendedTime = Date.parse(appended.time) / 1000;
    view.rerender(
      <MarketChart
        {...props}
        bars={[...revisedBars, appended]}
        indicator={{
          ...sparse,
          points: [...sparse.points, chartIndicator.points[1]],
        }}
      />,
    );
    expect(chartMock.candle.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        time: appendedTime,
        close: Number(appended.close),
      }),
    );
    expect(chartMock.volume.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        time: appendedTime,
        value: Number(appended.volume),
      }),
    );
    expect(chartMock.indicator.update).toHaveBeenLastCalledWith({
      time: appendedTime,
      value: 20.123456789,
    });
    expect(screen.getByText(appended.close)).toBeVisible();
    act(() => crosshair({ time: latestTime }));
    expect(screen.getByText(revised.close)).toBeVisible();
    act(() => crosshair({ time: appendedTime }));
    expect(screen.getByText(appended.close)).toBeVisible();
    expect(screen.getByText('20.123456789')).toBeVisible();
    for (const series of [
      chartMock.candle,
      chartMock.volume,
      chartMock.indicator,
    ])
      expect(series.setData).toHaveBeenCalledOnce();
    expect(chartMock.create).toHaveBeenCalledOnce();
    expect(chartMock.timescale.fitContent).toHaveBeenCalledOnce();
    expect(chartMock.chart.remove).not.toHaveBeenCalled();
  });

  it('resets on exact historical changes, a revised candle before an append, backfill and a shortened range', () => {
    enableCanvas();
    const props = {
      instrument: 'DEMO',
      currency: 'USD',
      indicator: chartIndicator,
    };
    const view = render(<MarketChart {...props} bars={bars} />);
    const corrected = { ...bars[0], close: '12345678901234567890.12345678' };
    expect(Number(corrected.close)).toBe(Number(bars[0].close));
    const correctedBars = [corrected, bars[1]];
    view.rerender(<MarketChart {...props} bars={correctedBars} />);
    const correctedIndicator: ChartIndicator = {
      ...chartIndicator,
      points: [
        { status: 'ready', values: ['19.999999999999999999'] },
        chartIndicator.points[1],
      ],
    };
    view.rerender(
      <MarketChart
        {...props}
        bars={correctedBars}
        indicator={correctedIndicator}
      />,
    );
    const appended = { ...bars[1], time: '2026-11-03T14:00:00Z' };
    view.rerender(
      <MarketChart
        {...props}
        bars={[corrected, { ...bars[1], volume: '561.12500' }, appended]}
        indicator={correctedIndicator}
      />,
    );
    const backfill = { ...corrected, time: '2026-11-03T11:00:00Z' };
    view.rerender(
      <MarketChart {...props} bars={[backfill, ...correctedBars]} />,
    );
    view.rerender(<MarketChart {...props} bars={correctedBars.slice(1)} />);

    for (const series of [
      chartMock.candle,
      chartMock.volume,
      chartMock.indicator,
    ]) {
      expect(series.setData).toHaveBeenCalledTimes(6);
      expect(series.update).not.toHaveBeenCalled();
    }
    expect(chartMock.timescale.fitContent).toHaveBeenCalledTimes(6);
    expect(chartMock.create).toHaveBeenCalledOnce();
    expect(screen.getByText(bars[1].close)).toBeVisible();
  });

  it('makes an existing trade marker visible when its candle is appended', () => {
    enableCanvas();
    const appended = { ...bars[1], time: '2026-11-03T14:00:00Z' };
    const price = '21.968000000000000001';
    const marker: ChartMarker = {
      id: 'synthetic-trade',
      time: '2026-11-03T14:00:01Z',
      barTime: appended.time,
      label: '合成买入',
      side: 'buy',
      price,
    };
    const props = { instrument: 'DEMO', currency: 'USD', markers: [marker] };
    const view = render(<MarketChart {...props} bars={bars} />);
    expect(chartMock.setMarkers).toHaveBeenCalledExactlyOnceWith([]);

    const extended = [...bars, appended];
    view.rerender(<MarketChart {...props} bars={extended} />);
    expect(chartMock.setMarkers).toHaveBeenLastCalledWith([
      expect.objectContaining({
        time: Date.parse(appended.time) / 1000,
        text: marker.label,
        position: 'belowBar',
      }),
    ]);
    expect(screen.getByRole('list', { name: 'K 线标记' })).toHaveTextContent(
      price,
    );

    view.rerender(
      <MarketChart {...props} bars={extended.map((bar) => ({ ...bar }))} />,
    );
    expect(chartMock.setMarkers).toHaveBeenCalledTimes(2);
    expect(chartMock.candle.update).toHaveBeenCalledOnce();
    expect(chartMock.timescale.fitContent).toHaveBeenCalledOnce();
  });

  it('initializes new series for indicator, timezone, instrument and chart key changes', () => {
    enableCanvas();
    const props = { instrument: 'DEMO', currency: 'USD', bars };
    const view = render(
      <MarketChart key="1h" {...props} indicator={chartIndicator} />,
    );
    const overlay = { ...chartIndicator, pane: 0 } as const;
    view.rerender(<MarketChart key="1h" {...props} indicator={overlay} />);
    view.rerender(
      <MarketChart
        key="1h"
        {...props}
        indicator={overlay}
        timeZone="America/New_York"
      />,
    );
    view.rerender(
      <MarketChart
        key="1h"
        {...props}
        instrument="ANOTHER"
        indicator={overlay}
      />,
    );
    view.rerender(
      <MarketChart
        key="4h"
        {...props}
        instrument="ANOTHER"
        indicator={overlay}
      />,
    );

    expect(chartMock.create).toHaveBeenCalledTimes(5);
    expect(chartMock.chart.remove).toHaveBeenCalledTimes(4);
    for (const series of [
      chartMock.candle,
      chartMock.volume,
      chartMock.indicator,
    ]) {
      expect(series.setData).toHaveBeenCalledTimes(5);
      expect(series.update).not.toHaveBeenCalled();
    }
    expect(chartMock.chart.addSeries.mock.calls[5][2]).toBe(0);
  });

  it('releases its canvas for an empty range and retains exact reads if drawing fails', () => {
    enableCanvas();
    const props = { instrument: 'DEMO', currency: 'USD' };
    const view = render(<MarketChart {...props} bars={bars} />);
    view.rerender(<MarketChart {...props} bars={[]} />);
    expect(screen.getByText('暂无 K 线')).toBeVisible();
    expect(chartMock.chart.remove).toHaveBeenCalledOnce();

    view.rerender(<MarketChart {...props} bars={bars} />);
    expect(chartMock.candle.setData).toHaveBeenCalledTimes(2);
    chartMock.candle.update.mockImplementationOnce(() => {
      throw new Error('fixture canvas failure');
    });
    const replacement = { ...bars[1], close: '21.960000000000000001' };
    view.rerender(<MarketChart {...props} bars={[bars[0], replacement]} />);
    expect(chartMock.chart.remove).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/当前环境无法绘制图表/)).toBeVisible();
    expect(screen.getByText(replacement.close)).toBeVisible();
  });
});

describe('共享行情状态', () => {
  it.each([
    ['loading', '正在加载'],
    ['stale', '数据陈旧'],
    ['denied', '无权查看'],
    ['empty', '暂无数据'],
  ] as const)('renders a textual %s indication', (kind, content) => {
    render(<DataState kind={kind} detail="状态说明" />);
    expect(screen.getByText(content)).toBeVisible();
    expect(screen.getByText('状态说明')).toBeVisible();
    if (kind === 'loading')
      expect(screen.getByRole('status')).toHaveTextContent(content);
  });

  it('identifies fixture, replay, delay, stale provenance and source time in text', () => {
    render(
      <SourceDetails
        source="合成行情 A"
        asOf="2026-11-03T13:00:00.120000Z"
        freshness="stale"
        fixture
        replay
        delay="15 分钟"
      />,
    );

    for (const label of [
      'Fixture · 示例数据',
      '回放',
      '延迟 15 分钟',
      '合成行情 A',
      '数据陈旧',
    ]) {
      expect(screen.getByText(label)).toBeVisible();
    }
    expect(screen.getByText('2026-11-03 13:00:00.120000 UTC')).toHaveAttribute(
      'datetime',
      '2026-11-03T13:00:00.120000Z',
    );
  });

  it('adds the live indicator only to a fresh real-time reading', () => {
    const props = {
      source: '行情演示',
      asOf: '2000-01-03T12:00:00Z',
      live: true,
    };
    const { rerender } = render(
      <SourceDetails {...props} freshness="current" />,
    );
    expect(screen.getByText('已更新')).toHaveClass('freshness-live');

    rerender(<SourceDetails {...props} freshness="stale" />);
    expect(screen.getByText('数据陈旧')).not.toHaveClass('freshness-live');

    rerender(<SourceDetails {...props} freshness="current" fixture replay />);
    expect(screen.getByText('已更新')).not.toHaveClass('freshness-live');

    rerender(<SourceDetails {...props} freshness="current" delay="15 分钟" />);
    expect(screen.getByText('已更新')).not.toHaveClass('freshness-live');
  });
});
