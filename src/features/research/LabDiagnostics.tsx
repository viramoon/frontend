import { useState } from 'react';
import { ReadingTable } from '../../components/ReadingTable';
import { LossReadings } from '../../components/ResearchReadings';
import {
  compareDecimals,
  decimalBarPercent,
  decimalDivide,
  decimalSign,
  decimalSubtract,
  fixedDecimal,
  formatStat,
  maxDecimalMagnitude,
  signedDecimalDelta,
  type FixedDecimal,
} from '../../domain/decimal';
import type { ModelEvidence } from '../../domain/research/labDiagnostics';
import { useViewportTiers } from '../../hooks/useViewportTiers';

type FeaturePoint = NonNullable<ModelEvidence['feature_importance']>[number];
type CalibrationPoint = NonNullable<ModelEvidence['calibration_bins']>[number];
type OutputSpec = ModelEvidence['outputs'][number];

const outputColors = ['#8ad4e6', '#d6b56e', '#5fd4b3', '#e87d88', '#a9b8f0'];

function FeatureAttributionVisual({
  features,
}: {
  features: readonly FeaturePoint[];
}) {
  if (!features.length) return null;
  const maxMag = maxDecimalMagnitude(features.map((f) => f.importance));
  return (
    <div className="diag-visual-card" aria-hidden="true">
      <div className="diag-visual-head">
        <strong>特征归因方向与幅度</strong>
        <span>
          置换均值消融误差变化 · 右正（置换后误差上升＝有效贡献）·
          左负（噪声拖累）
        </span>
      </div>
      <div className="diag-importance-list">
        {features.map((point) => {
          const sign = decimalSign(point.importance);
          const halfWidth = decimalBarPercent(point.importance, maxMag) / 2;
          return (
            <div key={point.feature} className="diag-importance-row">
              <span className="diag-importance-name" title={point.feature}>
                {point.feature}
              </span>
              <span className="diag-diverging-track" data-sign={sign ?? 0}>
                {sign !== null && sign !== 0 && (
                  <span style={{ width: `${Math.max(1, halfWidth)}%` }} />
                )}
              </span>
              <span
                className="diag-importance-val"
                data-sign={sign ?? 0}
                title={`原始误差变化 ${point.importance}`}
              >
                {formatStat(point.importance, 4, { signed: true })}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ratioCoord(value: string, lo: string, hi: string): number {
  const x = fixedDecimal(value);
  const a = fixedDecimal(lo);
  const b = fixedDecimal(hi);
  if (!x || !a || !b) return 0.5;
  const diff = decimalSubtract(b, a);
  if (diff.units <= 0n) return 0.5;
  const r = decimalDivide(decimalSubtract(x, a), diff, 6);
  return r ? Number(r.units) / 1_000_000 : 0.5;
}

function defaultCalibrationOutput(
  bins: readonly CalibrationPoint[],
  outputSpecs: readonly OutputSpec[],
): string {
  const outputs = [...new Set(bins.map((b) => b.output))];
  if (outputs.length <= 1) return '__all__';
  const nonEmptyUnits = [
    ...new Set(
      outputs
        .map(
          (out) => outputSpecs.find((o) => o.name === out)?.unit?.trim() ?? '',
        )
        .filter(Boolean),
    ),
  ];
  if (nonEmptyUnits.length > 1) return outputs[0];

  const positiveSpans: FixedDecimal[] = [];
  for (const out of outputs) {
    const coords = bins
      .filter((b) => b.output === out)
      .flatMap((b) => [b.predicted, b.observed])
      .sort((a, b) => compareDecimals(a, b) ?? 0);
    if (coords.length < 2) continue;
    const lo = fixedDecimal(coords[0]);
    const hi = fixedDecimal(coords.at(-1)!);
    if (!lo || !hi) continue;
    const span = decimalSubtract(hi, lo);
    if (span.units > 0n) positiveSpans.push(span);
  }
  if (positiveSpans.length >= 2) {
    let minSpan = positiveSpans[0];
    let maxSpan = positiveSpans[0];
    for (const span of positiveSpans.slice(1)) {
      if (decimalSubtract(span, minSpan).units < 0n) minSpan = span;
      if (decimalSubtract(span, maxSpan).units > 0n) maxSpan = span;
    }
    const tenMin: FixedDecimal = {
      units: minSpan.units * 10n,
      places: minSpan.places,
    };
    if (decimalSubtract(maxSpan, tenMin).units >= 0n) return outputs[0];
  }
  return '__all__';
}

function CalibrationCurveVisual({
  bins,
  outputSpecs,
}: {
  bins: readonly CalibrationPoint[];
  outputSpecs: readonly OutputSpec[];
}) {
  const outputs = [...new Set(bins.map((b) => b.output))];
  const [selectedOutput, setSelectedOutput] = useState<string>(() =>
    defaultCalibrationOutput(bins, outputSpecs),
  );
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
  if (!bins.length) return null;
  const activeOutput =
    selectedOutput === '__all__' || outputs.includes(selectedOutput)
      ? selectedOutput
      : '__all__';
  const shown =
    activeOutput === '__all__'
      ? bins
      : bins.filter((b) => b.output === activeOutput);
  const allCoords = shown.flatMap((b) => [b.predicted, b.observed]);
  const sorted = [...allCoords].sort((a, b) => compareDecimals(a, b) ?? 0);
  const lo = sorted[0];
  const hi = sorted.at(-1)!;
  const maxCount = Math.max(...shown.map((b) => b.count), 1);
  const xAt = (v: string) => 34 + ratioCoord(v, lo, hi) * 244;
  const yAt = (v: string) => 152 - ratioCoord(v, lo, hi) * 134;
  const radiusFor = (count: number) =>
    Math.round(
      (3.2 + (Math.log10(count + 1) / Math.log10(maxCount + 1)) * 5.2) * 100,
    ) / 100;
  const byOutput = new Map<string, CalibrationPoint[]>();
  for (const b of shown) {
    const list = byOutput.get(b.output) ?? [];
    list.push(b);
    byOutput.set(b.output, list);
  }
  const activeIdx =
    pinnedIdx !== null && pinnedIdx < shown.length ? pinnedIdx : hoveredIdx;
  const activePoint = activeIdx !== null ? shown[activeIdx] : undefined;
  const activeUnit = activePoint
    ? outputSpecs.find((o) => o.name === activePoint.output)?.unit?.trim() || ''
    : '';
  const activeBias = activePoint
    ? signedDecimalDelta(activePoint.observed, activePoint.predicted)
    : null;
  return (
    <div
      className="diag-visual-card diag-cal-card"
      tabIndex={-1}
      data-pinned={pinnedIdx !== null ? 'true' : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && (pinnedIdx !== null || hoveredIdx !== null)) {
          e.stopPropagation();
          setPinnedIdx(null);
          setHoveredIdx(null);
        }
      }}
    >
      <div className="diag-visual-head" aria-hidden="true">
        <strong>45° 校准曲线（预测均值 vs 观测均值）</strong>
        <span>虚线为理想校准 y = x · 点径映射样本数 · 点击散点可锁定读数</span>
      </div>
      {outputs.length > 1 && (
        <div
          className="diag-cal-pills"
          role="group"
          aria-label="校准曲线预测目标"
        >
          <button
            type="button"
            aria-pressed={activeOutput === '__all__'}
            data-active={activeOutput === '__all__' || undefined}
            onClick={() => {
              setPinnedIdx(null);
              setHoveredIdx(null);
              setSelectedOutput('__all__');
            }}
          >
            全部目标
          </button>
          {outputs.map((out, idx) => {
            const unit = outputSpecs.find((o) => o.name === out)?.unit?.trim();
            return (
              <button
                key={out}
                type="button"
                aria-pressed={activeOutput === out}
                data-active={activeOutput === out || undefined}
                title={unit ? `${out} (${unit})` : out}
                onClick={() => {
                  setPinnedIdx(null);
                  setHoveredIdx(null);
                  setSelectedOutput(out);
                }}
              >
                <i
                  aria-hidden="true"
                  style={{
                    background: outputColors[idx % outputColors.length],
                  }}
                />
                {out}
              </button>
            );
          })}
        </div>
      )}
      <div
        className="diag-cal-readout"
        aria-hidden="true"
        data-active={activePoint ? 'true' : undefined}
      >
        {activePoint ? (
          <>
            <span>
              {activePoint.output}
              {activeUnit ? ` (${activeUnit})` : ''}
            </span>
            <span>样本 {activePoint.count}</span>
            <span title={activePoint.predicted}>
              预测 {formatStat(activePoint.predicted, 4)}
            </span>
            <span title={activePoint.observed}>
              观测 {formatStat(activePoint.observed, 4)}
            </span>
            {activeBias && (
              <span
                className="diag-cal-bias"
                data-bias-sign={activeBias.sign}
                title={`观测 − 预测 = ${activeBias.text}`}
              >
                偏差 {formatStat(activeBias.text, 4, { signed: true })}
              </span>
            )}
            {pinnedIdx !== null && (
              <span className="diag-cal-pin-tag">已锁定 · Esc 解锁</span>
            )}
          </>
        ) : (
          <span className="diag-cal-idle">
            共 {shown.length} 个分桶 · 悬停或点击散点核对校准偏差（观测 − 预测）
          </span>
        )}
      </div>
      <svg
        className="diag-cal-svg"
        viewBox="0 0 300 180"
        aria-hidden="true"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <rect
          x="34"
          y="18"
          width="244"
          height="134"
          fill="none"
          stroke="var(--line)"
          rx="3"
        />
        <line
          x1="34"
          y1="152"
          x2="278"
          y2="18"
          stroke="var(--gold-primordial)"
          strokeWidth="1.2"
          strokeDasharray="4 4"
          opacity="0.72"
        />
        {[...byOutput.entries()].map(([out, list]) => {
          const color =
            outputColors[outputs.indexOf(out) % outputColors.length];
          const ordered = [...list].sort(
            (a, b) => compareDecimals(a.predicted, b.predicted) ?? 0,
          );
          const pts = ordered
            .map(
              (b) =>
                `${Math.round(xAt(b.predicted) * 10) / 10},${Math.round(yAt(b.observed) * 10) / 10}`,
            )
            .join(' ');
          return (
            <polyline
              key={out}
              points={pts}
              fill="none"
              stroke={color}
              strokeWidth="1.6"
              opacity="0.72"
            />
          );
        })}
        {shown.map((b, idx) => {
          const color =
            outputColors[outputs.indexOf(b.output) % outputColors.length];
          const highlighted = activeIdx === idx;
          return (
            <circle
              key={`${b.output}-${idx}`}
              cx={xAt(b.predicted)}
              cy={yAt(b.observed)}
              r={radiusFor(b.count)}
              fill={color}
              fillOpacity={highlighted ? 1 : 0.72}
              stroke={
                pinnedIdx === idx
                  ? 'var(--gold-bright)'
                  : highlighted
                    ? '#eaf1fb'
                    : color
              }
              strokeWidth={highlighted ? 1.8 : 1}
              data-pinned={pinnedIdx === idx ? 'true' : undefined}
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setHoveredIdx(idx)}
              onClick={(e) => {
                setPinnedIdx((prev) => (prev === idx ? null : idx));
                setHoveredIdx(idx);
                e.currentTarget
                  .closest<HTMLElement>('.diag-cal-card')
                  ?.focus({ preventScroll: true });
              }}
            />
          );
        })}
        <text x="34" y="169" className="diag-cal-axis">
          {formatStat(lo, 4)}
        </text>
        <text x="278" y="169" textAnchor="end" className="diag-cal-axis">
          {formatStat(hi, 4)}
        </text>
        <text x="30" y="24" textAnchor="end" className="diag-cal-axis">
          {formatStat(hi, 2)}
        </text>
        <text x="30" y="152" textAnchor="end" className="diag-cal-axis">
          {formatStat(lo, 2)}
        </text>
      </svg>
    </div>
  );
}

export function LabDiagnostics({ model }: { model: ModelEvidence }) {
  const viewport = useViewportTiers();
  const {
    loss_curve: loss,
    feature_importance: features,
    calibration_bins: bins,
  } = model;
  if (!loss && !features && !bins) return null;
  return (
    <section
      {...viewport}
      className="lab-diagnostics"
      aria-label="模型训练与解释"
      data-epoch-count={loss?.length}
      data-feature-count={features?.length}
      data-bin-count={bins?.length}
    >
      {loss && <LossReadings points={loss} />}
      {features && (
        <div className="diag-section-stack">
          <FeatureAttributionVisual features={features} />
          <ReadingTable
            label="特征贡献"
            caption="将单项输入替换为训练均值后，样本外绝对误差的变化"
            rows={features}
            columns={[
              { title: '输入特征', read: (point) => point.feature },
              { title: '误差变化', read: (point) => point.importance },
            ]}
          />
        </div>
      )}
      {bins && (
        <div className="diag-section-stack">
          <CalibrationCurveVisual bins={bins} outputSpecs={model.outputs} />
          <ReadingTable
            label="模型校准分桶"
            rows={bins}
            columns={[
              { title: '预测目标', read: (point) => point.output },
              {
                title: '单位',
                read: (point) =>
                  model.outputs.find((o) => o.name === point.output)?.unit ||
                  null,
              },
              { title: '样本数', read: (point) => point.count },
              { title: '预测均值', read: (point) => point.predicted },
              { title: '观测均值', read: (point) => point.observed },
            ]}
          />
        </div>
      )}
    </section>
  );
}
