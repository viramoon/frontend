import { meterPercent } from '../../domain/research/readings';
import { useViewportTiers } from '../../hooks/useViewportTiers';
import { Link } from 'react-router-dom';
import {
  decimalBarPercent,
  decimalSign,
  maxDecimalMagnitude,
  signedDecimalDelta,
} from '../../domain/decimal';
import {
  formatObjectRefShort,
  objectRefHref,
  pinnedObject,
  verificationModeLabels,
} from '../../domain/research/lineage';
import { TrialReadings } from './TrialReadings';
import { EventReport } from './EventReport';
import {
  actionNames,
  availability,
  coverageNames,
  fieldText,
  paperNames,
  permissions,
  phaseNames,
  reasons,
  allFields,
  eventStudyFields,
  v4Fields,
  v4TaskTypes,
  v4MatrixLayouts,
  v4VerificationModes,
  v4DegradationReasons,
  v4GpuTiers,
  specBatchSize,
  specTrials,
  unscoredReceipt,
  candidateLabel,
  trendNames,
  utc,
  verdictNames,
  type MatrixFindingView,
  type MatrixReference,
  type StudyRow,
  type AnyStudySpec,
  type StudyProgress,
  type V4LifecycleStage,
} from '../../domain/research/studies';

const v4PipelineOrder: readonly { id: V4LifecycleStage; label: string }[] = [
  { id: 'draft', label: '1. 声明锁版' },
  { id: 'registered', label: '2. 登记立项' },
  { id: 'published', label: '3. 投递下发' },
  { id: 'claimed', label: '4. 节点认领' },
  { id: 'verified_complete', label: '5. 等价核验' },
];

function MatrixObjects({
  refs,
  input = false,
}: {
  refs: MatrixReference[];
  input?: boolean;
}) {
  // A single partition can serve as both universe and dataset. Keep the
  // separate roles in the declaration but show one link per exact identity.
  const objects = input
    ? Array.from(
        new Map(
          refs.map((r) => [
            JSON.stringify([r.kind, r.id, r.version, r.digest]),
            r,
          ]),
        ).values(),
      )
    : refs;
  return (
    <div className="study-buttons">
      {objects.map((ref, i) => {
        const key = `${ref.kind}:${ref.id}@${ref.version}#${i}`;
        const prefix = input ? '输入 · ' : '';
        if (pinnedObject(ref))
          return (
            <Link key={key} to={objectRefHref(ref)}>
              {prefix}
              {formatObjectRefShort(ref)} ↗
            </Link>
          );
        return (
          <code key={key}>
            {prefix}
            {ref.kind}:{ref.id}@{ref.version}#{ref.digest}
            {typeof ref.version === 'number' ? '（整数版本）' : '（仅供核对）'}
          </code>
        );
      })}
    </div>
  );
}

function Fields({ spec }: { spec: AnyStudySpec }) {
  const labels =
    spec.schema === 'research.v4'
      ? v4Fields
      : spec.schema === 'research.v3'
        ? eventStudyFields
        : allFields;
  const keys = Object.keys(labels) as (
    | keyof typeof allFields
    | keyof typeof v4Fields
  )[];
  return (
    <dl className="study-spec">
      {keys
        .filter((k) => Object.hasOwn(spec, k))
        .map((k) => (
          <div key={k}>
            <dt>{(labels as Record<string, string>)[k]}</dt>
            <dd>{fieldText(spec, k)}</dd>
          </div>
        ))}
    </dl>
  );
}

