import {
  adminMutationHeaders,
  marketReadSignal,
  privateOptions,
  privateRequest,
} from './adminWeb';
import {
  audit,
  executionStopNewOrders,
  strategyLabAccountStrategies,
  subaccountAllocate,
  subaccountBindProfileOrStrategy,
  subaccountEntityDetail,
  subaccountOverview,
  subaccountSetExecutionMode,
  subaccountStrategySwitch,
} from './generated/sdk.gen';
import type {
  EntityAccountDetail,
  EntityAccountView,
  EntityReconciliationView,
  GatewayAllocationRequest,
  GatewayBindingRequest,
  GatewaySetExecutionModeRequest,
  GatewayStopNewOrdersRequest,
  GatewayStrategySwitchRequest,
  StopNewOrdersResponse,
  StrategySwitchView,
  SubAccountBindingResponse,
  SubAccountOverview,
  SubaccountAuditEntry as WireAuditEntry,
} from './generated/types.gen';
import { parseAccountStrategies } from './accountStrategies';
import { WebRequestError } from './index';
import { OperationError } from '../domain/operations';
import {
  accountAlias,
  dailyCursor,
  dailyLimit,
  validDailyPage,
} from '../domain/dailyAttribution';

export type BrokerValuationFreshness = 'fresh' | 'stale' | 'missing';

