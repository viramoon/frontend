import { ReadingTable } from '../../components/ReadingTable';
import { LossReadings } from '../../components/ResearchReadings';
import type { ModelEvidence } from '../../domain/research/labDiagnostics';
import { useViewportTiers } from '../../hooks/useViewportTiers';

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
        <ReadingTable
          label="特征贡献"
          caption="将单项输入替换为训练均值后，样本外绝对误差的变化"
          rows={features}
          columns={[
            { title: '输入特征', read: (point) => point.feature },
            { title: '误差变化', read: (point) => point.importance },
          ]}
        />
      )}
      {bins && (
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
      )}
    </section>
  );
}
