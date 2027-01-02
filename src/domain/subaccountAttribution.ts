import {
  compareDecimals,
  decimalAdd,
  decimalDivide,
  decimalMultiply,
  decimalSubtract,
  fixedDecimal,
  fixedText,
  zeroDecimal,
  type FixedDecimal,
} from './decimal';

export type DomainRiskProfile = {
  risk_profile_id: string;
  version: number;
  digest: string;
  max_order_notional: string;
  max_symbol_notional?: string | null;
  max_symbol_weight?: string | null;
  max_gross_exposure: string;
  max_daily_buy_notional: string;
  max_daily_orders: number;
  max_daily_loss: string;
  max_drawdown_bps: string;
  max_quote_age_ns: number;
  max_signal_age_ns: number;
  emergency_disabled: boolean;
};

export type DomainRiskUtilization = {
  daily_orders_used: number;
  max_daily_orders?: number | null;
  daily_buy_notional_used: string;
  max_daily_buy_notional?: string | null;
  gross_exposure: string;
  max_gross_exposure?: string | null;
  current_drawdown_bps?: string | null;
  max_drawdown_bps?: string | null;
};

export type DomainHolding = {
  quantity_unit?: string | null;
  multiplier?: string | null;
  mark_amount?: string | null;
  symbol: string;
  asset: string;
  currency: string;
  quantity: string;
  cost_basis: string;
  mark_price?: string | null;
  market_value?: string | null;
  unrealized_pnl?: string | null;
};

export type DomainSignal = {
  cycle_id: string;
  symbol: string;
  signal_ts_ns: number | string;
  target_shares: number;
  active_held_shares: number;
  delta_shares: number;
  reference_price?: string | null;
};

export type DomainVirtualSubAccount = {
  sub_account_id: string;
  allocated_capital: string;
  available_cash: string;
  reserved_cash: string;
  cost_basis: string;
  equity?: string | null;
  equity_peak: string;
  realized_pnl: string;
  unrealized_pnl?: string | null;
  fees_paid: string;
  execution_mode: string;
  execution_enabled: boolean;
  switch_state: string;
  binding_revision: number;
  strategy_version_ref?: string | null;
  strategy_digest?: string | null;
  pending_strategy_ref?: string | null;
  pending_strategy_digest?: string | null;
  legacy_strategy_ref?: string | null;
  legacy_positions: Record<string, string>;
  risk_profile?: DomainRiskProfile | null;
  risk_utilization: DomainRiskUtilization;
  block_reasons: string[];
  latest_signal?: DomainSignal | null;
  positions: DomainHolding[];
};

export type DomainBrokerValuationFreshness = 'fresh' | 'stale' | 'missing';

export type DomainBrokerValuation = {
  freshness: DomainBrokerValuationFreshness;
  complete: boolean;
  missing_fields: string[];
  account_type?: 'cash' | 'margin' | null;
  base_currency?: string | null;
  as_of_ms?: number | null;
  max_age_ms: number;
  net_liquidation?: string | null;
  cash_balance?: string | null;
  settled_cash?: string | null;
  available_funds?: string | null;
  excess_liquidity?: string | null;
  unrealized_pnl?: string | null;
  position_count?: number | null;
  open_order_count?: number | null;
};

export type DomainInitialFunding = {
  status: 'verified' | 'unverified';
  verified: boolean;
  reason?: string | null;
  message: string;
};

export type DomainInternalTreeStatus =
  | 'balanced'
  | 'zero_capital_placeholder'
  | 'imbalanced';

export type DomainBrokerReconciliationStatus =
  | 'reconciled'
  | 'unverified_funding'
  | 'pending_broker_snapshot'
  | 'stale_broker_snapshot'
  | 'discrepancy'
  | 'quarantined';

export type DomainReconciliation = {
  clean: boolean;
  invariant_holds: boolean;
  external_quarantined: boolean;
  quarantined_symbols: string[];
  external_unassigned_cash: string;
  external_unassigned_cost_basis: string;
  external_unassigned_positions: Record<string, string>;
  reason?: string | null;
  internal_tree_status?: DomainInternalTreeStatus | null;
  broker_reconciled?: boolean | null;
  broker_status?: DomainBrokerReconciliationStatus | null;
};

export type DomainStopFence = {
  scope: string;
  account_id: string;
  sub_account_id: string;
  active: boolean;
  allow_close_only: boolean;
  operator: string;
  reason: string;
  triggered_at_ns: number;
};

export type DomainEntityConnection = {
  venue: string;
  state: string;
  read_only_market_gateway: boolean;
  preflight_passed: boolean;
  preflight_digest?: string | null;
  last_heartbeat_ns?: number | null;
};

export type DomainLiveGrantMode = 'none' | 'temporary' | 'persistent';

export type DomainEntityAccount = {
  account_id: string;
  environment: string;
  currency: string;
  portfolio_mode: string;
  connection: DomainEntityConnection;
  verified_capital: string;
  allocated_capital: string;
  unallocated_cash: string;
  entity_cash: string;
  reserved_cash: string;
  cost_basis: string;
  equity?: string | null;
  equity_peak: string;
  realized_pnl: string;
  unrealized_pnl?: string | null;
  fees_paid: string;
  execution_mode: string;
  execution_enabled: boolean;
  live_authorized: boolean;
  live_grant_expires_ns?: number | null;
  live_grant_persistent?: boolean;
  live_grant_mode?: DomainLiveGrantMode;
  block_reasons: string[];
  risk_profile?: DomainRiskProfile | null;
  risk_utilization: DomainRiskUtilization;
  reconciliation: DomainReconciliation;
  broker_valuation?: DomainBrokerValuation | null;
  initial_funding?: DomainInitialFunding | null;
  active_fences: DomainStopFence[];
  sub_accounts: DomainVirtualSubAccount[];
};

export type DomainAttributionBucket = {
  venue_bucket: string;
  counts_toward_realized_pnl: boolean;
  completeness_status: string;
  unknown_reasons: string[];
  event_count: number;
  filled_event_count: number;
  total_filled_shares_abs: number;
  net_realized_pnl?: string | null;
  unrealized_pnl?: string | null;
  known_fees?: string | null;
};

export type DomainAttributionBreakdown = {
  signal_hypothetical: DomainAttributionBucket;
  backtest: DomainAttributionBucket;
  simulation: DomainAttributionBucket;
  paper: DomainAttributionBucket;
  live: DomainAttributionBucket;
};

export type DomainCoordinatedChildLeg = {
  sub_account_id: string;
  child_tracking_id: string;
  requested_quantity: number;
  filled_quantity: number;
  apportioned_fee: string;
  priority: number;
  strategy_version_ref?: string | null;
};

export type DomainCoordinatedOrder = {
  parent_tracking_id: string;
  broker_order_id?: string | null;
  cycle_id: string;
  symbol: string;
  side: string;
  total_quantity: number;
  filled_quantity: number;
  limit_price: string;
  status: string;
  total_broker_fee: string;
  children: DomainCoordinatedChildLeg[];
  created_ns: number | string;
  updated_ns: number | string;
};

export type DomainOpenReservation = {
  tracking_id: string;
  account_id: string;
  sub_account_id: string;
  symbol: string;
  side: string;
  quantity: number;
  filled_quantity: number;
  limit_price: string;
  reserved_cash: string;
  status: string;
};

export type DomainFillChildAllocation = {
  sub_account_id: string;
  child_tracking_id: string;
  filled_shares: number;
  apportioned_fee: string;
  received_fee_remainder_units: number;
};

export type DomainApportionedFill = {
  broker_fill_id: string;
  parent_tracking_id?: string | null;
  symbol: string;
  side: string;
  filled_quantity: number;
  fill_price: string;
  broker_fee?: string | null;
  fee_quantum?: string | null;
  fee_status: string;
  at_ms: number;
  attribution_source: string;
  allocations: DomainFillChildAllocation[];
};

export type DomainRiskBlockEntry = {
  source: string;
  sub_account_id: string;
  symbol: string;
  side: string;
  quantity: number;
  decision: string;
  reason: string;
  tracking_id?: string | null;
  at_ns: number | string;
};

export type DomainEntityDetail = {
  entity: DomainEntityAccount;
  open_orders: DomainCoordinatedOrder[];
  active_reservations: DomainOpenReservation[];
  recent_fills: DomainApportionedFill[];
  risk_block_history: DomainRiskBlockEntry[];
  attribution: DomainAttributionBreakdown;
};

export const EXTERNAL_UNASSIGNED_KEY = '__external_unassigned__';

export const EXECUTION_MODE_LABELS: Record<string, string> = {
  disabled: '已关闭',
  signal_only: '仅运行信号',
  execution_enabled: '已开启委托',
};

export const ENVIRONMENT_LABELS: Record<string, string> = {
  paper: 'Paper 模拟盘',
  live: 'Live 实盘',
  simulate: '内部模拟',
};

export const BUCKET_ORDER = [
  'signal_hypothetical',
  'backtest',
  'simulation',
  'paper',
  'live',
] as const;

export type AttributionBucketKey = (typeof BUCKET_ORDER)[number];

export const BUCKET_LABELS: Record<AttributionBucketKey, string> = {
  signal_hypothetical: '信号假设收益',
  backtest: '离线回测',
  simulation: '内部模拟',
  paper: 'Paper',
  live: 'Live',
};

export const UNKNOWN_REASON_LABELS: Record<string, string> = {
  fee_missing: '缺手续费回报',
  missing_fee: '缺手续费回报',
  missing_realized_pnl: '缺已实现损益',
  unreconciled_state: '状态未对账',
  quote_missing: '缺估值行情',
  missing_quote: '缺估值行情',
  mark_missing: '缺估值行情',
  reconciliation_incomplete: '对账未完备',
  incomplete_reconciliation: '对账未完备',
  external_quarantined: '含外部未归属隔离仓位',
  unfilled_signal: '未成交信号不计已实现收益',
};

export const SWITCH_STATE_LABELS: Record<string, string> = {
  steady: '稳态',
  pausing_old_binding: '正在暂停旧绑定',
  awaiting_handoff: '等待交接确认',
};

export function switchStateLabel(state: string): string {
  return SWITCH_STATE_LABELS[state] ?? '待核实';
}

