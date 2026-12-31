import { runtimeEvidence, validShards } from '../domain/research/studyRuntime';
import { validTrialEvidence } from '../domain/research/trials';
import { boundReference, validObjectId } from '../domain/research/lineage';
import { privateOptions } from './adminWeb';
import { listStudies } from './generated/sdk.gen';
import type {
  StudyEntry,
  StudyProgress as RawProgress,
} from './generated/types.gen';
import { driveTask } from './driveTasks';
import {
  checkMatrixIdentity,
  matrixBytes,
  rejectMatrixFields,
} from './matrixNotice';
import type { DriveSpec } from '../domain/research/driveTasks';
import {
  check,
  choice,
  count,
  digest,
  timestamp,
  InvalidStudyResponse,
} from './studyChecks';
export { InvalidStudyResponse } from './studyChecks';
import { sha256 } from './paperResearch';
import {
  cost,
  exclusions,
  isTemplate,
  minSyntheticCutoff,
  nanos,
  validScope,
} from '../domain/research/studyEvents';
import {
  planStates,
  studySchemas,
  validStudyId,
  type StudyFilters,
  type StudyPage,
  studyFields,
  allFields,
  methods,
  v4Methods,
  computeModes,
  budgetModes,
  studyBytes,
  actionNames,
  phaseNames,
  reasons,
  availability,
  permissions,
  coverageNames,
  paperNames,
  trendNames,
  verdictNames,
  v4TaskTypes,
  v4ExecutionVenues,
  v4MatrixLayouts,
  v4ComputeDtypes,
  v4VerificationModes,
  v4LifecycleStages,
  canonicalJson,
  isV4Synthetic,
  type MatrixStudy,
  type V4LifecycleStage,
  type AnyStudySpec,
  type StudyIndexEntry,
  type StudyContext,
  type TrialEvidence,
  type StudySpec,
  type StudyPlan,
  type StudyLibrary,
  type StudyProgress,
  type StudyRow,
} from '../domain/research/studies';

function prefixedDigest(value: unknown) {
  return (
    typeof value === 'string' &&
    value.startsWith('sha256:') &&
    digest(value.slice(7))
  );
}

function validObjectRef(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const r = value as Record<string, unknown>;
  return (
    Object.keys(r).length === 4 &&
    typeof r.kind === 'string' &&
    r.kind.length > 0 &&
    typeof r.id === 'string' &&
    r.id.length > 0 &&
    (count(r.version, 2147483647, 1) ||
      (typeof r.version === 'string' &&
        r.version.length > 0 &&
        !/^(?:latest|current|head|main|master|trunk|tip|mutable|draft|unpinned|default|\*)$/i.test(
          r.version.trim(),
        ))) &&
    prefixedDigest(r.digest)
  );
}

// Compare the decimal point to the first nonzero digit. Converting a
// 34-digit result to a JS number can hide a violation just beyond ±1.
function exact(value: unknown) {
  check(typeof value === 'string' && value.length <= 96);
  const match = /^(-?)(\d{1,40})(?:\.(\d{1,40}))?(?:E([+-]?\d{1,5}))?$/.exec(
    value,
  );
  check(match);
  const [, minus, whole, fraction = '', exponent = '0'] = match;
  const raw = whole + fraction;
  const first = raw.search(/[1-9]/);
  if (first < 0) return { sign: 0, width: 0, digits: '', unit: true };
  const width = whole.length + Number(exponent) - first;
  const digits = raw.slice(first).replace(/0+$/, '');
  const unit = width < 1 || (width === 1 && digits === '1');
  return { sign: minus ? -1 : 1, width, digits, unit };
}

// Compare normalized mantissas only when signs and orders of magnitude
// match. Never allocate a decimal expansion for an untrusted exponent.
function compare(a: ReturnType<typeof exact>, b: ReturnType<typeof exact>) {
  if (a.sign !== b.sign) return a.sign - b.sign;
  const diff =
    a.width - b.width ||
    (a.digits === b.digits ? 0 : a.digits < b.digits ? -1 : 1);
  return a.sign * diff;
}

