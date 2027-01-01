import {
  boundStrategy,
  childConfirmation,
  matchesBinding,
  versionRef,
  type AccountStrategies,
  type AccountStrategy,
  type StrategyIdentity,
} from '../../domain/accountStrategies';
import {
  isLiveGrantPersistent,
  type DomainEntityAccount as Entity,
  type DomainRiskProfile,
  type DomainVirtualSubAccount as Child,
} from '../../domain/subaccountAttribution';
import type {
  GatewayBindingRequest,
  StrategySwitchView,
  SubAccountBindingResponse,
} from '../../api/generated/types.gen';
import {
  readSubaccountEntityDetail,
  SubaccountControlError,
} from '../../api/subaccountsWeb';
import { OperationError } from '../../domain/operations';

export type AccountControlProps = {
  entity: Entity;
  sub?: Child;
  catalog?: AccountStrategies;
  readCatalog: (signal: AbortSignal) => Promise<AccountStrategies>;
  busy: boolean;
  replay?: boolean;
  standalone?: boolean;
  write: GuardedWrite;
  notify: (message: string) => void;
};

export type GuardedWrite = (
  label: string,
  targetAccountId: string,
  prefix: string,
  execute: (key: string, signal: AbortSignal) => Promise<void>,
) => Promise<void>;

export function requireCurrent(matches: unknown): asserts matches {
  if (!matches)
    throw new SubaccountControlError({
      code: 'confirmation_mismatch',
      message: '账户、策略、许可或风控已变化。请刷新、核对当前状态并重新确认。',
    });
}

export function requireReadback(matches: unknown): asserts matches {
  if (!matches)
    throw new SubaccountControlError({
      code: 'readback_mismatch',
      message: '回执或账本未确认本次变更。请回读账户和审计记录，不要重复提交。',
    });
}

// A successful write followed by a failed read is an unresolved change.
// Never treat a second POST as a way to read back the first one.
export async function readAfterWrite(id: string, signal: AbortSignal) {
  try {
    return await readSubaccountEntityDetail(id, signal);
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof OperationError && error.code === 'forbidden')
      throw error;
    throw new SubaccountControlError({
      code: 'readback_mismatch',
      message: '请求已提交，但未能回读账本。请核对实际状态，不要重复提交。',
    });
  }
}

// Include the values displayed in the confirmation. A digest alone does not
// demonstrate the operator saw these values if a malformed read has changed.
function riskKey(risk?: DomainRiskProfile | null) {
  return (
    risk && [
      risk.risk_profile_id,
      risk.version,
      risk.digest,
      risk.max_order_notional,
      risk.max_symbol_notional,
      risk.max_symbol_weight,
      risk.max_gross_exposure,
      risk.max_daily_buy_notional,
      risk.max_daily_orders,
      risk.max_daily_loss,
      risk.max_drawdown_bps,
      risk.max_quote_age_ns,
      risk.max_signal_age_ns,
      risk.emergency_disabled,
    ]
  );
}

// Pin the entire scope reviewed by the operator, including the parent profile.
// Object identity and row order may change on every refresh.
export function targetKey(entity: Entity, sub?: Child) {
  return JSON.stringify([
    entity.environment,
    entity.account_id,
    entity.currency,
    entity.verified_capital,
    riskKey(entity.risk_profile),
    entity.execution_mode,
    entity.execution_enabled,
    entity.live_authorized,
    entity.live_grant_persistent ?? null,
    entity.live_grant_mode ?? null,
    sub?.sub_account_id,
    sub?.allocated_capital,
    riskKey(sub?.risk_profile),
    sub?.strategy_version_ref,
    sub?.strategy_digest,
    sub?.binding_revision,
    sub?.switch_state,
    sub?.pending_strategy_ref,
    sub?.pending_strategy_digest,
    sub?.execution_mode,
    sub?.execution_enabled,
  ]);
}

export function findChild(entity: Entity, id: string) {
  const matches = entity.sub_accounts.filter((s) => s.sub_account_id === id);
  return matches.length === 1 ? matches[0] : undefined;
}

export function sameTarget(
  before: Entity,
  sub: Child | undefined,
  after: Entity,
) {
  return (
    targetKey(before, sub) ===
    targetKey(after, sub && findChild(after, sub.sub_account_id))
  );
}

export function sameStrategy(
  a: AccountStrategy,
  b: AccountStrategy | undefined,
) {
  return (
    !!b &&
    a.strategy_id === b.strategy_id &&
    a.strategy_version === b.strategy_version &&
    a.strategy_digest === b.strategy_digest &&
    a.kind === b.kind &&
    a.instrument === b.instrument &&
    a.frequency === b.frequency &&
    a.holding_bars === b.holding_bars &&
    a.inputs.length === b.inputs.length &&
    a.inputs.every((symbol, i) => symbol === b.inputs[i])
  );
}

