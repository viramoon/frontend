import { WebRequestError } from './index';
import {
  adminMutationHeaders,
  adminWriteSignal,
  privateOptions,
} from './adminWeb';
import {
  listStudies,
  previewStudy,
  registerStudy,
  controlStudy,
} from './generated/sdk.gen';
import type {
  StudyPreview,
  StudyEntry,
  StudyProgress as RawProgress,
} from './generated/types.gen';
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
  studyFields,
  allFields,
  methods,
  computeModes,
  budgetModes,
  studyBytes,
  studyV4Bytes,
  studyV4EnvelopeBytes,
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
  canonicalJson,
  isV4CandidateText,
  isV4Synthetic,
  specBatchSize,
  specPriority,
  specTrials,
  acknowledged,
  checkExpiry,
  type MatrixStudy,
  type AnyStudySpec,
  type StudyPlan,
  type StudyLibrary,
  type StudyProgress,
  type StudyRow,
} from '../domain/research/studies';

export class InvalidStudyResponse extends Error {}
function check(value: unknown): asserts value {
  if (!value) throw new InvalidStudyResponse();
}

function choice<T extends object>(labels: T, value: unknown): value is keyof T {
  return typeof value === 'string' && Object.hasOwn(labels, value);
}

function count(value: unknown, max = 4294967295, min = 0): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}

function digest(value: unknown) {
  return (
    typeof value === 'string' &&
    value.length === 64 &&
    /^[0-9a-f]{64}$/.test(value)
  );
}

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
    typeof r.version === 'string' &&
    r.version.length > 0 &&
    !/^(?:latest|current|head|main|master|trunk|tip|mutable|draft|unpinned|default|\*)$/i.test(
      r.version.trim(),
    ) &&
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

function timestamp(value: unknown) {
  return count(value, 2 ** 40, 1);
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
      choice(methods, v.search_space.method) &&
      count(v.search_space.trials, 4096, 1) &&
      count(v.search_space.batch_size, v.search_space.trials, 1) &&
      count(v.search_space.seed, 2147483647) &&
      v.budget &&
      count(v.budget.max_attempts, 65535, v.search_space.trials) &&
      count(v.budget.max_wall_seconds, 86400 * 7, 1) &&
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
      choice(computeModes, v.compute) &&
      typeof v.cpu_fallback === 'boolean' &&
      v.gpu_policy &&
      count(v.gpu_policy.estimated_vram_mb, 1024 * 1024, 1) &&
      Array.isArray(v.gpu_policy.preferred_tiers) &&
      typeof v.gpu_policy.allow_chunk_downsize === 'boolean' &&
      Array.isArray(v.gpu_policy.min_block_shape) &&
      v.gpu_policy.min_block_shape.length === 2,
  );
  return v;
}

// Strict recursive JSON scanner rejecting duplicate keys (including escaped keys)
// and any floating-point JSON number literals at all nesting levels.
function checkStrictJsonNoDuplicatesOrFloats(text: string) {
  let i = 0;
  const n = text.length;
  function skipWs() {
    while (
      i < n &&
      (text[i] === ' ' ||
        text[i] === '\n' ||
        text[i] === '\r' ||
        text[i] === '\t')
    ) {
      i++;
    }
  }
  function readString(): string {
    check(text[i] === '"');
    const start = i;
    i++;
    while (i < n) {
      const ch = text[i];
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === '"') {
        i++;
        return JSON.parse(text.slice(start, i)) as string;
      }
      check(ch.charCodeAt(0) >= 0x20);
      i++;
    }
    throw new InvalidStudyResponse();
  }
  function readValue() {
    skipWs();
    check(i < n);
    const ch = text[i];
    if (ch === '"') {
      readString();
      return;
    }
    if (ch === '{') {
      i++;
      skipWs();
      const seen = new Set<string>();
      if (text[i] === '}') {
        i++;
        return;
      }
      while (i < n) {
        skipWs();
        const key = readString();
        check(!seen.has(key));
        seen.add(key);
        skipWs();
        check(text[i] === ':');
        i++;
        readValue();
        skipWs();
        if (text[i] === '}') {
          i++;
          return;
        }
        check(text[i] === ',');
        i++;
      }
      throw new InvalidStudyResponse();
    }
    if (ch === '[') {
      i++;
      skipWs();
      if (text[i] === ']') {
        i++;
        return;
      }
      while (i < n) {
        readValue();
        skipWs();
        if (text[i] === ']') {
          i++;
          return;
        }
        check(text[i] === ',');
        i++;
      }
      throw new InvalidStudyResponse();
    }
    const tokenMatch = /^[^\s[\]{}:,]+/.exec(text.slice(i));
    check(tokenMatch);
    const tok = tokenMatch[0];
    i += tok.length;
    check(
      tok === 'true' ||
        tok === 'false' ||
        tok === 'null' ||
        (/^-?(?:0|[1-9]\d*)$/.test(tok) && Number.isSafeInteger(Number(tok))),
    );
  }
  readValue();
  skipWs();
  check(i === n);
}

