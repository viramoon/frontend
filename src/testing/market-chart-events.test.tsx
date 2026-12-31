// Synthetic bars use fixed dates in 2000 and constant prices, with no external data.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MarketChart } from '../components/MarketChart';
import { MarketChartEvents } from '../components/MarketChartEvents';

afterEach(cleanup);

const at = (clock: string) => '2000-01-03T' + clock;
const bar = (time: string, end?: string) => ({
  time,
  end,
  open: '1',
  high: '1',
  low: '1',
  close: '1',
  volume: '1',
});
const event = (label: string, time: string, pending = false) => ({
  id: label,
  label,
  time,
  pending,
});

it('distinguishes gaps and future times from the first and last covered bars', () => {
  const onSelect = vi.fn();
  render(
    <MarketChartEvents
      timeZone="UTC"
      onSelect={onSelect}
      bars={[
        bar(at('12:00:00Z'), at('12:05:00Z')),
        bar(at('12:10:00Z'), at('12:15:00Z')),
      ]}
      events={[
        event('末柱内', at('12:12:00Z'), true),
        event('末柱结束', at('12:15:00Z'), true),
        event('缺口中', at('12:06:00Z'), true),
        event('首柱结束', at('12:05:00Z')),
        event('首柱开盘', at('12:00:00Z')),
        event('图前', at('11:59:59Z')),
        event('无效', 'invalid'),
        event('无效日期', '2000-02-31T12:00:00Z'),
      ]}
    />,
  );
  const items = screen.getAllByRole('listitem');
  expect(items.map((item) => item.dataset.timeState)).toEqual([
    'covered',
    'gap',
    'gap',
    'covered',
    'outside',
  ]);
  expect(items[1]).toHaveTextContent(/首柱结束.*图表时段缺口/);
  expect(items[2]).toHaveTextContent(/缺口中.*图表时段缺口.*待核对/);
  expect(items[4]).toHaveTextContent(/末柱结束.*图表时段之后.*待核对/);
  expect(screen.getAllByRole('button')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: /首柱开盘/ }));
  fireEvent.click(screen.getByRole('button', { name: /末柱内.*待核对/ }));
  expect(onSelect.mock.calls).toEqual([[0], [1]]);
});

it('sorts and matches adjacent boundaries across offsets at nanosecond precision', () => {
  const onSelect = vi.fn();
  render(
    <MarketChartEvents
      timeZone="UTC"
      onSelect={onSelect}
      bars={[
        bar(at('12:00:00Z'), at('12:05:00.00000001Z')),
        bar(at('13:05:00.000000010+01:00'), at('13:10:00+01:00')),
      ]}
      events={[
        event('边界', at('07:05:00.000000010-05:00')),
        event('边界前', at('12:05:00.000000009Z')),
      ]}
    />,
  );
  const buttons = screen.getAllByRole('button');
  expect(buttons[0]).toHaveTextContent('边界前');
  buttons.forEach((button) => fireEvent.click(button));
  expect(onSelect.mock.calls).toEqual([[0], [1]]);
});

it('treats date-only daily bars and events as UTC midnight', () => {
  const onSelect = vi.fn();
  render(
    <MarketChartEvents
      timeZone="America/New_York"
      onSelect={onSelect}
      bars={[bar('2000-01-03'), bar('2000-01-04', '2000-01-05')]}
      events={[
        event('首日', '2000-01-03'),
        event('次日零时', at('19:00:00-05:00')),
        event('结束', '2000-01-05'),
        event('不存在的日期', '2000-02-31'),
      ]}
    />,
  );
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
  for (const button of screen.getAllByRole('button')) fireEvent.click(button);
  expect(onSelect.mock.calls).toEqual([[0], [1]]);
  expect(screen.getByText(/结束/)).toHaveTextContent('图表时段之后');
});

it('enables selection on the chart only when updated data covers the gap', () => {
  const props = {
    currency: 'USD',
    instrument: 'SYNTH.XNYS',
    events: [event('补齐时段', at('12:06:00Z'))],
  };
  const first = bar(at('12:00:00Z'), at('12:05:00Z'));
  const last = bar(at('12:10:00Z'), at('12:15:00Z'));
  const view = render(<MarketChart {...props} bars={[first, last]} />);
  const button = { name: /补齐时段/ };
  expect(screen.queryByRole('button', button)).toBeNull();
  const middle = bar(at('12:05:00Z'), at('12:10:00Z'));
  view.rerender(<MarketChart {...props} bars={[first, middle, last]} />);
  fireEvent.click(screen.getByRole('button', button));
  expect(screen.getByRole('slider', { name: 'K 线时间' })).toHaveValue('1');
  view.rerender(
    <MarketChart
      {...props}
      bars={[first, { ...middle, end: 'invalid' }, last]}
    />,
  );
  expect(screen.queryByRole('button', button)).toBeNull();
});

it('uses the next open only for missing ends and refreshes indices when history changes', () => {
  const onSelect = vi.fn();
  const props = {
    onSelect,
    timeZone: 'UTC' as const,
    bars: [bar(at('12:00:00Z')), bar(at('12:10:00Z'))],
    events: [
      event('首柱', at('12:06:00Z')),
      event('末柱', at('12:10:00Z')),
      event('末柱后', at('12:10:00.000000001Z')),
    ],
  };
  const view = render(<MarketChartEvents {...props} />);
  expect(screen.getByText(/末柱后/)).toHaveTextContent('图表时段之后');
  for (const button of screen.getAllByRole('button')) fireEvent.click(button);
  const bars = [bar(at('11:00:00Z')), ...props.bars];
  view.rerender(<MarketChartEvents {...props} bars={bars} />);
  fireEvent.click(screen.getByRole('button', { name: /首柱/ }));
  expect(onSelect.mock.calls).toEqual([[0], [1], [1]]);
  const events = [event('首柱', at('12:10:00Z'))];
  view.rerender(<MarketChartEvents {...props} bars={bars} events={events} />);
  fireEvent.click(screen.getByRole('button', { name: /首柱/ }));
  expect(onSelect).toHaveBeenLastCalledWith(2);
});

it('bounds open-time reads and reuses matches while the selection callback changes', () => {
  let reads = 0;
  const bars = Array.from({ length: 4096 }, (_, minute) => {
    const time = new Date(Date.UTC(2000, 0, 3, 0, minute)).toISOString();
    return {
      ...bar(time),
      get time() {
        reads++;
        return time;
      },
    };
  });
  const events = Array.from({ length: 32 }, (_, index) =>
    event(String(index), bars[index].time),
  );
  reads = 0;
  const props = { bars, events, timeZone: 'UTC' as const };
  const view = render(<MarketChartEvents {...props} onSelect={vi.fn()} />);
  expect(reads).toBeLessThanOrEqual(events.length * 14);
  const initialReads = reads;
  const onSelect = vi.fn();
  view.rerender(<MarketChartEvents {...props} onSelect={onSelect} />);
  expect(reads).toBe(initialReads);
  fireEvent.click(screen.getAllByRole('button')[1]);
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(1);
});
