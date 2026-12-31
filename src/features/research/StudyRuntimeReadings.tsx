import { Link } from 'react-router-dom';
import { ReadingTable } from '../../components/ReadingTable';
import {
  formatObjectRefShort,
  objectRefHref,
} from '../../domain/research/lineage';
import { elapsedSeconds, meterPercent } from '../../domain/research/readings';
import { utc, type StudyItem } from '../../domain/research/studies';
import {
  heldLabels,
  reviewLabels,
  stageLabels,
} from '../../domain/research/studyRuntime';

type ReviewStatus = keyof typeof reviewLabels;

function formatDuration(seconds: bigint): string {
  if (seconds < 60n) return `${seconds}s`;
  const mins = seconds / 60n;
  const rem = seconds % 60n;
  if (mins < 60n) return rem === 0n ? `${mins}m` : `${mins}m ${rem}s`;
  const hrs = mins / 60n;
  const mRem = mins % 60n;
  return mRem === 0n ? `${hrs}h` : `${hrs}h ${mRem}m`;
}

const reviewOrder: readonly ReviewStatus[] = [
  'pending_review',
  'adopted_to_validation',
  'rejected_counterexample',
  'deflated_below_threshold',
];

const reviewShortLabels: Record<ReviewStatus, string> = {
  pending_review: '待复核',
  adopted_to_validation: '已采信',
  rejected_counterexample: '反例否决',
  deflated_below_threshold: '折减未达标',
};

