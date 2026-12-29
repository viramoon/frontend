import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import {
  HistogramReadings,
  LossReadings,
  SeriesReadings,
} from '../components/ResearchReadings';
import { PortfolioEquity } from '../features/portfolio/PortfolioEquity';
import {
  elapsedSeconds,
  factorDecimal,
  researchDecimal,
  trialDecimal,
  histogramCount,
  meterPercent,
  readingDecimal,
  validLossCurve,
} from '../domain/research/readings';
import { pathPlot } from '../domain/research/strategyLab';

afterEach(cleanup);

it('keeps adjacent source values, seconds and ratio rounding exact above float precision', () => {
  expect(meterPercent(1, 8)).toBe(13n);
  expect(meterPercent(0, 100)).toBe(0n);
  expect(meterPercent(12, 10)).toBe(100n);
  expect(meterPercent(1, 0)).toBeNull();
  expect(meterPercent(45035996273704, 9007199254740801)).toBe(0n);
  expect(elapsedSeconds(0, 0)).toBe(0n);
  expect(elapsedSeconds(1, Number.MAX_SAFE_INTEGER)).toBe(9007199254740990n);
  expect(elapsedSeconds(1)).toBeNull();
  expect(elapsedSeconds(10, 9)).toBeNull();
  expect(elapsedSeconds(0.5, 1)).toBeNull();
  expect(elapsedSeconds(0, Number.MAX_SAFE_INTEGER + 1)).toBeNull();
  for (const invalid of [
    '1e3',
    '00',
    '1.',
    '+1',
    ' 1',
    '0.0 ',
    'NaN',
    1,
    {},
    '0'.repeat(321),
  ])
    expect(readingDecimal(invalid)).toBe(false);
  expect(readingDecimal('-0.00000000000000000001')).toBe(true);
});

it('assigns a distinct SVG x coordinate to every observation and every aligned overlay', () => {
  const values = Array.from(
    { length: 1500 },
    (_, i) => '0.' + (BigInt(i) + 1n).toString().padStart(35, '0'),
  );
  const { points, lower, upper } = pathPlot([...values, ...values], 1500);
  expect(new Set(points.map((p) => p.x)).size).toBe(1500);
  expect(points[0].x).toBe('8.000');
  expect(points[1499].x).toBe('592.000');
  expect(points[1499].x).toBe(points[2999].x);
  expect(lower).toBe('0');
  expect(upper).toBe(values[1499]);
  expect(points[1498].y).not.toBe(points[1499].y);
  const gap = pathPlot(['-0.1', '', '0']);
  expect(gap.points[1].y).toBeUndefined();
  expect(gap.points[2].y).toBe(gap.zero);
});

it.each([3, 24, 32, 64])(
  'keeps the entire %i-bin distribution including a real empty bin',
  (size) => {
    const bins = Array.from({ length: size }, (_, i) => ({
      lower:
        '9007199254740993.' + String(i).padStart(4, '0') + '000000000000000000',
      upper: '9007199254740993.' + String(i + 1).padStart(4, '0'),
      count: i === 1 ? 0 : 2,
    }));
    expect(histogramCount(bins)).toBe(BigInt(2 * (size - 1)));
    render(<HistogramReadings label="因子截面" bins={bins} />);
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('rowheader')).toHaveLength(size);
    expect(table).toHaveTextContent(
      '[' + bins[0].lower + ', ' + bins[0].upper + ')',
    );
    expect(table).toHaveTextContent(
      '[' + bins[size - 1].lower + ', ' + bins[size - 1].upper + ']',
    );
    expect(within(table).getByText('0')).toBeVisible();
  },
);

it('keeps a constant in one bin and rejects fake, overlapping or missing samples', () => {
  const v = '0.900000000000000000001';
  const bin = { lower: v, upper: v, count: 1 };
  expect(histogramCount([bin])).toBe(1n);
  for (const invalid of [
    [],
    [bin, bin],
    [{ ...bin, count: 0 }],
    [{ ...bin, count: -1 }],
    [{ ...bin, upper: '0.9' }],
    [
      { ...bin, upper: '0.901' },
      { ...bin, lower: '0.9001', upper: '1' },
    ],
    Array.from({ length: 65 }, (_, i) => ({
      lower: String(i),
      upper: String(i + 1),
      count: 1,
    })),
  ])
    expect(histogramCount(invalid)).toBeNull();
  const view = render(<HistogramReadings label="试验得分" bins={[bin]} />);
  expect(screen.getByRole('table')).toHaveTextContent('[' + v + ', ' + v + ']');
  view.rerender(<HistogramReadings label="试验得分" bins={[]} />);
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('暂无样本');
});

