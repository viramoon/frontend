import { formatStat, signedDecimalDelta } from '../domain/decimal';
import type { LineageNeighborView } from '../domain/research/lineage';
import { researchDecimal } from '../domain/research/readings';

export function LineageMetrics({ item }: { item: LineageNeighborView }) {
  if (
    item.visibilityPartition !== 'dev' ||
    item.displayAllowed !== true ||
    item.taintedLicense ||
    item.reviewState === 'revoked' ||
    (item.qualityStatus !== 'verified' && item.qualityStatus !== 'synthetic')
  )
    return null;
  const {
    primaryMetric,
    validationScore,
    deflatedScore,
    gapCount,
    combinationWeight,
  } = item;
  if (
    primaryMetric == null &&
    validationScore == null &&
    deflatedScore == null &&
    gapCount == null &&
    combinationWeight == null
  )
    return null;
  if (
    (primaryMetric != null &&
      (typeof primaryMetric !== 'string' ||
        !/^[a-z0-9][a-z0-9_.-]{0,63}$/.test(primaryMetric))) ||
    [validationScore, deflatedScore, combinationWeight].some(
      (n) => n != null && !researchDecimal(n),
    ) ||
    (gapCount != null && (!Number.isSafeInteger(gapCount) || gapCount < 0)) ||
    (combinationWeight != null &&
      !['depends_on', 'consumed_by'].includes(item.relation))
  )
    return null;
  const decay =
    validationScore != null && deflatedScore != null
      ? signedDecimalDelta(deflatedScore, validationScore)
      : null;
  const entries = [
    ['主指标', primaryMetric, 'metric'],
    ['验证得分', validationScore, 'score'],
    ['多重检验调整得分', deflatedScore, 'deflated'],
    ['缺口数', gapCount, 'gaps'],
    ['组合权重', combinationWeight, 'weight'],
  ] as const;
  return (
    <dl
      className="lineage-dl lineage-metrics-capsules"
      aria-label="关联对象指标"
      data-neighbor-relation={item.relation}
    >
      {entries.map(([label, value, kind]) =>
        value == null ? null : (
          <div
            key={label}
            className="lineage-metric-capsule"
            data-metric-kind={kind}
            data-gaps={
              kind === 'gaps' ? (value === 0 ? 'zero' : 'nonzero') : undefined
            }
          >
            <dt>{label}</dt>
            <dd>
              <code>{value}</code>
              {kind === 'deflated' && decay && (
                <span
                  className="lineage-decay-chip"
                  data-sign={decay.sign}
                  title={`多重检验衰减原值 ${decay.text}`}
                >
                  Δ {formatStat(decay.text, 4, { signed: true })}
                </span>
              )}
            </dd>
          </div>
        ),
      )}
    </dl>
  );
}
