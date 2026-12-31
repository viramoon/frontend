import { useState } from 'react';
import { ReadingTable } from '../../components/ReadingTable';
import { compareDecimals, formatStat } from '../../domain/decimal';
import {
  histogramBin,
  meterPercent,
  type HistogramBin,
} from '../../domain/research/readings';
import {
  HistogramReadings,
  LossReadings,
} from '../../components/ResearchReadings';
import type { MatrixStudy, TrialEvidence } from '../../domain/research/studies';
import {
  validTrialEvidence,
  type TrialProgress,
} from '../../domain/research/trials';

// Plotted by bin order, not by interpolated floating-point score. Keep empty
// bins and the original endpoints, including the closed upper edge of the last.
function TrialDistribution({
  bins,
  threshold,
  maximize,
  bestScore,
}: {
  bins: readonly HistogramBin[];
  threshold: string;
  maximize: boolean;
  bestScore?: string;
}) {
  const [selected, select] = useState<number>();
  const peak = Math.max(...bins.map((b) => b.count));
  const i = Math.min(
    selected ?? bins.findIndex((b) => b.count === peak),
    bins.length - 1,
  );
  const thresholdIndex = histogramBin(bins, threshold);
  const bestIndex = bestScore ? histogramBin(bins, bestScore) : -1;
  const bin = bins[i];
  const range = `[${bin.lower}, ${bin.upper}${i === bins.length - 1 ? ']' : ')'}`;
  const readout = `第 ${i + 1} 箱 · ${bin.count} 个样本`;
  return (
    <figure className="trial-distribution">
      <figcaption>
        <strong>试验得分分布</strong>
        <span className="trial-dist-meta">
          {bins.filter((b) => b.count > 0).length} / {bins.length} 个区间有样本
          <span
            className="trial-threshold-pill"
            title={`原始得分门槛 ${maximize ? '≥ ' : '≤ '}${threshold}`}
          >
            门槛 {maximize ? '≥' : '≤'} {formatStat(threshold, 4)}
          </span>
        </span>
      </figcaption>
      <div className="trial-bars" aria-hidden="true">
        {bins.map((b, k) => {
          const passes = maximize
            ? (compareDecimals(b.upper, threshold) ?? -1) >= 0
            : (compareDecimals(b.lower, threshold) ?? 1) <= 0;
          const endBracket = k === bins.length - 1 ? ']' : ')';
          return (
            <span
              key={k}
              className="trial-bar-col"
              data-selected={i === k || undefined}
              data-threshold={thresholdIndex === k || undefined}
              data-best={bestIndex === k || undefined}
              data-passes={passes || undefined}
              onClick={() => select(k)}
              title={`第 ${k + 1} 箱 [${b.lower}, ${b.upper}${endBracket} · ${b.count} 个样本`}
            >
              {b.count > 0 && (
                <span style={{ height: `${meterPercent(b.count, peak)}%` }} />
              )}
            </span>
          );
        })}
      </div>
      <small>
        按得分从低到高排列，每列对应一个区间。最高柱为 {peak} 个样本
        {bestIndex >= 0 ? ` · 最佳候选位于第 ${bestIndex + 1} 箱` : ''}
        {thresholdIndex >= 0
          ? ` · 门槛切线位于第 ${thresholdIndex + 1} 箱`
          : ''}
        。
      </small>
      <input
        type="range"
        min={1}
        max={bins.length}
        value={i + 1}
        aria-label="选择试验得分区间"
        aria-valuetext={readout + ' ' + range}
        onChange={(e) => select(e.currentTarget.valueAsNumber - 1)}
      />
      <div className="trial-bin-reading">
        <strong>{readout}</strong>
        <code>{range}</code>
      </div>
    </figure>
  );
}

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
  const { direction, min_accept_threshold: threshold } = spec.objective;
  const maximize = direction === 'maximize';
  function thresholdResult(score: string) {
    const order = compareDecimals(score, threshold);
    if (order === null) return null;
    return (maximize ? order >= 0 : order <= 0) ? '达到' : '未达到';
  }
  return (
    <section
      className="trial-observations"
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
        <>
          <p className="study-small">
            按原值得分核对门槛，单项达标不代表研究通过验收。窄屏可左右滑动表格，或聚焦后用方向键查看其余列。
          </p>
          <ReadingTable
            tableClass="trial-leaders"
            label="领先试验"
            caption={
              '领先试验 · ' +
              (maximize ? '得分从高到低' : '得分从低到高') +
              ' · 得分门槛 ' +
              (maximize ? '≥ ' : '≤ ') +
              threshold
            }
            rows={top}
            columns={[
              { title: '试验编号', read: (trial) => trial.trial_index },
              { title: '得分', read: (trial) => trial.score },
              {
                title: '得分门槛',
                read: (trial) => {
                  const res = thresholdResult(trial.score);
                  return res ? (
                    <span
                      className="trial-pass-pill"
                      data-pass={res === '达到' ? 'yes' : 'no'}
                    >
                      {res}
                    </span>
                  ) : null;
                },
              },
              {
                title: '实际参数',
                read: (trial) => {
                  const entries = Object.entries(trial.parameters);
                  if (!entries.length) return null;
                  return (
                    <span className="trial-param-chips">
                      {entries.map(([key, value]) => (
                        <span key={key} className="trial-param-chip">
                          {key} = {value}
                        </span>
                      ))}
                    </span>
                  );
                },
              },
            ]}
          />
        </>
      )}
      {!!bins?.length && (
        <div className="trial-histogram">
          {bins.length > 1 && (
            <TrialDistribution
              bins={bins}
              threshold={threshold}
              maximize={maximize}
              bestScore={top?.[0]?.score}
            />
          )}
          <HistogramReadings source="trial" label="试验得分分布" bins={bins} />
        </div>
      )}
      {!!curve?.length && <LossReadings source="trial" points={curve} />}
    </section>
  );
}
