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

export function DriveTaskDetails({ task }: { task: DriveTask }) {
  const spec = task.plan.spec;
  const p = task.progress;
  const blocked = ['BLOCKED', 'FAILED', 'CONFLICT'].includes(p.status);
  const reason = driveReasons[p.reason];
  return (
    <>
      <p className="study-small">
        {spec.start_date} 至 {spec.end_date} ·{' '}
        {spec.frequency === '1m' ? '1 分钟' : '日线'} · 优先级 {task.priority}
      </p>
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
        <dl className="study-values drive-values">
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
        <p className="study-small">最近更新 {utc(p.synced_at)}</p>
      </section>
      <section className="study-block" aria-label="Colab 运行与回执">
        <div className="study-heading">
          <h4>Colab 运行与回执</h4>
          <span>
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
        </p>
      </details>
    </>
  );
}
