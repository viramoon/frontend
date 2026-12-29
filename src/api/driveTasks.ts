import { driveSources } from '../domain/research/sourceCoverage';
import type { StudyEntry } from './generated/types.gen';
import {
  driveReasons,
  driveStages,
  type DriveSpec,
  type DriveTask,
} from '../domain/research/driveTasks';
import { check, choice, count, digest, timestamp } from './studyChecks';

function tradingDate(day: unknown) {
  if (
    typeof day !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    day < '2007-01-01' ||
    day > '2100-12-31'
  )
    return false;
  const ms = Date.parse(day);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day;
}

function empty(value: unknown) {
  return Array.isArray(value) && value.length === 0;
}

// A Drive entry reuses the list transport only. Its data must never be
// interpreted as a template, a control revision or an accepted study result.
export function driveTask(input: StudyEntry, spec: DriveSpec): DriveTask {
  const { plan, progress: p } = input;
  const keys = Object.keys(spec).sort();
  check(
    keys.length === 12 &&
      JSON.stringify(spec, keys) === plan.canonical &&
      typeof spec.task_id === 'string' &&
      /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(spec.task_id) &&
      !/^(?:DU|U)\d+$/i.test(spec.task_id) &&
      digest(spec.manifest_sha256) &&
      tradingDate(spec.start_date) &&
      tradingDate(spec.end_date) &&
      spec.start_date <= spec.end_date &&
      (spec.frequency === '1m' || spec.frequency === '1d') &&
      ['CPU', 'T4', 'L4', 'A100', 'H100'].includes(spec.hardware) &&
      timestamp(spec.expires_at) &&
      count(spec.timeout_seconds, 86400, 60) &&
      count(spec.symbol_count, 500) &&
      count(spec.option_count, 500) &&
      spec.symbol_count + spec.option_count > 0 &&
      typeof spec.allow_partial_symbols === 'boolean',
  );
  check(
    Object.keys(plan).length === 6 &&
      plan.research_id === spec.task_id &&
      plan.version === 1 &&
      plan.rounds === 1 &&
      plan.max_attempts === 1 &&
      Object.keys(input).every((key) =>
        [
          'plan',
          'state',
          'revision',
          'actions',
          'progress',
          'priority',
          'attempt_limit',
          'title',
          'study_id',
          'round_number',
          'parent_plan_digest',
          'hypothesis_summary',
          'object_ref',
          'held_reasons',
          'stage_timestamps',
          'dispositions',
        ].includes(key),
      ) &&
      input.revision === 0 &&
      empty(input.actions) &&
      input.attempt_limit === 1 &&
      count(input.priority, 1000),
  );
  check(
    p &&
      p.revision === 0 &&
      typeof p.status === 'string' &&
      /^[A-Z][A-Z_]{0,31}$/.test(p.status) &&
      input.state === p.status &&
      choice(driveReasons, p.reason) &&
      timestamp(p.synced_at) &&
      p.synced_at <= Math.floor(Date.now() / 1000) + 60 &&
      empty(p.accepted) &&
      empty(p.pending) &&
      empty(p.sessions) &&
      count(p.attempts, 1) &&
      count(p.failures, 1) &&
      count(p.conflicts, 1) &&
      p.duplicates === 0 &&
      p.permission === 'unknown' &&
      p.paper === 'unknown' &&
      p.verdict === 'unknown' &&
      p.resource_trend === 'unknown' &&
      (p.report === '' || digest(p.report)) &&
      typeof p.coverage === 'string' &&
      p.coverage.length <= 18,
  );
  // Cross-check optional ticket metadata against the immutable manifest.
  const scope = {
    frequency: spec.frequency,
    start_date: spec.start_date,
    end_date: spec.end_date,
    instrument_count: spec.symbol_count + spec.option_count,
  };
  check(
    (p.frequency == null || p.frequency === scope.frequency) &&
      (p.start_date == null || p.start_date === scope.start_date) &&
      (p.end_date == null || p.end_date === scope.end_date) &&
      (p.instrument_count == null ||
        p.instrument_count === scope.instrument_count),
  );
  const { finding, event_finding, event_gaps, ...requiredFields } = p;
  check(
    finding == null &&
      event_finding == null &&
      event_gaps == null &&
      Object.keys(requiredFields).filter(
        (name) => name !== 'source_coverage' && !Object.hasOwn(scope, name),
      ).length === 17,
  );
  const parts = p.coverage.split('/');
  check(parts.length === 3 && parts.every((n) => /^(0|[1-9]\d{0,5})$/.test(n)));
  const [verified, required, excluded] = parts.map(Number);
  check(
    verified <= required &&
      required <= 100000 &&
      (!['READY_FOR_COLAB', 'RUNNING_COLAB', 'COMPLETED'].includes(p.status) ||
        (required > 0 && verified === required)) &&
      excluded <= spec.symbol_count + spec.option_count,
  );
  const sources = driveSources(p.source_coverage, verified, required);
  check(sources !== null);
  return {
    kind: 'drive',
    plan: { spec, digest: plan.digest },
    priority: input.priority,
    progress: {
      status: choice(driveStages, p.status) ? p.status : 'UNKNOWN',
      reason: p.reason,
      synced_at: p.synced_at,
      sources,
      instrumentCount: p.instrument_count ?? undefined,
      verified,
      required,
      excluded,
      report: p.report,
    },
  };
}