function decodeV4(v: MatrixStudy, canonical: string): MatrixStudy {
  check(
    canonicalJson(v) === canonical &&
      choice(v4TaskTypes, v.task_type) &&
      typeof v.request_id === 'string' &&
      /^[a-z][a-z0-9_-]{0,63}$/.test(v.request_id) &&
      typeof v.research_id === 'string' &&
      /^[a-z][a-z0-9-]{0,47}$/.test(v.research_id) &&
      count(v.version, 1000000, 1) &&
      nanos(v.as_of_ns) &&
      choice(v4ExecutionVenues, v.execution_venue) &&
      v.objective &&
      typeof v.objective.primary_metric === 'string' &&
      /^[a-z][a-z0-9_]{0,63}$/.test(v.objective.primary_metric) &&
      (v.objective.direction === 'maximize' ||
        v.objective.direction === 'minimize') &&
      validObjectRef(v.universe_ref) &&
      Array.isArray(v.dataset_refs) &&
      v.dataset_refs.every(validObjectRef) &&
      Array.isArray(v.factor_refs) &&
      v.factor_refs.every(validObjectRef) &&
      Array.isArray(v.corr_matrix_refs) &&
      v.corr_matrix_refs.every(validObjectRef) &&
      Array.isArray(v.model_refs) &&
      v.model_refs.every(validObjectRef) &&
      v.search_space &&
      choice(v4Methods, v.search_space.method) &&
      count(v.search_space.trials, 4096, 1) &&
      count(v.search_space.batch_size, v.search_space.trials, 1) &&
      count(v.search_space.seed, 2147483647) &&
      v.budget &&
      count(v.budget.max_attempts, 128, 1) &&
      count(v.budget.max_wall_seconds, 86400, 30) &&
      count(v.budget.priority, 9) &&
      timestamp(v.budget.expires_at) &&
      v.matrix_mode &&
      choice(v4MatrixLayouts, v.matrix_mode.layout) &&
      choice(v4ComputeDtypes, v.matrix_mode.compute_dtype) &&
      Array.isArray(v.matrix_mode.tensor_shape) &&
      v.matrix_mode.tensor_shape.length === 3 &&
      Array.isArray(v.matrix_mode.block_shape) &&
      v.matrix_mode.block_shape.length === 2 &&
      count(v.matrix_mode.max_parallel_shards, 256, 1) &&
      v.matrix_mode.verification_policy &&
      choice(v4VerificationModes, v.matrix_mode.verification_policy.mode) &&
      (v.matrix_mode.verification_policy.mode !== 'exact_decimal' ||
        (v.matrix_mode.compute_dtype === 'decimal_exact' &&
          exact(v.matrix_mode.verification_policy.abs_tol).sign === 0 &&
          exact(v.matrix_mode.verification_policy.rel_tol).sign === 0 &&
          compare(
            exact(v.matrix_mode.verification_policy.spotcheck_fraction),
            exact('1'),
          ) === 0)) &&
      choice(computeModes, v.compute) &&
      typeof v.cpu_fallback === 'boolean' &&
      v.gpu_policy &&
      (v.compute === 'cpu' || v.compute === 'data_local'
        ? v.gpu_policy.estimated_vram_mb === 0
        : count(v.gpu_policy.estimated_vram_mb, 655360, 128)) &&
      Array.isArray(v.gpu_policy.preferred_tiers) &&
      typeof v.gpu_policy.allow_chunk_downsize === 'boolean' &&
      Array.isArray(v.gpu_policy.min_block_shape) &&
      v.gpu_policy.min_block_shape.length === 2,
  );
  exact(v.objective.min_accept_threshold);
  return v;
}

