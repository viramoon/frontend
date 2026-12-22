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
  studyFields,
  methods,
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
  acknowledged,
  checkExpiry,
  type StudySpec,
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

// Only inspect a plan once the one upstream compiler has accepted it.
// Everything displayed or reused as a new draft must be a declared value.
function decode(canonical: string): StudySpec {
  const v: StudySpec = JSON.parse(canonical);
  const keys = Object.keys(studyFields).sort();
  check(
    v &&
      Object.keys(v).length === keys.length &&
      keys.every((k) => Object.hasOwn(v, k)) &&
      JSON.stringify(v, keys) === canonical &&
      v.template === 'daily-ridge-v1' &&
      v.schema === 'research.v2' &&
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
      typeof v.cost_bps === 'string' &&
      /^(?:(?:0|[1-9]\d{0,2})(?:\.\d{1,16})?|1000(?:\.0{1,16})?)$/.test(
        v.cost_bps,
      ) &&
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
      input.canonical.length <= studyBytes,
  );
  const { canonical, max_attempts, rounds } = input;
  const spec = decode(canonical);
  check(
    input.research_id === spec.research_id &&
      input.version === spec.version &&
      max_attempts === spec.trials + spec.retries + 1 &&
      rounds === Math.ceil(spec.trials / spec.batch_size),
  );
  check((await sha256(new TextEncoder().encode(canonical))) === input.digest);
  return { canonical, max_attempts, rounds, spec, digest: input.digest };
}

function progress(
  view: RawProgress,
  spec: StudySpec,
  revision: number,
): StudyProgress {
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
  check(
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
  const f = view.finding;
  if (finished) {
    check(
      f &&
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
    const net = exact(f.net_return),
      benchmark = exact(f.benchmark);
    const drawdown = exact(f.drawdown),
      turnover = exact(f.turnover);
    const rank = f.rank_ic == null ? null : exact(f.rank_ic);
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
  return view as StudyProgress;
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
  let priority = preview.spec.priority;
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
    progress:
      input.progress == null
        ? null
        : progress(input.progress, preview.spec, input.revision),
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
    if (
      new TextEncoder().encode(JSON.stringify({ content })).length > studyBytes
    )
      throw new WebRequestError(413, 'body_too_large');
    const { data } = await previewStudy({
      ...(await write(signal)),
      body: { content },
    });
    const verified = await plan(data);
    const input = JSON.parse(content);
    check(
      JSON.stringify(input, Object.keys(input).sort()) === verified.canonical,
    );
    return verified;
  },
  async register(approved, signal) {
    const options = await write(signal);
    checkExpiry(approved.spec.expires_at);
    return receipt(
      signal,
      async () =>
        (
          await registerStudy({
            ...options,
            body: { content: approved.canonical },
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
