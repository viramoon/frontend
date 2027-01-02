const SAFE_TRACE_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{2,63}$/;
const SENSITIVE_OR_ACCOUNT_PATTERN =
  /(?:^|[^a-z0-9])(?:d?u[0-9]{4,}|0x[a-f0-9]{40})(?:$|[^a-z0-9])/i;
const RAW_TECHNICAL_MESSAGE =
  /(?:\b(?:TypeError|ReferenceError|SyntaxError|RangeError|URIError|EvalError|AbortError|Error)\s*:|\bHTTP\s+\d{3}\b|\b(?:GET|POST|PUT|PATCH|DELETE)\s+\/|\/api\/v\d+\/|\/healthz|\/var\/|127\.0\.0\.1|localhost:\d+|:\d{4}\/|\bat\s+[A-Za-z0-9_$.<>]+\s*\(|stack\b|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|fetch failed|Failed to fetch|NetworkError|Unexpected token|JSON\.parse|^[a-z][a-z0-9_]{2,}$)/i;

const ERROR_CODE_LABELS: Record<string, string> = {
  forbidden: '当前会话无此操作权限，请重新核验身份后重试。',
  unauthorized: '当前会话未登录或已过期，请重新登录后重试。',
  not_found: '未找到对应记录，请刷新状态后核对。',
  conflict: '状态已发生变化，请刷新核对最新状态后再操作。',
  invalid: '输入内容不符合要求，请核对后重试。',
  invalid_argument: '输入参数不符合要求，请核对后重试。',
  validation_error: '提交数据未通过校验，请核对后重试。',
  rate_limited: '请求过于频繁，请稍后再试。',
  too_many_requests: '请求过于频繁，请稍后再试。',
  unavailable: '服务暂不可用，请稍后刷新重试。',
  service_unavailable: '服务暂不可用，请稍后刷新重试。',
  upstream_unavailable: '上游服务暂不可用，请稍后刷新重试。',
  uncertain: '操作结果待核实，请先刷新核对当前状态，勿重复提交。',
  timeout: '请求响应超时，结果待核实。请先刷新核对当前状态，勿重复提交。',
  gateway_timeout:
    '请求响应超时，结果待核实。请先刷新核对当前状态，勿重复提交。',
  finance_timeout:
    '请求响应超时，结果待核实。请先回读核实当前状态，确认未生效后再重试。',
  finance_timeout_read_before_retry:
    '请求响应超时，结果待核实。请先回读核实当前状态，确认未生效后再重试。',
  finance_contract_pending: '当前功能尚未在服务端启用。',
  market_read_not_found: '暂无匹配的行情记录。',
  over_allocation: '分配总额超出账户已核验可用本金，请调低分配金额。',
  allocation_below_committed: '目标分配低于当前在途预留与持仓成本之和。',
  parent_child_dominance_violation:
    '子账户风控限额不得超出账户总风控上限或子账户分配本金。',
  strategy_switch_required:
    '该子账户已绑定策略，请通过「安全策略切换」暂停旧策略新单后再交接。',
  host_channel_mismatch:
    '生产机许可与当前通道、账户或绑定不符，请在生产机重新核验后刷新。',
  host_channel_unknown: '无法核实生产机通道许可，请检查通道状态。',
  strategy_approval_required: '所选策略版本未获批准或已撤销，请刷新后重选。',
  switch_state_changed_read_first:
    '策略交接状态已变化，请先刷新核对账户与记录。',
  confirmation_mismatch:
    '确认内容与最新账户状态不一致，请刷新核对本金、策略与风控后再确认。',
  live_grant_requires_enable: '停发新单或仅运行信号时不能签发实盘授权。',
  live_grant_required: '开启实盘委托前须先完成实盘交易授权确认。',
  live_grant_expired: '实盘短期许可已过期，请在生产机重新开启授权。',
  in_flight_orders_pending: '该子账户仍有在途未结订单，须结清后才能完成切换。',
  strategy_switch_in_progress:
    '策略正在交接中，暂不能更改委托模式，请完成或中止切换后再操作。',
  subaccount_state_conflict: '账户状态已变化，请刷新核对风控、持仓与记录。',
  reconciliation_or_quarantine_block:
    '存在对账差异或外部持仓隔离，暂阻止新委托，请先完成对账。',
  initial_funding_unverified:
    '账户初始资金尚未核验，券商只读估值不计入可分配本金，暂不能分配或开启委托。',
  stop_new_orders_active:
    '当前目标已开启停止新增委托，请核对停单范围与在途订单。',
  live_authorization_missing:
    '实盘交易授权缺失或已失效，请检查通道并重新开启授权。',
  live_authorization_expired:
    '旧短期实盘许可已过期，请重新核验并开启持久交易授权。',
  live_authorization_account_changed:
    '绑定账号已变更，原交易授权已失效，请重新核验并开启授权。',
  live_authorization_profile_changed:
    '账户风控已变更，原交易授权已失效，请重新核验并开启授权。',
  reconcile_open_orders_required:
    '存在未决订单，须先完成持仓与订单对账后才可恢复委托。',
  missing_parent_risk_profile: '尚未设置账户风控，请先设置账户风控限额。',
  missing_child_risk_profile: '尚未设置子账户风控，请先设置子账户风控限额。',
  missing_strategy_binding: '子账户尚未绑定已审核策略，请先完成策略绑定。',
  fence_state_observed_read_first:
    '已检测到停单围栏状态变化，请核对停单状态与在途订单后再操作。',
  write_in_progress_read_first: '原操作仍在处理中，请先刷新核实当前状态。',
  idempotency_key_conflict: '重复提交与原请求内容不一致，请刷新核对最新状态。',
  readback_mismatch: '未能确认变更已生效，请刷新核对账户状态，勿重复提交。',
};

const FENCE_SCOPE_LABELS: Record<string, string> = {
  global: '全局',
  entity: '实体账户',
  sub_account: '虚拟子账户',
};

const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: '待提交',
  submitted: '已提交',
  open: '挂单中',
  working: '委托中',
  partially_filled: '部分成交',
  filled: '已成交',
  canceling: '撤单中',
  canceled: '已撤单',
  cancelled: '已撤单',
  rejected: '已拒绝',
  expired: '已过期',
};