export function bindingReceiptMatches(
  accountId: string,
  request: GatewayBindingRequest,
  receipt: SubAccountBindingResponse,
) {
  return (
    receipt.account_id === accountId &&
    receipt.target === request.target &&
    (receipt.sub_account_id ?? null) === (request.sub_account_id ?? null) &&
    (receipt.strategy_version_ref ?? null) ===
      (request.strategy ? versionRef(request.strategy) : null) &&
    (!request.risk_profile ||
      (typeof receipt.risk_profile_digest === 'string' &&
        /^[a-f0-9]{64}$/.test(receipt.risk_profile_digest))) &&
    receipt.applied === !request.dry_run
  );
}

export function bindingApplied(
  before: Entity,
  request: GatewayBindingRequest,
  receipt: SubAccountBindingResponse,
  after: Entity,
) {
  if (
    !bindingReceiptMatches(before.account_id, request, receipt) ||
    !receipt.applied ||
    !receipt.valid ||
    receipt.state_breaches.length ||
    receipt.dominance_violations.length ||
    before.account_id !== after.account_id ||
    before.environment !== after.environment
  )
    return false;
  if (request.target === 'entity')
    return after.risk_profile?.digest === receipt.risk_profile_digest;
  if (!request.sub_account_id) return false;
  const sub = findChild(after, request.sub_account_id);
  const previous = findChild(before, request.sub_account_id);
  if (
    !sub ||
    !previous ||
    (request.risk_profile
      ? sub.risk_profile?.digest !== receipt.risk_profile_digest
      : JSON.stringify(riskKey(sub.risk_profile)) !==
          JSON.stringify(riskKey(previous.risk_profile)) ||
        JSON.stringify(riskKey(after.risk_profile)) !==
          JSON.stringify(riskKey(before.risk_profile)))
  )
    return false;
  if (!request.strategy)
    return (
      sub.strategy_digest === previous.strategy_digest &&
      sub.strategy_version_ref === previous.strategy_version_ref &&
      sub.binding_revision === previous.binding_revision
    );
  if (!matchesBinding(sub, request.strategy) || !childConfirmation(sub))
    return false;
  return previous.strategy_version_ref
    ? matchesBinding(previous, request.strategy) &&
        sub.binding_revision === previous.binding_revision
    : sub.execution_mode === 'signal_only' && sub.execution_enabled === false;
}

export function switchBegun(
  entity: Entity,
  sub: Child,
  next: StrategyIdentity,
  receipt: StrategySwitchView,
) {
  return (
    receipt.account_id === entity.account_id &&
    receipt.sub_account_id === sub.sub_account_id &&
    receipt.binding_revision === sub.binding_revision &&
    receipt.active_strategy_ref === sub.strategy_version_ref &&
    receipt.pending_strategy_ref === versionRef(next) &&
    receipt.pending_strategy_digest === next.strategy_digest &&
    ['pausing_old_binding', 'awaiting_handoff'].includes(
      receipt.switch_state,
    ) &&
    receipt.execution_mode === 'pausing_old_binding' &&
    receipt.execution_enabled === false
  );
}

export function switchComplete(
  before: Entity,
  sub: Child,
  next: StrategyIdentity,
  receipt: StrategySwitchView,
  after: Entity,
) {
  const updated = findChild(after, sub.sub_account_id);
  return (
    before.environment === after.environment &&
    before.account_id === after.account_id &&
    receipt.account_id === before.account_id &&
    receipt.sub_account_id === sub.sub_account_id &&
    receipt.active_strategy_ref === versionRef(next) &&
    receipt.binding_revision === sub.binding_revision + 1 &&
    receipt.switch_state === 'steady' &&
    receipt.execution_enabled === false &&
    receipt.execution_mode === 'signal_only' &&
    receipt.pending_strategy_digest == null &&
    receipt.pending_strategy_ref == null &&
    !!updated &&
    !!childConfirmation(updated) &&
    updated.binding_revision === receipt.binding_revision &&
    matchesBinding(updated, next) &&
    updated.execution_mode === 'signal_only' &&
    updated.execution_enabled === false
  );
}

