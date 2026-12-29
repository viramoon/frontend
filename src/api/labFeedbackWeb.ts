import { transferSource } from '../domain/research/sourceCoverage';
import { privateOptions } from './adminWeb';
import { strategyLabFeedback } from './generated/sdk.gen';
import type {
  LabFeedbackReport,
  LabFeedbackGroup,
  LabMarketTransfer,
} from './generated/types.gen';

export type Feedback = LabFeedbackReport;
export type FeedbackGroup = LabFeedbackGroup;
export type Transfer = LabMarketTransfer;

function check(value: unknown): asserts value {
  if (!value) throw new Error('Invalid private feedback');
}
const sha = (s: string) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
const plain = (s: string) =>
  typeof s === 'string' &&
  Array.from(s).length <= 4096 &&
  !/:\/\/|javascript:/i.test(s);
const unique = (ids: string[]) => new Set(ids).size === ids.length;
const reasons = [
  'catalog_missing',
  'unlisted',
  'identity_conflict',
  'outside_lifecycle',
  'ambiguous_source',
  'basis_conflict',
  'insufficient_granularity',
  'permission',
  'unconfigured',
  'contract',
  'as_of',
  'partial_coverage',
  'no_observations',
  'invalid',
  'expired',
  'limit',
];

function validateGroup(group: FeedbackGroup) {
  const { status, occurrences, refs, code } = group;
  check(sha(group.id) && ['framework', 'data'].includes(group.category));
  check(['blocked', 'issue', 'pending', 'resumed'].includes(status));
  check(
    count(group.studies) &&
      group.studies > 0 &&
      count(occurrences) &&
      group.studies <= occurrences,
  );
  check(
    group.priority ===
      (status === 'blocked'
        ? 1
        : status === 'issue'
          ? occurrences > 1
            ? 2
            : 3
          : 4),
  );
  check(
    code === '' ||
      (typeof code === 'string' && /^[a-z][a-z0-9_.-]{0,63}$/.test(code)),
  );
  const notes = [group.observation, group.impact, group.follow_up];
  check([...notes, group.reproduce, group.workaround].every(plain));
  check(status === 'pending' || notes.every((s) => s.trim()));
  check(Array.isArray(refs) && refs.length === Math.min(occurrences, 12));
  for (const ref of refs) {
    check(['sdk', 'interruption', 'descriptive'].includes(ref.kind));
    check(
      typeof ref.study === 'string' &&
        /^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/.test(ref.study),
    );
    check(count(ref.round) && ref.round >= 1 && ref.round <= 1_000_000);
    check(
      typeof ref.linked === 'boolean' &&
        (!ref.linked ||
          (ref.kind === 'sdk' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(ref.study))),
    );
  }
  check(unique(refs.map((r) => [r.kind, r.study, r.round].join('/'))));
}

function validateTransfer(t: Transfer) {
  check(
    sha(t.request) &&
      count(t.expires_at) &&
      t.expires_at > 0 &&
      t.expires_at <= 8_640_000_000_000,
  );
  check(count(t.required) && t.required > 0 && t.required <= 100_000);
  check(
    count(t.verified) && t.verified <= t.required && transferSource(t) !== null,
  );
  check(
    (t.state === 'ready' &&
      t.code === 'verified' &&
      t.verified === t.required) ||
      (t.state === 'pending' &&
        ['missing', 'deferred', 'syncing'].includes(t.code)) ||
      (t.state === 'blocked' && reasons.includes(t.code)),
  );
}

export async function readFeedback(signal: AbortSignal) {
  const combined = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
  const { data } = await strategyLabFeedback({
    ...privateOptions,
    redirect: 'error',
    signal: combined,
  });
  combined.throwIfAborted();
  check(data.schema === 'lab-feedback.v1');
  check(
    [
      data.records,
      data.rounds,
      data.failures,
      data.clear,
      data.blocked,
      data.issue,
      data.resumed,
      data.pending,
      data.group_count,
      data.transfer_count,
    ].every(count),
  );
  check(data.records >= data.rounds && data.records <= 3 * data.rounds);
  const observed = data.blocked + data.issue + data.pending + data.resumed;
  check(observed + data.clear === data.records * 2);
  check(
    Array.isArray(data.groups) &&
      data.groups.length <= Math.min(data.group_count, 100) &&
      data.group_count <= observed,
  );
  data.groups.forEach(validateGroup);
  const occurrences = data.groups.reduce((n, g) => n + g.occurrences, 0);
  check(
    occurrences <= observed &&
      (data.groups.length < data.group_count || occurrences === observed),
  );
  check(unique(data.groups.map((g) => g.id)));
  check(
    Array.isArray(data.transfers) &&
      data.transfers.length === Math.min(100, data.transfer_count),
  );
  data.transfers.forEach(validateTransfer);
  check(unique(data.transfers.map((t) => t.request)));
  return data;
}
