// @vitest-environment node
// Synthetic bars use fixed dates in 2000 and constant prices, with no external data.
import { renderToStaticMarkup } from 'react-dom/server';
import { bench } from 'vitest';
import { MarketChartEvents } from '../components/MarketChartEvents';

const time = (minute: number) =>
  new Date(Date.UTC(2000, 0, 1, 0, minute)).toISOString();
const bars = Array.from({ length: 12_000 }, (_, index) => ({
  time: time(index),
  end: time(index + 1),
  open: '1',
  high: '1',
  low: '1',
  close: '1',
  volume: '1',
}));
const events = Array.from({ length: 64 }, (_, index) => ({
  id: String(index),
  time: time(Math.floor((index * bars.length) / 64)),
  label: '合成事件',
}));

bench('Render 64 events across 12,000 bars', () => {
  renderToStaticMarkup(
    <MarketChartEvents
      bars={bars}
      events={events}
      timeZone="UTC"
      onSelect={() => {}}
    />,
  );
});