export function executionModeLabel(mode: string, enabled?: boolean): string {
  if (mode === 'execution_enabled' && enabled === false) {
    return '仅运行信号（委托未激活）';
  }
  return EXECUTION_MODE_LABELS[mode] ?? '待核实';
}

export function sumExactDecimals(
  values: ReadonlyArray<string | null | undefined>,
): string | null {
  let acc: FixedDecimal = zeroDecimal;
  for (const raw of values) {
    if (raw == null) return null;
    const parsed = fixedDecimal(raw);
    if (!parsed) return null;
    acc = decimalAdd(acc, parsed);
  }
  return fixedText(acc, true);
}

export function subtractExactDecimals(
  left: string | null | undefined,
  right: string | null | undefined,
): string | null {
  if (left == null || right == null) return null;
  const a = fixedDecimal(left);
  const b = fixedDecimal(right);
  if (!a || !b) return null;
  return fixedText(decimalSubtract(a, b), true);
}

export function ratioPercentExact(
  usedRaw: string | number | null | undefined,
  limitRaw: string | number | null | undefined,
): string | null {
  if (usedRaw == null || limitRaw == null) return null;
  const used = fixedDecimal(String(usedRaw));
  const limit = fixedDecimal(String(limitRaw));
  if (!used || !limit || limit.units <= 0n) return null;
  const pct = decimalDivide(used, limit, 2, 2);
  return pct ? fixedText(pct, true) : null;
}

export type EntityCapitalTreeSummary = {
  /** Top-level canonical capital — never adds child sub_accounts on top of entity! */
  canonicalVerifiedCapital: string;
  entityAllocatedCapital: string;
  childrenAllocatedSum: string;
  unallocatedCash: string;
  externalUnassignedCash: string;
  externalUnassignedCostBasis: string;
  externalUnassignedTotal: string;
  childrenAvailableCashSum: string;
  childrenReservedCashSum: string;
  childrenCostBasisSum: string;
  childrenRealizedPnlSum: string;
  childrenFeesPaidSum: string;
  childAllocationMatchesEntity: boolean;
  capitalPartitionBalanced: boolean;
  bookBalancesMatch: boolean;
  overAllocatedAmount: string | null;
};

/**
 * Verifies penny-for-penny capital tree reconciliation on an entity account
 * without ever double-counting parent entity + child virtual sub-accounts.
 */
export function summarizeEntityCapitalTree(
  entity: DomainEntityAccount,
): EntityCapitalTreeSummary {
  const childrenAllocatedSum =
    sumExactDecimals(entity.sub_accounts.map((s) => s.allocated_capital)) ??
    '0';
  const childrenAvailableCashSum =
    sumExactDecimals(entity.sub_accounts.map((s) => s.available_cash)) ?? '0';
  const childrenReservedCashSum =
    sumExactDecimals(entity.sub_accounts.map((s) => s.reserved_cash)) ?? '0';
  const childrenCostBasisSum =
    sumExactDecimals(entity.sub_accounts.map((s) => s.cost_basis)) ?? '0';
  const childrenRealizedPnlSum =
    sumExactDecimals(entity.sub_accounts.map((s) => s.realized_pnl)) ?? '0';
  const childrenFeesPaidSum =
    sumExactDecimals(entity.sub_accounts.map((s) => s.fees_paid)) ?? '0';

  const externalCash = entity.reconciliation.external_unassigned_cash;
  const externalBasis = entity.reconciliation.external_unassigned_cost_basis;
  const externalUnassignedTotal =
    sumExactDecimals([externalCash, externalBasis]) ?? '0';

  const childAllocationMatchesEntity =
    compareDecimals(childrenAllocatedSum, entity.allocated_capital) === 0;

  const partitionDirect = sumExactDecimals([
    childrenAllocatedSum,
    entity.unallocated_cash,
  ]);
  const capitalPartitionBalanced =
    childAllocationMatchesEntity &&
    partitionDirect !== null &&
    compareDecimals(partitionDirect, entity.verified_capital) === 0;
  // Finance includes external balances in the cash/cost ledger only.
  const ledgerCash = sumExactDecimals([
    childrenAvailableCashSum,
    childrenReservedCashSum,
    entity.unallocated_cash,
    externalCash,
  ]);
  const ledgerBasis = sumExactDecimals([childrenCostBasisSum, externalBasis]);
  const bookBalancesMatch =
    ledgerCash !== null &&
    ledgerBasis !== null &&
    compareDecimals(ledgerCash, entity.entity_cash) === 0 &&
    compareDecimals(ledgerBasis, entity.cost_basis) === 0 &&
    compareDecimals(childrenReservedCashSum, entity.reserved_cash) === 0;

  const diff = subtractExactDecimals(
    childrenAllocatedSum,
    entity.verified_capital,
  );
  const overAllocatedAmount =
    diff !== null && compareDecimals(diff, '0') === 1 ? diff : null;

  return {
    canonicalVerifiedCapital: entity.verified_capital,
    entityAllocatedCapital: entity.allocated_capital,
    childrenAllocatedSum,
    unallocatedCash: entity.unallocated_cash,
    externalUnassignedCash: externalCash,
    externalUnassignedCostBasis: externalBasis,
    externalUnassignedTotal,
    childrenAvailableCashSum,
    childrenReservedCashSum,
    childrenCostBasisSum,
    childrenRealizedPnlSum,
    childrenFeesPaidSum,
    childAllocationMatchesEntity,
    capitalPartitionBalanced,
    bookBalancesMatch,
    overAllocatedAmount,
  };
}

export type EntityCohortSummary = {
  key: string;
  environment: string;
  currency: string;
  entityCount: number;
  subAccountCount: number;
  verifiedCapital: string | null;
  allocatedCapital: string | null;
  unallocatedCash: string | null;
  externalUnassignedTotal: string | null;
  realizedPnl: string | null;
  unrealizedPnl: string | null;
};

/**
 * Aggregates ONLY top-level entity accounts within the exact same
 * (environment, currency) cohort. Never mixes Paper and Live, never mixes
 * currencies, and never double-counts child virtual sub-accounts.
 */
export function aggregateEntityCohorts(
  entities: readonly DomainEntityAccount[],
): EntityCohortSummary[] {
  const groups = new Map<string, DomainEntityAccount[]>();
  for (const entity of entities) {
    const key = `${entity.environment}/${entity.currency}`;
    const bucket = groups.get(key) ?? [];
    bucket.push(entity);
    groups.set(key, bucket);
  }
  return Array.from(groups.entries(), ([key, rows]) => {
    const ready = rows.filter(
      (r) => r.connection.state !== 'error' && r.connection.state !== 'stale',
    );
    return {
      key,
      environment: rows[0].environment,
      currency: rows[0].currency,
      entityCount: rows.length,
      subAccountCount: rows.reduce((n, r) => n + r.sub_accounts.length, 0),
      verifiedCapital: ready.length
        ? sumExactDecimals(ready.map((r) => r.verified_capital))
        : null,
      allocatedCapital: ready.length
        ? sumExactDecimals(ready.map((r) => r.allocated_capital))
        : null,
      unallocatedCash: ready.length
        ? sumExactDecimals(ready.map((r) => r.unallocated_cash))
        : null,
      externalUnassignedTotal: ready.length
        ? sumExactDecimals(
            ready.map(
              (r) => summarizeEntityCapitalTree(r).externalUnassignedTotal,
            ),
          )
        : null,
      realizedPnl: ready.length
        ? sumExactDecimals(ready.map((r) => r.realized_pnl))
        : null,
      unrealizedPnl: ready.length
        ? sumExactDecimals(ready.map((r) => r.unrealized_pnl))
        : null,
    };
  });
}

// The account API accepts 48 integral and 32 fractional digits.
function allocationDecimal(text: string) {
  return /^(0|[1-9]\d{0,47})(?:\.\d{1,32})?$/.test(text)
    ? fixedDecimal(text)
    : null;
}

function floorToStep(value: FixedDecimal, step: FixedDecimal): FixedDecimal {
  const count =
    (value.units * 10n ** BigInt(step.places)) /
    (step.units * 10n ** BigInt(value.places));
  return { units: count * step.units, places: step.places };
}

/**
 * Previews fixed or ratio allocations using exact BigInt fixed-point math
 * without converting any balance or ratio to JS Number floats.
 */
