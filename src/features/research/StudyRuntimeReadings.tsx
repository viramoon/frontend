import { Link } from 'react-router-dom';
import { ReadingTable } from '../../components/ReadingTable';
import {
  formatObjectRefShort,
  objectRefHref,
} from '../../domain/research/lineage';
import { elapsedSeconds } from '../../domain/research/readings';
import { utc, type StudyItem } from '../../domain/research/studies';
import {
  heldLabels,
  reviewLabels,
  stageLabels,
} from '../../domain/research/studyRuntime';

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
  return (
    <section
      aria-label="任务运行与审核"
      className="study-block"
      data-stage-count={stages?.length}
      data-shard-count={p?.total_shards}
    >
      {!!stages?.length && (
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
      )}
      {!!held?.length && (
        <div>
          <h4>任务暂缓原因</h4>
          <ul>
            {held.map((code) => (
              <li key={code} data-held-reason={code}>
                {heldLabels[code]}
              </li>
            ))}
          </ul>
        </div>
      )}
      {p?.total_shards !== undefined && (
        <div>
          <h4>分片进度</h4>
          <p>
            已完成 {p.completed_shards} / {p.total_shards}{' '}
            {p.failed_shards !== undefined && <> · 失败 {p.failed_shards}</>}
          </p>
          <progress
            aria-label="已完成分片"
            value={p.completed_shards}
            max={p.total_shards}
          />
          {current && (
            <p>
              当前运行档位 {p.active_venue_tier} · 租约截至 {utc(lease)}
            </p>
          )}
        </div>
      )}
      {!!reviews?.length && (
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
      )}
    </section>
  );
}
