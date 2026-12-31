import {
  boundReference,
  sameObjectRef,
  type ObjectRefView,
} from '../domain/research/lineage';
import {
  labWindow,
  trialCoverage,
  validTrialPath,
} from '../domain/research/labCurves';
import { evidenceDigest, validRoundEvidence } from './labCurveEvidence';
import { validModelEvidence } from '../domain/research/labDiagnostics';
// The generated SDK owns transport. Narrow optional fields in recorded runs
// only after checking the same metrics and configuration as an ordinary rerun.
import { privateOptions } from './adminWeb';
import { strategyLabStudies } from './generated/sdk.gen';
import type {
  LabStudies,
  LabStudy,
  LabRound,
  LabTrial,
  LabModel,
  LabStudyRef,
  LabExhibit,
} from './generated/types.gen';
import { validateLabRun } from './strategyLabWeb';
import { orderedCuts, type LabRun } from '../domain/research/strategyLab';

export type Model = LabModel & { object_ref?: ObjectRefView };
export type Exhibit = LabExhibit;
export type Reference = LabStudyRef;
type Recorded = LabRun &
  Required<
    Pick<
      LabRun,
      'training_periods' | 'validation_periods' | 'validation_metrics'
    >
  >;
export type Trial = Omit<LabTrial, 'result'> & { result: Recorded };
export type Round = Omit<LabRound, 'trials'> & { trials: Trial[] };
export type Study = Omit<LabStudy, 'rounds'> & {
  rounds: Round[];
  object_ref?: ObjectRefView;
};
export type Ledger = Omit<LabStudies, 'studies'> & { studies: Study[] };

export class InvalidStudyLedger extends Error {}

function check(v: unknown): asserts v {
  if (!v) throw new InvalidStudyLedger('Invalid study ledger');
}
const sha = (s: string) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const exact = (s: string) =>
  typeof s === 'string' &&
  s.length <= 320 &&
  /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s);
const count = (v: number) => Number.isSafeInteger(v) && v >= 0;
const date = (s: string) =>
  typeof s === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  new Date(s).toISOString().slice(0, 10) === s;
const utc = (s: string) =>
  typeof s === 'string' && s.endsWith('Z') && Number.isFinite(Date.parse(s));
const ref = (v: Reference) =>
  /^[a-z0-9][a-z0-9_-]{0,63}$/.test(v.id) &&
  /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,39}$/.test(v.version);
