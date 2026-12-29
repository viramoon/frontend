import { ReadingTable } from '../../components/ReadingTable';
import {
  HistogramReadings,
  LossReadings,
} from '../../components/ResearchReadings';
import type { MatrixStudy, TrialEvidence } from '../../domain/research/studies';
import {
  validTrialEvidence,
  type TrialProgress,
} from '../../domain/research/trials';

export function TrialReadings({
  spec,
  progress,
  finding,
}: {
  spec: MatrixStudy;
  progress: TrialProgress;
  finding: TrialEvidence;
}) {
  const {
    trial_score_histogram: bins,
    top_trials: top,
    loss_curve: curve,
  } = finding;
  if (
    !bins?.length &&
    !top?.length &&
    !curve?.length &&
    progress.observed_trials === undefined
  )
    return null;
  if (!validTrialEvidence(spec, progress, finding))
    return <p role="alert">无法核验试验分布、候选或训练损失。</p>;
  return (
    <section
      aria-label="试验观测"
      data-observed-trials={progress.observed_trials}
      data-trial-budget={spec.search_space.trials}
    >
      {progress.observed_trials !== undefined && (
        <p>
          实际观测 {progress.observed_trials} 次，搜索预算{' '}
          {spec.search_space.trials} 次。
        </p>
      )}
      {!!top?.length && (
        <ReadingTable
          label="领先试验"
          caption={
            '领先试验 · ' +
            (spec.objective.direction === 'maximize'
              ? '得分从高到低'
              : '得分从低到高')
          }
          rows={top}
          columns={[
            { title: '试验编号', read: (trial) => trial.trial_index },
            { title: '得分', read: (trial) => trial.score },
            {
              title: '实际参数',
              read: (trial) =>
                Object.entries(trial.parameters)
                  .map(([key, value]) => key + ' = ' + value)
                  .join('，') || null,
            },
          ]}
        />
      )}
      {!!bins?.length && (
        <HistogramReadings source="trial" label="试验得分分布" bins={bins} />
      )}
      {!!curve?.length && <LossReadings source="trial" points={curve} />}
    </section>
  );
}
