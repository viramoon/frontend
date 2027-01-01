import { SourceCoverage } from './SourceCoverage';
import { Link } from 'react-router-dom';
import { objectRefHref } from '../../domain/research/lineage';
import { useViewportTiers } from '../../hooks/useViewportTiers';
import {
  driveReasons,
  driveStages,
  type DriveTask,
} from '../../domain/research/driveTasks';
import { utc } from '../../domain/research/studies';

export function driveLabel({ status, reason }: DriveTask['progress']) {
  if (
    reason === 'resources' &&
    [
      'DISCOVERED',
      'CHECKING_DATA',
      'PULLING_DATABENTO',
      'PULLING_IBKR',
      'PULLING_THETADATA',
      'PULLING_BOTH',
    ].includes(status)
  )
    return '等待低负载补数';
  return driveStages[status];
}

const drivePipelineSteps: readonly {
  id: string;
  label: string;
  matches: readonly DriveTask['progress']['status'][];
}[] = [
  { id: 'discover', label: '1. 清单收件', matches: ['DISCOVERED'] },
  { id: 'check', label: '2. 缺口核查', matches: ['CHECKING_DATA'] },
  {
    id: 'pull',
    label: '3. 行情补齐',
    matches: [
      'PULLING_DATABENTO',
      'PULLING_IBKR',
      'PULLING_THETADATA',
      'PULLING_BOTH',
    ],
  },
  { id: 'sync', label: '4. 云端同步', matches: ['SYNCING_CLOUD'] },
  { id: 'ready', label: '5. 实例就绪', matches: ['READY_FOR_COLAB'] },
  { id: 'run', label: '6. 算力执行', matches: ['RUNNING_COLAB'] },
  { id: 'done', label: '7. 回执落盘', matches: ['COMPLETED'] },
];

export function DriveTaskDetails({ task }: { task: DriveTask }) {
  const viewport = useViewportTiers();
  const spec = task.plan.spec;
  const p = task.progress;
  const blocked = ['BLOCKED', 'FAILED', 'CONFLICT'].includes(p.status);
  const reason = driveReasons[p.reason];
  const currentStepIdx = drivePipelineSteps.findIndex((s) =>
    s.matches.includes(p.status),
  );
  return (
    <>
      <p className="study-small">
        {spec.start_date} 至 {spec.end_date} ·{' '}
        {spec.frequency === '1m' ? '1 分钟' : '日线'} · 优先级 {task.priority}
      </p>
      <ol
        {...viewport}
        className="study-pipeline"
        aria-label="Drive 补数与 Colab 流水线"
      >
        {drivePipelineSteps.map((step, idx) => {
          const state =
            p.status === 'COMPLETED'
              ? 'done'
              : currentStepIdx >= 0
                ? idx < currentStepIdx
                  ? 'done'
                  : idx === currentStepIdx
                    ? 'active'
                    : 'pending'
                : 'pending';
          return (
            <li key={step.id} data-step-state={state}>
              <span>{step.label}</span>
            </li>
          );
        })}
      </ol>
      {(reason || blocked) && (
        <p className="study-callout" data-warn={blocked || undefined}>
          {reason || '上游未提供具体原因，请核对任务回执。'}
        </p>
      )}
      <section className="study-block" aria-label="云端分区核验">
        <div className="study-heading">
          <h4>云端分区核验</h4>
          {p.required > 0 && (
            <strong>
              {p.verified} / {p.required}
            </strong>
          )}
        </div>
        {p.required > 0 ? (
          <>
            <progress
              aria-label="云端已核验分区"
              max={p.required}
              value={p.verified}
            />
            <p className="study-small">
              {p.verified === p.required
                ? '所需分区均已通过云端核验。'
                : '尚有 ' + (p.required - p.verified) + ' 个分区待核验。'}
              数据质量由下游核对。
            </p>
          </>
        ) : (
          <p>尚无待核验分区计数，无法据此确认数据齐备。</p>
        )}
        {(() => {
          const totalScope =
            p.instrumentCount ?? spec.symbol_count + spec.option_count;
          const included = Math.max(0, totalScope - p.excluded);
          return totalScope > 0 ? (
            <div className="drive-inclusion-meter" aria-hidden="true">
              <div className="study-visual-meter-label">
                <span>范围纳入占比</span>
                <span>
                  {included} / {totalScope}
                </span>
              </div>
              <div className="study-funnel-track">
                {included > 0 && (
                  <span data-tone="good" style={{ flexGrow: included }} />
                )}
                {p.excluded > 0 && (
                  <span data-tone="warn" style={{ flexGrow: p.excluded }} />
                )}
              </div>
            </div>
          ) : null;
        })()}
        <dl className="study-values drive-values">
          {p.instrumentCount !== undefined && (
            <div>
              <dt>标的和期权根合计</dt>
              <dd>{p.instrumentCount}</dd>
            </div>
          )}
          <div>
            <dt>标的数量</dt>
            <dd>{spec.symbol_count}</dd>
          </div>
          <div>
            <dt>期权根数量</dt>
            <dd>{spec.option_count}</dd>
          </div>
          <div>
            <dt>已排除标的</dt>
            <dd data-warn={p.excluded > 0 || undefined}>{p.excluded}</dd>
          </div>
          <div>
            <dt>允许排除部分标的</dt>
            <dd>{spec.allow_partial_symbols ? '是' : '否'}</dd>
          </div>
        </dl>
        {p.sources && <SourceCoverage rows={p.sources} />}
        <p className="study-small">最近更新 {utc(p.synced_at)}</p>
      </section>
      <section className="study-block" aria-label="Colab 运行与回执">
        <div className="study-heading">
          <h4>Colab 运行与回执</h4>
          <span className="drive-gpu-pill" data-tier={spec.hardware}>
            {spec.hardware} · 超时 {spec.timeout_seconds} 秒
          </span>
        </div>
        <p className="study-small">任务到期 {utc(spec.expires_at)}</p>
        {p.report ? (
          <p>
            回执摘要 <code>{p.report}</code>
          </p>
        ) : (
          <p>尚无回执摘要。</p>
        )}
      </section>
      <details className="study-block">
        <summary>核对任务摘要</summary>
        <p className="study-small">
          标的数量和期权根数量仅反映任务范围。请按任务回执核对各分区的数据来源。宏观数据由
          Google Drive 单独维护。
        </p>
        <p>
          清单 SHA-256 <code>{spec.manifest_sha256}</code>
        </p>
        <p>
          只读摘要 SHA-256 <code>{task.plan.digest}</code>
          {task.objectRef && (
            <Link to={objectRefHref(task.objectRef)}>固定此任务版本 ↗</Link>
          )}
        </p>
      </details>
    </>
  );
}
