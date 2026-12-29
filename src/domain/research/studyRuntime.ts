import { pinnedObject, sameObjectRef, type ObjectRefView } from './lineage';
import type { StudyProgress, MatrixStudy } from './studies';

export const stageLabels = {
  registered: '登记',
  published: '发布',
  claimed: '认领',
  verified_complete: '核验完成',
};
export const heldLabels = {
  approval_required: '等待审批',
  program_required: '等待研究程序',
  expired: '计划已过期',
  authority_unavailable: '授权状态不可核对',
  budget_exhausted: '预算已用尽',
  paused: '已暂停',
  paused_production_health_guard: '生产机健康保护生效',
  route_to_local_node_only: '仅分配给本地节点',
  monitoring_24h_node_leases: '等待常驻节点租约',
  program_mismatch: '程序版本不匹配',
  program_input_required: '等待程序输入',
  missing_metadata: '缺少元数据',
  metadata_mismatch: '元数据不匹配',
  release_required: '等待发布',
  claimed_or_final: '已认领或结束',
  resources: '等待资源',
  failed: '执行失败',
  unverified: '尚未核验',
  revoked: '已撤销',
  cancelled: '已取消',
  withdrawn: '已撤回',
  program_withdrawn: '程序已撤回',
  not_enabled: '未启用',
  blocked_policy: '受策略限制',
  hosted_license_required: '等待托管许可',
  hosted_evidence_required: '等待托管核验证据',
};
export const reviewLabels = {
  pending_review: '等待复核',
  adopted_to_validation: '已采信进入验证',
  rejected_counterexample: '反例证伪',
  deflated_below_threshold: '校正后低于阈值',
};
type Stage = { stage: keyof typeof stageLabels; at: number };
type Review = {
  object_ref: ObjectRefView;
  status: keyof typeof reviewLabels;
  reviewed_at: number;
};
export type StudyRuntime = {
  stages: readonly Stage[];
  held: readonly (keyof typeof heldLabels)[];
  reviews: readonly Review[];
};
export function runtimeEvidence(
  row: {
    state: string;
    stage_timestamps?: readonly { stage: string; at: number }[];
    held_reasons?: readonly string[];
    dispositions?: readonly {
      object_ref: ObjectRefView;
      status: string;
      reviewed_at: number;
    }[];
  },
  progress: StudyProgress | null,
  now: number,
): StudyRuntime | null {
  const {
    stage_timestamps: stages = [],
    held_reasons: reasons = [],
    dispositions: reviews = [],
  } = row;
  const order = Object.keys(stageLabels);
  if (
    !Array.isArray(stages) ||
    stages.length > order.length ||
    !stages.every(
      (item, i): item is Stage =>
        item &&
        order.includes(item.stage) &&
        Number.isSafeInteger(item.at) &&
        item.at > 0 &&
        item.at <= now + 5 &&
        (!i ||
          (item.at >= stages[i - 1].at &&
            order.indexOf(item.stage) > order.indexOf(stages[i - 1].stage))),
    )
  )
    return null;
  const held: (keyof typeof heldLabels)[] = [];
  if (
    !Array.isArray(reasons) ||
    reasons.length > Object.keys(heldLabels).length ||
    new Set(reasons).size !== reasons.length
  )
    return null;
  for (const reason of reasons) {
    if (typeof reason !== 'string' || !Object.hasOwn(heldLabels, reason))
      return null;
    held.push(reason as keyof typeof heldLabels);
  }
  if (
    !Array.isArray(reviews) ||
    !reviews.every(
      (r): r is Review =>
        r &&
        typeof r.status === 'string' &&
        Object.hasOwn(reviewLabels, r.status),
    )
  )
    return null;
  if (reviews.length) {
    const refs = progress?.matrix_finding?.emitted_refs;
    if (
      row.state !== 'active' ||
      progress?.status !== 'complete' ||
      !refs ||
      refs.length < reviews.length
    )
      return null;
    const seen = new Set<string>();
    for (const review of reviews) {
      if (
        !Number.isSafeInteger(review.reviewed_at) ||
        review.reviewed_at < 1 ||
        review.reviewed_at > now + 5 ||
        review.reviewed_at !== reviews[0].reviewed_at ||
        !pinnedObject(review.object_ref) ||
        // The disposition has an independently published string ObjectRef.
        // Match its exact spelling against one output only. Never mutate
        // canonical references or pick between e.g. 1 and "1".
        refs.filter((ref) =>
          sameObjectRef(
            { ...ref, version: String(ref.version) },
            review.object_ref,
          ),
        ).length !== 1
      )
        return null;
      const { kind, id, version } = review.object_ref;
      const key = kind + ':' + id + '@' + version;
      if (seen.has(key)) return null;
      seen.add(key);
    }
  }
  return { stages, held, reviews };
}

