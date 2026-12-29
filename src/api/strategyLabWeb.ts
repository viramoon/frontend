import { boundReference } from '../domain/research/lineage';
import { evidenceDigest } from './labCurveEvidence';
import { readingDecimal } from '../domain/research/readings';
import { validEquityCurve } from '../domain/research/labCurves';
import {
  adminMutationHeaders,
  adminWriteSignal,
  privateOptions,
} from './adminWeb';
import {
  strategyLabActivate,
  strategyLabBacktest,
  strategyLabCatalog,
  strategyLabDeactivate,
  strategyLabExecution,
  strategyLabExecutionStart,
  strategyLabExecutionStop,
} from './generated/sdk.gen';
import {
  executionChannels,
  executionStates,
  receiptStates,
  executionPhases,
  canStartExecution,
  sameExecution,
  type BoundExecution,
  type Execution,
} from '../domain/research/labExecution';
import {
  configError,
  orderedCuts,
  type LabCatalog,
  type LabConfig,
  type LabEntry,
  type LabRun,
  type LabStrategy,
} from '../domain/research/strategyLab';

const id = (v: unknown) =>
  typeof v === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(v);
const version = (v: unknown) =>
  typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(v);
const hash = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const metric = (v: unknown) => v === null || readingDecimal(v);
const integer = (n: number) => Number.isSafeInteger(n) && n >= 0;
function ensure(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid strategy lab response');
}
function entries(items: LabEntry[]) {
  ensure(
    Array.isArray(items) &&
      items.every(
        (i) =>
          id(i.id) &&
          version(i.version) &&
          typeof i.title === 'string' &&
          typeof i.summary === 'string',
      ),
  );
  ensure(
    new Set(items.map((i) => i.id + '@' + i.version)).size === items.length,
  );
}
function trustedUrl(raw: string) {
  const url = new URL(raw);
  return (
    ['https://drive.google.com', 'https://docs.google.com'].includes(
      url.origin,
    ) &&
    !url.username &&
    !url.password
  );
}
function catalog(raw: unknown): LabCatalog {
  const c = raw as LabCatalog;
  ensure(c.schema === 'strategy-lab.v1' && typeof c.can_activate === 'boolean');
  ensure(c.scope === undefined || c.scope === null || hash(c.scope));
  const d = c.dataset;
  ensure(
    d === null ||
      (id(d.id) &&
        version(d.version) &&
        integer(d.rows) &&
        integer(d.annual_periods) &&
        d.annual_periods > 0 &&
        typeof d.start === 'string' &&
        typeof d.end === 'string' &&
        d.start <= d.end),
  );
  entries(c.documents);
  entries(c.factors);
  entries(c.strategies);
  for (const doc of c.documents) {
    ensure(doc.body === undefined || typeof doc.body === 'string');
    ensure(
      doc.url === undefined ||
        doc.url === '' ||
        (typeof doc.url === 'string' && trustedUrl(doc.url)),
    );
  }
  ensure(
    c.factors.every(
      (f) =>
        typeof f.formula === 'string' &&
        (f.gate_only === undefined || typeof f.gate_only === 'boolean'),
    ),
  );
  for (const s of c.strategies) {
    const count = s.factor_ids.length;
    ensure(
      typeof s.ready === 'boolean' &&
        Array.isArray(s.factor_ids) &&
        count > 0 &&
        count <= 32 &&
        new Set(s.factor_ids).size === count &&
        s.factor_ids.every(
          (key) => id(key) && c.factors.some((f) => f.id === key),
        ) &&
        !configError(s.config, count),
    );
    for (const item of [s.best, s.active]) {
      ensure(
        item === null ||
          (hash(item.run_id) && !configError(item.config, count)),
      );
    }
    ensure(!s.best || metric(s.best.validation_sharpe));
  }
  ensure(
    Array.isArray(c.links) &&
      c.links.every((l) =>
        [l.from, l.to, l.relation, l.anchor ?? ''].every(
          (v) => typeof v === 'string',
        ),
      ),
  );
  return c;
}

