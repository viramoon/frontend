import { useMemo, useState } from 'react';
import { compareDecimals, decimalSign, formatStat } from '../domain/decimal';
import {
  histogramCount,
  meterPercent,
  validLossCurve,
  type EpochLoss,
  type HistogramBin,
} from '../domain/research/readings';
import { useViewportTiers } from '../hooks/useViewportTiers';
import { AnalysisChart, AnalysisChartCredits } from './AnalysisChart';
import { ReadingTable } from './ReadingTable';

function binCrossesZero(bin: HistogramBin): boolean {
  const lo = decimalSign(bin.lower);
  const hi = decimalSign(bin.upper);
  return lo !== null && hi !== null && lo <= 0 && hi >= 0;
}

function FactorHistogramVisual({ bins }: { bins: readonly HistogramBin[] }) {
  const peak = Math.max(...bins.map((b) => b.count));
  const peakIndex = bins.findIndex((b) => b.count === peak);
  const [hovered, setHovered] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const activeIndex = hovered ?? pinned ?? peakIndex;
  const active = bins[activeIndex];
  if (!active || peak <= 0) return null;
  const closed = activeIndex === bins.length - 1 ? ']' : ')';
  const hasZeroCross = bins.some(binCrossesZero);
  const modeLabel =
    hovered !== null ? '悬停分箱' : pinned !== null ? '锁定分箱' : '峰值箱';
  return (
    <div className="factor-histogram-visual" aria-hidden="true">
      <div className="factor-histogram-head">
        <span className="factor-histogram-badge">
          {modeLabel} #{activeIndex + 1} · {active.count} 样本
        </span>
        <span
          className="factor-histogram-range"
          title={`[${active.lower}, ${active.upper}${closed}`}
        >
          [{formatStat(active.lower, 4)}, {formatStat(active.upper, 4)}
          {closed}
        </span>
      </div>
      <div
        className="factor-histogram-bars"
        onMouseLeave={() => setHovered(null)}
      >
        {bins.map((bin, idx) => {
          const pct = meterPercent(bin.count, peak) ?? 0n;
          const endBracket = idx === bins.length - 1 ? ']' : ')';
          const zeroCross = binCrossesZero(bin);
          return (
            <span
              key={idx}
              className="factor-histogram-col"
              data-peak={idx === peakIndex || undefined}
              data-active={idx === activeIndex || undefined}
              data-pinned={pinned === idx ? 'true' : undefined}
              data-zero-cross={zeroCross ? 'true' : undefined}
              onMouseEnter={() => setHovered(idx)}
              onClick={() => setPinned((prev) => (prev === idx ? null : idx))}
              title={`#${idx + 1} [${bin.lower}, ${bin.upper}${endBracket} · ${bin.count} 样本`}
            >
              {bin.count > 0 && (
                <span
                  className="factor-histogram-bar"
                  style={{ height: `${pct}%` }}
                />
              )}
            </span>
          );
        })}
      </div>
      <div className="factor-histogram-axis">
        <span>{formatStat(bins[0].lower, 4)}</span>
        {hasZeroCross && (
          <span className="factor-histogram-zero-label">0 零轴</span>
        )}
        <span>{formatStat(bins[bins.length - 1].upper, 4)}</span>
      </div>
    </div>
  );
}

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
        <>
          {source === 'factor' && bins.length > 1 && (
            <FactorHistogramVisual bins={bins} />
          )}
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
        </>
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
  linkGroup,
  zeroLine = false,
  unit,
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
  linkGroup?: string;
  zeroLine?: boolean;
  unit?: string;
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
        linkGroup={linkGroup}
        zeroLine={zeroLine}
        unit={unit}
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
  let best: { epoch: number; loss: string } | null = null;
  for (const point of points) {
    if (point.validation_loss == null) continue;
    if (!best || compareDecimals(point.validation_loss, best.loss) === -1) {
      best = { epoch: point.epoch, loss: point.validation_loss };
    }
  }
  return (
    <div className="loss-readings-wrap">
      {best && (
        <div
          className="loss-best-anchor"
          data-best-epoch={best.epoch}
          title={`最低验证损失原值 ${best.loss}`}
        >
          <span>最佳验证轮次（早停锚点）</span>
          <strong>
            Epoch #{best.epoch} · 验证损失 {formatStat(best.loss, 4)}
          </strong>
        </div>
      )}
      <SeriesReadings
        title="逐轮损失"
        rows={points}
        axis={{ title: '训练轮次', read: (p) => String(p.epoch) }}
        series={[
          { title: '训练损失', read: (p) => p.train_loss },
          { title: '验证损失', read: (p) => p.validation_loss },
        ]}
      />
    </div>
  );
}