export type EntityBrokerValuationView = {
  freshness: BrokerValuationFreshness;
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

export type EntityFundingVerificationView = {
  status: 'verified' | 'unverified';
  verified: boolean;
  reason?: string | null;
  message: string;
};

export type InternalTreeStatus =
  | 'balanced'
  | 'zero_capital_placeholder'
  | 'imbalanced';

export type BrokerReconciliationStatus =
  | 'reconciled'
  | 'unverified_funding'
  | 'pending_broker_snapshot'
  | 'stale_broker_snapshot'
  | 'discrepancy'
  | 'quarantined';

export type LiveGrantMode = 'none' | 'temporary' | 'persistent';

export type EntityReconciliationWithBrokerView = EntityReconciliationView & {
  internal_tree_status?: InternalTreeStatus | null;
  broker_reconciled?: boolean | null;
  broker_status?: BrokerReconciliationStatus | null;
};

export type EntityAccountViewWithValuation = Omit<
  EntityAccountView,
  'reconciliation'
> & {
  reconciliation: EntityReconciliationWithBrokerView;
  broker_valuation?: EntityBrokerValuationView | null;
  initial_funding?: EntityFundingVerificationView | null;
  live_grant_persistent?: boolean;
  live_grant_mode?: LiveGrantMode;
};

export type SubAccountOverviewWithValuation = Omit<
  SubAccountOverview,
  'entities'
> & {
  entities: Array<EntityAccountViewWithValuation>;
};

export type GatewaySetExecutionModeRequestWithPersistent = Omit<
  GatewaySetExecutionModeRequest,
  'confirmation'
> & {
  confirmation?:
    | (NonNullable<GatewaySetExecutionModeRequest['confirmation']> & {
        expires_ns?: number | null;
      })
    | null;
};

export class SubaccountControlError extends Error {
  readonly status: number | undefined;
  readonly code: string;
  readonly serverMessage: string | undefined;
  readonly idempotencyKey: string | undefined;
  readonly targetAccountId: string | undefined;
  readonly isTimeoutReadBeforeRetry: boolean;
  readonly isForbidden: boolean;

  constructor(opts: {
    status?: number;
    code: string;
    message: string;
    serverMessage?: string;
    idempotencyKey?: string;
    targetAccountId?: string;
  }) {
    super(opts.message);
    this.name = 'SubaccountControlError';
    this.status = opts.status;
    this.code = opts.code;
    this.serverMessage = opts.serverMessage;
    this.idempotencyKey = opts.idempotencyKey;
    this.targetAccountId = opts.targetAccountId;
    this.isTimeoutReadBeforeRetry =
      opts.status === 504 ||
      opts.code === 'finance_timeout' ||
      opts.code === 'finance_timeout_read_before_retry';
    this.isForbidden =
      opts.status === 401 ||
      opts.status === 403 ||
      opts.code === 'forbidden' ||
      opts.code === 'unauthorized';
  }
}

const ERROR_EXPLANATIONS: Record<string, string> = {
  forbidden: '当前会话无管理员账户与委托控制权限（401/403 已拒绝）。',
  unauthorized: '当前会话未登录或管理员凭据已失效（401 已拒绝）。',
  over_allocation:
    '分配总额超出实体账户已核验可用本金（409 over_allocation 超额分配已拒绝）。',
  allocation_below_committed:
    '目标分配低于该虚拟子账户当前在途预留与持仓成本之和（409 allocation_below_committed）。',
  parent_child_dominance_violation:
    '子账户风控限额不得放宽父级实体账户风控约束或超出子账户分配本金（409 父子风控支配违规）。',
  strategy_switch_required:
    '该虚拟子账户已绑定活动策略，必须通过「安全策略切换」先暂停旧绑定新单后再交接（409 strategy_switch_required）。',
  host_channel_mismatch:
    '主机许可与当前通道、账户或绑定不符。请在生产机重新核验后刷新（host_channel_mismatch）。',
  host_channel_unknown:
    '无法核实主机许可，请检查通道状态（host_channel_unknown）。',
  strategy_approval_required:
    '选定版本未获准或已撤销。请刷新并核对完整策略摘要（strategy_approval_required）。',
  switch_state_changed_read_first:
    '待交接版本或修订已变化。请先回读账户和审计记录（switch_state_changed_read_first）。',
  confirmation_mismatch:
    '开启委托确认摘要与上游最新预检状态不一致，请先刷新核对本金、策略摘要、绑定修订和风控后再确认（409 confirmation_mismatch）。',
  live_grant_requires_enable:
    '停发或仅运行信号时不能签发实盘许可，请重新核对目标。',
  live_grant_required:
    '开启实盘（Live）委托必须提供预授权的本机短期临时授权引用与匹配到期时间（禁止输入券商密码）。',
  live_grant_expired:
    '实盘短期临时授权已过期或无效，请在受管本机服务重新签发短期授权引用。',
  in_flight_orders_pending:
    '当前虚拟子账户仍有在途未结委托，必须等在途单结清后才能完成新策略切换（409 in_flight_orders_pending）。',
  strategy_switch_in_progress:
    '策略正在交接，不能更改委托模式。请核对待交接版本，完成或中止后再确认（strategy_switch_in_progress）。',
  subaccount_state_conflict:
    '账户状态冲突。请先回读账本，核对风控、当前持仓、隔离旧仓和审计记录（subaccount_state_conflict）。',
  reconciliation_or_quarantine_block:
    '存在对账差异或外部持仓隔离，不能开启委托。请先核实账户账本（reconciliation_or_quarantine_block）。',
  initial_funding_unverified:
    '实体账户初始资金尚未核验，只读券商估值不计入可分配本金，不能分配或开启委托（initial_funding_unverified）。',
  stop_new_orders_active:
    '当前目标已停发新单。请核对停发范围、在途委托和审计记录（stop_new_orders_active）。',
  live_authorization_missing:
    '实盘交易授权或临时许可缺失或已失效，请核对主机通道并重新开启授权（live_authorization_missing）。',
  live_authorization_expired:
    '旧短期实盘许可已过期，需重新核验并开启持久交易授权（live_authorization_expired）。',
  live_authorization_account_changed:
    '绑定账号已变更，原交易授权已失效，请重新核验并开启授权（live_authorization_account_changed）。',
  live_authorization_profile_changed:
    '父级风控档案已变更，原交易授权已失效，请重新核验并开启授权（live_authorization_profile_changed）。',
  reconcile_open_orders_required:
    '存在未决订单，需先完成持仓与订单对账后才可恢复委托（reconcile_open_orders_required）。',
  missing_parent_risk_profile:
    '实体账户尚未绑定风控，请先核对并设置父级限额（missing_parent_risk_profile）。',
  missing_child_risk_profile:
    '子账户尚未绑定风控，请先核对并设置子级限额（missing_child_risk_profile）。',
  missing_strategy_binding:
    '子账户尚未绑定策略，请先核对已审核的版本和摘要（missing_strategy_binding）。',
  fence_state_observed_read_first:
    '409 fence_state_observed_read_first · 已观察到目标围栏状态，请核对停单总览与在途委托后再操作。',
  write_in_progress_read_first:
    '原操作仍在处理中，请回读核实并用原幂等键对账。',
  idempotency_key_conflict:
    '幂等键与既有请求载荷不匹配，请先回读账户最新状态后再重新发起操作（409 idempotency_key_conflict）。',
  finance_timeout:
    '上游写请求响应超时（504 结果未知）：请先点击「回读核实当前状态」，确认未生效后再使用原幂等键对账重试，切勿换键重复提交。',
  finance_timeout_read_before_retry:
    '上游写请求响应超时（504 结果未知）：请先点击「回读核实当前状态」，确认未生效后再使用原幂等键对账重试，切勿换键重复提交。',
};

export function normalizeSubaccountError(
  error: unknown,
  context?: { idempotencyKey?: string; targetAccountId?: string },
): SubaccountControlError {
  if (error instanceof SubaccountControlError) return error;
  if (error instanceof OperationError) {
    const code = error.code;
    return new SubaccountControlError({
      status: code === 'forbidden' ? 403 : undefined,
      code,
      message: ERROR_EXPLANATIONS[code] ?? `操作失败（${code}）`,
      idempotencyKey: context?.idempotencyKey,
      targetAccountId: context?.targetAccountId,
    });
  }
  if (error instanceof WebRequestError) {
    const status = error.status;
    const rawCode =
      error.code ??
      (status === 401 || status === 403
        ? 'forbidden'
        : status === 504 || status == null
          ? 'finance_timeout_read_before_retry'
          : 'request_failed');
    // Show local explanations and a bounded machine code. A rejected write
    // can contain private host information in the service's raw message.
    const code =
      /^[a-z][a-z0-9_]{0,79}$/.test(rawCode) &&
      !/(?:^|_)(?:d?u[0-9]{4,}|0x[a-f0-9]{40})(?:$|_)/.test(rawCode)
        ? rawCode
        : 'request_failed';
    const base = Object.hasOwn(ERROR_EXPLANATIONS, code)
      ? ERROR_EXPLANATIONS[code]
      : status === 504
        ? ERROR_EXPLANATIONS.finance_timeout_read_before_retry
        : `请求失败（HTTP ${status ?? '未知'} · ${code}）`;
    return new SubaccountControlError({
      status,
      code,
      message: base,
      idempotencyKey: context?.idempotencyKey,
      targetAccountId: context?.targetAccountId,
    });
  }
  return new SubaccountControlError({
    code: 'unavailable',
    message: '同源 Web 服务暂不可达，请检查连接后先回读核实状态。',
    idempotencyKey: context?.idempotencyKey,
    targetAccountId: context?.targetAccountId,
  });
}

export function createSubaccountIdempotencyKey(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint32Array(3));
  return `${prefix}-${Array.from(bytes, (n) => n.toString(16).padStart(8, '0')).join('')}`;
}

