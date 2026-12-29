import { compareDecimals } from '../decimal';
import { histogramCount, trialDecimal, validLossCurve } from './readings';
import type { MatrixStudy, StudyProgress, TrialEvidence } from './studies';

export type TrialProgress = Pick<
  StudyProgress,
  'accepted' | 'attempts' | 'observed_trials'
>;

function allowedParameter(spec: MatrixStudy, key: string, value: unknown) {
  if (
    !/^[a-z][a-z0-9_]{0,63}$/.test(key) ||
    typeof value !== 'string' ||
    !value ||
    value.length > 128
  )
    return false;
  const grid = spec.search_space.param_grid;
  if (Object.hasOwn(grid, key) && grid[key].includes(value)) return true;
  if (spec.task_type !== 'factor_combination_search' || !trialDecimal(value))
    return false;
  const weight = /^weight_(0|[1-9]\d*)$/.exec(key);
  if (weight)
    return (
      BigInt(weight[1]) < BigInt(spec.factor_refs.length) &&
      compareDecimals(value, '-1') !== -1 &&
      compareDecimals(value, '1') !== 1
    );
  if (key === 'rebalance_horizon')
    return /^[1-9]\d{0,2}$/.test(value) && BigInt(value) <= 252n;
  return (
    ['threshold', 'turnover_penalty', 'shrinkage'].includes(key) &&
    !value.startsWith('-')
  );
}

// Finance stores the selected scalar rounded to twelve decimal places,
// half to even. Only compare scaled coefficients. Preserve the original text.
function metricTicks(value: string) {
  const [whole, fraction = ''] = value.replace(/^-/, '').split('.');
  if (whole.length > 18) return null;
  const digits = fraction.padEnd(12, '0');
  let ticks = BigInt(whole + digits.slice(0, 12));
  const rest = digits.slice(12);
  if (
    rest[0] > '5' ||
    (rest[0] === '5' && (ticks % 2n !== 0n || /[1-9]/.test(rest.slice(1))))
  )
    ticks++;
  return value.startsWith('-') ? -ticks : ticks;
}

export function selectedScore(value: string, main: string) {
  if (!trialDecimal(value) || !trialDecimal(main)) return false;
  if (compareDecimals(value, main) === 0) return true;
  const fraction = main.split('.')[1] ?? '';
  const ticks = metricTicks(main);
  return (
    fraction.replace(/0+$/, '').length <= 12 &&
    ticks !== null &&
    ticks === metricTicks(value)
  );
}

// A search budget can exceed the number of observed trials. The best score
// is an actual observation, even when the histogram extends past its bin.
export function validTrialEvidence(
  spec: MatrixStudy,
  progress: TrialProgress,
  finding: TrialEvidence,
) {
  const { accepted, attempts, observed_trials: observed } = progress;
  const {
    trial_score_histogram: bins = [],
    top_trials: top = [],
    loss_curve: curve = [],
  } = finding;
  const budget = spec.search_space.trials;
  if (
    !Number.isSafeInteger(budget) ||
    budget < 1 ||
    budget > 4096 ||
    !Array.isArray(accepted) ||
    accepted.length !== (observed ?? budget) ||
    !accepted.length ||
    !Number.isSafeInteger(attempts) ||
    attempts < accepted.length ||
    !accepted.every(
      (index, i) =>
        Number.isSafeInteger(index) &&
        index > (accepted[i - 1] ?? 0) &&
        index <= budget,
    ) ||
    !Array.isArray(top) ||
    !Array.isArray(bins) ||
    !validLossCurve(curve, 'trial') ||
    (curve.length && spec.task_type !== 'deep_learning_factor')
  )
    return false;
  const main = finding.primary_metric_value;
  if (main !== undefined) {
    const losses = curve.flatMap((point) =>
      point.validation_loss == null ? [] : [point.validation_loss],
    );
    if (losses.length && !losses.some((loss) => selectedScore(loss, main)))
      return false;
    if (top.length && !selectedScore(top[0]?.score, main)) return false;
  }
  if (!bins.length) return !top.length && curve.length > 0;
  const samples = histogramCount(bins, 'trial');
  if (
    samples === null ||
    samples > BigInt(accepted.length) ||
    BigInt(top.length) !== (samples > 16n ? 16n : samples)
  )
    return false;
  const { primary_metric, direction } = spec.objective;
  if (
    primary_metric === 'rank_ic' &&
    (compareDecimals(bins[0].lower, '-1') === -1 ||
      compareDecimals(bins[bins.length - 1].upper, '1') === 1)
  )
    return false;
  if (
    primary_metric === 'validation_huber_loss' &&
    bins[0].lower.startsWith('-')
  )
    return false;
  const descending = direction === 'maximize';
  const remaining = bins.map((bin) => bin.count);
  const seen = new Set<number>();
  for (const [i, trial] of top.entries()) {
    if (
      !trial ||
      !trialDecimal(trial.score) ||
      !accepted.includes(trial.trial_index) ||
      seen.has(trial.trial_index)
    )
      return false;
    const { score, trial_index: index, parameters } = trial;
    seen.add(index);
    if (
      !parameters ||
      typeof parameters !== 'object' ||
      Array.isArray(parameters) ||
      Object.keys(parameters).length > 260 ||
      !Object.entries(parameters).every(([key, value]) =>
        allowedParameter(spec, key, value),
      )
    )
      return false;
    if (i) {
      const previous = top[i - 1];
      const order = compareDecimals(previous.score, score);
      if (
        order === (descending ? -1 : 1) ||
        (order === 0 && previous.trial_index >= index)
      )
        return false;
    }
    const bin = bins.findIndex(
      ({ lower, upper }, j) =>
        compareDecimals(score, lower) !== -1 &&
        (compareDecimals(score, upper) === -1 ||
          (j === bins.length - 1 && compareDecimals(score, upper) === 0)),
    );
    if (bin < 0 || remaining[bin] === 0) return false;
    if (
      !i &&
      bins.some(({ count }, j) => count > 0 && (descending ? j > bin : j < bin))
    )
      return false;
    remaining[bin]--;
  }
  return true;
}
