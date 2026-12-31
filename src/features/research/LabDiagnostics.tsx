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
} from '../../domain/decimal';
import type { ModelEvidence } from '../../domain/research/labDiagnostics';
import { useViewportTiers } from '../../hooks/useViewportTiers';

type FeaturePoint = NonNullable<ModelEvidence['feature_importance']>[number];
type CalibrationPoint = NonNullable<ModelEvidence['calibration_bins']>[number];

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
        <span>左负（降低误差）· 零轴居中 · 右正（增加误差）</span>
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

function CalibrationCurveVisual({
  bins,
}: {
  bins: readonly CalibrationPoint[];
}) {
  const outputs = [...new Set(bins.map((b) => b.output))];
  const [selectedOutput, setSelectedOutput] = useState<string>('__all__');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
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
  const hovered = hoveredIdx !== null ? shown[hoveredIdx] : undefined;
  return (
    <div className="diag-visual-card">
      <div className="diag-visual-head" aria-hidden="true">
        <strong>45° 校准曲线（预测均值 vs 观测均值）</strong>
        <span>虚线为理想校准 y = x · 点径映射样本数</span>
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
              setHoveredIdx(null);
              setSelectedOutput('__all__');
            }}
          >
            全部目标
          </button>
          {outputs.map((out, idx) => (
            <button
              key={out}
              type="button"
              aria-pressed={activeOutput === out}
              data-active={activeOutput === out || undefined}
              onClick={() => {
                setHoveredIdx(null);
                setSelectedOutput(out);
              }}
            >
              <i
                aria-hidden="true"
                style={{ background: outputColors[idx % outputColors.length] }}
              />
              {out}
            </button>
          ))}
        </div>
      )}
      {hovered && (
        <div className="diag-cal-readout" aria-hidden="true">
          <span>{hovered.output}</span>
          <span>样本 {hovered.count}</span>
          <span title={hovered.predicted}>
            预测 {formatStat(hovered.predicted, 4)}
          </span>
          <span title={hovered.observed}>
            观测 {formatStat(hovered.observed, 4)}
          </span>
        </div>
      )}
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
          return (
            <circle
              key={`${b.output}-${idx}`}
              cx={xAt(b.predicted)}
              cy={yAt(b.observed)}
              r={radiusFor(b.count)}
              fill={color}
              fillOpacity={hoveredIdx === idx ? 1 : 0.72}
              stroke={hoveredIdx === idx ? '#eaf1fb' : color}
              strokeWidth={hoveredIdx === idx ? 1.6 : 1}
              onMouseEnter={() => setHoveredIdx(idx)}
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
          <CalibrationCurveVisual bins={bins} />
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