const CIRCUIT_PHASE_LABELS: Record<string, string> = {
  closed: '正常',
  open: '已熔断',
  half_open: '恢复试探',
};

const READINESS_STATUS_LABELS: Record<string, string> = {
  ok: '就绪',
  ready: '就绪',
  healthy: '就绪',
  degraded: '部分降级',
  not_ready: '未就绪',
  unhealthy: '未就绪',
  unavailable: '不可用',
  error: '异常',
};

function validTraceId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!SAFE_TRACE_ID.test(trimmed)) return null;
  if (SENSITIVE_OR_ACCOUNT_PATTERN.test(trimmed)) return null;
  return trimmed;
}

export function extractErrorTraceId(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const record = error as Record<string, unknown>;
  const direct =
    validTraceId(record.traceId) ??
    validTraceId(record.trace_id) ??
    validTraceId(record.requestId) ??
    validTraceId(record.request_id);
  if (direct) return direct;
  if (record.detail && typeof record.detail === 'object') {
    const detail = record.detail as Record<string, unknown>;
    return (
      validTraceId(detail.trace_id) ??
      validTraceId(detail.request_id) ??
      validTraceId(detail.traceId) ??
      validTraceId(detail.requestId)
    );
  }
  return null;
}

export function sanitizeUserFacingMessage(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 240 || trimmed.includes('\n')) return null;
  if (RAW_TECHNICAL_MESSAGE.test(trimmed)) return null;
  return trimmed;
}

export function formatErrorCodeLabel(
  code: string | null | undefined,
): string | null {
  if (!code) return null;
  const normalized = code.trim().toLowerCase();
  if (!normalized) return null;
  return ERROR_CODE_LABELS[normalized] ?? '操作未通过校验，请刷新核对状态。';
}

export function formatHttpStatusFallback(
  status: number | undefined,
  fallback: string,
): string {
  switch (status) {
    case 400:
      return '请求参数不符合要求，请核对输入后重试。';
    case 401:
      return '当前会话未登录或已过期，请重新登录后重试。';
    case 403:
      return '当前会话无此操作权限，请重新核验身份后重试。';
    case 404:
      return '未找到对应记录，请刷新状态后核对。';
    case 409:
      return '状态已发生变化，请刷新核对最新状态后重试。';
    case 429:
      return '请求过于频繁，请稍后再试。';
    case 502:
    case 503:
      return '上游服务暂不可用，请稍后刷新重试。';
    case 504:
      return '请求响应超时，结果待核实。请先刷新核对当前状态，勿重复提交。';
    default:
      return fallback;
  }
}

export function formatUserFacingError(
  error: unknown,
  options?: { fallback?: string; includeTraceId?: boolean },
): string {
  const fallback = options?.fallback ?? '操作未能完成，请刷新状态后重试。';
  const includeTraceId = options?.includeTraceId ?? true;
  const traceId = includeTraceId ? extractErrorTraceId(error) : null;
  const suffix = traceId ? `（追踪编号：${traceId}）` : '';

  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    const code = typeof record.code === 'string' ? record.code.trim() : '';
    const status =
      typeof record.status === 'number' && Number.isFinite(record.status)
        ? record.status
        : undefined;

    if (code && Object.hasOwn(ERROR_CODE_LABELS, code)) {
      return ERROR_CODE_LABELS[code] + suffix;
    }

    if (status !== undefined) {
      return formatHttpStatusFallback(status, fallback) + suffix;
    }

    if (record.name === 'WebRequestError') {
      return '网络连接异常，请检查网络后重试。' + suffix;
    }

    const safeMessage = sanitizeUserFacingMessage(record.message);
    if (safeMessage) {
      return safeMessage + suffix;
    }
  }

  return fallback + suffix;
}

export function formatFenceScopeLabel(
  scope: string | null | undefined,
): string {
  if (!scope) return '待核实';
  return FENCE_SCOPE_LABELS[scope] ?? '受控范围';
}

export function formatOrderStatusLabel(
  status: string | null | undefined,
): string {
  if (!status) return '待核实';
  return ORDER_STATUS_LABELS[status.toLowerCase()] ?? '处理中';
}

export function formatCircuitPhaseLabel(
  phase: string | null | undefined,
): string {
  if (!phase) return '待核实';
  return CIRCUIT_PHASE_LABELS[phase.toLowerCase()] ?? '状态异常';
}

export function formatReadinessStatusLabel(
  status: string | null | undefined,
): string {
  if (!status) return '待核实';
  return READINESS_STATUS_LABELS[status.toLowerCase()] ?? '待核实';
}