export async function readLab(signal: AbortSignal) {
  const response = await strategyLabCatalog({
    ...privateOptions,
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
  });
  const result = catalog(response.data);
  for (const item of result.factors) {
    const ref = boundReference(
      item,
      'factor_definition',
      item.id,
      item.version,
    );
    if (!ref) continue;
    const { id, version, title, summary, formula } = item;
    ensure(
      ref.digest ===
        'sha256:' +
          (await evidenceDigest({ id, version, title, summary, formula })),
    );
    signal.throwIfAborted();
  }
  for (const item of result.strategies) {
    const ref = boundReference(
      item,
      'strategy_template',
      item.id,
      item.version,
    );
    if (!ref) continue;
    const { id, version, title, summary, factor_ids, config } = item;
    ensure(
      ref.digest ===
        'sha256:' +
          (await evidenceDigest({
            id,
            version,
            title,
            summary,
            factor_ids,
            config,
          })),
    );
    signal.throwIfAborted();
  }
  return result;
}
async function writeOptions(lifetime: AbortSignal) {
  const signal = AbortSignal.any([
    lifetime,
    adminWriteSignal(),
    AbortSignal.timeout(25_000),
  ]);
  const headers = await adminMutationHeaders('strategy_research', signal);
  signal.throwIfAborted();
  return {
    ...privateOptions,
    redirect: 'error' as const,
    signal,
    headers: {
      ...headers,
      'Idempotency-Key': crypto.randomUUID(),
    },
  };
}
// Compare the complete returned configuration without relying on JSON key order.
function fingerprint(c: LabConfig) {
  return JSON.stringify([
    c.mode,
    c.weights,
    c.threshold,
    c.gates,
    c.sizing,
    c.amount,
    c.percent,
    c.stop_loss,
    c.initial_cash,
    c.cost_bps,
    c.neural.weights,
    c.neural.bias,
    c.neural.output,
    c.neural.output_bias,
    c.neural.activation,
  ]);
}
export async function backtestLab(
  s: LabStrategy,
  config: LabConfig,
  signal: AbortSignal,
  rows?: number,
  scope?: string | null,
) {
  const options = await writeOptions(signal);
  const { data } = await strategyLabBacktest({
    ...options,
    body: {
      strategy_id: s.id,
      version: s.version,
      config,
      ...(scope ? { scope } : {}),
    },
  });
  options.signal.throwIfAborted();
  const run = validateLabRun(data as LabRun, s, config, rows);
  ensure(
    run.equity_curve === undefined
      ? run.validation_start === undefined
      : validEquityCurve(run.equity_curve, run),
  );
  return run;
}

export function validateLabRun(
  run: LabRun,
  s: Pick<LabStrategy, 'id' | 'version' | 'factor_ids'>,
  config: LabConfig,
  rows?: number,
  missingSignals = 0,
) {
  ensure(
    run.strategy_id === s.id &&
      run.version === s.version &&
      hash(run.run_id) &&
      metric(run.validation_sharpe),
  );
  ensure(
    !configError(run.config, s.factor_ids.length) &&
      fingerprint(run.config) === fingerprint(config),
  );
  const validMetrics = (m: LabRun['metrics']) =>
    integer(m.trades) &&
    [
      m.sharpe,
      m.annual_return,
      m.total_return,
      m.max_drawdown,
      m.p95_drawdown,
    ].every(metric);
  ensure(validMetrics(run.metrics));
  const {
    training_periods: training,
    validation_periods: validation,
    validation_metrics: v,
  } = run;
  if (training !== undefined || validation !== undefined || v !== undefined) {
    ensure(
      training !== undefined &&
        validation !== undefined &&
        v &&
        validMetrics(v) &&
        integer(training) &&
        training > 0 &&
        integer(validation) &&
        validation > 0 &&
        (rows === undefined || training + validation === rows - 1) &&
        v.trades <= validation &&
        v.trades <= run.metrics.trades &&
        run.metrics.trades <= training + validation &&
        run.validation_sharpe === (v.trades > 0 ? v.sharpe : null),
    );
  }
  ensure(
    Array.isArray(run.factors) && run.factors.length === s.factor_ids.length,
  );
  for (const factor of run.factors) {
    ensure(
      s.factor_ids.includes(factor.id) &&
        metric(factor.p95_drawdown) &&
        Array.isArray(factor.quintiles) &&
        factor.quintiles.length === 5,
    );
    ensure(
      validation === undefined ||
        factor.quintiles.reduce((n, q) => n + q.count, 0) + missingSignals ===
          validation,
    );
    const cuts = factor.cutpoints;
    ensure(
      cuts === undefined ||
        (Array.isArray(cuts) &&
          cuts.length === 4 &&
          cuts.every((v) => typeof v === 'string' && metric(v)) &&
          orderedCuts(cuts)),
    );
    ensure(
      factor.quintiles.every(
        (q, k) =>
          q.bucket === k + 1 &&
          integer(q.count) &&
          metric(q.mean_return) &&
          (q.count !== 0 || q.mean_return === null),
      ),
    );
  }
  ensure(new Set(run.factors.map((f) => f.id)).size === s.factor_ids.length);
  return run;
}
export async function selectLabRun(
  action: 'activate' | 'deactivate',
  strategy: LabStrategy,
  run_id: string,
  signal: AbortSignal,
) {
  const { id: strategy_id, version } = strategy;
  const options = await writeOptions(signal);
  const update =
    action === 'activate' ? strategyLabActivate : strategyLabDeactivate;
  const { data: receipt } = await update({
    ...options,
    body: { strategy_id, version, run_id, confirm: true },
  });
  options.signal.throwIfAborted();
  ensure(
    receipt.status === (action === 'activate' ? 'active' : 'inactive') &&
      receipt.strategy_id === strategy_id &&
      receipt.version === version &&
      receipt.run_id === run_id,
  );
}

