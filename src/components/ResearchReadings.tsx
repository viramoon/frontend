import { useMemo } from 'react';
import {
  histogramCount,
  validLossCurve,
  type EpochLoss,
  type HistogramBin,
} from '../domain/research/readings';
import { useViewportTiers } from '../hooks/useViewportTiers';
import { AnalysisChart, AnalysisChartCredits } from './AnalysisChart';
import { ReadingTable } from './ReadingTable';

export function HistogramReadings({
  label,
  bins,
  source = 'factor',
}: {
  label: string;
  source?: 'factor' | 'trial';
  bins: readonly HistogramBin[];
}) {
  const viewport = useViewportTiers();
  const total = histogramCount(bins, source);
  return (
    <section
      {...viewport}
      aria-label={label}
      data-bin-count={bins.length}
      data-sample-count={total?.toString()}
    >
      {!bins.length ? (
        <p role="status">{label}暂无样本。</p>
      ) : total === null ? (
        <p role="alert">无法核验分箱边界或计数。</p>
      ) : (
        <ReadingTable
          label={label + '分箱明细'}
          rows={bins}
          caption={`${label} · ${total} 个样本，${bins.length} 箱。末箱包含上界。`}
          columns={[
            {
              title: '区间',
              read: (bin, i) =>
                `[${bin.lower}, ${bin.upper}${i === bins.length - 1 ? ']' : ')'}`,
            },
            { title: '样本数', read: (bin) => bin.count },
          ]}
        />
      )}
    </section>
  );
}

// Keep dates or minute timestamps at source precision. All lines use the
// same observations, with explicit gaps wherever a reading is absent.
export function SeriesReadings<T>({
  title,
  rows,
  axis,
  series,
  validationStart,
  truncated,
}: {
  title: string;
  rows: readonly T[];
  axis: { title: string; read: (row: T) => string };
  series: readonly {
    title: string;
    read: (row: T) => string | null | undefined;
  }[];
  validationStart?: string;
  truncated?: boolean;
}) {
  const viewport = useViewportTiers();
  const lines = useMemo(
    () =>
      series.map(({ title: name, read }) => ({
        name,
        points: rows.map((row) => ({
          label: axis.read(row),
          value: read(row) ?? null,
        })),
      })),
    [series, rows, axis],
  );
  const overlays = useMemo(() => lines.slice(1), [lines]);
  const boundary = validationStart
    ? lines[0]?.points.findIndex((p) => p.label === validationStart)
    : undefined;
  if (!lines.length || !rows.length)
    return <p role="status">{title}暂无读数。</p>;
  return (
    <section
      {...viewport}
      aria-label={title}
      data-point-count={rows.length}
      data-series-count={lines.length}
      data-truncated={truncated}
      data-validation-start={validationStart}
    >
      {truncated && (
        <p role="status">
          当前只展示已提供的 {rows.length} 个观测点，完整区间请核对原报告。
        </p>
      )}
      {validationStart && (
        <p>验证从 {validationStart} 开始。分界前为训练期。</p>
      )}
      <AnalysisChart
        title={title}
        points={lines[0].points}
        seriesName={lines[0].name}
        overlays={overlays}
        validationStart={validationStart}
      />
      <AnalysisChartCredits />
      <ReadingTable
        label={title + '原值'}
        rows={rows}
        columns={[
          axis,
          ...(boundary !== undefined && boundary >= 0
            ? [
                {
                  title: '阶段',
                  read: (_: T, i: number) => (i < boundary ? '训练' : '验证'),
                },
              ]
            : []),
          ...series,
        ]}
      />
    </section>
  );
}

export function LossReadings({
  points,
  source = 'model',
}: {
  points: readonly EpochLoss[];
  source?: 'model' | 'trial';
}) {
  if (!validLossCurve(points, source))
    return <p role="alert">无法核验损失序列。</p>;
  return (
    <SeriesReadings
      title="逐轮损失"
      rows={points}
      axis={{ title: '训练轮次', read: (p) => String(p.epoch) }}
      series={[
        { title: '训练损失', read: (p) => p.train_loss },
        { title: '验证损失', read: (p) => p.validation_loss },
      ]}
    />
  );
}