// Keep the closed historical schema independent of the Drive projection.
function decode(canonical: string, v: StudySpec): StudySpec {
  const keys = Object.keys(
    v?.schema === 'research.v3' ? allFields : studyFields,
  ).sort();
  check(
    v &&
      Object.keys(v).length === keys.length &&
      keys.every((k) => Object.hasOwn(v, k)) &&
      JSON.stringify(v, keys) === canonical &&
      ((v.schema === 'research.v2' && v.template === 'daily-ridge-v1') ||
        (v.schema === 'research.v3' &&
          isTemplate(v.template) &&
          digest(v.card_digest) &&
          (v.compute === 'cpu' || v.compute === 'data_local') &&
          nanos(v.as_of_ns) &&
          timestamp(v.expires_at) &&
          BigInt(v.as_of_ns) <= BigInt(v.expires_at) * 1000000000n &&
          (v.snapshot !== 'synthetic' ||
            BigInt(v.as_of_ns) >= minSyntheticCutoff) &&
          validScope(v.template, v, v.snapshot === 'synthetic'))) &&
      typeof v.research_id === 'string' &&
      /^[a-z][a-z0-9-]{0,47}$/.test(v.research_id) &&
      count(v.version, 1000000, 1) &&
      (v.snapshot === 'synthetic' || digest(v.snapshot)) &&
      count(v.seed, 2147483647) &&
      count(v.train, 12000, 5) &&
      count(v.validation, 12000, 3) &&
      (v.snapshot !== 'synthetic' || v.train + v.validation <= 117) &&
      Array.isArray(v.lookbacks) &&
      count(v.lookbacks.length, 12, 1) &&
      v.lookbacks.every(
        (n, i) =>
          count(n, 252, 2) &&
          n + 3 <= v.train &&
          (!i || v.lookbacks[i - 1] < n),
      ) &&
      cost(v.cost_bps) &&
      choice(methods, v.method) &&
      choice(computeModes, v.compute) &&
      choice(budgetModes, v.budget) &&
      count(v.trials, v.lookbacks.length, 1) &&
      count(v.batch_size, v.trials, 1) &&
      count(v.priority, 9) &&
      count(v.retries, 4) &&
      typeof v.cpu_fallback === 'boolean' &&
      (!v.cpu_fallback || v.compute === 'prefer_gpu') &&
      timestamp(v.expires_at),
  );
  return v;
}

function historicalPlan(
  input: StudyEntry['plan'],
  source: StudySpec,
): StudyPlan {
  const { canonical, max_attempts, rounds } = input;
  const spec = decode(canonical, source);
  check(
    input.research_id === spec.research_id &&
      input.version === spec.version &&
      max_attempts === spec.trials + spec.retries + 1 &&
      rounds === Math.ceil(spec.trials / spec.batch_size),
  );
  return { canonical, max_attempts, rounds, spec, digest: input.digest };
}

function checkExclusions(
  e: NonNullable<RawProgress['event_finding'] | RawProgress['event_gaps']>,
) {
  check(
    count(e.evaluated, 1000000) &&
      count(e.excluded, 1000000 - e.evaluated) &&
      e.evaluated + e.excluded > 0 &&
      e.exclusions &&
      typeof e.exclusions === 'object' &&
      !Array.isArray(e.exclusions),
  );
  let total = 0;
  for (const [key, value] of Object.entries(e.exclusions)) {
    check(choice(exclusions, key) && count(value, 1000000, 1));
    total += value;
  }
  check(total === e.excluded);
}
// Recover integer observations from Finance's 34-significant-digit,
// round-half-even ratios. n <= 10^6 bounds the scale to at most 10^39.
function hits(value: unknown, evaluated: number) {
  const rate = exact(value);
  if (rate.sign === 0) return 0;
  check(
    rate.sign > 0 && rate.unit && rate.width >= -5 && rate.digits.length <= 34,
  );
  const total = BigInt(evaluated);
  const unit = 10n ** BigInt(34 - rate.width);
  const mantissa = BigInt(rate.digits.padEnd(34, '0'));
  const count = (mantissa * total + unit / 2n) / unit;
  const scaled = count * unit;
  const lower = scaled / total;
  const twice = 2n * (scaled % total);
  const up = twice > total || (twice === total && lower % 2n === 1n);
  check(lower + (up ? 1n : 0n) === mantissa);
  return Number(count);
}