export function executionBlock(
  entity: Entity,
  sub: Child | undefined,
  catalog?: AccountStrategies,
  standalone = false,
) {
  if (entity.environment !== 'paper' && entity.environment !== 'live')
    return '该账户不属于 Paper 或 Live 委托通道。';
  if (
    entity.initial_funding?.verified === false ||
    entity.block_reasons.includes('initial_funding_unverified')
  )
    return '初始资金尚未核验，不能开启委托（只读券商估值不计入可分配本金）。';
  if (entity.block_reasons.includes('live_authorization_account_changed'))
    return '绑定账号已变更，原交易授权已失效，请重新核验并开启授权。';
  if (entity.block_reasons.includes('live_authorization_profile_changed'))
    return '父级风控档案已变更，原交易授权已失效，请重新核验并开启授权。';
  if (entity.block_reasons.includes('reconcile_open_orders_required'))
    return '存在未决订单，需先完成持仓与订单对账后才可恢复委托。';
  if (entity.block_reasons.includes('live_authorization_expired'))
    return '旧短期实盘许可已过期，需重新核验并开启持久交易授权。';
  if (
    !entity.risk_profile ||
    !/^[a-f0-9]{64}$/.test(entity.risk_profile.digest) ||
    (sub &&
      (!sub.risk_profile || !/^[a-f0-9]{64}$/.test(sub.risk_profile.digest)))
  )
    return '请先核对并绑定父子风控。';
  if (sub && !sameTarget(entity, sub, entity)) return '当前子账户与账本不符。';
  if (sub && (!childConfirmation(sub) || !boundStrategy(catalog, sub)))
    return '当前绑定未获核验或正在交接，不能开启委托。';
  if (!catalog) return '账户策略目录无法核验，不能开启委托。';
  if (
    entity.risk_profile.emergency_disabled ||
    sub?.risk_profile?.emergency_disabled
  )
    return '风控已紧急停用。';
  if (
    entity.active_fences.some(
      (f) =>
        f.active &&
        (f.scope !== 'sub_account' || f.sub_account_id === sub?.sub_account_id),
    )
  )
    return '当前目标已停发新单。';
  if (
    !entity.reconciliation.clean ||
    entity.reconciliation.external_quarantined ||
    !entity.reconciliation.invariant_holds ||
    entity.reconciliation.broker_reconciled === false ||
    (entity.reconciliation.broker_status != null &&
      entity.reconciliation.broker_status !== 'reconciled')
  )
    return '存在账本差异、未完成券商对账或外部持仓隔离，请先完成对账。';
  if (
    entity.environment === 'live' &&
    ((!standalone && !entity.live_authorized) ||
      !entity.connection.preflight_passed ||
      !entity.connection.read_only_market_gateway)
  )
    return '请核对 Live 交易授权和只读网关预检。';
}

export function confirmationFor(
  entity: Entity,
  sub: Child | undefined,
  catalog: AccountStrategies | undefined,
  reference: string | null,
  standalone = false,
) {
  const risk = sub ? sub.risk_profile : entity.risk_profile;
  const child = sub && childConfirmation(sub);
  const persistentLive = isLiveGrantPersistent(entity);
  requireCurrent(
    !executionBlock(entity, sub, catalog, standalone) &&
      risk &&
      (entity.environment === 'live'
        ? Boolean(reference) || (standalone && persistentLive)
        : reference === null),
  );
  return {
    environment: entity.environment,
    masked_account_id: entity.account_id,
    sub_account_id: sub?.sub_account_id ?? null,
    ...child,
    capital: sub?.allocated_capital ?? entity.verified_capital,
    risk_limits_digest: risk.digest,
    max_order_notional: risk.max_order_notional,
    max_gross_exposure: risk.max_gross_exposure,
    max_daily_loss: risk.max_daily_loss,
    max_drawdown_bps: risk.max_drawdown_bps,
    live_grant_ref: reference,
    // Persistent Live grants have no fixed expiry; legacy temporary grants
    // receive exact nanosecond expiry from the host permit.
    expires_ns: null,
  };
}

export function modeApplied(
  original: Entity,
  sub: Child | undefined,
  mode: 'disabled' | 'signal_only' | 'execution_enabled',
  result: Entity,
) {
  if (
    original.account_id !== result.account_id ||
    original.environment !== result.environment
  )
    return false;
  const child = sub && findChild(result, sub.sub_account_id);
  const target = sub ? child : result;
  const enabling = mode === 'execution_enabled';
  if (!target || target.execution_enabled !== enabling) return false;
  // The parent has a boolean switch. Finance derives its off-mode from
  // the presence of a child binding, even when the operator chose disabled.
  if (!sub && !enabling)
    return ['disabled', 'signal_only'].includes(target.execution_mode);
  if (target.execution_mode !== mode) return false;
  if (!enabling) return true;
  return (
    JSON.stringify(riskKey(result.risk_profile)) ===
      JSON.stringify(riskKey(original.risk_profile)) &&
    original.verified_capital === result.verified_capital &&
    (result.environment !== 'live' || result.live_authorized) &&
    (!sub ||
      (!!child &&
        !!childConfirmation(child) &&
        child.allocated_capital === sub.allocated_capital &&
        JSON.stringify(riskKey(child.risk_profile)) ===
          JSON.stringify(riskKey(sub.risk_profile)) &&
        child.binding_revision === sub.binding_revision &&
        child.strategy_digest === sub.strategy_digest &&
        child.strategy_version_ref === sub.strategy_version_ref))
  );
}