function models(items: Model[], study = false) {
  check(Array.isArray(items) && items.length <= 32);
  for (const m of items) {
    check(
      ref(m) &&
        (m.strategy_id === null && m.strategy_version === null
          ? study && m.outputs.length > 0
          : typeof m.strategy_id === 'string' &&
            typeof m.strategy_version === 'string' &&
            ref({ id: m.strategy_id, version: m.strategy_version })) &&
        sha(m.digest) &&
        date(m.trained_through) &&
        ['local_worker', 'hosted_colab', 'simulated_colab'].includes(m.venue) &&
        exact(m.validation_loss) &&
        !m.validation_loss.startsWith('-') &&
        exact(m.loss_limit) &&
        !m.loss_limit.startsWith('-') &&
        orderedCuts([m.validation_loss, m.loss_limit]) === m.meets_threshold &&
        typeof m.architecture === 'string',
    );
    boundReference(m, 'model_artifact', m.id, m.version, m.digest);
    check(validModelEvidence(m));
    if (m.effects !== undefined) {
      const effects = m.effects;
      check(
        study &&
          m.strategy_id === null &&
          Array.isArray(effects) &&
          effects.length <= m.outputs.length &&
          new Set(effects.map((v) => v.name)).size === effects.length &&
          effects.every(
            (e) =>
              ((e.name === 'volatility' && e.role === 'risk_cap') ||
                (e.name === 'drawdown' && e.role === 'risk_filter') ||
                (e.name === 'forecast_return' && e.role === 'score')) &&
              e.limit !== null &&
              exact(e.limit) &&
              m.outputs.some(
                (o) =>
                  o.name === e.name &&
                  o.horizon === e.horizon &&
                  o.unit === e.unit,
              ),
          ),
      );
    }
    check(
      Array.isArray(m.inputs) &&
        m.inputs.length <= 32 &&
        m.inputs.every((i) => typeof i === 'string'),
    );
    check(
      Array.isArray(m.outputs) &&
        m.outputs.length <= 8 &&
        m.outputs.every(
          (o) =>
            (m.strategy_id === null
              ? o.role === 'forecast' &&
                o.limit === null &&
                o.horizon >= 1 &&
                o.horizon <= 64
              : ['score', 'feature', 'risk_cap', 'risk_filter'].includes(
                  o.role,
                )) &&
            typeof o.name === 'string' &&
            typeof o.unit === 'string' &&
            count(o.horizon) &&
            (o.limit === null || exact(o.limit)),
        ),
    );
  }
}
function exhibits(items: Exhibit[]) {
  check(Array.isArray(items) && items.length <= 24);
  for (const e of items) {
    const { columns, rows, kind } = e;
    check(
      typeof e.title === 'string' &&
        typeof e.description === 'string' &&
        ['table', 'line', 'bar', 'metrics'].includes(kind),
    );
    check(
      columns.length >= 1 &&
        columns.length <= 10 &&
        columns.every(
          (c) =>
            typeof c.name === 'string' &&
            ['text', 'date', 'count', 'decimal', 'percent', 'bps'].includes(
              c.unit,
            ),
        ),
    );
    check(
      rows.length >= 1 &&
        rows.length <= 120 &&
        (kind !== 'metrics' || rows.length === 1),
    );
    if (kind === 'line' || kind === 'bar')
      check(
        columns.length > 1 &&
          columns
            .slice(1)
            .every(
              (c) =>
                c.unit === columns[1].unit &&
                !['text', 'date'].includes(c.unit),
            ),
      );
    for (const row of rows) {
      check(
        row.length === columns.length &&
          row.every((v, i) => {
            if (typeof v !== 'string') return false;
            if (!v) return true;
            switch (columns[i].unit) {
              case 'text':
                return true;
              case 'date':
                return date(v);
              case 'count':
                return /^\d+$/.test(v);
              default:
                return exact(v);
            }
          }),
      );
    }
  }
}
function trial(t: Trial, r: Round) {
  const f = t.funnel,
    m = t.result;
  const ids = t.factors.map((f) => f.id);
  check(
    typeof t.replayable === 'boolean' &&
      t.factors.some(
        (v) =>
          v.id === t.primary_factor.id &&
          v.version === t.primary_factor.version,
      ),
  );
  check(
    typeof t.label === 'string' &&
      sha(t.path_digest) &&
      ids.length > 0 &&
      ids.length <= 32 &&
      t.factors.every(ref) &&
      ref({ id: m.strategy_id, version: m.version }),
  );
  const coverage = trialCoverage(t, r.data);
  check(coverage);
  validateLabRun(
    m,
    { id: m.strategy_id, version: m.version, factor_ids: ids },
    m.config,
    undefined,
    coverage.missing,
  );
  check(
    m.factors.every((v, i) => v.id === ids[i]) &&
      m.training_periods <= 500000 &&
      m.validation_periods === f.periods &&
      f.funded === m.validation_metrics.trades,
  );
  const counts = [f.periods, f.passed_gates, f.passed_score, f.funded, t.stops];
  check(counts.every((n, i) => count(n) && (!i || counts[i - 1] >= n)));
  check(
    count(t.horizon_days) &&
      t.horizon_days >= 1 &&
      t.horizon_days <= 100000 &&
      t.horizon_groups.length === 5 &&
      t.horizon_groups.reduce((n, q) => n + q.count, 0) + coverage.labels ===
        Math.max(f.periods - t.horizon_days + 1, 0) &&
      t.horizon_groups.every(
        (q, i) =>
          q.bucket === i + 1 &&
          count(q.count) &&
          (q.mean_return === null ||
            (q.count > 0 &&
              q.mean_return !== undefined &&
              exact(q.mean_return))),
      ),
  );
  check(validTrialPath(t, r.data));
}
function feedback(r: Round) {
  check(count(r.failure_count));
  if (r.verdict === 'aborted')
    check(
      r.trials.length === 0 &&
        !r.exhibits?.length &&
        [r.finding, r.counterexample, r.next_step].every(
          (v) => v.trim().length > 0,
        ),
    );
  for (const entry of [r.feedback.framework, r.feedback.data]) {
    const fields = [entry.observation, entry.impact, entry.follow_up];
    check(fields.every((v) => typeof v === 'string'));
    switch (entry.status) {
      case 'pending':
        check(r.verdict === 'pending' && fields.every((v) => !v));
        break;
      case 'clear':
        check(entry.observation.trim());
        break;
      case 'issue':
      case 'blocked':
        check(
          (entry.status !== 'blocked' || r.verdict !== 'retain') &&
            fields.every((v) => v.trim()),
        );
        break;
      default:
        check(false);
    }
  }
}

export function mergeStudies({ pages }: { pages: Ledger[] }): Ledger {
  const first = pages[0];
  const studies = new Map<string, Study>();
  const cursors = new Set<string>();
  for (const page of pages) {
    check(page.scope === first.scope);
    if (page.next_cursor) {
      check(!cursors.has(page.next_cursor));
      cursors.add(page.next_cursor);
    }
    for (const s of page.studies) {
      const prior = studies.get(s.id);
      if (!prior) {
        studies.set(s.id, { ...s, rounds: [...s.rounds] });
        continue;
      }
      check(
        (prior.object_ref
          ? !!s.object_ref && sameObjectRef(prior.object_ref, s.object_ref)
          : s.object_ref === undefined) &&
          prior.title === s.title &&
          prior.question === s.question &&
          JSON.stringify(prior.documents) === JSON.stringify(s.documents),
      );
      const digests = new Set(prior.rounds.map((r) => r.digest));
      const numbers = new Set(prior.rounds.map((r) => r.number));
      check(
        s.rounds.every((r) => !digests.has(r.digest) && !numbers.has(r.number)),
      );
      prior.rounds.push(...s.rounds);
    }
  }
  for (const s of studies.values()) {
    s.rounds.sort((a, b) => a.number - b.number);
    // A page can start in the middle of the history. Verify each parent
    // when the preceding round becomes available, including across pages.
    const numbers = new Map(s.rounds.map((r) => [r.digest, r.number]));
    for (const [i, current] of s.rounds.entries()) {
      const previous = s.rounds[i - 1];
      if (previous && current.number === previous.number + 1)
        check(current.parent === previous.digest);
      if (current.parent && numbers.has(current.parent))
        check(numbers.get(current.parent) === current.number - 1);
    }
  }
  return {
    ...first,
    studies: Array.from(studies.values()),
    next_cursor: pages[pages.length - 1].next_cursor,
  };
}