function checkEvent(view: RawProgress, spec: StudySpec) {
  const f = view.event_finding,
    gaps = view.event_gaps;
  const event = spec.schema === 'research.v3';
  const noScore =
    event && view.status === 'blocked' && view.reason === 'no_score';
  check(
    (gaps != null) === noScore &&
      (f != null) === (event && view.status === 'complete'),
  );
  if (gaps) {
    checkExclusions(gaps);
    check(
      Object.keys(gaps).length === 4 &&
        !view.conflicts &&
        !view.pending.length &&
        view.permission !== 'unknown' &&
        view.accepted.length === spec.trials &&
        (gaps.phase === 'holdout'
          ? gaps.evaluated === 0 &&
            view.attempts > spec.trials + view.duplicates + view.failures
          : gaps.phase === 'validation' &&
            view.accepted.every((n) => gaps.evaluated < n)),
    );
  }
  if (!f || !event) return;
  checkExclusions(f);
  check(
    f.evaluated > 0 &&
      count(f.joint_misses, f.evaluated) &&
      count(f.overlapping, f.excluded) &&
      (f.exclusions.overlap ?? 0) === f.overlapping &&
      [
        f.source_sha256,
        f.development_sha256,
        f.holdout_sha256,
        f.code_sha256,
      ].every(digest) &&
      f.development_sha256 !== f.holdout_sha256 &&
      (f.checkpoint != null) ===
        ['macro', 'news', 'earnings'].includes(spec.category) &&
      (f.checkpoint == null || digest(f.checkpoint)),
  );
  const rate = (v: unknown) => {
    const n = exact(v);
    return n.sign >= 0 && n.unit;
  };
  const a = hits(f.hit_rate, f.evaluated);
  const b = hits(f.baseline_rate, f.evaluated);
  check(
    f.joint_misses >= f.evaluated - a - b &&
      f.joint_misses <= f.evaluated - Math.max(a, b),
  );
  const probability = spec.baseline === 'matched-probability-v1';
  for (const x of [f.brier, f.baseline_brier])
    check(probability ? rate(x) : x == null);
  const score = f.score == null ? null : exact(f.score);
  const mean = f.mean_net_return == null ? null : exact(f.mean_net_return);
  check(
    (score !== null) === f.evaluated >= f.chosen_lag &&
      (!score || score.unit) &&
      (mean === null) === ['prediction', 'drawdown'].includes(spec.category),
  );
  const rejected = (score && score.sign <= 0) || (mean && mean.sign <= 0);
  check(
    view.verdict ===
      (spec.snapshot === 'synthetic'
        ? 'simulation'
        : rejected
          ? 'rejected'
          : 'inconclusive'),
  );
}
function normalizedProgress(raw: RawProgress) {
  return {
    ...raw,
    completed_shards: raw.completed_shards ?? undefined,
    total_shards: raw.total_shards ?? undefined,
    failed_shards: raw.failed_shards ?? undefined,
    active_venue_tier: raw.active_venue_tier ?? undefined,
    lease_expires_at: raw.lease_expires_at ?? undefined,
    observed_trials: raw.observed_trials ?? undefined,
  };
}
type Progress = ReturnType<typeof normalizedProgress>;

function checkV4Progress(
  view: Progress,
  spec: MatrixStudy,
  expectedDigest: string,
) {
  check(
    view.finding == null &&
      view.event_finding == null &&
      view.event_gaps == null,
  );
  const trials = spec.search_space.trials;
  const observed = view.observed_trials ?? undefined;
  check(
    observed === undefined ||
      (view.status === 'complete' && count(observed, trials, 1)),
  );
  check(validShards(view, spec));
  const all = [...view.accepted, ...view.pending];
  check(
    view.accepted.length <= trials &&
      all.every((n) => count(n, trials, 1)) &&
      new Set(all).size === all.length,
  );
  const synthetic = isV4Synthetic(spec);
  check(
    view.permission === 'unknown' ||
      (synthetic
        ? view.permission === 'generated'
        : view.permission === 'policy_derived' ||
          view.permission === 'report_approved'),
  );
  check(
    view.attempts >= view.accepted.length + view.duplicates + view.failures,
  );
  if (view.status === 'complete') {
    const mf = view.matrix_finding;
    check(
      mf != null &&
        digest(view.report) &&
        view.reason === 'none' &&
        !view.pending.length &&
        view.accepted.length === (observed ?? trials) &&
        view.attempts >= (observed ?? trials) &&
        view.conflicts === 0 &&
        view.permission !== 'unknown' &&
        mf.schema === 'research-v4-result.v1' &&
        mf.task_type === spec.task_type &&
        mf.primary_metric_name === spec.objective.primary_metric &&
        mf.request_digest === expectedDigest &&
        count(mf.total_shards, spec.matrix_mode.max_parallel_shards, 1) &&
        mf.completed_shards === mf.total_shards &&
        mf.verification_mode === spec.matrix_mode.verification_policy.mode &&
        mf.verification_passed === true &&
        Array.isArray(mf.emitted_refs) &&
        mf.emitted_refs.length >= 1 &&
        mf.emitted_refs.length <= 64 &&
        mf.emitted_refs.every(validObjectRef) &&
        (synthetic
          ? view.verdict === 'simulation'
          : ['inconclusive', 'rejected', 'candidate_verified'].includes(
              view.verdict,
            )),
    );
    const evidence: TrialEvidence = mf;
    if (observed === undefined)
      check(
        !evidence.trial_score_histogram?.length &&
          !evidence.top_trials?.length &&
          !evidence.loss_curve?.length,
      );
    else
      check(
        validTrialEvidence(
          spec,
          {
            accepted: view.accepted,
            attempts: view.attempts,
            observed_trials: observed,
          },
          evidence,
        ),
      );
    exact(mf.primary_metric_value);
    exact(mf.max_abs_error);
    exact(mf.max_rel_error);
    exact(mf.compute_units_charged);
    if (mf.rank_ic != null) exact(mf.rank_ic);
    if (mf.net_return != null) exact(mf.net_return);
    if (mf.turnover != null) exact(mf.turnover);
  } else {
    check(
      view.matrix_finding == null &&
        view.report === '' &&
        view.verdict === 'unknown',
    );
  }
}