it('preserves raw losses on the last of 1500 epochs and never invents validation data', () => {
  const points = Array.from({ length: 1500 }, (_, i) => ({
    epoch: i + 1,
    train_loss: '9007199254740993.' + i + '000000000000001',
    validation_loss: i % 2 ? null : '0.1000000000000000010',
  }));
  expect(validLossCurve([...points, { epoch: 1501, train_loss: '1' }])).toBe(
    false,
  );
  expect(validLossCurve([points[0], points[0]])).toBe(false);
  expect(validLossCurve([{ epoch: 1, train_loss: '-0.000000000000001' }])).toBe(
    false,
  );
  render(<LossReadings points={points} />);
  expect(screen.getByRole('figure')).toHaveAttribute(
    'data-point-count',
    '1500',
  );
  expect(screen.getAllByRole('rowheader')).toHaveLength(64);
  fireEvent.click(screen.getByRole('button', { name: '末页' }));
  const row = screen.getByRole('row', { name: /^1500 / });
  expect(row).toHaveTextContent(points[1499].train_loss);
  expect(row).toHaveTextContent('不可用');
  fireEvent.click(screen.getByRole('button', { name: '上一页' }));
  expect(screen.getByRole('rowheader', { name: '1472' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '首页' }));
  expect(screen.getByRole('rowheader', { name: '1' })).toBeVisible();
});

it('keeps exact minute boundaries, signed returns, missing benchmarks and the preview notice', () => {
  const rows = [
    { at: '2026-01-02T01:01:00.000000001Z', value: '0.00000', benchmark: null },
    {
      at: '2026-01-02T01:02:00.000000001Z',
      value: '-0.000000000000000001',
      benchmark: '0.01000',
    },
  ];
  render(
    <SeriesReadings
      title="全期收益"
      rows={rows}
      axis={{ title: '时刻', read: (p) => p.at }}
      series={[
        { title: '累计', read: (p) => p.value },
        { title: '基准', read: (p) => p.benchmark },
      ]}
      validationStart={rows[1].at}
      truncated
    />,
  );
  expect(screen.getByRole('status')).toHaveTextContent('2 个观测点');
  expect(screen.getByRole('figure')).toHaveAttribute('data-series-count', '2');
  expect(screen.getByRole('row', { name: /01:01:/ })).toHaveTextContent(
    '训练0.00000不可用',
  );
  expect(screen.getByRole('row', { name: /01:02:/ })).toHaveTextContent(
    '验证-0.0000000000000000010.01000',
  );
});

it('pages exact account values without thinning the 1500-point chart or merging same-day valuations', () => {
  const history = Array.from({ length: 1500 }, (_, i) => ({
    at: new Date(Date.UTC(2020, 0, 1, i * 12)).toISOString(),
    equity: '9007199254740993.' + i + '000000000000001',
  }));
  render(<PortfolioEquity history={history} currency="USD" />);
  fireEvent.click(screen.getByText('净权益历史明细'));
  const table = within(screen.getByRole('region', { name: '净权益历史表' }));
  expect(table.getByText(history[0].equity)).toBeVisible();
  expect(table.getByText(history[1].equity)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '末页' }));
  expect(table.getByText(history[1499].equity)).toBeVisible();
  expect(screen.getByRole('region', { name: '净权益曲线' })).toHaveAttribute(
    'data-point-count',
    '1500',
  );
});