export function readAccountStrategies(signal: AbortSignal) {
  return privateRequest(async () => {
    const { data } = await strategyLabAccountStrategies({
      ...privateOptions,
      signal: marketReadSignal(signal),
      redirect: 'error',
    });
    return parseAccountStrategies(data);
  });
}

export function readSubaccountOverview(
  signal?: AbortSignal,
  query?: { account?: string; environment?: string },
): Promise<SubAccountOverviewWithValuation> {
  return privateRequest(async () => {
    const { data } = await subaccountOverview({
      ...privateOptions,
      signal: signal ? marketReadSignal(signal) : AbortSignal.timeout(15_000),
      query:
        query?.account || query?.environment
          ? {
              ...(query.account ? { account: query.account } : {}),
              ...(query.environment ? { environment: query.environment } : {}),
            }
          : undefined,
    });
    return data;
  });
}

export type EntityAccountDetailWithValuation = Omit<
  EntityAccountDetail,
  'entity'
> & {
  entity: EntityAccountViewWithValuation;
};

// Preserve wire integers until the projection divides nanoseconds by 1_000_000.
type ExactTimes<T> = T extends object
  ? {
      [K in keyof T]: K extends
        | 'signal_ts_ns'
        | 'created_ns'
        | 'updated_ns'
        | 'at_ns'
        ? T[K] | string
        : ExactTimes<T[K]>;
    }
  : T;