function checkProgress(
  view: Progress,
  spec: AnyStudySpec,
  revision: number,
  expectedDigest: string,
): asserts view is Progress & StudyProgress {
  check(
    view.revision === revision &&
      timestamp(view.synced_at) &&
      view.synced_at <= Math.floor(Date.now() / 1000) + 60 &&
      choice(phaseNames, view.status) &&
      choice(reasons, view.reason) &&
      choice(permissions, view.permission) &&
      choice(coverageNames, view.coverage) &&
      choice(paperNames, view.paper) &&
      choice(trendNames, view.resource_trend) &&
      choice(verdictNames, view.verdict) &&
      [view.attempts, view.failures, view.duplicates, view.conflicts].every(
        (n) => count(n),
      ) &&
      Array.isArray(view.accepted) &&
      Array.isArray(view.pending) &&
      Array.isArray(view.sessions) &&
      view.sessions.length <= 64 &&
      view.sessions.every(
        (s) =>
          typeof s?.session === 'string' &&
          /^[a-f0-9]{12}$/i.test(s.session) &&
          (s.capability === 'cpu' || s.capability === 'gpu') &&
          choice(availability, s.availability) &&
          count(s.attempts, view.attempts) &&
          count(s.accepted, s.attempts),
      ),
  );
  if (spec.schema === 'research.v4') {
    checkV4Progress(view, spec, expectedDigest);
    return;
  }
  check(
    view.matrix_finding == null &&
      view.accepted.length <= spec.trials &&
      view.accepted.length + view.pending.length <= spec.lookbacks.length,
  );
  const all = [...view.accepted, ...view.pending];
  check(
    all.every((n) => spec.lookbacks.includes(n)) &&
      new Set(all).size === all.length,
  );
  const simulated = spec.snapshot === 'synthetic';
  check(
    view.permission === 'unknown' ||
      view.permission === (simulated ? 'generated' : 'report_approved'),
  );
  const finished = view.status === 'complete';
  check(
    view.attempts >=
      view.accepted.length +
        view.duplicates +
        view.failures +
        (finished ? 1 : 0),
  );
  checkEvent(view, spec);
  const f = view.finding ?? view.event_finding;
  if (finished) {
    check(
      f &&
        (view.finding != null) === (spec.schema === 'research.v2') &&
        digest(view.report) &&
        !view.pending.length &&
        view.accepted.length === spec.trials &&
        view.permission !== 'unknown' &&
        !view.conflicts &&
        view.reason === 'none' &&
        view.accepted.includes(f.chosen_lag) &&
        count(f.tied, spec.trials, 1) &&
        f.at_boundary ===
          (spec.lookbacks[0] === f.chosen_lag ||
            spec.lookbacks.at(-1) === f.chosen_lag),
    );
    if (!view.finding) return;
    const fDaily = view.finding;
    const net = exact(fDaily.net_return),
      benchmark = exact(fDaily.benchmark);
    const drawdown = exact(fDaily.drawdown),
      turnover = exact(fDaily.turnover);
    const rank = fDaily.rank_ic == null ? null : exact(fDaily.rank_ic);
    check(
      [net, benchmark].every((n) => n.sign >= 0 || n.unit) &&
        drawdown.sign <= 0 &&
        drawdown.unit &&
        turnover.sign >= 0 &&
        (!rank || rank.unit),
    );
    // Same fixed research.v2 rule as Finance. An absent rank is unknown.
    const rejected = (rank && rank.sign <= 0) || compare(net, benchmark) <= 0;
    check(
      view.verdict ===
        (simulated ? 'simulation' : rejected ? 'rejected' : 'inconclusive'),
    );
  } else check(f == null && view.report === '' && view.verdict === 'unknown');
}

