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
  return (
    <dl
      className="lineage-dl"
      aria-label="关联对象指标"
      data-neighbor-relation={item.relation}
    >
      {[
        ['主指标', primaryMetric],
        ['验证得分', validationScore],
        ['多重检验调整得分', deflatedScore],
        ['缺口数', gapCount],
        ['组合权重', combinationWeight],
      ].map(([label, value]) =>
        value == null ? null : (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <code>{value}</code>
            </dd>
          </div>
        ),
      )}
    </dl>
  );
}
