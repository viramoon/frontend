import { useState } from 'react';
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
  trendNames,
  utc,
  verdictNames,
  type StudyRow,
  type StudySpec,
  type StudyUpdate,
  type StudyProgress,
} from '../../domain/research/studies';

export function Fields({
  spec,
  previous,
}: {
  spec: StudySpec;
  previous?: StudySpec;
}) {
  const labels = spec.schema === 'research.v3' ? eventStudyFields : allFields;
  const priorLabels =
    previous?.schema === 'research.v3' ? eventStudyFields : allFields;
  const keys = (Object.keys(allFields) as (keyof typeof allFields)[]).filter(
    (k) => Object.hasOwn(spec, k) || (previous && Object.hasOwn(previous, k)),
  );
  return (
    <dl className="study-spec">
      {keys.map((k) => {
        const value = fieldText(spec, k);
        const before = previous ? fieldText(previous, k) : null;
        const differentUnit = priorLabels[k] !== labels[k];
        const changed = before !== null && (before !== value || differentUnit);
        return (
          <div key={k} data-changed={changed || undefined}>
            <dt>{labels[k]}</dt>
            <dd>
              {changed && (
                <>
                  <del>
                    {differentUnit && priorLabels[k] + ' '}
                    {before}
                  </del>{' '}
                  →{' '}
                </>
              )}
              <span>{value}</span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function Result({ progress: p }: { progress: StudyProgress }) {
  const f = p.finding;
  if (!f) return null;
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
  const attempts = p?.attempts;
  const completed = new Set(p?.accepted);
  const scheduled = new Set(p?.pending);
  return (
    <>
      <section className="study-block" aria-label="研究进度">
        <div className="study-heading">
          <h4>{cancelled ? '取消核对' : '参数进度'}</h4>
          <strong>{p ? phaseNames[p.status] : '等待回读'}</strong>
        </div>
        {cancelled ? (
          p ? (
            <p>
              最近同步 {utc(p.synced_at)} · {reasons[p.reason]}
            </p>
          ) : (
            <p>已登记取消，等待本次修订的停止回执。</p>
          )
        ) : p ? (
          <>
            <p className="study-small">
              最近同步 {utc(p.synced_at)} · {permissions[p.permission]}
            </p>
            <progress
              value={p.accepted.length}
              max={spec.trials}
              aria-label="已验收候选"
            />
            <p>
              已验收 {p.accepted.length} / {spec.trials} 个候选 · 计划{' '}
              {row.plan.rounds} 轮，每轮至多 {spec.batch_size} 个
            </p>
            <div className="study-lags">
              {spec.lookbacks.map((n) => (
                <span key={n} data-ready={completed.has(n) || undefined}>
                  {n} {spec.schema === 'research.v3' ? '个有效配对' : '日'} ·{' '}
                  {completed.has(n)
                    ? '已验收'
                    : scheduled.has(n)
                      ? '待验收'
                      : '未列入本轮'}
                </span>
              ))}
            </div>
            <dl className="study-values">
              <div>
                <dt>累计尝试 / 当前上限</dt>
                <dd>
                  {attempts} / {row.attempt_limit}
                </dd>
              </div>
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
              尝试包含重试和最终复算，重复计算只计一次有效结果。
            </p>
            <p
              className="study-callout"
              data-warn={p.reason !== 'none' || undefined}
            >
              待办 · {reasons[p.reason]}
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

export function Controls({
  row,
  disabled,
  restricted,
  submit,
}: {
  row: StudyRow;
  disabled: boolean;
  restricted?: boolean;
  submit: (action: StudyUpdate) => void;
}) {
  const [confirm, setConfirm] = useState<StudyUpdate | null>(null);
  const [limit, setLimit] = useState('');
  const [priority, setPriority] = useState(String(row.priority));
  const expired = row.plan.spec.expires_at * 1000 <= Date.now();
  const terminal = row.state === 'cancelled';
  const stopOnly = row.revision === 127;
  const pause = row.state === 'active';
  function stage(action: StudyUpdate['action'], value = 0) {
    setConfirm({
      action,
      value,
      digest: row.plan.digest,
      expected_revision: row.revision,
    });
  }
  if (terminal)
    return (
      <p className="study-callout">
        此版本已取消，不能恢复。
        {row.plan.spec.schema === 'research.v3'
          ? '请先核准新版本的研究卡，再从研究卡预填计划。'
          : '可复制为新版本并重新验证。'}
      </p>
    );
  return (
    <section className="study-block" aria-label="控制计划">
      <div className="study-heading">
        <h4>控制计划</h4>
        <span>修订 {row.revision}</span>
      </div>
      <p className="study-small">
        控制经同步送达。离线尝试可能在下一安全点或租约截止后停止。
      </p>
      {expired && (
        <p className="study-callout" data-warn>
          版本已过期，不能恢复或调整优先级。
        </p>
      )}
      {stopOnly && <p>最后一条控制记录仅供取消。</p>}
      <fieldset disabled={disabled || !!confirm} className="study-settings">
        <div className="study-buttons">
          <button
            type="button"
            disabled={stopOnly || (!pause && (expired || restricted))}
            onClick={() => stage(pause ? 'pause' : 'resume')}
          >
            {pause ? '暂停计划' : '恢复计划'}
          </button>
          <button
            type="button"
            className="study-danger"
            onClick={() => stage('cancel')}
          >
            取消计划
          </button>
        </div>
        {!stopOnly && (
          <>
            <label>
              当前优先级 {row.priority}
              <select
                aria-label="新优先级"
                value={priority}
                disabled={expired || restricted}
                onChange={(e) => setPriority(e.target.value)}
              >
                {Array.from({ length: 10 }, (_, n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={
                expired || restricted || Number(priority) === row.priority
              }
              onClick={() => stage('priority', Number(priority))}
            >
              调整优先级
            </button>
            <label>
              尝试上限 {row.attempt_limit}
              <input
                type="text"
                inputMode="numeric"
                maxLength={2}
                disabled={row.attempt_limit === 0}
                aria-label="新的总尝试上限"
                placeholder={row.attempt_limit ? '仅可下调' : '已降至零'}
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
              />
            </label>
            <button
              type="button"
              disabled={
                !/^(0|[1-9]\d?)$/.test(limit) ||
                Number(limit) >= row.attempt_limit
              }
              onClick={() => stage('lower_budget', Number(limit))}
            >
              收紧预算
            </button>
          </>
        )}
      </fieldset>
      {confirm && (
        <div
          className="study-callout"
          data-warn
          role="group"
          aria-label="确认控制"
        >
          <p>
            {row.plan.spec.research_id} · v{row.plan.spec.version} · 修订{' '}
            {row.revision}
          </p>
          <p>
            {confirm.action === 'cancel'
              ? '取消后不可恢复，历史证据将保留。'
              : confirm.action === 'lower_budget'
                ? '总尝试上限将降至 ' +
                  confirm.value +
                  '，不能调回。已用尝试不会清零。'
                : confirm.action === 'priority'
                  ? '优先级将改为 ' + confirm.value + '，不会放宽本机资源限制。'
                  : confirm.action === 'resume'
                    ? '恢复后仅允许符合授权和预算的节点继续。'
                    : '暂停后已完成的证据会保留。'}
          </p>
          <div className="study-buttons">
            <button
              type="button"
              disabled={disabled}
              onClick={() => setConfirm(null)}
            >
              返回
            </button>
            <button
              type="button"
              className="submit-backtest"
              disabled={
                disabled ||
                ((confirm.action === 'resume' ||
                  confirm.action === 'priority') &&
                  (restricted || expired))
              }
              onClick={() => {
                setConfirm(null);
                submit(confirm);
              }}
            >
              确认{actionNames[confirm.action]}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