export function previewAllocationDraft(
  verifiedCapital: string,
  mode: 'fixed' | 'ratios',
  rows: ReadonlyArray<{ subAccountId: string; value: string }>,
  existingAllocatedOther = '0',
  quantum = '0.01',
): {
  valid: boolean;
  totalRequested: string | null;
  remainingUnallocated: string | null;
  overAllocatedBy: string | null;
  perSubAccount: Array<{
    subAccountId: string;
    estimatedAmount: string | null;
  }>;
  errorReason: string | null;
} {
  const cap = fixedDecimal(verifiedCapital);
  const other = fixedDecimal(existingAllocatedOther);
  const step = allocationDecimal(
    mode === 'ratios' ? quantum.trim() || '0.01' : '0.01',
  );
  if (
    !cap ||
    cap.units < 0n ||
    !other ||
    other.units < 0n ||
    !step ||
    step.units <= 0n
  ) {
    return {
      valid: false,
      totalRequested: null,
      remainingUnallocated: null,
      overAllocatedBy: null,
      perSubAccount: [],
      errorReason:
        !step || step.units <= 0n
          ? '最小舍入步进必须为精确正十进制数'
          : '实体账户核验本金或保留分配无效',
    };
  }
  const cleanRows = rows.filter((r) => r.subAccountId.trim().length > 0);
  if (cleanRows.length === 0) {
    return {
      valid: false,
      totalRequested: null,
      remainingUnallocated: null,
      overAllocatedBy: null,
      perSubAccount: [],
      errorReason: '请至少填写一个虚拟子账户别名与分配值',
    };
  }

  let sum = other;
  const perSubAccount: Array<{
    subAccountId: string;
    estimatedAmount: string | null;
  }> = [];

  if (mode === 'fixed') {
    for (const row of cleanRows) {
      const amt = allocationDecimal(row.value.trim());
      if (!amt || amt.units < 0n) {
        return {
          valid: false,
          totalRequested: null,
          remainingUnallocated: null,
          overAllocatedBy: null,
          perSubAccount,
          errorReason: `子账户 ${row.subAccountId} 的定额必须是精确非负十进制数`,
        };
      }
      sum = decimalAdd(sum, amt);
      perSubAccount.push({
        subAccountId: row.subAccountId.trim(),
        estimatedAmount: fixedText(amt, true),
      });
    }
  } else {
    let ratioSum = zeroDecimal;
    for (const row of cleanRows) {
      const ratio = allocationDecimal(row.value.trim());
      if (!ratio || ratio.units < 0n) {
        return {
          valid: false,
          totalRequested: null,
          remainingUnallocated: null,
          overAllocatedBy: null,
          perSubAccount,
          errorReason: `子账户 ${row.subAccountId} 的比例必须是精确非负十进制数（0 ≤ r ≤ 1）`,
        };
      }
      ratioSum = decimalAdd(ratioSum, ratio);
      const est = floorToStep(decimalMultiply(cap, ratio), step);
      sum = decimalAdd(sum, est);
      perSubAccount.push({
        subAccountId: row.subAccountId.trim(),
        estimatedAmount: fixedText(est, true),
      });
    }
    const one = fixedDecimal('1')!;
    if (decimalSubtract(ratioSum, one).units > 0n) {
      return {
        valid: false,
        totalRequested: fixedText(sum, true),
        remainingUnallocated: null,
        overAllocatedBy: fixedText(decimalSubtract(sum, cap), true),
        perSubAccount,
        errorReason: `分配比例之和（${fixedText(ratioSum, true)}）超过 1（100%）`,
      };
    }
  }

  const remaining = decimalSubtract(cap, sum);
  if (remaining.units < 0n) {
    const over = fixedText(
      { units: -remaining.units, places: remaining.places },
      true,
    );
    return {
      valid: false,
      totalRequested: fixedText(sum, true),
      remainingUnallocated: null,
      overAllocatedBy: over,
      perSubAccount,
      errorReason: `超额分配 ${over}：请求分配总额（${fixedText(sum, true)}）超过实体核验本金（${verifiedCapital}）`,
    };
  }

  return {
    valid: true,
    totalRequested: fixedText(sum, true),
    remainingUnallocated: fixedText(remaining, true),
    overAllocatedBy: null,
    perSubAccount,
    errorReason: null,
  };
}

export type RiskMeterRow = {
  key: string;
  label: string;
  limitText: string;
  usedText: string;
  remainingText: string;
  utilizationPct: string | null;
  breached: boolean;
};

export function formatNsDuration(ns: number): string {
  const big = BigInt(Math.max(0, Math.trunc(ns)));
  if (big % 1_000_000_000n === 0n) {
    return `${(big / 1_000_000_000n).toString()} 秒`;
  }
  return fixedText({ units: big, places: 6 }, true) + ' 毫秒';
}

/**
 * Computes exact remaining budgets and utilization percentages for a bound
 * Parent (Entity) or Child (Virtual Sub-Account) pre-order risk profile.
 */
export function computeRiskMeters(
  profile: DomainRiskProfile | null | undefined,
  utilization: DomainRiskUtilization,
  currency: string,
): RiskMeterRow[] {
  const rows: RiskMeterRow[] = [];

  const grossLimit =
    profile?.max_gross_exposure ?? utilization.max_gross_exposure ?? null;
  const grossRemaining = subtractExactDecimals(
    grossLimit,
    utilization.gross_exposure,
  );
  rows.push({
    key: 'gross_exposure',
    label: '总敞口限额',
    limitText: grossLimit ? `${grossLimit} ${currency}` : '未配置',
    usedText: `${utilization.gross_exposure} ${currency}`,
    remainingText:
      grossRemaining !== null ? `${grossRemaining} ${currency}` : '—',
    utilizationPct: ratioPercentExact(utilization.gross_exposure, grossLimit),
    breached:
      grossRemaining !== null && compareDecimals(grossRemaining, '0') === -1,
  });

  const buyLimit =
    profile?.max_daily_buy_notional ??
    utilization.max_daily_buy_notional ??
    null;
  const buyRemaining = subtractExactDecimals(
    buyLimit,
    utilization.daily_buy_notional_used,
  );
  rows.push({
    key: 'daily_buy_notional',
    label: '日内买入配额',
    limitText: buyLimit ? `${buyLimit} ${currency}` : '未配置',
    usedText: `${utilization.daily_buy_notional_used} ${currency}`,
    remainingText: buyRemaining !== null ? `${buyRemaining} ${currency}` : '—',
    utilizationPct: ratioPercentExact(
      utilization.daily_buy_notional_used,
      buyLimit,
    ),
    breached:
      buyRemaining !== null && compareDecimals(buyRemaining, '0') === -1,
  });

  const ordersLimit =
    profile?.max_daily_orders ?? utilization.max_daily_orders ?? null;
  const ordersRem =
    ordersLimit != null
      ? BigInt(ordersLimit) - BigInt(utilization.daily_orders_used)
      : null;
  rows.push({
    key: 'daily_orders',
    label: '日内委托笔数',
    limitText: ordersLimit != null ? `${ordersLimit} 笔` : '未配置',
    usedText: `${utilization.daily_orders_used} 笔`,
    remainingText: ordersRem !== null ? `${ordersRem.toString()} 笔` : '—',
    utilizationPct: ratioPercentExact(
      utilization.daily_orders_used,
      ordersLimit,
    ),
    breached: ordersRem !== null && ordersRem < 0n,
  });

  const ddLimit =
    profile?.max_drawdown_bps ?? utilization.max_drawdown_bps ?? null;
  const ddUsed = utilization.current_drawdown_bps;
  const ddRem = subtractExactDecimals(ddLimit, ddUsed);
  rows.push({
    key: 'drawdown_bps',
    label: '回撤熔断阈值',
    limitText: ddLimit ? `${ddLimit} bps` : '未配置',
    usedText: ddUsed == null ? '未知' : `${ddUsed} bps`,
    remainingText: ddRem !== null ? `${ddRem} bps` : '未知',
    utilizationPct: ratioPercentExact(ddUsed, ddLimit),
    breached: ddRem !== null && compareDecimals(ddRem, '0') === -1,
  });

  if (profile) {
    rows.push({
      key: 'single_order',
      label: '单笔最大委托额',
      limitText: `${profile.max_order_notional} ${currency}`,
      usedText: '事前单笔校验',
      remainingText: `${profile.max_order_notional} ${currency}`,
      utilizationPct: null,
      breached: false,
    });
    rows.push({
      key: 'single_symbol',
      label: '单标的限额 / 权重',
      limitText:
        [
          profile.max_symbol_notional
            ? `${profile.max_symbol_notional} ${currency}`
            : null,
          profile.max_symbol_weight
            ? `权重 ≤ ${profile.max_symbol_weight}`
            : null,
        ]
          .filter(Boolean)
          .join(' · ') || '继承总敞口',
      usedText: '事前单标的校验',
      remainingText: profile.max_symbol_notional
        ? `${profile.max_symbol_notional} ${currency}`
        : '按总敞口约束',
      utilizationPct: null,
      breached: false,
    });
    rows.push({
      key: 'daily_loss',
      label: '日亏损熔断线',
      limitText: `${profile.max_daily_loss} ${currency}`,
      // Risk utilization reports drawdown, but no daily loss reading.
      usedText: '未知',
      remainingText: '未知',
      utilizationPct: null,
      breached: false,
    });
    rows.push({
      key: 'freshness',
      label: '行情 / 信号新鲜度上限',
      limitText: `行情 ≤ ${formatNsDuration(profile.max_quote_age_ns)} · 信号 ≤ ${formatNsDuration(profile.max_signal_age_ns)}`,
      usedText: '送单前逐笔核验',
      remainingText: profile.emergency_disabled ? '紧急停用已触发' : '正常生效',
      utilizationPct: null,
      breached: profile.emergency_disabled,
    });
  }

  return rows;
}

type RiskLimits = Omit<DomainRiskProfile, 'digest'>;

export function parseRiskInteger(value: string, min: number) {
  const text = value.trim();
  if (!/^\d{1,7}$/.test(text)) return null;
  const n = Number(text);
  return n >= min && n <= 1_000_000 ? n : null;
}

