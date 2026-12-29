import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { FactorReport } from '../domain/research/adapter';
import { factorSeries } from '../domain/research/factorSeries';
import { FactorSeries } from '../features/research/FactorSeries';

afterEach(cleanup);

const horizons = [2, 7, 13, 37];
const groups = [1, 2, 3, 4, 5];
const date = (i: number) =>
  new Date(Date.UTC(2020, 0, i + 1)).toISOString().slice(0, 10);
const value = (axis: number, i: number) =>
  '0.' + String(axis).padStart(2, '0') + String(i).padStart(32, '0');

const base: FactorReport['windows'][number] = {
  phase: 'validation',
  start: date(0),
  end: date(1500),
  coverage: null,
  benchmarkNetReturn: null,
  decay: horizons.map((sessions) => ({
    sessions,
    observations: 1500,
    rankIc: null,
    icir: null,
  })),
  quantiles: groups.map((n) => ({
    name: 'Q' + n,
    grossReturn: null,
    netReturn: null,
    turnover: null,
  })),
};

it('keeps 13,500 exact readings over 1,501 dates, leaving real gaps per horizon and quantile', () => {
  const days = Array.from({ length: 1501 }, (_, i) => date(i));
  const window = {
    ...base,
    seriesTruncated: true,
    rollingIcSeries: days.flatMap((date, i) =>
      horizons
        .filter((_, j) => i !== j)
        .map((horizon) => ({ date, horizon, ic: value(horizon, i) })),
    ),
    quantileEquitySeries: days.flatMap((date, i) =>
      groups
        .filter((_, j) => i !== j)
        .map((quantile) => ({ date, quantile, equity: value(quantile, i) })),
    ),
  };
  const aligned = factorSeries(window);
  expect(aligned?.ic.axes).toEqual(horizons.map((n) => [n, 1500]));
  expect(aligned?.equity.axes).toEqual(groups.map((n) => [n, 1500]));
  expect(aligned?.ic.rows[0].values[2]).toBeUndefined();
  expect(aligned?.ic.rows[0].values[7]).toBe(value(7, 0));
  render(<FactorSeries window={window} label="验证期" />);
  expect(screen.getByRole('status')).toHaveTextContent(
    '每个期限或分组仅保留最近 1500 个有效观测',
  );
  for (const [label, axes] of [
    ['验证期滚动 IC', horizons],
    ['验证期分组净值', groups],
  ] as const) {
    const chart = within(screen.getByRole('region', { name: label }));
    expect(chart.getByRole('figure')).toHaveAttribute(
      'data-series-count',
      String(axes.length),
    );
    expect(chart.getByRole('figure')).toHaveAttribute(
      'data-point-count',
      '1501',
    );
    expect(chart.getByRole('row', { name: /2020-01-01/ })).toHaveTextContent(
      '不可用' + value(axes[1], 0),
    );
    fireEvent.click(chart.getByRole('button', { name: '末页' }));
    for (const axis of axes)
      expect(chart.getByText(value(axis, 1500))).toBeVisible();
  }
  expect(
    factorSeries({
      ...window,
      rollingIcSeries: [
        { date: date(0), horizon: 2, ic: '0' },
        ...window.rollingIcSeries,
      ],
    }),
  ).toBeNull();
});

it('does not substitute missing series or show unverified evaluation windows', () => {
  const pt = {
    date: date(0),
    horizon: 7,
    ic: '-1.0000000000000000000000000000000000',
  };
  const first = { date: date(0), quantile: 1, equity: '1' };
  const window = {
    ...base,
    rollingIcSeries: [pt],
    quantileEquitySeries: [first],
  };
  const view = render(<FactorSeries window={base} label="验证期" />);
  expect(view.container).toBeEmptyDOMElement();
  expect(factorSeries(window)?.ic.rows[0].values[7]).toBe(pt.ic);
  for (const invalid of [
    { ...window, phase: 'out_of_sample' as const },
    { ...window, seriesTruncated: true },
    { ...window, rollingIcSeries: [pt, pt] },
    { ...window, rollingIcSeries: [pt, { ...pt, horizon: 2 }] },
    { ...window, rollingIcSeries: [{ ...pt, date: date(1) }, pt] },
    ...[
      { horizon: 9 },
      { ic: '1.0000000000000000000000000000000001' },
      { ic: '1e-8' },
      { date: '2020-02-31' },
      { date: date(1501) },
    ].map((change) => ({ ...window, rollingIcSeries: [{ ...pt, ...change }] })),
    ...[
      { quantile: 0 },
      { quantile: 6 },
      { equity: '-0.1' },
      { equity: '1e1' },
    ].map((change) => ({
      ...window,
      quantileEquitySeries: [{ ...first, ...change }],
    })),
  ])
    expect(factorSeries(invalid)).toBeNull();
  view.rerender(
    <FactorSeries
      window={{ ...window, phase: 'out_of_sample' }}
      label="样本外"
    />,
  );
  expect(screen.getByRole('alert')).toHaveTextContent('无法核验');
  expect(screen.queryByRole('figure')).toBeNull();
});
