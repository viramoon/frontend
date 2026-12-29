import type {
  DomainEntityAccount,
  DomainVirtualSubAccount,
} from './subaccountAttribution';

export type StrategyIdentity = {
  strategy_id: string;
  strategy_version: string;
  strategy_digest: string;
};

export type AccountStrategy = StrategyIdentity & {
  kind: 'lab' | 'declaration' | 'minute';
  title: string;
  instrument: string;
  frequency: '1d' | '1m';
  holding_bars: number | null;
  inputs: string[];
};

export const receiptStatuses = {
  disabled: '已停用',
  signal_only: '仅运行信号',
  waiting: '等待信号',
  submitted: '已提交',
  holding: '持仓中',
  filled: '全部成交',
  partially_filled_cancelled: '部分成交，余单已撤',
  cancelled: '零成交，已撤单',
  blocked: '已阻断',
  reconcile_required: '待对账',
};

export type AccountStrategyReceipt = StrategyIdentity & {
  channel: 'paper' | 'live';
  account_id: string;
  sub_account_id: string;
  binding_revision: number;
  instrument: string | null;
  inputs: string[];
  status: keyof typeof receiptStatuses;
  reason: string | null;
  at_ns: string;
  signal_ns: string | null;
  held: number | null;
  target: number | null;
  stop_price: string | null;
  last_order?: {
    status: 'filled' | 'partially_filled_cancelled' | 'cancelled';
    side: 'buy' | 'sell';
    filled: number;
    requested: number;
    at_ns: string;
  } | null;
};

export type AccountStrategies = {
  schema: 'account-strategies.v1';
  strategies: AccountStrategy[];
  receipts: AccountStrategyReceipt[];
};

// The ledger adds one literal v. A version that already starts with v keeps it.
export function versionRef(strategy: StrategyIdentity) {
  return strategy.strategy_id + '@v' + strategy.strategy_version;
}

export function strategyKey(strategy: StrategyIdentity) {
  return versionRef(strategy) + '#' + strategy.strategy_digest;
}

// Pick just these three fields even if a full catalog row was selected.
export function strategyIdentity({
  strategy_id,
  strategy_version,
  strategy_digest,
}: StrategyIdentity): StrategyIdentity {
  return { strategy_id, strategy_version, strategy_digest };
}

export function selectedStrategy(
  catalog: AccountStrategies | undefined,
  requested: StrategyIdentity | undefined,
) {
  return (
    requested &&
    catalog?.strategies.find((s) => strategyKey(s) === strategyKey(requested))
  );
}

export function matchesBinding(
  sub: DomainVirtualSubAccount,
  strategy: StrategyIdentity,
) {
  return (
    sub.strategy_version_ref === versionRef(strategy) &&
    sub.strategy_digest === strategy.strategy_digest
  );
}

export function boundStrategy(
  catalog: AccountStrategies | undefined,
  sub: DomainVirtualSubAccount,
) {
  return catalog?.strategies.find((s) => matchesBinding(sub, s));
}

// Retired versions can still have an observation. Do not infer approval from it.
export function currentReceipt(
  catalog: AccountStrategies | undefined,
  entity: DomainEntityAccount,
  sub: DomainVirtualSubAccount,
) {
  return catalog?.receipts.find(
    (r) =>
      r.channel === entity.environment &&
      r.account_id === entity.account_id &&
      r.sub_account_id === sub.sub_account_id &&
      r.binding_revision === sub.binding_revision &&
      matchesBinding(sub, r),
  );
}

export function nanoTime(ns: string) {
  const value = BigInt(ns);
  const time = new Date(Number(value / 1_000_000n)).toISOString();
  return (
    time.slice(0, 20) +
    (value % 1_000_000_000n).toString().padStart(9, '0') +
    'Z'
  );
}