export function parseAgeNs(value: string, maxSeconds: number) {
  const text = value.trim();
  if (!/^\d{1,6}(?:\.\d{1,9})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  const ns = BigInt(whole + fraction.padEnd(9, '0'));
  return ns > 0n && ns <= BigInt(maxSeconds) * 1_000_000_000n
    ? Number(ns)
    : null;
}

export function validRiskAmounts(
  profile: Pick<
    RiskLimits,
    | 'max_order_notional'
    | 'max_symbol_notional'
    | 'max_symbol_weight'
    | 'max_gross_exposure'
    | 'max_daily_buy_notional'
    | 'max_daily_loss'
    | 'max_drawdown_bps'
  >,
) {
  const positive = (text: string) =>
    (allocationDecimal(text)?.units ?? 0n) > 0n;
  return (
    positive(profile.max_order_notional) &&
    positive(profile.max_gross_exposure) &&
    positive(profile.max_drawdown_bps) &&
    compareDecimals(profile.max_drawdown_bps, '10000') !== 1 &&
    !!allocationDecimal(profile.max_daily_buy_notional) &&
    !!allocationDecimal(profile.max_daily_loss) &&
    (profile.max_symbol_notional != null ||
      profile.max_symbol_weight != null) &&
    (profile.max_symbol_notional == null ||
      positive(profile.max_symbol_notional)) &&
    (profile.max_symbol_weight == null ||
      (positive(profile.max_symbol_weight) &&
        compareDecimals(profile.max_symbol_weight, '1') !== 1))
  );
}

function effectiveSymbolCap(profile: RiskLimits, capital: FixedDecimal) {
  const limits = [profile.max_gross_exposure];
  if (profile.max_symbol_notional != null)
    limits.push(profile.max_symbol_notional);
  if (profile.max_symbol_weight != null) {
    const weighted = decimalMultiply(
      capital,
      fixedDecimal(profile.max_symbol_weight)!,
    );
    limits.push(
      fixedText(floorToStep(weighted, { units: 1n, places: 32 }), true),
    );
  }
  return limits.reduce((a, b) => (compareDecimals(a, b) === 1 ? b : a));
}

export function evaluateParentChildDominance(
  parent: RiskLimits | null | undefined,
  child: RiskLimits,
  childAllocatedCapital?: string | null,
  verifiedCapital?: string | null,
): string[] {
  const violations: string[] = [];
  const allocated = allocationDecimal(childAllocatedCapital ?? '');
  const verified = allocationDecimal(verifiedCapital ?? '');
  if (!allocated || !verified || !parent)
    violations.push('缺少两级本金或父级风控，无法完成核验');
  if (!validRiskAmounts(child) || (parent && !validRiskAmounts(parent))) {
    violations.push('风控金额或权重无效，无法完成核验');
    return violations;
  }
  const rules = [
    ['单笔委托上限', 'max_order_notional'],
    ['总敞口上限', 'max_gross_exposure'],
    ['单标的限额', 'max_symbol_notional'],
    ['日内买入额度', 'max_daily_buy_notional'],
    ['日亏损熔断线', 'max_daily_loss'],
    ['回撤熔断阈值(bps)', 'max_drawdown_bps'],
    ['单标的权重', 'max_symbol_weight'],
  ] as const;
  for (const [label, field] of rules) {
    const limit = child[field];
    const parentLimit = parent?.[field];
    if (limit == null) continue;
    if (
      field !== 'max_drawdown_bps' &&
      field !== 'max_symbol_weight' &&
      allocated &&
      compareDecimals(limit, childAllocatedCapital!) === 1
    )
      violations.push(
        '子账户' +
          label +
          '超出子账户已分配本金（' +
          childAllocatedCapital +
          '）',
      );
    if (parentLimit != null && compareDecimals(limit, parentLimit) === 1)
      violations.push(
        '子级' + label + '不得放宽父级实体限额（' + parentLimit + '）',
      );
  }
  if (!parent) return violations;
  if (verified && allocated) {
    const childCap = effectiveSymbolCap(child, allocated);
    const parentCap = effectiveSymbolCap(parent, verified);
    if (compareDecimals(childCap, parentCap) === 1)
      violations.push(
        '子级有效单标的上限（' + childCap + '）超过父级（' + parentCap + '）',
      );
    if (compareDecimals(childCap, childAllocatedCapital!) === 1)
      violations.push('子级有效单标的上限超出分配本金');
  }
  for (const [label, field] of [
    ['日内委托笔数', 'max_daily_orders'],
    ['行情时效上限', 'max_quote_age_ns'],
    ['信号时效上限', 'max_signal_age_ns'],
  ] as const) {
    if (
      !Number.isSafeInteger(child[field]) ||
      !Number.isSafeInteger(parent[field])
    )
      violations.push(label + '缺失，无法核验');
    else if (child[field] > parent[field])
      violations.push('子级' + label + '不得超过父级限额');
  }
  if (parent.emergency_disabled && !child.emergency_disabled)
    violations.push('子级不得放宽父级紧急停用约束');
  return violations;
}

export type FormattedBucketRow = {
  key: AttributionBucketKey;
  label: string;
  countsTowardRealizedPnl: boolean;
  isComplete: boolean;
  completenessBadge: string;
  unknownReasonsText: string[];
  eventCount: number;
  filledEventCount: number;
  totalFilledSharesAbs: number;
  realizedDisplay: string;
  unrealizedDisplay: string;
  feesDisplay: string;
};

/**
 * Formats the 5 attribution buckets strictly isolating:
 * 1) signal_hypothetical (never counted as realized return!)
 * 2) backtest
 * 3) simulation
 * 4) paper
 * 5) live
 * Marks any missing fee, missing quote, or incomplete reconciliation as '未知'.
 */
export function formatFiveBucketAttribution(
  attribution: DomainAttributionBreakdown,
  currency: string,
): FormattedBucketRow[] {
  return BUCKET_ORDER.map((key) => {
    const b = attribution[key];
    const isHypothetical =
      key === 'signal_hypothetical' || b.completeness_status === 'hypothetical';
    const isUnknown =
      !isHypothetical &&
      (b.completeness_status !== 'complete' || b.unknown_reasons.length > 0);
    const reasons = b.unknown_reasons.map((r) => UNKNOWN_REASON_LABELS[r] ?? r);

    let realizedDisplay: string;
    if (isHypothetical) {
      realizedDisplay = '不计入已实现（仅假设信号）';
    } else if (isUnknown || b.net_realized_pnl == null) {
      realizedDisplay = '未知';
    } else {
      realizedDisplay = `${b.net_realized_pnl} ${currency}`;
    }

    const unrealizedDisplay = isHypothetical
      ? '不适用'
      : b.unrealized_pnl != null && !isUnknown
        ? `${b.unrealized_pnl} ${currency}`
        : b.unrealized_pnl != null
          ? `${b.unrealized_pnl} ${currency}（待核）`
          : '未知';

    const feesDisplay = isHypothetical
      ? '不适用'
      : isUnknown || b.known_fees == null
        ? '未知'
        : `${b.known_fees} ${currency}`;

    return {
      key,
      label: BUCKET_LABELS[key],
      countsTowardRealizedPnl: !isHypothetical && b.counts_toward_realized_pnl,
      isComplete: !isUnknown,
      completenessBadge: isHypothetical
        ? '假设信号隔离'
        : isUnknown
          ? '未知'
          : '已核验完备',
      unknownReasonsText: reasons,
      eventCount: b.event_count,
      filledEventCount: b.filled_event_count,
      totalFilledSharesAbs: b.total_filled_shares_abs,
      realizedDisplay,
      unrealizedDisplay,
      feesDisplay,
    };
  });
}

export type ViewingTargetSpec = {
  entityId: string;
  subAccountId: string;
  strategyVersion: string;
  symbol: string;
  fromDate: string;
  toDate: string;
};

export type SavedViewingPreset = {
  id: string;
  name: string;
  target: ViewingTargetSpec;
};

export const VIEWING_PRESETS_STORAGE_KEY =
  'fertile.subaccount.viewing-presets.v1';

export type TimelineAnnotationKind =
  | 'signal_hold'
  | 'signal_open'
  | 'signal_close'
  | 'risk_block'
  | 'open_order'
  | 'fill';

export type TimelineAnnotation = {
  id: string;
  kind: TimelineAnnotationKind;
  kindLabel: string;
  atMs: number;
  isoTime: string;
  entityId: string;
  environment: string;
  currency: string;
  subAccountId: string;
  strategyVersion: string | null;
  symbol: string;
  side: string;
  quantityText: string;
  priceText: string | null;
  feeText: string;
  slippageText: string;
  pnlText: string;
  riskRuleVersion: string;
  blockReason: string | null;
  trackingId: string;
  inputSummary: string;
  chartX: number;
  chartY: number;
};

export function hasKnownFee(fill: DomainApportionedFill): boolean {
  return (
    fill.broker_fee != null &&
    (fill.fee_status === 'complete' || fill.fee_status === 'known')
  );
}

function nsToMs(ns: number | string): number {
  return Number(BigInt(ns) / 1_000_000n);
}

function inDateRange(atMs: number, fromDate: string, toDate: string): boolean {
  if (fromDate) {
    const startMs = Date.parse(`${fromDate}T00:00:00Z`);
    if (!Number.isNaN(startMs) && atMs < startMs) return false;
  }
  if (toDate) {
    const endMs = Date.parse(`${toDate}T23:59:59.999Z`);
    if (!Number.isNaN(endMs) && atMs > endMs) return false;
  }
  return true;
}

export type ProjectedViewingSummary = {
  target: ViewingTargetSpec;
  entityId: string;
  environment: string;
  currency: string;
  scopeLabel: string;
  navText: string;
  allocatedOrVerifiedText: string;
  availableCashText: string;
  reservedCashText: string;
  realizedPnlText: string;
  unrealizedPnlText: string;
  feesPaidText: string;
  drawdownBpsText: string;
  capitalTransferNote: string;
  bucketNote: string | null;
  buckets: FormattedBucketRow[];
  annotations: TimelineAnnotation[];
  availableSubAccounts: string[];
  availableStrategies: string[];
  availableSymbols: string[];
};

/**
 * Pure read-only projection of an EntityAccountDetail for an independently
 * selected ViewingTargetSpec. Never mutates or couples with execution targets!
 */
export function projectDetailForViewingTarget(
  detail: DomainEntityDetail,
  target: ViewingTargetSpec,
): ProjectedViewingSummary {
  const { entity } = detail;
  const currency = entity.currency;
  const parentRuleLabel = entity.risk_profile
    ? `${entity.risk_profile.risk_profile_id}@v${entity.risk_profile.version} (${entity.risk_profile.digest.slice(0, 12)})`
    : '父级未绑定';

  const subMap = new Map(entity.sub_accounts.map((s) => [s.sub_account_id, s]));

  const availableSubAccounts = entity.sub_accounts.map((s) => s.sub_account_id);
  const strategySet = new Set<string>();
  const symbolSet = new Set<string>();
  for (const s of entity.sub_accounts) {
    if (s.strategy_version_ref) strategySet.add(s.strategy_version_ref);
    if (s.latest_signal?.symbol) symbolSet.add(s.latest_signal.symbol);
    for (const p of s.positions) symbolSet.add(p.symbol);
  }
  for (const o of detail.open_orders) {
    symbolSet.add(o.symbol);
    for (const c of o.children) {
      if (c.strategy_version_ref) strategySet.add(c.strategy_version_ref);
    }
  }
  for (const f of detail.recent_fills) symbolSet.add(f.symbol);
  for (const b of detail.risk_block_history) symbolSet.add(b.symbol);
  for (const sym of Object.keys(
    entity.reconciliation.external_unassigned_positions,
  )) {
    symbolSet.add(sym);
  }

  const removedSub =
    target.subAccountId &&
    target.subAccountId !== EXTERNAL_UNASSIGNED_KEY &&
    !subMap.has(target.subAccountId);
  const removedStrategy =
    target.strategyVersion && !strategySet.has(target.strategyVersion);
  const removedSymbol = target.symbol && !symbolSet.has(target.symbol);
  if (removedSub) {
    target = { ...target, subAccountId: '', strategyVersion: '', symbol: '' };
  } else if (removedStrategy || removedSymbol) {
    target = {
      ...target,
      strategyVersion: removedStrategy ? '' : target.strategyVersion,
      symbol: removedSymbol ? '' : target.symbol,
    };
  }

  const chosenSub =
    target.subAccountId && target.subAccountId !== EXTERNAL_UNASSIGNED_KEY
      ? subMap.get(target.subAccountId)
      : undefined;
  const isExternal = target.subAccountId === EXTERNAL_UNASSIGNED_KEY;

  const matchesScope = (
    subId: string | null | undefined,
    strat: string | null | undefined,
    sym: string,
    atMs: number,
  ) => {
    if (isExternal) {
      if (subId && subId !== 'external_unassigned') return false;
    } else if (target.subAccountId && subId !== target.subAccountId) {
      return false;
    }
    if (target.strategyVersion && strat !== target.strategyVersion) {
      return false;
    }
    if (target.symbol && sym !== target.symbol) {
      return false;
    }
    return inDateRange(atMs, target.fromDate, target.toDate);
  };

  const rawEvents: Omit<TimelineAnnotation, 'chartX' | 'chartY'>[] = [];

  // 1) Open/close signals (hypothetical — never counted as realized PnL!)
  for (const sub of entity.sub_accounts) {
    const sig = sub.latest_signal;
    if (!sig) continue;
    const atMs = nsToMs(sig.signal_ts_ns);
    if (
      !matchesScope(
        sub.sub_account_id,
        sub.strategy_version_ref,
        sig.symbol,
        atMs,
      )
    ) {
      continue;
    }
    const hold =
      sig.delta_shares === 0 && sig.target_shares === sig.active_held_shares;
    const isOpen =
      (sig.delta_shares >= 0 && sig.target_shares >= sig.active_held_shares) ||
      (sig.active_held_shares === 0 && sig.target_shares !== 0);
    const kind: TimelineAnnotationKind = hold
      ? 'signal_hold'
      : isOpen
        ? 'signal_open'
        : 'signal_close';
    const childRule = sub.risk_profile
      ? `${sub.risk_profile.risk_profile_id}@v${sub.risk_profile.version} (${sub.risk_profile.digest.slice(0, 12)})`
      : parentRuleLabel;
    rawEvents.push({
      id: `sig-${sub.sub_account_id}-${sig.cycle_id}`,
      kind,
      kindLabel: hold ? '持仓不变' : isOpen ? '开仓/调增信号' : '平仓/调减信号',
      atMs,
      isoTime: new Date(atMs).toISOString(),
      entityId: entity.account_id,
      environment: entity.environment,
      currency,
      subAccountId: sub.sub_account_id,
      strategyVersion: sub.strategy_version_ref ?? null,
      symbol: sig.symbol,
      side: hold ? 'HOLD' : sig.delta_shares >= 0 ? 'BUY' : 'SELL',
      quantityText: hold
        ? `保持 ${sig.active_held_shares} 股`
        : `${sig.delta_shares >= 0 ? '+' : ''}${sig.delta_shares} 股（目标 ${sig.target_shares} / 现持 ${sig.active_held_shares}）`,
      priceText: sig.reference_price ?? null,
      feeText: '未成交（0 计入已实现）',
      slippageText: '不适用',
      pnlText: '信号假设桶（不计入已实现收益）',
      riskRuleVersion: childRule,
      blockReason: null,
      trackingId: sig.cycle_id,
      inputSummary: `周期 ${sig.cycle_id} · 目标仓位 ${sig.target_shares} · 变动 ${sig.delta_shares}`,
    });
  }

  // 2) Pre-order risk interceptions
  detail.risk_block_history.forEach((blk, idx) => {
    const atMs = nsToMs(blk.at_ns);
    const sub = subMap.get(blk.sub_account_id);
    const strat = sub?.strategy_version_ref ?? null;
    if (!matchesScope(blk.sub_account_id, strat, blk.symbol, atMs)) return;
    const ruleLabel =
      blk.source === 'entity' || blk.source === 'parent'
        ? parentRuleLabel
        : sub?.risk_profile
          ? `${sub.risk_profile.risk_profile_id}@v${sub.risk_profile.version} (${sub.risk_profile.digest.slice(0, 12)})`
          : parentRuleLabel;
    const latestRefPrice =
      sub?.latest_signal?.symbol === blk.symbol
        ? (sub.latest_signal.reference_price ?? null)
        : null;
    rawEvents.push({
      id: `blk-${blk.tracking_id ?? idx}-${blk.at_ns}`,
      kind: 'risk_block',
      kindLabel: '事前风控拦截',
      atMs,
      isoTime: new Date(atMs).toISOString(),
      entityId: entity.account_id,
      environment: entity.environment,
      currency,
      subAccountId: blk.sub_account_id,
      strategyVersion: strat,
      symbol: blk.symbol,
      side: blk.side,
      quantityText: `${blk.quantity}`,
      priceText: latestRefPrice,
      feeText: '已拦截未送单',
      slippageText: '未送单',
      pnlText: '未成交（不计入已实现收益）',
      riskRuleVersion: `${blk.source} · ${ruleLabel}`,
      blockReason: blk.reason,
      trackingId: blk.tracking_id ?? `block-${idx}`,
      inputSummary: `${blk.side} ${blk.quantity} ${blk.symbol} · 决策 ${blk.decision}`,
    });
  });

  // 3) In-flight coordinated orders
  for (const ord of detail.open_orders) {
    const atMs = nsToMs(ord.updated_ns || ord.created_ns);
    const matchingLegs = ord.children.filter((leg) =>
      matchesScope(
        leg.sub_account_id,
        leg.strategy_version_ref ??
          subMap.get(leg.sub_account_id)?.strategy_version_ref,
        ord.symbol,
        atMs,
      ),
    );
    if (
      matchingLegs.length === 0 &&
      (target.subAccountId || target.strategyVersion)
    ) {
      continue;
    }
    if (!inDateRange(atMs, target.fromDate, target.toDate)) continue;
    if (target.symbol && ord.symbol !== target.symbol) continue;

    const subLabel =
      matchingLegs.length === 1
        ? matchingLegs[0].sub_account_id
        : ord.children.map((c) => c.sub_account_id).join(', ') ||
          entity.account_id;
    const stratLabel =
      matchingLegs[0]?.strategy_version_ref ??
      subMap.get(matchingLegs[0]?.sub_account_id ?? '')?.strategy_version_ref ??
      null;
    rawEvents.push({
      id: `ord-${ord.parent_tracking_id}`,
      kind: 'open_order',
      kindLabel: '在途委托',
      atMs,
      isoTime: new Date(atMs).toISOString(),
      entityId: entity.account_id,
      environment: entity.environment,
      currency,
      subAccountId: subLabel,
      strategyVersion: stratLabel,
      symbol: ord.symbol,
      side: ord.side,
      quantityText: `已成 ${ord.filled_quantity} / 委托 ${ord.total_quantity}`,
      priceText: ord.limit_price,
      feeText: `${ord.total_broker_fee} ${currency}`,
      slippageText: '在途待结',
      pnlText: '在途未平仓',
      riskRuleVersion: parentRuleLabel,
      blockReason: null,
      trackingId: ord.parent_tracking_id,
      inputSummary: `母单 ${ord.parent_tracking_id} · 状态 ${ord.status} · 限价 ${ord.limit_price}`,
    });
  }

  // 4) Actual apportioned fills & slippage / fee / PnL provenance
  for (const fill of detail.recent_fills) {
    const atMs = fill.at_ms;
    if (!inDateRange(atMs, target.fromDate, target.toDate)) continue;
    if (target.symbol && fill.symbol !== target.symbol) continue;

    const external = fill.attribution_source === 'external_unassigned';
    if (isExternal && !external) continue;
    // Only an exact order and leg can establish the historical strategy.
    // The current binding and latest same-symbol signal can postdate a fill.
    const order = detail.open_orders.find(
      (o) =>
        o.parent_tracking_id === fill.parent_tracking_id &&
        o.symbol === fill.symbol &&
        o.side.toLowerCase() === fill.side.toLowerCase(),
    );
    for (const allocation of fill.allocations.length && !external
      ? fill.allocations
      : [null]) {
      if (
        target.subAccountId &&
        !isExternal &&
        allocation?.sub_account_id !== target.subAccountId
      )
        continue;
      const leg = order?.children.find(
        (c) =>
          c.child_tracking_id === allocation?.child_tracking_id &&
          c.sub_account_id === allocation?.sub_account_id,
      );
      const strat = leg?.strategy_version_ref ?? null;
      if (target.strategyVersion && strat !== target.strategyVersion) continue;
      const sub = allocation
        ? subMap.get(allocation.sub_account_id)
        : undefined;
      const feeKnown = hasKnownFee(fill);
      const amount = allocation
        ? sumExactDecimals([allocation.apportioned_fee])
        : fill.broker_fee;
      const feeText =
        feeKnown && amount != null
          ? `${amount} ${currency}`
          : '未知（缺佣金回报）';
      const signal = sub?.latest_signal;
      const refPrice =
        leg &&
        signal &&
        signal.cycle_id === order?.cycle_id &&
        signal.symbol === fill.symbol &&
        BigInt(signal.signal_ts_ns) <= BigInt(atMs) * 1_000_000n
          ? signal.reference_price
          : null;
      let slippageText = '未知（缺基准参考价）';
      if (refPrice) {
        const diff =
          fill.side.toUpperCase() === 'BUY'
            ? subtractExactDecimals(fill.fill_price, refPrice)
            : subtractExactDecimals(refPrice, fill.fill_price);
        if (diff !== null) {
          slippageText = `${diff} ${currency}/股`;
        }
      }

      const pnlText = external
        ? '外部未归属手工成交（隔离不混入策略归因）'
        : !feeKnown
          ? '未知（手续费未完备）'
          : '未知（缺逐笔盈亏）';
      const trackingId =
        allocation?.child_tracking_id ??
        fill.parent_tracking_id ??
        fill.broker_fill_id;
      const sharesCount = allocation?.filled_shares ?? fill.filled_quantity;
      rawEvents.push({
        id: `fill-${fill.broker_fill_id}-${trackingId}`,
        kind: 'fill',
        kindLabel:
          fill.attribution_source === 'external_unassigned'
            ? '外部手工成交'
            : '实际成交',
        atMs,
        isoTime: new Date(atMs).toISOString(),
        entityId: entity.account_id,
        environment: entity.environment,
        currency,
        subAccountId: allocation?.sub_account_id ?? fill.attribution_source,
        strategyVersion: strat,
        symbol: fill.symbol,
        side: fill.side,
        quantityText: `${sharesCount}`,
        priceText: fill.fill_price,
        feeText,
        slippageText,
        pnlText,
        riskRuleVersion: '未知（缺成交时规则快照）',
        blockReason: null,
        trackingId,
        inputSummary: `成交号 ${fill.broker_fill_id} · ${fill.side} ${sharesCount} @ ${fill.fill_price} · 归属 ${fill.attribution_source}`,
      });
    }
  }
  rawEvents.sort((a, b) => a.atMs - b.atMs || a.id.localeCompare(b.id));

  // Compute exact BigInt price range for chart Y coordinates
  const parsedPrices = rawEvents.map((e) =>
    e.priceText ? fixedDecimal(e.priceText) : null,
  );
  let minPrice: FixedDecimal | null = null;
  let maxPrice: FixedDecimal | null = null;
  for (const p of parsedPrices) {
    if (!p) continue;
    if (!minPrice || decimalSubtract(p, minPrice).units < 0n) minPrice = p;
    if (!maxPrice || decimalSubtract(p, maxPrice).units > 0n) maxPrice = p;
  }
  const span =
    minPrice && maxPrice ? decimalSubtract(maxPrice, minPrice) : null;

  const annotations: TimelineAnnotation[] = rawEvents.map((ev, index) => {
    const x =
      rawEvents.length <= 1
        ? 500
        : Math.round((index / (rawEvents.length - 1)) * 920) + 40;
    const p = parsedPrices[index];
    let y = ev.kind === 'risk_block' ? 18 : 50;
    if (p && minPrice && span && span.units > 0n) {
      const ratio = decimalDivide(decimalSubtract(p, minPrice), span, 4);
      // Sole numeric conversion is the normalized [14..86] SVG drawing coordinate.
      y = ratio ? 86 - Math.round(Number(ratio.units) * 0.0072) : 50;
    }
    return { ...ev, chartX: x, chartY: y };
  });

  const tree = summarizeEntityCapitalTree(entity);
  let scopeLabel = `实体账户 ${entity.account_id}（全部归属 + 外部隔离）`;
  let navText =
    entity.equity == null
      ? '未知（缺估值行情）'
      : `${entity.equity} ${currency}`;
  let allocatedOrVerifiedText = `已核验本金 ${entity.verified_capital} ${currency}（已分配 ${entity.allocated_capital} / 未分配 ${entity.unallocated_cash}）`;
  let availableCashText = `${entity.entity_cash} ${currency}`;
  let reservedCashText = `${entity.reserved_cash} ${currency}`;
  const reconReasonText = entity.reconciliation.reason
    ? formatReconciliationReason(entity.reconciliation.reason)
    : '存在偏差';
  let realizedPnlText = !entity.reconciliation.clean
    ? `未知（对账未完备：${reconReasonText}）`
    : `${entity.realized_pnl} ${currency}`;
  let unrealizedPnlText =
    entity.unrealized_pnl != null
      ? `${entity.unrealized_pnl} ${currency}`
      : '未知（缺估值行情）';
  let feesPaidText = `${entity.fees_paid} ${currency}`;
  let drawdownBpsText =
    entity.risk_utilization.current_drawdown_bps == null
      ? '未知'
      : `${entity.risk_utilization.current_drawdown_bps} bps`;
  let capitalTransferNote = `未分配留存 ${entity.unallocated_cash} ${currency} · 外部手工及未归属 ${tree.externalUnassignedTotal} ${currency}（资金划转不计入投资收益）`;

  if (isExternal) {
    scopeLabel = `${entity.account_id} · 外部手工交易及未归属余额`;
    navText = `${tree.externalUnassignedTotal} ${currency}`;
    allocatedOrVerifiedText = `外部未归属总额 ${tree.externalUnassignedTotal} ${currency}`;
    availableCashText = `${tree.externalUnassignedCash} ${currency}`;
    reservedCashText = `0 ${currency}`;
    realizedPnlText = '隔离单列（不混入策略收益）';
    unrealizedPnlText = '未知';
    feesPaidText = '外部台账隔离';
    drawdownBpsText = '—';
    capitalTransferNote = entity.reconciliation.external_quarantined
      ? `隔离标的：${entity.reconciliation.quarantined_symbols.join(', ') || '有'}`
      : '当前无隔离冲突标的';
  } else if (chosenSub) {
    scopeLabel = `${entity.account_id} / 虚拟子账户 ${chosenSub.sub_account_id}`;
    navText =
      chosenSub.equity == null
        ? '未知（缺估值行情）'
        : `${chosenSub.equity} ${currency}`;
    allocatedOrVerifiedText = `分配本金 ${chosenSub.allocated_capital} ${currency}`;
    availableCashText = `${chosenSub.available_cash} ${currency}`;
    reservedCashText = `${chosenSub.reserved_cash} ${currency}`;
    realizedPnlText = `${chosenSub.realized_pnl} ${currency}`;
    unrealizedPnlText =
      chosenSub.unrealized_pnl != null
        ? `${chosenSub.unrealized_pnl} ${currency}`
        : '未知（缺估值行情）';
    feesPaidText = `${chosenSub.fees_paid} ${currency}`;
    drawdownBpsText =
      chosenSub.risk_utilization.current_drawdown_bps == null
        ? '未知'
        : `${chosenSub.risk_utilization.current_drawdown_bps} bps`;
    capitalTransferNote = `分配本金调整计为资金划转，不计入策略已实现收益（持仓成本 ${chosenSub.cost_basis} ${currency}）`;
  }

  const filtered =
    target.subAccountId ||
    target.strategyVersion ||
    target.symbol ||
    target.fromDate ||
    target.toDate;
  if (removedSub) scopeLabel += '（原子账户已移除，已清空对象筛选）';
  else if (removedStrategy || removedSymbol) {
    const fields = [removedStrategy && '策略版本', removedSymbol && '标的']
      .filter(Boolean)
      .join('、');
    scopeLabel += `（已清空失效筛选：${fields}）`;
  }
  return {
    target,
    entityId: entity.account_id,
    environment: entity.environment,
    currency,
    scopeLabel,
    navText,
    allocatedOrVerifiedText,
    availableCashText,
    reservedCashText,
    realizedPnlText,
    unrealizedPnlText,
    feesPaidText,
    drawdownBpsText,
    capitalTransferNote,
    bucketNote: filtered
      ? '五桶归因仅提供实体整户合计，当前筛选暂无分项数据。'
      : null,
    buckets: filtered
      ? []
      : formatFiveBucketAttribution(detail.attribution, currency),
    annotations,
    availableSubAccounts,
    availableStrategies: [...strategySet].sort(),
    availableSymbols: [...symbolSet].sort(),
  };
}

export const BROKER_VALUATION_FRESHNESS_LABELS: Record<
  DomainBrokerValuationFreshness,
  string
> = {
  fresh: '新鲜',
  stale: '已过期',
  missing: '缺失',
};

export const BROKER_ACCOUNT_TYPE_LABELS: Record<'cash' | 'margin', string> = {
  cash: '现金账户（Cash）',
  margin: '保证金账户（Margin）',
};

export const BROKER_VALUATION_FIELD_LABELS: Record<string, string> = {
  net_liquidation: '净清算价值（NetLiquidation）',
  cash_balance: '券商现金（TotalCashValue）',
  total_cash_value: '券商现金（TotalCashValue）',
  settled_cash: '已结算现金（SettledCash）',
  available_funds: '可用资金（AvailableFunds）',
  excess_liquidity: '剩余流动性（ExcessLiquidity）',
  unrealized_pnl: '未实现盈亏（UnrealizedPnL）',
  base_currency: '基币',
  currency: '基币',
  account_type: '账户性质',
  as_of_ms: '快照时间',
  position_count: '持仓数',
  open_order_count: '未结委托数',
};

export const INITIAL_FUNDING_REASON_LABELS: Record<string, string> = {
  account_type_not_cash:
    '保证金（Margin）账户不符合美元现金建账条件（当前建账规则仅支持 USD 现金账户自动核验初始本金）',
  snapshot_missing: '尚未收到券商账户快照（快照缺失），无法核验初始资金',
  snapshot_incomplete: '券商账户快照字段不全（快照不全），无法核验初始资金',
  snapshot_stale:
    '券商账户快照已过期（快照过期），请等待新鲜快照后再核验初始资金',
  non_usd_base_currency: '账户基币非美元（USD），不符合当前美元现金建账条件',
  zero_cash_balance: '券商现金余额为零，暂无可核验的策略初始本金',
  existing_positions_present:
    '账户接入时已有存量持仓，不符合纯现金初始建账核验条件',
  open_orders_present:
    '账户接入时存在未结委托，请先结清或人工核对后再核验初始资金',
};

export const INTERNAL_TREE_STATUS_LABELS: Record<
  DomainInternalTreeStatus,
  string
> = {
  balanced: '内部资金树平衡',
  zero_capital_placeholder: '零本金占位（内部账本守恒）',
  imbalanced: '内部资金树失衡',
};

export const BROKER_RECONCILIATION_STATUS_LABELS: Record<
  DomainBrokerReconciliationStatus,
  string
> = {
  reconciled: '已与券商对账',
  unverified_funding: '待核验初始资金，未与券商完成执行对账',
  pending_broker_snapshot: '等待券商快照，尚未完成券商对账',
  stale_broker_snapshot: '券商快照已过期，暂停券商对账确认',
  discrepancy: '与券商存在账本差异',
  quarantined: '含外部持仓隔离，待核对券商账本',
};

export function formatMsDurationExact(ms: number): string | null {
  if (!Number.isFinite(ms) || ms < 0) return null;
  const big = BigInt(Math.trunc(ms));
  if (big % 1000n === 0n) {
    return `${(big / 1000n).toString()} 秒`;
  }
  return `${fixedText({ units: big, places: 3 }, true)} 秒`;
}

export type ExactBrokerMoneyReading = {
  text: string | null;
  sign: -1 | 0 | 1 | null;
  state: DomainBrokerValuationFreshness;
  isZero: boolean;
  isNegative: boolean;
};

const MISSING_MONEY_READING: ExactBrokerMoneyReading = {
  text: null,
  sign: null,
  state: 'missing',
  isZero: false,
  isNegative: false,
};

function readExactBrokerMoney(
  raw: string | null | undefined,
  freshness: DomainBrokerValuationFreshness,
): ExactBrokerMoneyReading {
  if (freshness === 'missing' || raw == null) return MISSING_MONEY_READING;
  const trimmed = raw.trim();
  const parsed = fixedDecimal(trimmed);
  if (!parsed) return MISSING_MONEY_READING;
  const sign: -1 | 0 | 1 = parsed.units === 0n ? 0 : parsed.units < 0n ? -1 : 1;
  return {
    text: trimmed,
    sign,
    state: freshness === 'stale' ? 'stale' : 'fresh',
    isZero: sign === 0,
    isNegative: sign === -1,
  };
}

export type BrokerValuationSummary = {
  present: boolean;
  freshness: DomainBrokerValuationFreshness;
  freshnessLabel: string;
  freshnessBadgeState: 'ready' | 'stale' | 'error';
  complete: boolean;
  missingFields: Array<{ key: string; label: string }>;
  accountType: 'cash' | 'margin' | null;
  accountTypeLabel: string;
  baseCurrency: string | null;
  baseCurrencyText: string;
  amountUnit: string;
  asOfMs: number | null;
  maxAgeText: string | null;
  netLiquidation: ExactBrokerMoneyReading;
  cashBalance: ExactBrokerMoneyReading;
  settledCash: ExactBrokerMoneyReading;
  availableFunds: ExactBrokerMoneyReading;
  excessLiquidity: ExactBrokerMoneyReading;
  unrealizedPnl: ExactBrokerMoneyReading;
  positionCount: number | null;
  openOrderCount: number | null;
};

/**
 * Pure read-only projection of IBKR broker valuation and liquidity fields.
 * Uses exact BigInt decimal parsing (zero floating-point arithmetic), preserves
 * negative values and genuine zero separately from missing/stale snapshots, and
 * never feeds into strategy allocatable verified_capital.
 */
export function summarizeBrokerValuation(
  valuation: DomainBrokerValuation | null | undefined,
): BrokerValuationSummary {
  if (!valuation) {
    return {
      present: false,
      freshness: 'missing',
      freshnessLabel: BROKER_VALUATION_FRESHNESS_LABELS.missing,
      freshnessBadgeState: 'error',
      complete: false,
      missingFields: [],
      accountType: null,
      accountTypeLabel: '性质待核实',
      baseCurrency: null,
      baseCurrencyText: '缺失',
      amountUnit: '',
      asOfMs: null,
      maxAgeText: null,
      netLiquidation: MISSING_MONEY_READING,
      cashBalance: MISSING_MONEY_READING,
      settledCash: MISSING_MONEY_READING,
      availableFunds: MISSING_MONEY_READING,
      excessLiquidity: MISSING_MONEY_READING,
      unrealizedPnl: MISSING_MONEY_READING,
      positionCount: null,
      openOrderCount: null,
    };
  }

  const freshness: DomainBrokerValuationFreshness =
    valuation.freshness === 'fresh' ||
    valuation.freshness === 'stale' ||
    valuation.freshness === 'missing'
      ? valuation.freshness
      : 'missing';
  const accountType =
    valuation.account_type === 'cash' || valuation.account_type === 'margin'
      ? valuation.account_type
      : null;
  const baseCurrency = valuation.base_currency?.trim() || null;

  return {
    present: true,
    freshness,
    freshnessLabel: BROKER_VALUATION_FRESHNESS_LABELS[freshness],
    freshnessBadgeState:
      freshness === 'fresh'
        ? 'ready'
        : freshness === 'stale'
          ? 'stale'
          : 'error',
    complete: valuation.complete,
    missingFields: (valuation.missing_fields ?? []).map((key) => ({
      key,
      label: BROKER_VALUATION_FIELD_LABELS[key] ?? key,
    })),
    accountType,
    accountTypeLabel: accountType
      ? BROKER_ACCOUNT_TYPE_LABELS[accountType]
      : '性质待核实',
    baseCurrency,
    baseCurrencyText: baseCurrency ?? '缺失',
    amountUnit: baseCurrency ?? '',
    asOfMs:
      typeof valuation.as_of_ms === 'number' &&
      Number.isFinite(valuation.as_of_ms)
        ? valuation.as_of_ms
        : null,
    maxAgeText: formatMsDurationExact(valuation.max_age_ms),
    netLiquidation: readExactBrokerMoney(valuation.net_liquidation, freshness),
    cashBalance: readExactBrokerMoney(valuation.cash_balance, freshness),
    settledCash: readExactBrokerMoney(valuation.settled_cash, freshness),
    availableFunds: readExactBrokerMoney(valuation.available_funds, freshness),
    excessLiquidity: readExactBrokerMoney(
      valuation.excess_liquidity,
      freshness,
    ),
    unrealizedPnl: readExactBrokerMoney(valuation.unrealized_pnl, freshness),
    positionCount:
      typeof valuation.position_count === 'number' &&
      Number.isInteger(valuation.position_count) &&
      valuation.position_count >= 0
        ? valuation.position_count
        : null,
    openOrderCount:
      typeof valuation.open_order_count === 'number' &&
      Number.isInteger(valuation.open_order_count) &&
      valuation.open_order_count >= 0
        ? valuation.open_order_count
        : null,
  };
}

export type InitialFundingSummary = {
  explicit: boolean;
  status: 'verified' | 'unverified';
  verified: boolean;
  statusLabel: '已核验' | '待核验';
  reasonCode: string | null;
  reasonLabel: string | null;
  serverMessage: string | null;
};

export function summarizeInitialFunding(
  entity: Pick<
    DomainEntityAccount,
    'initial_funding' | 'block_reasons' | 'verified_capital'
  >,
): InitialFundingSummary {
  const funding = entity.initial_funding;
  if (funding) {
    const verified = funding.verified && funding.status === 'verified';
    const reasonCode = funding.reason?.trim() || null;
    const serverMessage = funding.message?.trim() || null;
    const reasonLabel = reasonCode
      ? (INITIAL_FUNDING_REASON_LABELS[reasonCode] ??
        '初始资金尚未满足核验条件，请刷新核对券商快照')
      : !verified
        ? (serverMessage ?? '初始资金待核验')
        : null;
    return {
      explicit: true,
      status: verified ? 'verified' : 'unverified',
      verified,
      statusLabel: verified ? '已核验' : '待核验',
      reasonCode,
      reasonLabel,
      serverMessage,
    };
  }

  if (entity.block_reasons.includes('initial_funding_unverified')) {
    return {
      explicit: false,
      status: 'unverified',
      verified: false,
      statusLabel: '待核验',
      reasonCode: 'initial_funding_unverified',
      reasonLabel: '初始资金尚未核验，请核对建账核验条件与券商快照',
      serverMessage: null,
    };
  }

  const positiveCapital = compareDecimals(entity.verified_capital, '0') === 1;
  return {
    explicit: false,
    status: positiveCapital ? 'verified' : 'unverified',
    verified: positiveCapital,
    statusLabel: positiveCapital ? '已核验' : '待核验',
    reasonCode: null,
    reasonLabel: positiveCapital
      ? null
      : '当前已核验本金为 0，请核对建账核验条件与券商快照状态',
    serverMessage: null,
  };
}

export type DualReconciliationSummary = {
  internalTree: {
    status: DomainInternalTreeStatus;
    label: string;
    badgeState: 'ready' | 'stale' | 'error';
    detail: string;
  };
  broker: {
    status: DomainBrokerReconciliationStatus;
    reconciled: boolean;
    label: string;
    badgeState: 'ready' | 'stale' | 'error';
    detail: string | null;
  };
};

/**
 * Separates internal capital-tree conservation (including zero-capital
 * placeholder ledgers) from broker-side execution reconciliation so a
 * zero-capital placeholder is never mispresented as broker-reconciled.
 */
export function summarizeEntityReconciliation(
  entity: DomainEntityAccount,
  existingTree?: EntityCapitalTreeSummary,
): DualReconciliationSummary {
  const tree = existingTree ?? summarizeEntityCapitalTree(entity);
  const recon = entity.reconciliation;
  const localBalanced =
    tree.capitalPartitionBalanced &&
    tree.bookBalancesMatch &&
    recon.invariant_holds;

  let internalStatus: DomainInternalTreeStatus;
  if (!localBalanced || recon.internal_tree_status === 'imbalanced') {
    internalStatus = 'imbalanced';
  } else if (recon.internal_tree_status === 'zero_capital_placeholder') {
    internalStatus = 'zero_capital_placeholder';
  } else if (recon.internal_tree_status === 'balanced') {
    internalStatus = 'balanced';
  } else if (
    compareDecimals(entity.verified_capital, '0') === 0 &&
    (entity.initial_funding?.verified === false ||
      entity.block_reasons.includes('initial_funding_unverified'))
  ) {
    internalStatus = 'zero_capital_placeholder';
  } else {
    internalStatus = 'balanced';
  }

  const internalDetail =
    internalStatus === 'balanced'
      ? '子账户分配 + 未分配留存 = 实体核验本金（内部账本逐分对齐）'
      : internalStatus === 'zero_capital_placeholder'
        ? '仅表示内部零本金占位账本自洽，不代表已与券商完成执行对账'
        : `分配本金或内部账本不变量不一致，请核对。子账户分配合计 ${tree.childrenAllocatedSum} ${entity.currency}`;

  let brokerStatus: DomainBrokerReconciliationStatus;
  if (
    recon.broker_status === 'reconciled' ||
    recon.broker_status === 'unverified_funding' ||
    recon.broker_status === 'pending_broker_snapshot' ||
    recon.broker_status === 'stale_broker_snapshot' ||
    recon.broker_status === 'discrepancy' ||
    recon.broker_status === 'quarantined'
  ) {
    brokerStatus = recon.broker_status;
  } else if (recon.broker_reconciled === true) {
    brokerStatus = 'reconciled';
  } else if (recon.external_quarantined && !recon.clean) {
    brokerStatus = 'quarantined';
  } else if (
    entity.initial_funding?.verified === false ||
    entity.block_reasons.includes('initial_funding_unverified')
  ) {
    brokerStatus = 'unverified_funding';
  } else if (recon.clean && recon.invariant_holds) {
    brokerStatus = 'reconciled';
  } else {
    brokerStatus = 'discrepancy';
  }

  const brokerReconciled =
    brokerStatus === 'reconciled' && recon.broker_reconciled !== false;

  const rawReason = recon.reason?.trim() || null;

  return {
    internalTree: {
      status: internalStatus,
      label: INTERNAL_TREE_STATUS_LABELS[internalStatus],
      badgeState:
        internalStatus === 'balanced'
          ? 'ready'
          : internalStatus === 'zero_capital_placeholder'
            ? 'stale'
            : 'error',
      detail: internalDetail,
    },
    broker: {
      status: brokerStatus,
      reconciled: brokerReconciled,
      label: BROKER_RECONCILIATION_STATUS_LABELS[brokerStatus],
      badgeState: brokerReconciled
        ? 'ready'
        : brokerStatus === 'discrepancy' || brokerStatus === 'quarantined'
          ? 'error'
          : 'stale',
      detail: rawReason ? formatReconciliationReason(rawReason) : null,
    },
  };
}

export type BlockReasonActionKind =
  | 'setup_entity_risk'
  | 'setup_child_risk'
  | 'bind_strategy'
  | 'authorize_live';

export const BLOCK_REASON_LABELS: Record<string, string> = {
  live_authorization_expired:
    '旧短期实盘许可已过期，需重新核验并开启持久交易授权',
  live_authorization_account_changed:
    '绑定账号已变更，原交易授权已失效，请重新核验并开启授权',
  live_authorization_profile_changed:
    '账户风控已变更，原交易授权已失效，请重新核验并开启授权',
  reconcile_open_orders_required:
    '存在未决订单，需先完成持仓与订单对账后才可恢复委托',
  live_grant_not_armed: '实盘通道尚未开启交易授权',
  live_authorization_missing: '实盘交易授权缺失或已失效，请重新开启授权',
  initial_funding_unverified:
    '账户初始资金尚未核验（券商只读估值不计入策略可分配本金）',
  execution_disabled_default: '默认关闭新增委托，需显式确认后开启',
  execution_mode_signal_only: '当前仅运行信号模式，不发送新委托',
  stop_new_orders_active: '已开启停止新增委托（不会自动撤单或平仓）',
  entity_reconciliation_conflict: '账户尚未完成券商对账或存在账本差异',
  reconciliation_or_quarantine_block: '存在对账差异或外部持仓隔离，暂阻止新单',
  missing_parent_risk_profile: '尚未设置账户风控',
  missing_child_risk_profile: '尚未设置子账户风控',
  missing_strategy_binding: '尚未绑定已审核策略',
  strategy_switch_in_progress: '策略正在交接中，暂阻止新增委托',
  emergency_disabled: '风控已紧急停用',
  preflight_failed: '连接预检未通过，暂不能开启委托',
  broker_snapshot_missing: '缺少券商账户快照，暂无法核验状态',
  broker_snapshot_stale: '券商账户快照已过期，请刷新核对',
  external_quarantined: '存在外部未归属隔离持仓，暂阻止新单',
  sub_account_execution_disabled: '子账户委托开关已关闭',
  entity_execution_disabled: '实体账户委托开关已关闭',
};

const BLOCK_REASON_ACTIONS: Record<string, BlockReasonActionKind> = {
  missing_parent_risk_profile: 'setup_entity_risk',
  missing_child_risk_profile: 'setup_child_risk',
  missing_strategy_binding: 'bind_strategy',
  live_grant_not_armed: 'authorize_live',
  live_authorization_missing: 'authorize_live',
  live_authorization_expired: 'authorize_live',
  live_authorization_account_changed: 'authorize_live',
  live_authorization_profile_changed: 'authorize_live',
};

export function formatReconciliationReason(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '存在对账差异';
  if (Object.hasOwn(BLOCK_REASON_LABELS, trimmed)) {
    return BLOCK_REASON_LABELS[trimmed];
  }
  if (Object.hasOwn(INITIAL_FUNDING_REASON_LABELS, trimmed)) {
    return INITIAL_FUNDING_REASON_LABELS[trimmed];
  }
  if (/^[a-z][a-z0-9_.-]{2,}$/.test(trimmed)) {
    return '账本与券商状态尚未对齐，请刷新核对';
  }
  return trimmed;
}

export function formatBlockReason(code: string): {
  code: string;
  label: string;
  actionKind: BlockReasonActionKind | null;
} {
  const trimmed = code.trim();
  return {
    code: trimmed,
    label:
      BLOCK_REASON_LABELS[trimmed] ??
      '当前条件未满足，请刷新核对账户与风控状态',
    actionKind: BLOCK_REASON_ACTIONS[trimmed] ?? null,
  };
}

/**
 * Returns true strictly when a Live entity holds an unambiguous persistent
 * trade authorization (no fixed expiry). Legacy temporary grants without
 * persistent=true / mode='persistent', or contradictory states, return false.
 */
export function isLiveGrantPersistent(
  entity: Pick<
    DomainEntityAccount,
    | 'environment'
    | 'live_authorized'
    | 'live_grant_persistent'
    | 'live_grant_mode'
    | 'live_grant_expires_ns'
  >,
): boolean {
  if (entity.environment !== 'live' || !entity.live_authorized) return false;
  if (
    entity.live_grant_mode === 'none' ||
    entity.live_grant_mode === 'temporary' ||
    entity.live_grant_persistent === false
  ) {
    return false;
  }
  if (entity.live_grant_expires_ns != null) return false;
  return (
    entity.live_grant_mode === 'persistent' ||
    entity.live_grant_persistent === true
  );
}

export type TradeAuthorizationState =
  | 'persistent'
  | 'temporary'
  | 'off'
  | 'paper_independent';

export type TradeAuthorizationSummary = {
  authState: TradeAuthorizationState;
  authLabel: string;
  authBadgeState: 'ready' | 'stale' | 'error';
  authDetail: string;
  expiryIso: string | null;
  sessionIndependenceNote: string;
  closeBoundaryNote: string;
  executionLabel: string;
  executionBadgeState: 'ready' | 'stale';
  executionEnabled: boolean;
  blockReasons: Array<{
    code: string;
    label: string;
    actionKind: BlockReasonActionKind | null;
  }>;
};

export function summarizeTradeAuthorization(
  entity: Pick<
    DomainEntityAccount,
    | 'environment'
    | 'live_authorized'
    | 'live_grant_expires_ns'
    | 'live_grant_persistent'
    | 'live_grant_mode'
    | 'execution_mode'
    | 'execution_enabled'
    | 'block_reasons'
    | 'sub_accounts'
  >,
): TradeAuthorizationSummary {
  const sessionIndependenceNote =
    '登录会话过期不影响已保存的持久交易授权状态。';
  const closeBoundaryNote =
    '关闭后立即阻止新增委托，不会自动撤单或平仓，请单独核对已有挂单与持仓。';
  const blockReasons = entity.block_reasons.map(formatBlockReason);

  const executionLabel =
    entity.execution_mode === 'execution_enabled' && entity.execution_enabled
      ? '允许新委托（已开启委托）'
      : entity.execution_mode === 'signal_only' ||
          (entity.execution_mode === 'execution_enabled' &&
            !entity.execution_enabled)
        ? '仅观察信号（不发新单）'
        : '已关闭（阻止新增委托）';
  const executionBadgeState: 'ready' | 'stale' = entity.execution_enabled
    ? 'ready'
    : 'stale';

  if (entity.environment === 'live') {
    if (isLiveGrantPersistent(entity)) {
      return {
        authState: 'persistent',
        authLabel: '已开启（持久，无固定到期）',
        authBadgeState: 'ready',
        authDetail:
          'Live 通道持久交易授权已开启，取消 8 小时固定到期与续期要求；重启或重连后保留选择，恢复委托前仍须核验账号、风控、持仓与未决订单。',
        expiryIso: null,
        sessionIndependenceNote,
        closeBoundaryNote,
        executionLabel,
        executionBadgeState,
        executionEnabled: entity.execution_enabled,
        blockReasons,
      };
    }

    if (entity.live_authorized) {
      let expiryIso: string | null = null;
      if (entity.live_grant_expires_ns != null) {
        try {
          expiryIso = new Date(
            Number(BigInt(entity.live_grant_expires_ns) / 1_000_000n),
          ).toISOString();
        } catch {
          expiryIso = null;
        }
      }
      return {
        authState: 'temporary',
        authLabel: '已开启（旧短期许可，含到期时间）',
        authBadgeState: 'stale',
        authDetail: expiryIso
          ? `当前为旧短期临时许可（到期 ${expiryIso}），不会静默升级为持久交易授权。`
          : '当前为旧短期临时许可，不会静默升级为持久交易授权。',
        expiryIso,
        sessionIndependenceNote,
        closeBoundaryNote,
        executionLabel,
        executionBadgeState,
        executionEnabled: entity.execution_enabled,
        blockReasons,
      };
    }

    return {
      authState: 'off',
      authLabel: '未开启',
      authBadgeState: 'stale',
      authDetail:
        'Live 实盘交易授权当前未开启（只读行情网关隔离）；关闭状态下立即阻止新增委托。',
      expiryIso: null,
      sessionIndependenceNote,
      closeBoundaryNote,
      executionLabel,
      executionBadgeState,
      executionEnabled: entity.execution_enabled,
      blockReasons,
    };
  }

  const anyPaperActive =
    entity.execution_enabled ||
    entity.sub_accounts.some((s) => s.execution_enabled);
  return {
    authState: 'paper_independent',
    authLabel: anyPaperActive
      ? 'Paper 独立通道已开启（与 Live 隔离）'
      : 'Paper 独立通道未开启委托（与 Live 隔离）',
    authBadgeState: anyPaperActive ? 'ready' : 'stale',
    authDetail:
      'Paper 模拟通道独立保存与控制，与 Live 实盘交易授权完全隔离，无固定到期限制。',
    expiryIso: null,
    sessionIndependenceNote,
    closeBoundaryNote,
    executionLabel,
    executionBadgeState,
    executionEnabled: entity.execution_enabled,
    blockReasons,
  };
}
