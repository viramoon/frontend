import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MarketChart } from '../components/MarketChart';

type Move = {
  time?: number;
  point?: { x: number; y: number };
  sourceEvent?: { clientX: number; clientY: number };
};

const chart = vi.hoisted(() => {
  const series = {
    getPane: () => ({ setStretchFactor: vi.fn() }),
    setData: vi.fn(),
    update: vi.fn(),
  };
  const scale = {
    fitContent: vi.fn(),
    getVisibleLogicalRange: vi.fn(),
    timeToIndex: vi.fn(),
    setVisibleLogicalRange: vi.fn(),
  };
  return {
    addSeries: () => series,
    timeScale: () => scale,
    subscribeCrosshairMove: vi.fn<(handler: (event: Move) => void) => void>(),
    setCrosshairPosition: vi.fn(),
    clearCrosshairPosition: vi.fn(),
    remove: vi.fn(),
  };
});

vi.mock('lightweight-charts', async (load) => ({
  ...(await load<typeof import('lightweight-charts')>()),
  createChart: () => chart,
  createSeriesMarkers: () => ({ setMarkers: vi.fn() }),
}));

const bars = ['03', '04', '05'].map((day, index) => ({
  time: `2000-01-${day}T00:00:00Z`,
  open: '100',
  high: '110',
  low: '90',
  close: String(100 + index),
  volume: '3',
}));
const props = { instrument: 'SYNTH.XNYS', currency: 'USD', bars };
const first = Date.parse(bars[0].time) / 1000;
const last = Date.parse(bars[2].time) / 1000;
const slider = () => screen.getByRole('slider', { name: 'K 线时间' });
const change = (value: string) =>
  fireEvent.change(slider(), { target: { value } });
function move(event: Move) {
  const handler = chart.subscribeCrosshairMove.mock.lastCall![0];
  act(() => handler(event));
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {});
  vi.stubGlobal('CanvasRenderingContext2D', class {});
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('keeps the focused fill and then the keyboard choice across layout callbacks', () => {
  render(
    <MarketChart
      {...props}
      focusTime={bars[2].time}
      markers={[
        {
          id: 'buy',
          label: '买入（已选）',
          time: bars[0].time,
          barTime: bars[0].time,
        },
      ]}
    />,
  );
  move({ time: first });
  expect(slider()).toHaveValue('2');
  change('0');
  chart.setCrosshairPosition.mockClear();
  move({ time: last, point: { x: 201, y: 36 } });
  expect(slider()).toHaveValue('0');
  expect(screen.getByText(/买入（已选）/)).toBeVisible();
  expect(chart.setCrosshairPosition).toHaveBeenCalledExactlyOnceWith(
    100,
    first,
    chart.addSeries(),
  );
  move({ time: first });
  expect(chart.setCrosshairPosition).toHaveBeenCalledOnce();
});

it('preserves an event selection across blank canvas positions and releases it on pointer movement', () => {
  render(
    <MarketChart
      {...props}
      events={[{ id: 'synthetic', time: bars[0].time, label: '合成事件' }]}
    />,
  );
  const sourceEvent = { clientX: 600, clientY: 80 };
  move({ time: last, sourceEvent });
  fireEvent.click(screen.getByRole('button', { name: /合成事件/ }));
  chart.setCrosshairPosition.mockClear();
  move({ point: { x: 300, y: 12 } });
  expect(chart.setCrosshairPosition).toHaveBeenLastCalledWith(
    100,
    first,
    chart.addSeries(),
  );
  move({ time: last, sourceEvent });
  expect(slider()).toHaveValue('0');
  move({ time: last, sourceEvent: { ...sourceEvent, clientX: 601 } });
  expect(slider()).toHaveValue('2');
  move({ time: first });
  expect(slider()).toHaveValue('0');
});

it('lets a pointer re-enter at the same location after leaving the chart', () => {
  render(<MarketChart {...props} />);
  const sourceEvent = { clientX: 620, clientY: 90 };
  move({ time: last, sourceEvent });
  change('0');
  move({});
  expect(slider()).toHaveValue('0');
  move({ time: last, sourceEvent });
  expect(slider()).toHaveValue('2');
});

it('keeps historical bars, follows the latest appended bar and releases a replaced series', () => {
  const view = render(<MarketChart {...props} />);
  change('0');
  const revised = [...bars.slice(0, 2), { ...bars[2], close: '103' }];
  view.rerender(<MarketChart {...props} bars={revised} />);
  move({ time: last });
  expect(slider()).toHaveValue('0');
  change('2');
  const next = { ...bars[2], time: '2000-01-06T00:00:00Z', close: '104' };
  view.rerender(<MarketChart {...props} bars={[...revised, next]} />);
  move({ time: last });
  expect(slider()).toHaveValue('3');
  expect(chart.setCrosshairPosition).toHaveBeenLastCalledWith(
    104,
    Date.parse(next.time) / 1000,
    chart.addSeries(),
  );
  view.rerender(<MarketChart {...props} />);
  expect(chart.clearCrosshairPosition).toHaveBeenCalledOnce();
  move({ time: first });
  expect(slider()).toHaveValue('0');
});

it('brings the selected logical bar back into a narrower viewport with a comparison series', () => {
  render(
    <MarketChart
      {...props}
      comparison={{
        label: '基准',
        currency: 'USD',
        bars: [{ ...bars[0], time: '2000-01-02T00:00:00Z' }, ...bars],
      }}
    />,
  );
  change('0');
  const scale = chart.timeScale();
  scale.getVisibleLogicalRange.mockReturnValueOnce({ from: 2, to: 3 });
  scale.timeToIndex.mockReturnValueOnce(1);
  move({ time: last, point: { x: 201, y: 36 } });
  expect(scale.timeToIndex).toHaveBeenCalledWith(first);
  expect(scale.setVisibleLogicalRange).toHaveBeenCalledExactlyOnceWith({
    from: 0.5,
    to: 1.5,
  });
  move({ time: first });
  expect(scale.setVisibleLogicalRange).toHaveBeenCalledOnce();
  expect(slider()).toHaveValue('0');
});

it.each(['wheel', 'pointerdown'])(
  'yields to a deliberate %s gesture before its scale callback',
  (type) => {
    const view = render(<MarketChart {...props} />);
    change('0');
    const host = view.container.querySelector('.market-chart-canvas')!;
    fireEvent(host, new Event(type, { bubbles: true }));
    move({ time: last, point: { x: 10, y: 20 } });
    expect(slider()).toHaveValue('2');
    change('0');
    move({ time: last, point: { x: 10, y: 20 } });
    expect(slider()).toHaveValue('0');
    const remove = vi.spyOn(host, 'removeEventListener');
    view.unmount();
    expect(remove).toHaveBeenCalledWith(type, expect.any(Function), true);
  },
);

it('does not recursively reposition while applying a narrower logical range', () => {
  render(<MarketChart {...props} />);
  change('0');
  chart.setCrosshairPosition.mockClear();
  const scale = chart.timeScale();
  scale.getVisibleLogicalRange.mockReturnValueOnce({ from: 1, to: 2 });
  scale.timeToIndex.mockReturnValueOnce(0);
  scale.setVisibleLogicalRange.mockImplementationOnce(() =>
    move({ time: last }),
  );
  move({ time: last });
  expect(chart.setCrosshairPosition).toHaveBeenCalledOnce();
  expect(slider()).toHaveValue('0');
});