it('keeps all four horizons and five separate 1500-observation groups at both ends of the table', () => {
  const axes = ['2 期', '7 期', '13 期', '37 期', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5'];
  const rows = Array.from({ length: 1500 }, (_, index) => ({
    date: new Date(Date.UTC(2020, 0, index + 1)).toISOString().slice(0, 10),
    readings: axes.map(
      (_, axis) =>
        `0.${axis}${String(index).padStart(4, '0')}0000000000000000001`,
    ),
  }));
  for (const [title, start, end] of [
    ['滚动 IC', 0, 4],
    ['分组净值', 4, 9],
  ] as const) {
    const view = render(
      <SeriesReadings
        title={title}
        rows={rows}
        axis={{ title: '日期', read: (r) => r.date }}
        series={axes.slice(start, end).map((name, i) => ({
          title: name,
          read: (r: (typeof rows)[number]) => r.readings[i + start],
        }))}
      />,
    );
    const frame = screen.getByRole('figure');
    expect(frame).toHaveAttribute('data-series-count', String(end - start));
    expect(frame).toHaveAttribute('data-point-count', '1500');
    for (const value of rows[0].readings.slice(start, end))
      expect(screen.getByText(value)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '末页' }));
    for (const value of rows[1499].readings.slice(start, end))
      expect(screen.getByText(value)).toBeVisible();
    view.unmount();
  }
});

it('respects distinct factor, screener and trial decimal grammars', () => {
  const whole = '9'.repeat(48);
  const score = '0.09403575672401354599094938705282178';
  expect(factorDecimal(score)).toBe(true);
  expect(researchDecimal(score)).toBe(false);
  expect(trialDecimal(score)).toBe(true);
  for (const [decimal, places] of [
    [researchDecimal, 32],
    [trialDecimal, 80],
  ] as const) {
    const limit = '-' + whole + '.' + '9'.repeat(places);
    expect(decimal(limit)).toBe(true);
    for (const invalid of [
      limit + '0',
      whole + '0',
      '1e-10',
      '00.3',
      '.1',
      '+0',
      ' 0',
      0,
    ])
      expect(decimal(invalid)).toBe(false);
  }
  expect(researchDecimal('-0.000')).toBe(true);
  expect(trialDecimal('-0.000')).toBe(false);
  expect(trialDecimal('-0')).toBe(false);
  expect(trialDecimal('-0.0001')).toBe(true);
  expect(validLossCurve([{ epoch: 256, train_loss: score }], 'trial')).toBe(
    true,
  );
  expect(validLossCurve([{ epoch: 257, train_loss: '0' }], 'trial')).toBe(
    false,
  );
  expect(validLossCurve([{ epoch: 1, train_loss: '-0' }], 'trial')).toBe(false);
  render(
    <LossReadings source="trial" points={[{ epoch: 8, train_loss: score }]} />,
  );
  expect(screen.getByRole('table')).toHaveTextContent(score);
});

it.each(['factor', 'trial'] as const)(
  'keeps all 32 padded %s bins for a constant and a one-tick interval',
  (source) => {
    const places = source === 'trial' ? 80 : 32;
    const edge = (i: number) => '0.' + i.toString().padStart(places, '0');
    const bins = Array.from({ length: 32 }, (_, i) => ({
      lower: edge(i),
      upper: edge(i + 1),
      count: i === 16 ? 4 : 0,
    }));
    expect(histogramCount(bins, source)).toBe(4n);
    const view = render(
      <HistogramReadings source={source} bins={bins} label="分布" />,
    );
    const region = screen.getByRole('region', { name: '分布' });
    expect(region).toHaveAttribute('data-bin-count', '32');
    expect(region).toHaveAttribute('data-sample-count', '4');
    expect(within(region).getByRole('table')).toHaveTextContent(
      '[' + edge(16) + ', ' + edge(17) + ')',
    );
    const adjacent = bins.map((bin, i) =>
      i === 17 ? { ...bin, count: 1 } : bin,
    );
    view.rerender(
      <HistogramReadings source={source} bins={adjacent} label="分布" />,
    );
    expect(region).toHaveAttribute('data-sample-count', '5');
    expect(histogramCount(bins.slice(0, 20), 'trial')).toBeNull();
    if (source === 'trial') {
      expect(histogramCount(bins, 'factor')).toBeNull();
      expect(
        histogramCount([{ lower: edge(0), upper: edge(0), count: 1 }], 'trial'),
      ).toBe(1n);
      expect(
        histogramCount([{ lower: edge(0), upper: edge(1), count: 1 }], 'trial'),
      ).toBeNull();
    }
  },
);