export function StudyRuntimeReadings({
  row,
  now,
}: {
  row: StudyItem;
  now: number;
}) {
  const runtime = row.runtime;
  const p = row.kind === 'history' ? row.progress : null;
  const stages = runtime?.stages;
  const held = runtime?.held;
  const reviews = runtime?.reviews;
  const lease = p?.lease_expires_at;
  const current =
    lease !== undefined &&
    p &&
    p.active_venue_tier &&
    p.synced_at * 1000 + 300000 > now &&
    lease * 1000 > now;
  if (
    !stages?.length &&
    !held?.length &&
    !reviews?.length &&
    p?.total_shards === undefined
  )
    return null;

  const ganttSegments =
    stages && stages.length > 1
      ? stages.slice(1).flatMap((s, idx) => {
          const prev = stages[idx];
          const sec = elapsedSeconds(prev.at, s.at);
          if (sec === null) return [];
          return [
            {
              key: `${prev.stage}-${s.stage}-${idx}`,
              stage: s.stage,
              label: `${stageLabels[prev.stage]} → ${stageLabels[s.stage]}`,
              shortLabel: stageLabels[s.stage],
              seconds: sec,
            },
          ];
        })
      : [];
  const totalGanttSec = ganttSegments.reduce(
    (acc, seg) => acc + seg.seconds,
    0n,
  );

  const reviewCounts = reviews
    ? reviewOrder.map((status) => ({
        status,
        count: reviews.filter((r) => r.status === status).length,
      }))
    : [];

  const totalShards = p?.total_shards ?? 0;
  const completedShards = p?.completed_shards ?? 0;
  const failedShards = p?.failed_shards ?? 0;
  const pendingShards = Math.max(
    0,
    totalShards - completedShards - failedShards,
  );
  const completedPct =
    totalShards > 0
      ? Number(meterPercent(completedShards, totalShards) ?? 0n)
      : 0;
  const failedPct =
    totalShards > 0 ? Number(meterPercent(failedShards, totalShards) ?? 0n) : 0;

  return (
    <section
      aria-label="任务运行与审核"
      className="study-block"
      data-stage-count={stages?.length}
      data-shard-count={p?.total_shards}
    >
      {!!stages?.length && (
        <div className="runtime-subsection">
          {ganttSegments.length > 0 && (
            <div className="runtime-gantt" aria-hidden="true">
              <div className="runtime-gantt-head">
                <strong>生命周期实测耗时分段</strong>
                <span>
                  总跨度 {formatDuration(totalGanttSec)} · 仅基于实测上报阶段
                </span>
              </div>
              <div className="runtime-gantt-track">
                {ganttSegments.map((seg, idx) => {
                  const weight =
                    totalGanttSec > 0n
                      ? Number((seg.seconds * 1000n) / totalGanttSec || 8n)
                      : 100;
                  return (
                    <span
                      key={seg.key}
                      className="runtime-gantt-seg"
                      data-stage-idx={idx % 5}
                      style={{ flexGrow: Math.max(12, weight) }}
                      title={`${seg.label}：${seg.seconds} 秒`}
                    >
                      <span>{seg.shortLabel}</span>
                      <small>{formatDuration(seg.seconds)}</small>
                    </span>
                  );
                })}
              </div>
            </div>
          )}
          <ReadingTable
            label="实测阶段时间"
            rows={stages}
            columns={[
              { title: '阶段', read: (s) => stageLabels[s.stage] },
              { title: '记录时间（UTC）', read: (s) => utc(s.at) },
              {
                title: '距上一条记录（秒）',
                read: (s, i) =>
                  i === 0
                    ? null
                    : elapsedSeconds(stages[i - 1].at, s.at)?.toString(),
              },
            ]}
          />
        </div>
      )}
      {!!held?.length && (
        <div className="runtime-held-box">
          <h4>任务暂缓原因</h4>
          <ul className="runtime-held-pills">
            {held.map((code) => (
              <li
                key={code}
                className="runtime-held-pill"
                data-held-reason={code}
              >
                {heldLabels[code]}
              </li>
            ))}
          </ul>
        </div>
      )}
      {p?.total_shards !== undefined && (
        <div className="runtime-shards-box">
          <div className="runtime-shards-head">
            <h4>分片进度</h4>
            {current && (
              <span
                className="runtime-lease-badge"
                data-tier={p.active_venue_tier}
              >
                <i className="runtime-lease-dot" aria-hidden="true" />
                当前运行档位 {p.active_venue_tier} · 租约截至 {utc(lease)}
              </span>
            )}
          </div>
          <p className="runtime-shards-summary">
            已完成 {p.completed_shards} / {p.total_shards}{' '}
            {p.failed_shards !== undefined && <> · 失败 {p.failed_shards}</>}
          </p>
          <div className="runtime-shard-bar" aria-hidden="true">
            {completedShards > 0 && (
              <span
                className="runtime-shard-done"
                style={{ width: `${completedPct}%` }}
                title={`已完成 ${completedShards} 片`}
              />
            )}
            {failedShards > 0 && (
              <span
                className="runtime-shard-failed"
                style={{ width: `${Math.min(100 - completedPct, failedPct)}%` }}
                title={`失败 ${failedShards} 片`}
              />
            )}
            {pendingShards > 0 && (
              <span
                className="runtime-shard-pending"
                title={`待执行 ${pendingShards} 片`}
              />
            )}
          </div>
          <progress
            className="runtime-shard-progress-native"
            aria-label="已完成分片"
            value={p.completed_shards}
            max={p.total_shards}
          />
        </div>
      )}
      {!!reviews?.length && (
        <div className="runtime-subsection">
          <div className="runtime-review-funnel" aria-hidden="true">
            <div className="runtime-review-legend">
              {reviewCounts.map(({ status, count }) =>
                count > 0 ? (
                  <span
                    key={status}
                    className="runtime-review-pill"
                    data-review-status={status}
                  >
                    {reviewShortLabels[status]} · {count}
                  </span>
                ) : null,
              )}
            </div>
            <div className="runtime-review-track">
              {reviewCounts.map(({ status, count }) =>
                count > 0 ? (
                  <span
                    key={status}
                    className="runtime-review-seg"
                    data-review-status={status}
                    style={{ flexGrow: count }}
                    title={`${reviewLabels[status]}：${count} 项`}
                  />
                ) : null,
              )}
            </div>
          </div>
          <ReadingTable
            label="产出审核回执"
            rows={reviews}
            columns={[
              {
                title: '审核对象',
                read: (r) => (
                  <Link
                    to={objectRefHref(r.object_ref)}
                    title={r.object_ref.digest}
                  >
                    {formatObjectRefShort(r.object_ref)}
                  </Link>
                ),
              },
              {
                title: '审核状态',
                read: (r) => (
                  <span data-review-status={r.status}>
                    {reviewLabels[r.status]}
                  </span>
                ),
              },
              { title: '复核时间（UTC）', read: (r) => utc(r.reviewed_at) },
            ]}
          />
        </div>
      )}
    </section>
  );
}
