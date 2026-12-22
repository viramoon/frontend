import {
  exclusions,
  templates,
  type EventCounts,
} from '../../domain/research/studyEvents';
import {
  verdictNames,
  type EventStudy,
  type StudyProgress,
} from '../../domain/research/studies';

function Counts({ counts }: { counts: EventCounts }) {
  return (
    <dl className="study-values study-metrics">
      <div>
        <dt>有效观察</dt>
        <dd>{counts.evaluated}</dd>
      </div>
      <div>
        <dt>排除数量</dt>
        <dd>{counts.excluded}</dd>
      </div>
      {Object.entries(exclusions).map(([key, label]) => {
        const value = Reflect.get(counts.exclusions, key);
        return value ? (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ) : null;
      })}
    </dl>
  );
}
export function EventReport({
  p,
  spec,
}: {
  p: StudyProgress;
  spec: EventStudy;
}) {
  const f = p.event_finding,
    gaps = p.event_gaps;
  if (gaps)
    return (
      <section className="study-block" aria-label="无评分诊断">
        <h4>{gaps.phase === 'validation' ? '验证段' : '留出段'} · 无法评分</h4>
        <p>
          {gaps.phase === 'validation'
            ? '有效样本不足滚动窗口，各候选共享的观察只计一次。'
            : '没有可评分的留出观察。'}
          未生成报告或研究结论。
        </p>
        <Counts counts={gaps} />
      </section>
    );
  if (!f) return null;
  const probability = f.brier != null;
  return (
    <section className="study-block" aria-label="事件验收报告">
      <div className="study-heading">
        <h4>{templates[spec.template]} · 事件验收报告</h4>
        <strong className="study-pill">{verdictNames[p.verdict]}</strong>
      </div>
      <p>
        {p.verdict === 'simulation'
          ? '合成模拟只验证流程，不能证明历史结论。'
          : '独立复算已回读。'}
        单标的配对结果不产生截面 IC，不授予因子、交易或发布权限。
      </p>
      <p>
        {spec.instrument} · {spec.baseline} · 成本 {spec.cost_bps} 基点
      </p>
      <dl className="study-values study-metrics">
        {[
          ['选中滚动窗口（有效配对数）', f.chosen_lag],
          ['并列候选', f.tied],
          ['搜索边界', f.at_boundary ? '位于边界' : '未触及边界'],
          ['命中率', f.hit_rate],
          ['基准命中率', f.baseline_rate],
          ['共同失效', f.joint_misses],
          ['重叠排除', f.overlapping],
          ['滚动配对差', f.score ?? '观察不足，未评分'],
          ['平均费后收益', f.mean_net_return ?? '不适用'],
          ...(probability
            ? [
                ['概率误差（Brier）', f.brier],
                ['基准概率误差', f.baseline_brier],
              ]
            : []),
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <Counts counts={f} />
      <p className="study-small">
        报告摘要 <code>{p.report}</code>
      </p>
      <details>
        <summary>核对输入、留出和代码</summary>
        <dl className="study-spec">
          {[
            ['输入快照', spec.snapshot],
            ['来源', f.source_sha256],
            ['开发', f.development_sha256],
            ['留出', f.holdout_sha256],
            ['代码', f.code_sha256],
            ['历史检查点', f.checkpoint ?? '不适用'],
          ].map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>
                <code>{v}</code>
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  );
}