export function validTier(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    ['CPU', 'T4', 'L4', 'A100', 'H100'].includes(value)
  );
}

export function validShards(
  progress: Pick<
    StudyProgress,
    | 'completed_shards'
    | 'total_shards'
    | 'failed_shards'
    | 'active_venue_tier'
    | 'lease_expires_at'
    | 'synced_at'
  > & {
    status: string;
    matrix_finding?: { total_shards: number; completed_shards: number } | null;
  },
  spec: MatrixStudy,
) {
  const {
    total_shards: total,
    completed_shards: done,
    failed_shards: failed = 0,
    active_venue_tier: tier,
    lease_expires_at: end,
    matrix_finding: finding,
  } = progress;
  if (
    total === undefined &&
    done === undefined &&
    progress.failed_shards === undefined
  )
    return tier === undefined && end === undefined;
  if (
    total === undefined ||
    done === undefined ||
    !Number.isSafeInteger(total) ||
    !Number.isSafeInteger(done) ||
    !Number.isSafeInteger(failed) ||
    total < 1 ||
    total > spec.matrix_mode.max_parallel_shards ||
    done < 0 ||
    failed < 0 ||
    done + failed > total ||
    (finding &&
      (finding.total_shards !== total || finding.completed_shards !== done))
  )
    return false;
  if (tier === undefined && end === undefined) return true;
  return (
    validTier(tier) &&
    end !== undefined &&
    Number.isSafeInteger(end) &&
    progress.status === 'running' &&
    done + failed < total &&
    end > progress.synced_at &&
    end <= progress.synced_at + 86400 &&
    end <= spec.budget.expires_at
  );
}

export type PlanBinding = {
  digest: string;
  tier: string;
  expires: number;
  shards: number;
};

// Each lease has its own expiry and tier. A digest can legitimately occur
// more than once, so do not collapse multiple readings into a single job.
export function planBindings(
  record: object,
  now: number,
  options: { tier?: string; slots?: number },
) {
  if (!('active_plans' in record)) return undefined;
  const rows: unknown = record.active_plans;
  if (!Array.isArray(rows) || rows.length > 1024) return undefined;
  const result: PlanBinding[] = [];
  let shards = 0;
  for (const row of rows) {
    if (
      !row ||
      typeof row.plan_digest !== 'string' ||
      !/^[0-9a-f]{64}$/.test(row.plan_digest) ||
      !validTier(row.active_venue_tier) ||
      (options.tier !== undefined && options.tier !== row.active_venue_tier) ||
      !Number.isSafeInteger(row.lease_expires_at) ||
      row.lease_expires_at > now + 86405 ||
      !Number.isSafeInteger(row.shard_count) ||
      row.shard_count < 1 ||
      row.shard_count > 32
    )
      return undefined;
    shards += row.shard_count;
    if (row.lease_expires_at > now)
      result.push({
        digest: row.plan_digest,
        tier: row.active_venue_tier,
        expires: row.lease_expires_at,
        shards: row.shard_count,
      });
  }
  return options.slots === undefined ||
    (Number.isSafeInteger(options.slots) && shards <= options.slots)
    ? result
    : undefined;
}