// Replay controls before accepting results. Discard contradictory projections
// without hiding a verified stop, its revision or the rest of the inbox.
function currentProgress(
  input: StudyEntry,
  spec: AnyStudySpec,
  state: StudyRow['state'],
  expectedDigest: string,
): StudyProgress | null {
  const raw = input.progress;
  if (raw == null) return null;
  const p = normalizedProgress(raw);
  if (state === 'cancelled') {
    try {
      checkProgress(p, spec, input.revision, expectedDigest);
    } catch (error) {
      if (error instanceof InvalidStudyResponse) return null;
      throw error;
    }
    if (p.accepted.length || p.pending.length || p.duplicates) return null;
    if (p.status === 'review' && p.reason === 'conflict') return p;
    return !p.conflicts &&
      ((p.status === 'cancelled' && p.reason === 'cancelled') ||
        (p.status === 'blocked' && p.reason === 'permission'))
      ? p
      : null;
  }
  if (state === 'paused') {
    if (
      !(
        (p.status === 'paused' && p.reason === 'paused') ||
        (p.status === 'complete' && p.reason === 'none') ||
        (p.status === 'expired' && p.reason === 'expired') ||
        (p.status === 'blocked' &&
          ['no_score', 'permission'].includes(p.reason)) ||
        (p.status === 'review' &&
          ['conflict', 'divergence', 'unverified'].includes(p.reason))
      )
    )
      return null;
  } else if (
    (input.attempt_limit === 0 && ['queued', 'running'].includes(p.status)) ||
    [p.status, p.reason].some((s) => s === 'cancelled' || s === 'paused')
  )
    return null;
  checkProgress(p, spec, input.revision, expectedDigest);
  return p;
}