// Only inspect a plan once the one upstream compiler has accepted it.
// Everything displayed or reused as a new draft must be a declared value.
function decode(canonical: string): AnyStudySpec {
  const v: AnyStudySpec = JSON.parse(canonical);
  if (v?.schema === 'research.v4') {
    return decodeV4(v, canonical);
  }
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

async function plan(input: StudyPreview): Promise<StudyPlan> {
  check(
    input &&
      digest(input.digest) &&
      typeof input.canonical === 'string' &&
      input.canonical.length <= studyV4Bytes,
  );
  const { canonical, max_attempts, rounds } = input;
  const spec = decode(canonical);
  const expectedMaxAttempts =
    spec.schema === 'research.v4'
      ? spec.budget.max_attempts
      : spec.trials + spec.retries + 1;
  const maxBytes = spec.schema === 'research.v4' ? studyV4Bytes : studyBytes;
  check(
    canonical.length <= maxBytes &&
      input.research_id === spec.research_id &&
      input.version === spec.version &&
      max_attempts === expectedMaxAttempts &&
      rounds === Math.ceil(specTrials(spec) / specBatchSize(spec)),
  );
  check((await sha256(new TextEncoder().encode(canonical))) === input.digest);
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

function checkEvent(view: RawProgress, spec: AnyStudySpec) {
  const f = view.event_finding,
    gaps = view.event_gaps;
  const event = spec.schema === 'research.v3';
  const noScore =
    event && view.status === 'blocked' && view.reason === 'no_score';
  check(
    (gaps != null) === noScore &&
      (f != null) === (event && view.status === 'complete'),
  );
  if (gaps && event) {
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

function checkV4Progress(
  view: RawProgress,
  spec: MatrixStudy,
  expectedDigest: string,
) {
  check(
    view.finding == null &&
      view.event_finding == null &&
      view.event_gaps == null,
  );
  const trials = spec.search_space.trials;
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
        view.accepted.length === trials &&
        view.attempts >= trials &&
        view.conflicts === 0 &&
        view.permission !== 'unknown' &&
        mf.schema === 'research-v4-result.v1' &&
        mf.task_type === spec.task_type &&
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
  view: RawProgress,
  spec: AnyStudySpec,
  revision: number,
  expectedDigest: string,
): asserts view is RawProgress & StudyProgress {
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
  const p = input.progress;
  if (p == null) return null;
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

async function entry(input: StudyEntry): Promise<StudyRow> {
  check(
    input &&
      Array.isArray(input.actions) &&
      count(input.revision, 128) &&
      input.actions.length === input.revision,
  );
  const preview = await plan(input.plan);
  let last = 0;
  let state: StudyRow['state'] = 'active';
  let limit = preview.max_attempts;
  let priority = specPriority(preview.spec);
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
  check(
    input.state === state &&
      input.priority === priority &&
      input.attempt_limit === limit &&
      (input.revision < 128 || state === 'cancelled'),
  );
  return {
    plan: preview,
    revision: input.revision,
    state,
    attempt_limit: limit,
    priority,
    actions,
    progress: currentProgress(input, preview.spec, state, preview.digest),
  };
}

function read(signal: AbortSignal) {
  return {
    ...privateOptions,
    signal: AbortSignal.any([
      signal,
      adminWriteSignal(),
      AbortSignal.timeout(15000),
    ]),
  };
}

async function write(signal: AbortSignal) {
  const options = read(signal);
  const headers = await adminMutationHeaders(
    'strategy_research',
    options.signal,
  );
  options.signal.throwIfAborted();
  return { ...options, headers };
}

// A timeout, a lost response and even an unreadable success may all follow
// a committed write. Only an explicit refusal is safe to report as rejected.
async function receipt(
  signal: AbortSignal,
  request: () => Promise<StudyEntry>,
  target: Parameters<typeof acknowledged>[1],
) {
  try {
    const row = await entry(await request());
    check(acknowledged([row], target));
    return row;
  } catch (error) {
    signal.throwIfAborted();
    if (
      error instanceof WebRequestError &&
      error.status &&
      error.status >= 400 &&
      error.status < 500 &&
      ![408, 409].includes(error.status)
    )
      throw error;
    return null;
  }
}

export const studiesWeb: StudyLibrary = {
  async list(signal) {
    const { data } = await listStudies(read(signal));
    check(data && Array.isArray(data.items) && data.items.length <= 64);
    const rows = await Promise.all(data.items.map(entry));
    check(
      new Set(
        rows.map(({ plan: { spec } }) => spec.research_id + '@' + spec.version),
      ).size === rows.length,
    );
    return rows;
  },
  async preview(content, signal) {
    const maxEnvelope = isV4CandidateText(content)
      ? studyV4EnvelopeBytes
      : studyBytes;
    if (
      new TextEncoder().encode(JSON.stringify({ content })).length > maxEnvelope
    )
      throw new WebRequestError(413, 'body_too_large');
    const { data } = await previewStudy({
      ...(await write(signal)),
      body: { content },
    });
    const verified = await plan(data);
    checkStrictJsonNoDuplicatesOrFloats(content);
    const input = JSON.parse(content);
    check(canonicalJson(input) === verified.canonical);
    return verified.spec.schema === 'research.v3' ||
      verified.spec.schema === 'research.v4'
      ? { ...verified, original: content }
      : verified;
  },
  async register(approved, signal) {
    const options = await write(signal);
    checkExpiry(
      approved.spec.schema === 'research.v4'
        ? approved.spec.budget.expires_at
        : approved.spec.expires_at,
    );
    return receipt(
      signal,
      async () =>
        (
          await registerStudy({
            ...options,
            body: { content: approved.original ?? approved.canonical },
          })
        ).data,
      approved,
    );
  },
  async control(change, signal, expiresAt) {
    const options = await write(signal);
    checkExpiry(expiresAt, change.action);
    return receipt(
      signal,
      async () => (await controlStudy({ ...options, body: change })).data,
      change,
    );
  },
};