export type TimedEntityDetail = ExactTimes<EntityAccountDetailWithValuation>;

export function readSubaccountEntityDetail(
  accountId: string,
  signal?: AbortSignal,
  daily?: { after?: string; child?: string },
): Promise<TimedEntityDetail> {
  return privateRequest(async () => {
    if (
      daily &&
      (!accountAlias(accountId) ||
        (daily.child !== undefined && !accountAlias(daily.child)) ||
        (daily.after !== undefined && !dailyCursor(daily.after, daily.child)))
    )
      throw new OperationError('invalid');
    const { data } = await subaccountEntityDetail({
      query: daily
        ? {
            daily_sub_account_id: daily.child,
            daily_after: daily.after,
            daily_limit: dailyLimit,
          }
        : undefined,
      parseAs: 'text',
      ...privateOptions,
      redirect: 'error',
      fetch: async (input, init) => {
        const response = await privateOptions.fetch(input, init);
        if (response.status !== 401 && response.status !== 403) return response;
        // Do not leave older private rows on screen while a denial body stalls.
        void response.body?.cancel().catch(() => {});
        return new Response(null, { status: response.status });
      },
      signal: signal ? marketReadSignal(signal) : AbortSignal.timeout(15_000),
      path: { account_id: accountId },
    });
    if (typeof data !== 'string') throw new Error('Expected detail JSON');
    const detail: TimedEntityDetail = JSON.parse(
      data,
      (key, value, context?: { source: string }) => {
        if (
          !['signal_ts_ns', 'created_ns', 'updated_ns', 'at_ns'].includes(
            key,
          ) ||
          value == null
        )
          return value;
        const exact =
          typeof value === 'string'
            ? value
            : (context?.source ??
              (Number.isSafeInteger(value) ? String(value) : ''));
        if (!/^\d{1,20}$/.test(exact))
          throw new Error('Invalid nanosecond timestamp');
        return exact === '0' ? 0 : exact;
      },
    );
    signal?.throwIfAborted();
    if (detail.entity.account_id !== accountId)
      throw new Error('Unexpected account detail');
    const days = detail.daily_attribution_series;
    if (
      (days !== undefined || detail.daily_attribution_next_cursor != null) &&
      (!days ||
        !validDailyPage(
          days,
          detail.daily_attribution_next_cursor,
          daily?.after,
          daily?.child,
        ))
    )
      throw new OperationError('invalid');
    return detail;
  });
}

async function runControlledMutation<T>(
  context: { idempotencyKey: string; targetAccountId?: string },
  signal: AbortSignal | undefined,
  execute: (headers: {
    Origin: string;
    'X-CSRF-Token': string;
    'Idempotency-Key': string;
  }) => Promise<T>,
): Promise<T> {
  try {
    const csrfHeaders = await adminMutationHeaders('portfolio', signal);
    return await execute({
      ...csrfHeaders,
      'Idempotency-Key': context.idempotencyKey,
    });
  } catch (error) {
    throw normalizeSubaccountError(error, context);
  }
}

export function submitSubaccountAllocation(
  accountId: string,
  body: GatewayAllocationRequest,
  idempotencyKey: string,
  signal?: AbortSignal,
): Promise<EntityAccountViewWithValuation> {
  return runControlledMutation(
    { idempotencyKey, targetAccountId: accountId },
    signal,
    async (headers) => {
      const { data } = await subaccountAllocate({
        ...privateOptions,
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
          : AbortSignal.timeout(15_000),
        path: { account_id: accountId },
        headers,
        body,
      });
      return data;
    },
  );
}

export function submitSubaccountBinding(
  accountId: string,
  body: GatewayBindingRequest,
  idempotencyKey: string,
  signal?: AbortSignal,
): Promise<SubAccountBindingResponse> {
  return runControlledMutation(
    { idempotencyKey, targetAccountId: accountId },
    signal,
    async (headers) => {
      const { data } = await subaccountBindProfileOrStrategy({
        ...privateOptions,
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
          : AbortSignal.timeout(15_000),
        path: { account_id: accountId },
        headers,
        body,
      });
      return data;
    },
  );
}

