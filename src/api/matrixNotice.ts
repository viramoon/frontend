import type { StudyEntry } from './generated/types.gen';
import { check, count, timestamp } from './studyChecks';

// Validate the matrix envelope independently of the detailed report. Never
// cache the original payload for records with unsupported object revisions.
export { studyV4Bytes as matrixBytes } from '../domain/research/studies';
import type { MatrixStudy } from '../domain/research/studies';

const fields = [
  'as_of_ns',
  'budget',
  'compute',
  'constraints',
  'corr_matrix_refs',
  'cost_model',
  'cpu_fallback',
  'dataset_refs',
  'execution_venue',
  'factor_refs',
  'gpu_policy',
  'matrix_mode',
  'model_refs',
  'objective',
  'request_id',
  'research_id',
  'schema',
  'search_space',
  'task_type',
  'universe_ref',
  'version',
  'windows',
];

function canonical(value: unknown, depth = 0): boolean {
  if (depth > 8) return false;
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'string') return /^[ -~]*$/.test(value);
  if (typeof value === 'number') return Number.isSafeInteger(value);
  if (Array.isArray(value)) return value.every((v) => canonical(v, depth + 1));
  if (typeof value !== 'object') return false;
  return Object.entries(value).every(
    ([key, v], i, fields) =>
      /^[a-z][a-z0-9_]{0,63}$/.test(key) &&
      (!i || fields[i - 1][0] < key) &&
      canonical(v, depth + 1),
  );
}

const stages = ['registered', 'published', 'claimed', 'verified_complete'];
function stage(value: unknown) {
  return value == null || (typeof value === 'string' && stages.includes(value));
}

export function checkMatrixIdentity(input: StudyEntry, spec: MatrixStudy) {
  const { plan, progress } = input;
  const { budget, search_space: search } = spec;
  check(
    Object.keys(spec).length === fields.length &&
      fields.every((k) => Object.hasOwn(spec, k)) &&
      canonical(spec) &&
      JSON.stringify(spec) === plan.canonical &&
      typeof spec.research_id === 'string' &&
      /^[a-z][a-z0-9-]{0,47}$/.test(spec.research_id) &&
      typeof spec.request_id === 'string' &&
      /^[a-z][a-z0-9_-]{0,63}$/.test(spec.request_id) &&
      [
        'factor_mining',
        'factor_correlation',
        'deep_learning_factor',
        'factor_combination_search',
      ].includes(spec.task_type) &&
      count(spec.version, 1000000, 1) &&
      count(budget?.priority, 9) &&
      timestamp(budget.expires_at) &&
      count(budget.max_attempts, 128, 1) &&
      count(search?.trials, 4096, 1) &&
      count(search.batch_size, search.trials, 1) &&
      plan.research_id === spec.research_id &&
      plan.version === spec.version &&
      plan.rounds === Math.ceil(search.trials / search.batch_size) &&
      plan.max_attempts === budget.max_attempts &&
      (plan.schema_version == null || plan.schema_version === spec.schema) &&
      (plan.task_type == null || plan.task_type === spec.task_type) &&
      (plan.request_id == null || plan.request_id === spec.request_id) &&
      (plan.lifecycle_stage === 'draft' || stage(plan.lifecycle_stage)) &&
      stage(input.lifecycle_stage) &&
      (progress == null ||
        (progress.revision === input.revision &&
          progress.finding == null &&
          progress.event_finding == null &&
          progress.event_gaps == null)),
  );
}

export function rejectMatrixFields({
  plan,
  progress,
  lifecycle_stage,
}: StudyEntry) {
  check(
    lifecycle_stage == null &&
      plan.lifecycle_stage == null &&
      plan.request_id == null &&
      plan.schema_version == null &&
      plan.task_type == null &&
      progress?.matrix_finding == null,
  );
}