function MatrixResult({
  progress: p,
  finding: mf,
}: {
  progress: StudyProgress;
  finding: MatrixFindingView;
}) {
  const viewport = useViewportTiers();
  const shardPct = meterPercent(mf.completed_shards, mf.total_shards);
  const vramCap = Math.max(mf.estimated_vram_mb, mf.peak_vram_mb);
  const vramPeakPct = meterPercent(mf.peak_vram_mb, vramCap);
  const vramExceeded =
    mf.estimated_vram_mb > 0 && mf.peak_vram_mb > mf.estimated_vram_mb;
  const title =
    mf.allocated_tier === 'CPU'
      ? '矩阵与 CPU'
      : v4GpuTiers.some((tier) => tier === mf.allocated_tier)
        ? '矩阵与 GPU'
        : '矩阵计算';

  return (
    <section
      {...viewport}
      className="study-block"
      aria-label={title + ' 验收报告'}
    >
      <div className="study-heading">
        <h4>
          {title} 验收回执 ·{' '}
          {v4TaskTypes[mf.task_type as keyof typeof v4TaskTypes] ??
            mf.task_type}
        </h4>
        <strong className="study-pill">{verdictNames[p.verdict]}</strong>
      </div>
      <div className="study-visual-meters" aria-hidden="true">
        {shardPct !== null && (
          <div className="study-visual-meter">
            <div className="study-visual-meter-label">
              <span>矩阵分片完成率</span>
              <span>{shardPct}%</span>
            </div>
            <div className="study-meter-track">
              <span data-tone="good" style={{ width: `${shardPct}%` }} />
            </div>
          </div>
        )}
        {vramPeakPct !== null && (
          <div className="study-visual-meter">
            <div className="study-visual-meter-label">
              <span>峰值显存占用比</span>
              <span>
                {mf.peak_vram_mb} / {mf.estimated_vram_mb} MiB
              </span>
            </div>
            <div className="study-meter-track">
              <span
                data-tone={vramExceeded ? 'warn' : 'accent'}
                style={{ width: `${vramPeakPct}%` }}
              />
            </div>
          </div>
        )}
      </div>
      <dl className="study-values study-metrics">
        {[
          [
            '分片进度',
            `${mf.completed_shards} / ${mf.total_shards} 分片已完成`,
          ],
          ['分配算力规格', mf.allocated_tier],
          [
            '预估 / 峰值显存',
            `${mf.estimated_vram_mb} MiB / 峰值 ${mf.peak_vram_mb} MiB`,
          ],
          [
            '降级与回退回执',
            v4DegradationReasons[mf.degradation_reason] ??
              mf.degradation_reason,
          ],
          [
            '执行核验模式',
            `${verificationModeLabels[mf.execution_verification] ?? mf.execution_verification} · ${v4VerificationModes[mf.verification_mode as keyof typeof v4VerificationModes] ?? mf.verification_mode}`,
          ],
          ['最大绝对 / 相对误差', `${mf.max_abs_error} / ${mf.max_rel_error}`],
          [
            '计费算力 / 耗时',
            `${mf.compute_units_charged} CU · ${mf.wall_seconds} 秒`,
          ],
          [`主指标（${mf.primary_metric_name}）`, mf.primary_metric_value],
          ['Rank IC', mf.rank_ic ?? '不适用'],
          ['费后净收益', mf.net_return ?? '未提供'],
          ['换手率', mf.turnover ?? '未提供'],
        ].map(([label, value]) => (
          <div key={String(label)}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {mf.emitted_refs.length > 0 && (
        <div>
          <h5>产出锁定版本对象</h5>
          <MatrixObjects refs={mf.emitted_refs} />
        </div>
      )}
      <p className="study-small">
        报告摘要 <code>{p.report}</code> · 请求摘要{' '}
        <code>{mf.request_digest}</code>
      </p>
    </section>
  );
}

function Result({ progress: p }: { progress: StudyProgress }) {
  const f = p.finding;
  if (!f) return null;
  const excess = signedDecimalDelta(f.net_return, f.benchmark);
  const maxRet = maxDecimalMagnitude([f.net_return, f.benchmark]);
  const netSign = decimalSign(f.net_return);
  return (
    <section className="study-block">
      <div className="study-heading">
        <h4>验收报告</h4>
        <strong className="study-pill">{verdictNames[p.verdict]}</strong>
      </div>
      <p>
        {p.verdict === 'simulation'
          ? '仅用于核验合成链路，不能作为真实历史业绩。'
          : '研究结论仅供复核，不改变任何审批或执行计划。'}
      </p>
      {excess && (
        <div className="study-excess-strip">
          <span>
            相对基线超额费后收益：
            <strong
              data-tone={
                excess.sign > 0 ? 'good' : excess.sign < 0 ? 'down' : undefined
              }
            >
              <code>{excess.text}</code>
            </strong>
          </span>
          {maxRet !== '0' && (
            <div className="study-paired-bars" aria-hidden="true">
              <div className="study-paired-row">
                <small>费后</small>
                <div className="study-meter-track">
                  <span
                    data-tone={netSign === -1 ? 'down' : 'good'}
                    style={{
                      width: `${decimalBarPercent(f.net_return, maxRet)}%`,
                    }}
                  />
                </div>
              </div>
              <div className="study-paired-row">
                <small>基线</small>
                <div className="study-meter-track">
                  <span
                    data-tone="accent"
                    style={{
                      width: `${decimalBarPercent(f.benchmark, maxRet)}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      <dl className="study-values study-metrics">
        {[
          ['选中窗口', f.chosen_lag],
          ['并列候选', f.tied],
          ['搜索边界', f.at_boundary ? '位于边界，需扩展复核' : '未触及边界'],
          ['Rank IC', f.rank_ic ?? '未知'],
          ['费后收益率', f.net_return],
          ['基线收益率', f.benchmark],
          ['回撤', f.drawdown],
          ['换手', f.turnover],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="study-small">
        收益与回撤保留十进制比率原文。缺失值不按零处理。
      </p>
      <p className="study-small">
        报告摘要 <code>{p.report}</code>
      </p>
    </section>
  );
}

export function Evidence({ row }: { row: StudyRow }) {
  const p = row.progress;
  const spec = row.plan.spec;
  const cancelled = row.state === 'cancelled';
  const matrix = spec.schema === 'research.v4';
  const receiptOnly = unscoredReceipt(row);
  const candidate = candidateLabel(row);
  const observed = matrix && p?.observed_trials !== undefined;
  const reason = receiptOnly
    ? '计算回执未提供验收评分。仅凭回执无法判断样本是否充足。'
    : p && reasons[p.reason];
  const completed = new Set(p?.accepted);
  const scheduled = new Set(p?.pending);
  const trials = specTrials(spec);
  const batchSize = specBatchSize(spec);
  const slots =
    spec.schema === 'research.v4'
      ? Array.from({ length: trials }, (_, idx) => idx + 1)
      : spec.lookbacks;
  const v4Stage: V4LifecycleStage | undefined =
    spec.schema === 'research.v4'
      ? (row.lifecycleStage ??
        (p?.status === 'complete' && p.matrix_finding?.verification_passed
          ? 'verified_complete'
          : p?.status === 'running'
            ? 'claimed'
            : undefined))
      : undefined;
  const v4StageIdx = v4Stage
    ? v4PipelineOrder.findIndex((s) => s.id === v4Stage)
    : -1;
  return (
    <>
      {cancelled && (
        <p className="study-callout">
          此版本已取消，仅保留原声明、控制历史和停止诊断。
        </p>
      )}
      {spec.schema === 'research.v4' && (
        <section className="study-block" aria-label="矩阵与计算配置">
          <h4>矩阵与计算配置 · {v4TaskTypes[spec.task_type]}</h4>
          <p className="study-small">
            申报执行场所 · {fieldText(spec, 'execution_venue')} ·{' '}
            {fieldText(spec, 'compute')}。实际执行与验收以回执为准。
          </p>
          <p>
            验收门槛 · <code>{fieldText(spec, 'objective')}</code>
          </p>
          {v4StageIdx >= 0 && (
            <ol className="study-pipeline" aria-label="矩阵研究生命周期">
              {v4PipelineOrder.map((step, idx) => {
                const state =
                  v4Stage === 'verified_complete'
                    ? 'done'
                    : idx < v4StageIdx
                      ? 'done'
                      : idx === v4StageIdx
                        ? 'active'
                        : 'pending';
                return (
                  <li key={step.id} data-step-state={state}>
                    <span>{step.label}</span>
                  </li>
                );
              })}
            </ol>
          )}
          <dl className="study-values">
            <div>
              <dt>矩阵布局与张量</dt>
              <dd>
                {v4MatrixLayouts[spec.matrix_mode.layout]} · [
                {spec.matrix_mode.tensor_shape.join('×')}]
              </dd>
            </div>
            <div>
              <dt>分块与最大并行分片</dt>
              <dd>
                分块 [{spec.matrix_mode.block_shape.join('×')}] · 最多{' '}
                {spec.matrix_mode.max_parallel_shards} 分片 ·{' '}
                {spec.matrix_mode.compute_dtype}
              </dd>
            </div>
            {spec.compute !== 'cpu' && spec.compute !== 'data_local' && (
              <div>
                <dt>GPU 显存与首选规格</dt>
                <dd>
                  预估 {spec.gpu_policy.estimated_vram_mb} MiB · [
                  {spec.gpu_policy.preferred_tiers.join(', ')}] ·{' '}
                  {spec.gpu_policy.allow_chunk_downsize
                    ? `允许缩块至 [${spec.gpu_policy.min_block_shape.join('×')}]`
                    : '禁止缩块'}
                </dd>
              </div>
            )}
            <div>
              <dt>数值等价核验</dt>
              <dd>
                {v4VerificationModes[spec.matrix_mode.verification_policy.mode]}{' '}
                （abs ≤ {spec.matrix_mode.verification_policy.abs_tol}，rel ≤{' '}
                {spec.matrix_mode.verification_policy.rel_tol}）
              </dd>
            </div>
          </dl>
          <MatrixObjects
            input
            refs={[
              spec.universe_ref,
              ...spec.dataset_refs,
              ...spec.factor_refs,
              ...spec.corr_matrix_refs,
              ...spec.model_refs,
            ]}
          />
        </section>
      )}
      <section className="study-block" aria-label="研究进度">
        <div className="study-heading">
          <h4>{cancelled ? '取消核对' : '参数进度'}</h4>
          <strong>{p ? phaseNames[p.status] : '等待回读'}</strong>
        </div>
        {cancelled ? (
          p ? (
            <p>
              最近同步 {utc(p.synced_at)} · {reason}
            </p>
          ) : (
            <p>已登记取消，等待本次修订的停止回执。</p>
          )
        ) : p ? (
          <>
            <p className="study-small">
              最近同步 {utc(p.synced_at)} · {permissions[p.permission]}
            </p>
            {receiptOnly && !p.accepted.length && !p.pending.length ? (
              <p>本次回执未列出候选验收结果。计划搜索预算为 {trials} 项。</p>
            ) : (
              <>
                <progress
                  value={p.accepted.length}
                  max={trials}
                  aria-label={candidate + '候选'}
                />
                <p>
                  {candidate} {p.accepted.length} / {trials} 个候选 · 计划{' '}
                  {row.plan.rounds} 轮，每轮至多 {batchSize} 个
                </p>
                <div className="study-lags">
                  {slots.map((n) => (
                    <span key={n} data-ready={completed.has(n) || undefined}>
                      {spec.schema === 'research.v4'
                        ? `候选 #${n}`
                        : `${n} ${spec.schema === 'research.v3' ? '个有效配对' : '日'}`}{' '}
                      ·{' '}
                      {completed.has(n)
                        ? candidate
                        : observed
                          ? '无观测记录'
                          : scheduled.has(n)
                            ? '待验收'
                            : '未列入本轮'}
                    </span>
                  ))}
                </div>
              </>
            )}
            <dl className="study-values study-attempts">
              {observed ? (
                <div>
                  <dt>已观测试验</dt>
                  <dd>{p.observed_trials}</dd>
                </div>
              ) : matrix && p.total_shards !== undefined ? (
                <>
                  <div>
                    <dt>累计尝试</dt>
                    <dd>{p.attempts}</dd>
                  </div>
                  <div>
                    <dt>每分片尝试上限</dt>
                    <dd>{row.attempt_limit}</dd>
                  </div>
                </>
              ) : (
                <div>
                  <dt>累计尝试 / 当前上限</dt>
                  <dd>
                    {p.attempts} / {row.attempt_limit}
                  </dd>
                </div>
              )}
              <div>
                <dt>失败</dt>
                <dd>{p.failures}</dd>
              </div>
              <div>
                <dt>重复</dt>
                <dd>{p.duplicates}</dd>
              </div>
              <div>
                <dt>冲突</dt>
                <dd>{p.conflicts}</dd>
              </div>
            </dl>
            <p className="study-small">
              {observed
                ? '已观测只表示报告中有对应试验记录。是否达到门槛须核对得分，观测次数也无法用来推算重试次数。'
                : matrix && p.total_shards !== undefined
                  ? '累计尝试汇总全部分片。单个分片的尝试上限分别生效。'
                  : '尝试包含重试和最终复算，重复计算只计一次有效结果。'}
            </p>
            <p
              className="study-callout"
              data-warn={p.reason !== 'none' || undefined}
            >
              待办 · {reason}
            </p>
          </>
        ) : (
          <p>
            当前修订还没有可核对的同步记录。登记回执只证明本地已收件，无法据此判断节点是否正在执行。
          </p>
        )}
      </section>
      {!cancelled && p && (
        <>
          {spec.schema === 'research.v3' ? (
            <EventReport p={p} spec={spec} />
          ) : spec.schema === 'research.v4' ? (
            p.matrix_finding && (
              <>
                <MatrixResult progress={p} finding={p.matrix_finding} />
                <TrialReadings
                  spec={spec}
                  progress={p}
                  finding={p.matrix_finding}
                />
              </>
            )
          ) : (
            <Result progress={p} />
          )}
          <section className="study-block">
            <div className="study-heading">
              <h4>匿名会话</h4>
              <span>{p.sessions.length} 条记录</span>
            </div>
            <p className="study-small">
              只列本次同步可见的会话。会话更换后不能推断设备数或当前在线状态。
            </p>
            {p.sessions.length > 0 ? (
              <ul className="study-sessions">
                {p.sessions.map((s, i) => (
                  <li key={s.session + '-' + i}>
                    <code>{s.session}</code>
                    <span>
                      {s.capability.toUpperCase()} ·{' '}
                      {availability[s.availability]}
                    </span>
                    <span>
                      尝试 {s.attempts} · 验收 {s.accepted}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p>暂无会话记录</p>
            )}
            <dl className="study-values">
              <div>
                <dt>输入覆盖</dt>
                <dd>{coverageNames[p.coverage]}</dd>
              </div>
              <div>
                <dt>Paper 对照</dt>
                <dd>{paperNames[p.paper]}</dd>
              </div>
              <div>
                <dt>资源趋势</dt>
                <dd>{trendNames[p.resource_trend]}</dd>
              </div>
            </dl>
          </section>
        </>
      )}
      <details className="study-block">
        <summary>版本证据与规范内容</summary>
        <p className="study-small">
          计划摘要 <code>{row.plan.digest}</code>
          {row.objectRef && (
            <Link to={objectRefHref(row.objectRef)}>固定此计划版本 ↗</Link>
          )}
        </p>
        <Fields spec={spec} />
        <pre>{row.plan.canonical}</pre>
      </details>
      <details className="study-block">
        <summary>控制历史 · {row.actions.length}</summary>
        {!row.actions.length && <p>登记后没有控制动作。</p>}
        <ol className="study-audit">
          {row.actions.map((a) => (
            <li key={a.revision}>
              <span>
                修订 {a.revision} · {actionNames[a.action]}
                {['lower_budget', 'priority'].includes(a.action)
                  ? ' → ' + a.value
                  : ''}
              </span>
              <time dateTime={new Date(a.created * 1000).toISOString()}>
                {utc(a.created)}
              </time>
            </li>
          ))}
        </ol>
      </details>
    </>
  );
}