export function submitSubaccountExecutionMode(
  accountId: string,
  body: GatewaySetExecutionModeRequest,
  idempotencyKey: string,
  signal?: AbortSignal,
): Promise<EntityAccountViewWithValuation> {
  return runControlledMutation(
    { idempotencyKey, targetAccountId: accountId },
    signal,
    async (headers) => {
      const { data } = await subaccountSetExecutionMode({
        ...privateOptions,
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
          : AbortSignal.timeout(15_000),
        path: { account_id: accountId },
        headers,
        body,
      });
      return data;
    },
  );
}

export function submitSubaccountStrategySwitch(
  accountId: string,
  body: GatewayStrategySwitchRequest,
  idempotencyKey: string,
  signal?: AbortSignal,
): Promise<StrategySwitchView> {
  return runControlledMutation(
    { idempotencyKey, targetAccountId: accountId },
    signal,
    async (headers) => {
      const { data } = await subaccountStrategySwitch({
        ...privateOptions,
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
          : AbortSignal.timeout(15_000),
        path: { account_id: accountId },
        headers,
        body,
      });
      return data;
    },
  );
}

export function submitStopNewOrders(
  body: GatewayStopNewOrdersRequest,
  idempotencyKey = createSubaccountIdempotencyKey('stop'),
  signal?: AbortSignal,
): Promise<StopNewOrdersResponse> {
  return runControlledMutation(
    {
      idempotencyKey,
      targetAccountId: body.account_id ?? undefined,
    },
    signal,
    async (headers) => {
      const { data } = await executionStopNewOrders({
        ...privateOptions,
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
          : AbortSignal.timeout(15_000),
        headers,
        body,
      });
      return data;
    },
  );
}

// Preserve Web's positive int64 sequences across rendering and pagination.
// A rounded sequence could skip or repeat operations on the next page.
export type SubaccountAuditEntry = Omit<WireAuditEntry, 'audit_id'> & {
  audit_id: string;
};
export type SubaccountAuditPage = {
  items: SubaccountAuditEntry[];
  next_before?: string | null;
};

function auditSequence(text: string) {
  if (!/^[1-9][0-9]{0,18}$/.test(text) || BigInt(text) > 9223372036854775807n)
    throw new Error('Invalid audit sequence');
  return text;
}

function parseAuditPage(body: unknown): SubaccountAuditPage {
  if (typeof body !== 'string') throw new Error('Expected audit JSON');
  return JSON.parse(body, (key, value, context?: { source: string }) => {
    if (key !== 'audit_id' && key !== 'next_before') return value;
    if (key === 'next_before' && value === null) return null;
    if (typeof value !== 'number') throw new Error('Invalid audit sequence');
    return auditSequence(
      context?.source ?? (Number.isSafeInteger(value) ? String(value) : ''),
    );
  });
}

export function readSubaccountAudit(
  query?: {
    account_id?: string;
    sub_account_id?: string;
    action?: string;
    limit?: number;
    before?: string;
  },
  signal?: AbortSignal,
): Promise<SubaccountAuditPage> {
  const accountId = query?.account_id?.trim() || undefined;
  const subAccountId = query?.sub_account_id?.trim() || undefined;
  const action = query?.action?.trim() || undefined;
  return privateRequest(async () => {
    const { data } = await audit({
      parseAs: 'text',
      ...privateOptions,
      signal: signal ? marketReadSignal(signal) : AbortSignal.timeout(15_000),
      query: {
        ...(accountId ? { account_id: accountId } : {}),
        ...(subAccountId ? { sub_account_id: subAccountId } : {}),
        ...(action ? { action } : {}),
        ...(query?.limit !== undefined ? { limit: query.limit } : {}),
        // The SDK models int64 as number but serializes query parameters as text.
        ...(query?.before !== undefined
          ? { before: auditSequence(query.before) as unknown as number }
          : {}),
      },
    });
    return parseAuditPage(data);
  });
}
