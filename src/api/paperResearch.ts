import type {
  PaperBacktest,
  PaperInputs,
  PaperResearch,
  PaperRevision,
} from '../domain/research/paper';
import {
  isPaperInstrument,
  validAssignment,
} from '../domain/research/paperBinding';

// Fail closed with a constant error. Never include server text in diagnostics.
export function ensure(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid PaperStrategy response');
}

export function record(x: unknown): Record<string, unknown> {
  ensure(typeof x === 'object' && x !== null && !Array.isArray(x));
  return x as Record<string, unknown>;
}

export async function sha256(bytes: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
}

function count(value: unknown, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= max
  );
}

function digest(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

function localId(value: unknown): value is string {
  return (
    typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value)
  );
}

function date(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value))
    return false;
  const parsed = new Date(value);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function decimal(value: unknown, signed = false) {
  ensure(
    typeof value === 'string' && /^-?(0|[1-9]\d{0,9})(\.\d{1,8})?$/.test(value),
  );
  ensure(signed || !value.startsWith('-'));
  return value;
}

export function templateInfo(
  spec: unknown,
  references: unknown,
  backtests: unknown,
) {
  ensure(digest(spec) && count(references, 3) && count(backtests, 32));
  return {
    specSha256: spec,
    referenceCount: references,
    backtestCount: backtests,
  };
}

function backtest(
  raw: unknown,
  inputs: PaperInputs,
  logic: string,
  indexRoots?: readonly string[],
): PaperBacktest {
  const r = record(raw);
  const instruments = record(r.instruments);
  const { id, kind, partition, start, end, data_sha256: dataSha256 } = r;
  ensure(
    localId(id) &&
      (kind === 'synthetic' || kind === 'historical') &&
      (partition === 'train' ||
        partition === 'validation' ||
        partition === 'out_of_sample' ||
        partition === 'stress') &&
      date(start) &&
      date(end) &&
      start <= end &&
      r.spec_sha256 === logic &&
      digest(dataSha256),
  );
  ensure(validAssignment(inputs, instruments, indexRoots));
  const m = record(r.metrics);
  ensure(count(m.bars, 4294967295) && m.bars > 0 && count(m.fills, 4294967295));
  const initialCashUsd = decimal(m.initial_cash_usd);
  const maxDrawdownBps = decimal(m.max_drawdown_bps);
  ensure(/[1-9]/.test(initialCashUsd));
  const [whole, fraction = ''] = maxDrawdownBps.split('.');
  ensure(whole.length < 5 || (whole === '10000' && !/[1-9]/.test(fraction)));
  return {
    id,
    kind,
    partition,
    start,
    end,
    instruments,
    dataSha256,
    metrics: {
      bars: m.bars,
      fills: m.fills,
      initialCashUsd,
      maxDrawdownBps,
      turnoverUsd: decimal(m.turnover_usd),
      feesUsd: decimal(m.fees_usd),
      netReturnBps: decimal(m.net_return_bps, true),
      ...(m.sharpe === undefined ? {} : { sharpe: decimal(m.sharpe, true) }),
      ...(m.slippage_bps === undefined
        ? {}
        : { slippageBps: decimal(m.slippage_bps) }),
    },
  };
}

// In v2 all map keys are ASCII names without integer keys, and numbers
// are bounded integers. The compiler returns sorted compact JSON.
function ordered(_key: string, value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const item = record(value);
  return Object.fromEntries(
    Object.keys(item)
      .sort()
      .map((k) => [k, item[k]]),
  );
}

export async function readResearch(
  doc: Record<string, unknown>,
  canonical: string,
  rev: PaperRevision,
  supportedIndexRoots: unknown,
): Promise<PaperResearch | undefined> {
  const spec = record(doc.spec);
  const factors = Object.values(record(spec.factors)).map(record);
  if (!rev.template) {
    ensure(
      doc.apiVersion === 'fertile.finance/paper-strategy/v1' &&
        spec.instrument_id === rev.instrument &&
        spec.asset === rev.asset &&
        !Object.hasOwn(spec, 'inputs') &&
        !Object.hasOwn(doc, 'evidence') &&
        factors.every((f) => !Object.hasOwn(f, 'input')),
    );
    return;
  }
  ensure(
    doc.apiVersion === 'fertile.finance/paper-strategy/v2' &&
      !Object.hasOwn(spec, 'instrument_id') &&
      !Object.hasOwn(spec, 'asset') &&
      canonical === JSON.stringify(doc, ordered),
  );
  let indexRoots: string[] | undefined;
  if (supportedIndexRoots != null) {
    ensure(
      Array.isArray(supportedIndexRoots) &&
        supportedIndexRoots.length > 0 &&
        new Set(supportedIndexRoots).size === supportedIndexRoots.length &&
        supportedIndexRoots.every(
          (root: unknown) =>
            typeof root === 'string' &&
            !root.startsWith('VX-') &&
            /^[A-Z][A-Z0-9-]{0,15}$/.test(root),
        ),
    );
    indexRoots = [...supportedIndexRoots].sort();
  }
  const { specSha256, referenceCount, backtestCount } = rev.template;
  ensure(
    (await sha256(new TextEncoder().encode(JSON.stringify(spec)))) ===
      specSha256,
  );
  const roles = record(spec.inputs);
  ensure(
    roles.target === rev.asset &&
      Object.keys(roles).length === referenceCount + 1 &&
      Object.values(roles).filter((asset) => asset !== 'index').length <= 3,
  );
  const inputs: PaperInputs = {};
  for (const [role, asset] of Object.entries(roles)) {
    ensure(
      localId(role) &&
        role !== 'constructor' &&
        role !== 'prototype' &&
        (asset === 'stock' || asset === 'etf' || asset === 'index'),
    );
    inputs[role] = asset;
  }
  const used = new Set(['target']);
  for (const { input, use } of factors) {
    ensure(typeof input === 'string' && Object.hasOwn(inputs, input));
    if (inputs[input] === 'index')
      ensure(
        use !== 'volume_ratio_bps' &&
          use !== 'vwap_distance_bps' &&
          use !== 'money_flow_bps',
      );
    used.add(input);
  }
  ensure(used.size === referenceCount + 1);
  const { development, backtests } = record(doc.evidence);
  ensure(
    Array.isArray(development) &&
      development.length <= 128 &&
      new Set(development).size === development.length &&
      development.every(
        (i: unknown) =>
          isPaperInstrument(i, 'stock', indexRoots) ||
          isPaperInstrument(i, 'index', indexRoots),
      ),
  );
  ensure(Array.isArray(backtests) && backtests.length === backtestCount);
  const runs = backtests.map((r: unknown) =>
    backtest(r, inputs, specSha256, indexRoots),
  );
  ensure(new Set(runs.map((r) => r.id)).size === runs.length);
  return { inputs, development, backtests: runs, indexRoots };
}