const reasons: Record<string, string> = {
  unknown_strategy: '找不到已绑定的版本',
  approval_required: '该版本尚未获准或已撤销',
  source_unavailable: '数据源不可用',
  stale_input: '输入数据已过期',
  stale_quote: '下单前报价已过期',
  local_quote_unavailable: '本地报价源没有可用快照',
  commission_over_reserve:
    '实际佣金超过预留，请先核对成交、费用与资金，再重新授权',
  invalid_fee_reserve: '费用预留无效',
  insufficient_cash: '资金不足',
  wrong_quote_source: '行情来源不符',
  quote_changed: '报价已变',
  quote_changed_before_send: '发单前报价已变',
  position_changed: '持仓已变',
  stale_signal_before_send: '发单前信号已过期',
  unsupported_execution_asset: '该资产没有可用的执行适配',
  contract_not_approved: '交易合约未获准',
  contract_mismatch: '交易合约与核准记录不符',
  route_unavailable: '委托路由不可用',
  authorization_required: '缺少当前账户的执行许可',
  binding_changed: '账户绑定已变化',
  position_mismatch: '账户持仓与账本不符',
  reconcile_required: '请核对未决委托与实际持仓',
  outside_session: '不在交易时段',
  no_signal: '尚无信号',
  signal_only: '仅观察，不发委托',
  holding: '维持持仓',
  expired: '信号或许可已过期',
  stop_loss: '触发止损',
  holding_period: '持有期已满',
  entry: '入场信号',
  waiting_for_bar: '等待下一根 K 线',
  risk_rejected: '未通过风控检查',
  stop_new_orders_active: '已停发新单',
  opposite_direction_conflict_deferred: '方向冲突，已暂缓',
  ioc_remainder_cancelled: '未成交的剩余数量已取消',
  pre_switch_or_replayed_signal_timestamp: '信号早于换绑或已处理',
  legacy_position_retained_on_symbol: '该标的仍有隔离的旧仓',
  strategy_switch_in_progress: '正在交接策略',
  sub_account_execution_disabled: '子账户委托开关已关闭',
  entity_execution_disabled: '实体账户委托开关已关闭',
  missing_child_risk_profile: '缺少子账户风控配置',
  missing_parent_risk_profile: '缺少实体账户风控配置',
  live_authorization_missing: '缺少有效的实盘临时许可',
};

export function executionReason(code: string) {
  return Object.hasOwn(reasons, code)
    ? reasons[code]
    : '原因未识别，请核对主机记录';
}

export type ChildConfirmation = {
  strategy_version_ref: string;
  strategy_digest: string;
  binding_revision: number;
};

export function validRevision(value: number) {
  return Number.isSafeInteger(value) && value > 0 && value <= 0xffffffff;
}

export function pendingStrategy(
  sub: DomainVirtualSubAccount,
): StrategyIdentity | undefined {
  const match =
    /^([a-z][a-z\d_.-]{0,78})@v([A-Za-z\d][A-Za-z\d_.-]{0,31})$/.exec(
      sub.pending_strategy_ref ?? '',
    );
  if (
    !match ||
    !sub.pending_strategy_digest ||
    !/^[a-f0-9]{64}$/.test(sub.pending_strategy_digest) ||
    !validRevision(sub.binding_revision) ||
    !['pausing_old_binding', 'awaiting_handoff'].includes(sub.switch_state)
  )
    return undefined;
  return {
    strategy_id: match[1],
    strategy_version: match[2],
    strategy_digest: sub.pending_strategy_digest,
  };
}

export function childConfirmation(
  sub: DomainVirtualSubAccount,
): ChildConfirmation | undefined {
  if (
    !sub.strategy_version_ref ||
    !sub.strategy_digest ||
    !/^[a-z][a-z\d_.-]{0,78}@v[A-Za-z\d][A-Za-z\d_.-]{0,31}$/.test(
      sub.strategy_version_ref,
    ) ||
    !/^[a-f\d]{64}$/.test(sub.strategy_digest) ||
    !validRevision(sub.binding_revision) ||
    sub.switch_state !== 'steady' ||
    sub.pending_strategy_ref != null ||
    sub.pending_strategy_digest != null
  )
    return undefined;
  return {
    strategy_version_ref: sub.strategy_version_ref,
    strategy_digest: sub.strategy_digest,
    binding_revision: sub.binding_revision,
  };
}