function publishedLabel(label: unknown, limit: number) {
  if (label == null) return undefined;
  check(
    typeof label === 'string' &&
      label.length > 0 &&
      label.trim() === label &&
      Array.from(label).length <= limit,
  );
  check(
    !/(?:^|[^a-z])d?u[0-9]+|[/\\]|\.\.|\.pkl|\.pickle|\.joblib|\b(?:eval|exec)\s*\(|__import__|torch\.load|\p{C}/iu.test(
      label,
    ),
  );
  check(
    !/javascript:|<\s*!?[a-z][^>]*>|\b(?:bearer\s+|password\s*[:=]|token\s*[:=]|api[_-]?key\s*[:=])/i.test(
      label,
    ),
  );
  return label;
}

// These fields describe the published envelope only. They are never merged
// into the plan, whose original canonical bytes have their own digest.
function studyContext(input: {
  plan: { digest: string };
  title?: string | null;
  hypothesis_summary?: string | null;
  study_id?: string | null;
  round_number?: number | null;
  parent_plan_digest?: string | null;
}): StudyContext | undefined {
  const title = publishedLabel(input.title, 160);
  const hypothesis = publishedLabel(input.hypothesis_summary, 512);
  const id = publishedLabel(input.study_id, 64);
  const round = input.round_number;
  const parent = input.parent_plan_digest ?? undefined;
  if (
    id === undefined &&
    round == null &&
    title === undefined &&
    hypothesis === undefined &&
    parent === undefined
  )
    return;
  check(
    parent === undefined || (digest(parent) && parent !== input.plan.digest),
  );
  check(
    id === undefined
      ? round == null
      : validStudyId(id) && count(round, 999999, 1),
  );
  return {
    title,
    hypothesis,
    parent,
    study: id && round != null ? { id, round } : undefined,
  };
}

async function entry(input: StudyEntry): Promise<StudyIndexEntry> {
  check(
    input &&
      Array.isArray(input.actions) &&
      count(input.revision, 128) &&
      input.actions.length === input.revision,
  );
  const raw = input.plan;
  check(
    raw &&
      digest(raw.digest) &&
      typeof raw.canonical === 'string' &&
      raw.canonical.length <= matrixBytes,
  );
  const bytes = new TextEncoder().encode(raw.canonical);
  check(bytes.length <= matrixBytes && (await sha256(bytes)) === raw.digest);
  const context = studyContext(input);
  const runtimeFor = (progress: StudyProgress | null) => {
    const runtime = runtimeEvidence(
      input,
      progress,
      Math.floor(Date.now() / 1000),
    );
    check(runtime);
    return runtime;
  };
  const expected =
    raw.request_id == null
      ? raw.research_id
      : 'plans/' + raw.research_id + '/' + raw.request_id;
  const objectRef = boundReference(
    input,
    'study_plan',
    validObjectId(expected) ? expected : 'drive/' + raw.digest,
    String(raw.version),
    raw.digest,
  );
  const spec: AnyStudySpec | DriveSpec = JSON.parse(raw.canonical);
  if (input.progress) {
    const p = input.progress;
    if (spec.schema !== 'colab-task.v1')
      check(
        p.frequency == null &&
          p.start_date == null &&
          p.end_date == null &&
          p.instrument_count == null &&
          p.source_coverage === undefined,
      );
    if (spec.schema !== 'research.v4')
      check(
        p.completed_shards == null &&
          p.total_shards == null &&
          p.failed_shards == null &&
          p.active_venue_tier == null &&
          p.lease_expires_at == null &&
          p.observed_trials == null,
      );
  }
  if (spec?.schema === 'research.v4') {
    checkMatrixIdentity(input, spec);
    const audit = journal(input, spec.budget.priority);
    // Preserve the legacy notice when integer references lack a verified
    // study_plan identity. New envelopes keep their canonical version types.
    const groups = [
      [spec.universe_ref],
      spec.dataset_refs,
      spec.factor_refs,
      spec.corr_matrix_refs,
      spec.model_refs,
      input.progress?.matrix_finding?.emitted_refs ?? [],
    ];
    check(groups.every(Array.isArray));
    if (
      !objectRef &&
      groups.some((group) =>
        group.some((ref) => count(ref?.version, 2147483647, 1)),
      )
    )
      return { kind: 'matrix' };
    const { canonical, max_attempts, rounds, digest: expectedDigest } = raw;
    const verified = decodeV4(spec, canonical);
    const progress = currentProgress(
      input,
      verified,
      audit.state,
      expectedDigest,
    );
    const rawStage = input.lifecycle_stage ?? raw.lifecycle_stage ?? undefined;
    return {
      kind: 'history',
      objectRef,
      context,
      ...(rawStage && rawStage in v4LifecycleStages
        ? { lifecycleStage: rawStage as V4LifecycleStage }
        : {}),
      plan: {
        canonical,
        max_attempts,
        rounds,
        digest: expectedDigest,
        spec: verified,
      },
      ...audit,
      progress,
      runtime: runtimeFor(progress),
    };
  }
  check(bytes.length <= studyBytes);
  rejectMatrixFields(input);
  if (spec?.schema === 'colab-task.v1')
    return {
      ...driveTask(input, spec),
      objectRef,
      context,
      runtime: runtimeFor(null),
    };
  const preview = historicalPlan(raw, spec);
  const audit = journal(input, spec.priority);
  const progress = currentProgress(
    input,
    preview.spec,
    audit.state,
    preview.digest,
  );
  return {
    kind: 'history',
    objectRef,
    context,
    plan: preview,
    ...audit,
    progress,
    runtime: runtimeFor(progress),
  };
}

function journal(input: StudyEntry, initialPriority: number) {
  let last = 0;
  let state: StudyRow['state'] = 'active';
  let limit = input.plan.max_attempts;
  let priority = initialPriority;
  const actions: StudyRow['actions'] = [];
  for (const c of input.actions) {
    check(
      c &&
        choice(actionNames, c.action) &&
        c.revision === actions.length + 1 &&
        timestamp(c.created) &&
        c.created >= last &&
        state !== 'cancelled',
    );
    last = c.created;
    const { action, value, created, revision } = c;
    switch (action) {
      case 'pause':
        check(value === 0 && state === 'active');
        state = 'paused';
        break;
      case 'resume':
        check(value === 0 && state === 'paused');
        state = 'active';
        break;
      case 'cancel':
        check(value === 0);
        state = 'cancelled';
        break;
      case 'priority':
        check(count(value, 9));
        priority = value;
        break;
      case 'lower_budget':
        check(count(value, limit - 1));
        limit = value;
        break;
    }
    actions.push({ action, value, created, revision });
  }
  if (
    !actions.length &&
    input.revision === 0 &&
    (input.state === 'cancelled' || input.state === 'paused') &&
    Array.isArray(input.stage_timestamps) &&
    input.stage_timestamps.length &&
    input.progress?.status === input.state
  ) {
    state = input.state;
  }
  check(
    input.state === state &&
      input.priority === priority &&
      input.attempt_limit === limit &&
      (input.revision < 128 || state === 'cancelled'),
  );
  return {
    revision: input.revision,
    state,
    attempt_limit: limit,
    priority,
    actions,
  };
}

type PageRequest = StudyFilters & { after?: string };
async function list(signal: AbortSignal): Promise<StudyIndexEntry[]>;
async function list(
  signal: AbortSignal,
  query: PageRequest,
): Promise<StudyPage>;
async function list(
  signal: AbortSignal,
  query?: PageRequest,
): Promise<StudyIndexEntry[] | StudyPage> {
  const { schema, state, studyId, limit, after } = query ?? {};
  check(
    (schema === undefined || choice(studySchemas, schema)) &&
      (state === undefined ||
        (choice(planStates, state) && String(state) !== 'UNKNOWN')) &&
      (studyId === undefined || validStudyId(studyId)) &&
      (limit === undefined || count(limit, 64, 1)) &&
      (after === undefined || digest(after)),
  );
  const lifetime = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  const { data } = await listStudies({
    ...privateOptions,
    signal: lifetime,
    query: { schema, state, study_id: studyId, limit, after },
    fetch: async (request, init) => {
      const response = await privateOptions.fetch(request, init);
      if (response.ok) return response;
      // Never await a delayed denial body or cache private diagnostics.
      void response.body?.cancel().catch(() => {});
      return new Response(null, { status: response.status });
    },
  });
  lifetime.throwIfAborted();

  const nextCursor = data?.next_cursor ?? undefined;
  check(
    data &&
      Array.isArray(data.items) &&
      data.items.length <= (limit ?? 64) &&
      (nextCursor === undefined ||
        (digest(nextCursor) && after !== nextCursor && data.items.length > 0)),
  );
  const entries = await Promise.all(data.items.map(entry));
  const keys: string[] = [];
  for (const [i, row] of entries.entries()) {
    const item = data.items[i];
    const plan = item.plan;
    check(
      (schema === undefined ||
        (row.kind === 'matrix' ? 'research.v4' : row.plan.spec.schema) ===
          schema) &&
        (state === undefined || item.state === state) &&
        (studyId === undefined || item.study_id === studyId),
    );
    // Only the identity is needed to detect replays between pages. Never
    // retain the private request id on an unsupported matrix notice.
    const identity =
      row.kind === 'drive'
        ? 'drive:' + row.plan.spec.manifest_sha256
        : row.kind === 'matrix' || !plan.request_id
          ? 'history:' + plan.research_id + '@' + plan.version
          : 'request:' + plan.research_id + '#' + plan.request_id;
    keys.push(
      'key:' + (await sha256(new TextEncoder().encode(identity))),
      'digest:' + plan.digest,
    );
  }
  lifetime.throwIfAborted();
  check(new Set(keys).size === keys.length);
  return query ? { entries, keys, nextCursor } : entries;
}

export const studiesWeb = { list } satisfies StudyLibrary;