export async function readStudies(signal: AbortSignal, cursor: string | null) {
  const combined = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
  const response = await strategyLabStudies({
    ...privateOptions,
    query: cursor ? { cursor } : undefined,
    redirect: 'error',
    signal: combined,
  });
  combined.throwIfAborted();
  const ledger = response.data as Ledger;
  check(
    ledger.schema === 'strategy-studies.v1' &&
      (ledger.scope === null || sha(ledger.scope)) &&
      Array.isArray(ledger.studies) &&
      ledger.studies.length <= 50,
  );
  check(
    ledger.next_cursor === null ||
      (sha(ledger.next_cursor) &&
        cursor !== ledger.next_cursor &&
        ledger.studies.some((s) => s.rounds.length)),
  );
  models(ledger.models);
  check(
    new Set(ledger.studies.map((s) => s.id)).size === ledger.studies.length,
  );
  for (const s of ledger.studies) {
    const header = boundReference(s, 'study_run', s.id, '1');
    if (header) {
      const { id, title, question, documents } = s;
      check(
        header.digest ===
          'sha256:' +
            (await evidenceDigest({ id, title, question, documents })),
      );
      combined.throwIfAborted();
    }
    check(
      ref({ id: s.id, version: '1' }) &&
        typeof s.question === 'string' &&
        typeof s.title === 'string' &&
        s.documents.length <= 32 &&
        s.documents.every(ref) &&
        s.rounds.length <= 64,
    );
    check(
      new Set(s.rounds.map((r) => r.digest)).size === s.rounds.length &&
        new Set(s.rounds.map((r) => r.number)).size === s.rounds.length,
    );
    for (const r of s.rounds) {
      check(
        count(r.number) &&
          r.number > 0 &&
          r.number <= 999999 &&
          sha(r.digest) &&
          sha(r.scope) &&
          utc(r.registered_at) &&
          (r.number === 1
            ? r.parent === null
            : r.parent !== null && r.parent !== r.digest && sha(r.parent)),
      );
      check(
        [
          'pending',
          'reject',
          'revise',
          'retain',
          'inconclusive',
          'aborted',
        ].includes(r.verdict) &&
          ['local_worker', 'hosted_colab', 'simulated_colab'].includes(r.venue),
      );
      const d = r.data;
      const window = labWindow(d, r.verdict === 'aborted');
      check(
        [
          r.hypothesis,
          r.expected,
          r.finding,
          r.method,
          r.change,
          r.counterexample,
          r.next_step,
          d.domain,
          d.instrument,
          d.frequency,
          d.version,
          ...d.fields,
        ].every((v) => typeof v === 'string'),
      );
      check(
        ['public', 'recorded'].includes(d.clock) &&
          sha(d.digest) &&
          utc(d.as_of) &&
          count(d.annual_periods) &&
          d.annual_periods > 0 &&
          d.annual_periods <= (d.frequency === '1m' ? 1000000 : 366) &&
          !/(^|[/_.-])holdout($|[/_.-])/i.test(d.domain) &&
          window &&
          [d.start, d.end, d.validation_start].every(date) &&
          d.start <= d.validation_start &&
          d.validation_start <= d.end,
      );
      const signal = d.first_signal;
      if (signal == null) {
        check(d.first_settlement == null && d.first_target == null);
      } else {
        check(
          date(signal) &&
            d.start <= signal &&
            signal <= d.end &&
            d.validation_start === (d.first_settlement ?? signal),
        );
        for (const value of [d.first_settlement, d.first_target]) {
          check(
            value == null || (date(value) && signal < value && value <= d.end),
          );
        }
      }
      feedback(r);
      models(r.models, true);
      exhibits(r.exhibits === undefined ? [] : r.exhibits);
      check(Array.isArray(r.trials) && r.trials.length <= 32);
      const { observationsOnly } = window;
      check(
        observationsOnly === undefined ||
          (observationsOnly === true && !r.trials.length && !r.models.length),
      );
      for (const t of r.trials) trial(t, r);
      check(await validRoundEvidence(r));
      combined.throwIfAborted();
    }
  }
  return ledger;
}
