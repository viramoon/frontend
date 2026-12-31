import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { TrialReadings } from '../features/research/TrialReadings';
import { selectedScore, validTrialEvidence } from '../domain/research/trials';
import { freshV4Example } from './studyFixture';

afterEach(cleanup);

function observations() {
  const spec = freshV4Example([], 1700000000, 'factor_combination_search');
  spec.search_space.trials = 8;
  spec.objective.direction = 'maximize';
  const progress = { accepted: [1, 3, 4, 8], observed_trials: 4, attempts: 5 };
  const edge = (i: number) =>
    '0.094035756724013545990949387052821' + String(i).padStart(2, '0');
  const trial_score_histogram = Array.from({ length: 32 }, (_, i) => ({
    lower: edge(i),
    upper: edge(i + 1),
    count: [16, 17].includes(i) ? 2 : 0,
  }));
  const top_trials = [3, 8, 1, 4].map((trial_index, i) => ({
    trial_index,
    score: edge(i < 2 ? 17 : 16),
    parameters: { weight_0: '0.1000000000000000000001', lookback: '20' },
  }));
  return { spec, progress, finding: { trial_score_histogram, top_trials } };
}

it('uses four observed scores and exact chosen parameters for a budget of eight, retaining trailing empty bins', () => {
  const data = observations();
  render(<TrialReadings {...data} />);
  const {
    finding: { top_trials, trial_score_histogram: bins },
  } = data;
  expect(screen.getByText('实际观测 4 次，搜索预算 8 次。')).toBeVisible();
  const top = within(screen.getByRole('region', { name: '领先试验' }));
  expect(top.getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual(
    ['3', '8', '1', '4'],
  );
  expect(top.getAllByText(top_trials[0].score)).toHaveLength(2);
  expect(top.getByRole('table')).toHaveTextContent(
    'weight_0 = 0.1000000000000000000001',
  );
  expect(top.getByRole('table')).not.toHaveTextContent(bins[31].upper);
  expect(screen.getByRole('region', { name: '试验得分分布' })).toHaveAttribute(
    'data-sample-count',
    '4',
  );
  expect(screen.queryByText('逐轮损失')).toBeNull();
  const slider = screen.getByRole('slider', { name: '选择试验得分区间' });
  expect(slider).toHaveAttribute(
    'aria-valuetext',
    `第 17 箱 · 2 个样本 [${bins[16].lower}, ${bins[16].upper})`,
  );
  fireEvent.change(slider, { target: { value: '32' } });
  expect(slider).toHaveAttribute(
    'aria-valuetext',
    `第 32 箱 · 0 个样本 [${bins[31].lower}, ${bins[31].upper}]`,
  );
  expect(screen.getByText('第 32 箱 · 0 个样本')).toBeVisible();
});

it.each(['maximize', 'minimize'] as const)(
  'checks exact scores at the inclusive %s boundary',
  (direction) => {
    const data = observations();
    data.spec.objective.direction = direction;
    const top = data.finding.top_trials;
    if (direction === 'minimize') top.push(...top.splice(0, 2));
    data.spec.objective.min_accept_threshold = top[0].score;
    render(<TrialReadings {...data} />);
    const readings = within(screen.getByRole('region', { name: '领先试验' }));
    expect(readings.getAllByText('达到')).toHaveLength(2);
    expect(readings.getAllByText('未达到')).toHaveLength(2);
    expect(readings.getByRole('table')).toHaveTextContent(
      (direction === 'maximize' ? '≥ ' : '≤ ') + top[0].score,
    );
  },
);

it('rejects wrong counts, duplicate indices, out-of-order ties, imprecise scores, unsupported parameters and missing mass', () => {
  const { spec, progress, finding } = observations();
  const [first, second, third, fourth] = finding.top_trials;
  for (const broken of [
    { ...progress, observed_trials: 8 },
    { ...progress, accepted: [1, 2, 3, 8] },
    { ...progress, attempts: 3 },
    { ...progress, accepted: [1, 3, 4, 9] },
    { ...progress, accepted: [1, 3, 4, 4] },
  ])
    expect(validTrialEvidence(spec, broken, finding)).toBe(false);
  for (const top_trials of [
    [second, first, third, fourth],
    [first, first, third, fourth],
    [third, fourth, first, second],
    [{ ...first, score: '-0' }, second, third, fourth],
    [{ ...first, score: '0.' + '9'.repeat(81) }, second, third, fourth],
    [first, second, { ...third, score: first.score }, fourth],
    [{ ...first, parameters: { weight_99: '0.1' } }, second, third, fourth],
    [{ ...first, parameters: { lookback: '30' } }, second, third, fourth],
  ])
    expect(validTrialEvidence(spec, progress, { ...finding, top_trials })).toBe(
      false,
    );
  spec.objective.direction = 'minimize';
  expect(
    validTrialEvidence(spec, progress, {
      ...finding,
      top_trials: [third, fourth, first, second],
    }),
  ).toBe(true);
});

it('keeps 4096 observed trials separate from the 16 reported leaders', () => {
  const { spec, finding } = observations();
  spec.search_space.trials = 4096;
  const accepted = Array.from({ length: 4096 }, (_, i) => i + 1);
  const bins = finding.trial_score_histogram.map((bin, i) => ({
    ...bin,
    count: i === 17 ? 4096 : 0,
  }));
  const top = accepted
    .slice(0, 16)
    .map((trial_index) => ({ ...finding.top_trials[0], trial_index }));
  const progress = { accepted, observed_trials: 4096, attempts: 4100 };
  const observed = { trial_score_histogram: bins, top_trials: top };
  expect(validTrialEvidence(spec, progress, observed)).toBe(true);
  expect(
    validTrialEvidence(spec, progress, {
      ...observed,
      top_trials: top.slice(1),
    }),
  ).toBe(false);
  expect(
    validTrialEvidence(spec, progress, {
      ...observed,
      trial_score_histogram: bins.map((bin, i) => ({
        ...bin,
        count: i === 18 ? 1 : bin.count,
      })),
    }),
  ).toBe(false);
});

it('keeps a single model with eight epochs independent of trial distributions and omits absent legacy observations', () => {
  const spec = freshV4Example([], 1700000000, 'deep_learning_factor');
  const progress = { accepted: [1], observed_trials: 1, attempts: 1 };
  const loss_curve = Array.from({ length: 8 }, (_, i) => ({
    epoch: i + 1,
    train_loss: '0.0000000000000000000000000000000000' + i,
  }));
  const view = render(
    <TrialReadings spec={spec} progress={progress} finding={{ loss_curve }} />,
  );
  expect(screen.getByText(loss_curve[7].train_loss)).toBeVisible();
  expect(screen.queryByRole('region', { name: '试验得分分布' })).toBeNull();
  view.rerender(
    <TrialReadings
      spec={spec}
      progress={{ accepted: [1], attempts: 1 }}
      finding={{}}
    />,
  );
  expect(view.container).toBeEmptyDOMElement();
});

it('declines out-of-domain rank IC and negative loss distributions, keeping the main report independent', () => {
  const { spec, progress, finding } = observations();
  const point = (score: string) => ({
    trial_score_histogram: [{ lower: score, upper: score, count: 1 }],
    top_trials: [{ ...finding.top_trials[0], score }],
  });
  expect(validTrialEvidence(spec, progress, point('1'))).toBe(true);
  expect(
    validTrialEvidence(
      spec,
      progress,
      point('1.0000000000000000000000000000000001'),
    ),
  ).toBe(false);
  spec.objective.primary_metric = 'validation_huber_loss';
  const invalid = point('-0.0000000000000000000000000000000001');
  render(<TrialReadings spec={spec} progress={progress} finding={invalid} />);
  expect(screen.getByRole('alert')).toHaveTextContent('无法核验试验分布');
  expect(screen.queryByRole('table')).toBeNull();
});

it.each([
  ['0.2345678901225', '0.234567890122', true],
  ['0.2345678901235', '0.234567890124', true],
  ['-0.2345678901235', '-0.234567890124', true],
  ['0.2345678901225000000000000000000000000001', '0.234567890123', true],
  ['0.2345678901225000000000000000000000000001', '0.234567890122', false],
  ['0.2345678901225', '0.2345678901221', false],
  ['-0.0000000000004', '0', true],
  ['1.25', '1.25000000000000', true],
  ['-0', '0', false],
] as const)(
  'checks the selected metric from %s against %s, matching %s',
  (score, main, valid) => {
    expect(selectedScore(score, main)).toBe(valid);
  },
);

it('checks the chosen primary metric against the actual leading score', () => {
  const { spec, progress, finding } = observations();
  expect(
    validTrialEvidence(spec, progress, {
      ...finding,
      primary_metric_value: '0.094035756724',
    }),
  ).toBe(true);
  expect(
    validTrialEvidence(spec, progress, {
      ...finding,
      primary_metric_value: '0.094035756725',
    }),
  ).toBe(false);
});
