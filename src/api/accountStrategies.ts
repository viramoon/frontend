import {
  receiptStatuses,
  strategyKey,
  type AccountStrategies,
  type AccountStrategy,
  type AccountStrategyReceipt,
  type StrategyIdentity,
} from '../domain/accountStrategies';

function ensure(valid: unknown): asserts valid {
  if (!valid) throw new Error('Invalid account strategy projection');
}

const safeText = (value: unknown): value is string =>
  typeof value === 'string' &&
  !/(?:^|[^a-z0-9])(?:d?u\d{4,}|0x[a-f0-9]{40})(?:$|[^a-z0-9])/i.test(value);
const alias = (s: string) =>
  safeText(s) && /^[a-z][a-z\d_-]{0,30}$/.test(s) && !/^d?u\d+$/.test(s);
const timestamp = (s: string) =>
  typeof s === 'string' && /^[1-9]\d{0,18}$/.test(s);
const quantity = (n: number) => Number.isSafeInteger(n) && n >= 0;
const price = (s: string) =>
  typeof s === 'string' &&
  /^\d{1,64}(?:\.\d{1,128})?$/.test(s) &&
  /[1-9]/.test(s);
const fields = (row: unknown, count: number) =>
  !!row &&
  typeof row === 'object' &&
  !Array.isArray(row) &&
  Object.keys(row).length === count;

function identity(s: StrategyIdentity) {
  return (
    safeText(s.strategy_id) &&
    /^[a-z][a-z\d_.-]{0,78}$/.test(s.strategy_id) &&
    safeText(s.strategy_version) &&
    /^[a-zA-Z\d][a-zA-Z\d_.-]{0,31}$/.test(s.strategy_version) &&
    typeof s.strategy_digest === 'string' &&
    /^[a-f0-9]{64}$/.test(s.strategy_digest)
  );
}

function dependencies(target: string | null, inputs: string[]) {
  if (!Array.isArray(inputs) || inputs.length > 32) return false;
  if (target === null) return inputs.length === 0;
  return (
    inputs.includes(target) &&
    new Set(inputs).size === inputs.length &&
    inputs.every(
      (symbol) =>
        safeText(symbol) && /^[A-Za-z\d][A-Za-z\d._:-]{0,127}$/.test(symbol),
    )
  );
}

function validOrder(order: AccountStrategyReceipt['last_order']) {
  if (order == null) return true;
  return (
    fields(order, 5) &&
    (order.side === 'buy' || order.side === 'sell') &&
    quantity(order.requested) &&
    order.requested > 0 &&
    quantity(order.filled) &&
    timestamp(order.at_ns) &&
    ((order.status === 'filled' && order.filled === order.requested) ||
      (order.status === 'cancelled' && order.filled === 0) ||
      (order.status === 'partially_filled_cancelled' &&
        order.filled > 0 &&
        order.filled < order.requested))
  );
}

// Validate before caching. Null fields are mandatory, and a failed read must
// never look like an empty catalog or fall through to the legacy directories.
export function parseAccountStrategies(raw: unknown): AccountStrategies {
  const catalog = raw as AccountStrategies;
  ensure(
    fields(raw, 3) &&
      catalog.schema === 'account-strategies.v1' &&
      Array.isArray(catalog.strategies) &&
      catalog.strategies.length <= 512 &&
      Array.isArray(catalog.receipts) &&
      catalog.receipts.length <= 512,
  );
  const approved = new Map<string, AccountStrategy>();
  for (const s of catalog.strategies) {
    ensure(
      fields(s, 9) &&
        identity(s) &&
        ['lab', 'declaration', 'minute'].includes(s.kind) &&
        safeText(s.title) &&
        s.title.trim() &&
        Array.from(s.title).length <= 192 &&
        !/\p{Cc}/u.test(s.title) &&
        (s.frequency === '1d' || s.frequency === '1m') &&
        (s.holding_bars === null ||
          (Number.isSafeInteger(s.holding_bars) &&
            s.holding_bars >= 1 &&
            s.holding_bars <= 100_000)) &&
        typeof s.instrument === 'string' &&
        dependencies(s.instrument, s.inputs) &&
        !approved.has(strategyKey(s)),
    );
    approved.set(strategyKey(s), s);
  }
  const observed = new Set<string>();
  for (const r of catalog.receipts) {
    ensure(
      r != null &&
        fields(r, Object.hasOwn(r, 'last_order') ? 17 : 16) &&
        validOrder(r.last_order) &&
        identity(r) &&
        (r.channel === 'paper' || r.channel === 'live') &&
        alias(r.account_id) &&
        alias(r.sub_account_id) &&
        quantity(r.binding_revision) &&
        dependencies(r.instrument, r.inputs) &&
        typeof r.status === 'string' &&
        Object.hasOwn(receiptStatuses, r.status) &&
        (r.reason === null ||
          (safeText(r.reason) && /^[a-z][a-z\d_]{0,79}$/.test(r.reason))) &&
        (r.reason !== 'commission_over_reserve' ||
          r.status === 'reconcile_required') &&
        timestamp(r.at_ns) &&
        (r.signal_ns === null || timestamp(r.signal_ns)) &&
        (r.held === null || quantity(r.held)) &&
        (r.target === null || quantity(r.target)) &&
        (r.stop_price === null || price(r.stop_price)),
    );
    // Never collapse rows from different versions of the same ledger into one
    // observation. Ambiguous copies of the exact observation are rejected.
    const key = [
      r.channel,
      r.account_id,
      r.sub_account_id,
      strategyKey(r),
      r.binding_revision,
    ].join('/');
    ensure(!observed.has(key));
    observed.add(key);
    const choice = approved.get(strategyKey(r));
    if (choice && r.instrument !== null)
      ensure(
        choice.instrument === r.instrument &&
          choice.inputs.length === r.inputs.length &&
          choice.inputs.every((input, index) => input === r.inputs[index]),
      );
  }
  return catalog;
}