function executionState(raw: unknown) {
  const e = raw as Execution;
  ensure(
    typeof e.ready === 'boolean' &&
      typeof e.enabled === 'boolean' &&
      typeof e.status === 'string' &&
      Object.hasOwn(executionStates, e.status),
  );
  if (e.status === 'unbound') {
    ensure(
      !e.ready &&
        !e.enabled &&
        e.channel === null &&
        e.strategy_id === null &&
        e.version === null &&
        e.run_id === null &&
        e.binding_revision === null &&
        e.last_receipt === null,
    );
    return e;
  }
  ensure(
    typeof e.channel === 'string' &&
      Object.hasOwn(executionChannels, e.channel) &&
      id(e.strategy_id) &&
      version(e.version) &&
      hash(e.run_id) &&
      hash(e.binding_revision),
  );
  if (e.status !== 'executed')
    ensure(e.enabled === (e.status === 'armed' || e.status === 'waiting'));
  const r = e.last_receipt;
  ensure(e.status !== 'executed' || !!r);
  if (r !== null) {
    ensure(
      typeof r.date === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
        new Date(r.date).toISOString().startsWith(r.date) &&
        typeof r.phase === 'string' &&
        Object.hasOwn(executionPhases, r.phase) &&
        typeof r.status === 'string' &&
        Object.hasOwn(receiptStates, r.status) &&
        (e.channel === 'simulate'
          ? r.status !== 'filled'
          : r.status !== 'simulated') &&
        typeof r.at_ns === 'string' &&
        /^[1-9]\d{0,19}$/.test(r.at_ns) &&
        BigInt(r.at_ns) <= 18446744073709551615n,
    );
  }
  return e;
}
export async function readLabExecution(signal: AbortSignal) {
  const response = await strategyLabExecution({
    ...privateOptions,
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
  });
  return executionState(response.data);
}
export async function changeLabExecution(
  action: 'start' | 'stop',
  state: BoundExecution,
  lifetime: AbortSignal,
) {
  ensure(action === 'start' ? canStartExecution(state) : state.enabled);
  const { strategy_id, version, run_id, channel, binding_revision } = state;
  const options = await writeOptions(lifetime);
  const change =
    action === 'start' ? strategyLabExecutionStart : strategyLabExecutionStop;
  const { data } = await change({
    ...options,
    body: {
      strategy_id,
      version,
      run_id,
      channel,
      binding_revision,
      confirm: true,
    },
  });
  options.signal.throwIfAborted();
  const saved = executionState(data);
  ensure(
    saved.status !== 'unbound' &&
      sameExecution(saved, state) &&
      saved.enabled === (action === 'start') &&
      saved.binding_revision !== binding_revision,
  );
  return saved;
}
