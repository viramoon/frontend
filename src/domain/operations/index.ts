export const operationsFixtureSeed = 'u4-operations-v1';

// View models for the U4 adapter. Future implementations use the same-origin web client.
export type IntegrationId =
  | 'ibkr-paper'
  | 'hyperliquid'
  | 'binance'
  | 'smtp'
  | 'drive';

export type CheckOutcome =
  | 'verified'
  | 'pending_market_open'
  | 'permission_denied'
  | 'delayed'
  | 'capacity_exhausted'
  | 'unavailable'
  | 'missing_credential';

export type IntegrationCheck = {
  name: string;
  outcome: CheckOutcome;
};

export type IntegrationVersion = {
  version: number;
  product: string;
  credential: { version: number; rotatedAt: string } | null;
};

export type Integration = {
  id: IntegrationId;
  name: string;
  access: string;
  products: readonly string[];
  acceptsCredential: boolean;
  revision: number;
  draft: IntegrationVersion;
  active: IntegrationVersion | null;
  rollbackVersion: IntegrationVersion | null;
  disabledByProfile: boolean;
  test: {
    version: number;
    observedAt: string;
    outcome: CheckOutcome | 'pending' | 'superseded';
    checks: readonly IntegrationCheck[];
  } | null;
};

export type IntegrationChange =
  | { kind: 'configure'; product: string }
  | { kind: 'replaceCredential'; secret: string }
  | { kind: 'clearCredential' }
  | { kind: 'test' }
  | { kind: 'activate' }
  | { kind: 'rollback' }
  | { kind: 'disable' };

export type IntegrationsAdapter = {
  list(): Promise<readonly Integration[]>;
  change(
    id: IntegrationId,
    revision: number,
    change: IntegrationChange,
  ): Promise<void>;
};

export type Severity = 'urgent' | 'important' | 'informational';
export type AlertCondition =
  | 'source_unavailable'
  | 'disk_critical'
  | 'backup_stale'
  | 'recovery_verification_failed'
  | 'market_data_delayed'
  | 'book_out_of_sync'
  | 'backfill_failed'
  | 'backtest_failed'
  | 'backtest_completed'
  | 'backup_succeeded'
  | 'market_anomaly'
  | 'price_breakout'
  | 'price_breakdown'
  | 'rapid_price_move'
  | 'volume_spike'
  | 'option_premium_spike'
  | 'gamma_flip_touch'
  | 'call_wall_touch'
  | 'put_wall_touch'
  | 'market_permission_denied'
  | 'smtp_unavailable';

export type DeliveryStatus =
  | 'pending'
  | 'sending'
  | 'accepted'
  | 'failed'
  | 'summarized'
  | 'suppressed';

export type DeliveryDeferReason = 'quiet_hours' | 'cooldown' | 'rate_limit';
export type DeliverySuppressionReason =
  | 'rule_disabled'
  | 'rule_changed'
  | 'incident_recovered';
export type DeliveryKind =
  | 'alert'
  | 'reminder'
  | 'recovery'
  | 'test'
  | 'outage_digest';

export type DeliveryDeferralView = {
  deferredAt: string;
  availableAt: string;
  reason: DeliveryDeferReason;
};

export type DeliveryAttemptView = {
  startedAt: string;
  outcome:
    | 'sending'
    | 'accepted'
    | 'timeout'
    | 'transient'
    | 'rejected'
    | 'configuration_error'
    | 'interrupted';
};

export type Delivery = {
  status: DeliveryStatus;
  updatedAt: string;
  kind?: DeliveryKind;
  availableAt?: string;
  deferReason?: DeliveryDeferReason | null;
  deferrals?: readonly DeliveryDeferralView[];
  suppressionReason?: DeliverySuppressionReason | null;
  summaryId?: string | null;
  summaryAlertId?: string | null;
  summaryStatus?: DeliveryStatus | null;
  summaryAttempts?: readonly DeliveryAttemptView[];
  summaryDeferrals?: readonly DeliveryDeferralView[];
  replacesId?: string | null;
  attempts: readonly DeliveryAttemptView[];
};

export type SilenceAuditView = {
  until: string;
  reason: string;
  startedBy: string;
  startedAt: string;
  endedAt?: string | null;
  endedBy?: string | null;
  endAction?: 'released' | 'replaced' | null;
};

export type Alert = {
  id: string;
  condition: AlertCondition;
  severity: Severity;
  active: boolean | null;
  inactiveReason?:
    | 'backup_disabled'
    | 'backup_no_alert'
    | 'backup_timeout_unconfirmed';
  observedAt: string;
  acknowledgedAt: string | null;
  silencedUntil: string | null;
  silenceAudit?: SilenceAuditView | null;
  duplicateCount?: number;
  lastDuplicateAt?: string | null;
  deliveries: readonly Delivery[];
};

export type ManualSilenceActions = {
  silence(id: string, until: string, reason: string): Promise<void>;
  unsilence(id: string): Promise<void>;
};

export type AlertsAdapter = {
  list(
    signal?: AbortSignal,
    filter?: { unacknowledged?: boolean },
  ): Promise<readonly Alert[]>;
  detail?(id: string, signal?: AbortSignal): Promise<Alert>;
  readSilence?(
    id: string,
    signal?: AbortSignal,
  ): Promise<SilenceAuditView | null>;
  acknowledge(id: string): Promise<void>;
  silence?(id: string, durationMinutes: 60 | null): Promise<void>;
  manualSilence?: ManualSilenceActions;
};

export const ruleMaxSeconds = 604800;
export const reminderMinSeconds = 60;

export function validRuleIntervals(
  severity: Severity,
  cooldown: number | null,
  reminder: number | null,
) {
  return (
    (cooldown === null ||
      (Number.isInteger(cooldown) &&
        cooldown >= 0 &&
        cooldown <= ruleMaxSeconds)) &&
    (reminder === null ||
      (severity === 'urgent' &&
        Number.isInteger(reminder) &&
        reminder >= reminderMinSeconds &&
        reminder <= ruleMaxSeconds))
  );
}

export type RuleSettings = {
  enabled: boolean;
  emailEnabled: boolean;
  minOccurrences: number;
  cooldownSeconds: number | null;
  reminderSeconds?: number | null;
};

export type NotificationRule = RuleSettings & {
  id: string;
  revision: number;
  condition: AlertCondition;
  severity: Severity;
  silencedUntil: string | null;
  silenceAudit?: SilenceAuditView | null;
};

export type NotificationsAdapter = {
  read(signal?: AbortSignal): Promise<{
    recipientConfigured: boolean | null;
    timezone: string | null;
    quietStart: string | null;
    quietEnd: string | null;
    rules: readonly NotificationRule[];
  }>;
  detail?(id: string, signal?: AbortSignal): Promise<NotificationRule>;
  readRuleSilence?(
    id: string,
    signal?: AbortSignal,
  ): Promise<SilenceAuditView | null>;
  manualSilence?: ManualSilenceActions;
  saveRule(id: string, revision: number, settings: RuleSettings): Promise<void>;
  startEmailTest(idempotencyKey: string): Promise<void>;
  readEmailTest(
    idempotencyKey: string,
    signal?: AbortSignal,
  ): Promise<Delivery | null>;
};

export type DriveBackupCoverageSummary = {
  status: 'observed' | 'legacy' | 'missing';
  alert: boolean;
  ageSeconds: number | null;
  hourlyChainLength: number;
  currentFullAt: string | null;
  currentHourlyAt: string | null;
  currentRecoverableAt: string | null;
  currentRecoverablePoint: string | null;
};

export type DriveDisasterRecoverySummary = {
  point: string;
  recoverableAt: string;
  verifiedAt: string;
  ageSeconds: number;
  chainRecords: number;
  alert: boolean;
};

export type DriveBackupObservation = {
  state: 'verified' | 'degraded';
  noVerifiedPoint?: boolean;
  observedAt: string | null;
  lastRecoverableAt: string | null;
  lastRecoverablePoint?: string | null;
  lastFullAt: string | null;
  lastHourlyAt: string | null;
  lastDrill: {
    finishedAt: string;
    passed?: boolean;
    point?: string;
    recoverableAt?: string;
  } | null;
  coverage?: DriveBackupCoverageSummary | null;
  disasterRecovery?: DriveDisasterRecoverySummary | null;
};

export type DriveBackup =
  | { state: 'disabled' }
  | { state: 'unavailable'; alert: boolean }
  | (DriveBackupObservation & {
      ageSeconds: number | null;
      alert: boolean;
      overdue: boolean;
    });

export const backupMaxAgeSeconds = 3600;

export type SystemDetails = {
  sources: readonly {
    id: IntegrationId;
    name: string;
    status: CheckOutcome | 'disabled' | 'disabled_by_profile';
    permissions: readonly IntegrationCheck[];
    lines: { inUse: number; limit: number } | null;
    depth: { inUse: number; limit: number } | null;
    lastEventAt: string | null;
    gap: {
      start: string;
      end: string;
      status: 'bar_only' | 'unrecoverable';
    } | null;
    durableAt: string | null;
    projectedAt: string | null;
  }[];
  backup: DriveBackup;
  email: {
    status: 'idle' | 'healthy' | 'degraded' | 'unavailable';
    lastAttempt: Delivery | null;
  };
};

export type OperationsAdapter = {
  integrations: IntegrationsAdapter;
  alerts: AlertsAdapter;
  notifications: NotificationsAdapter;
  readSystem(): Promise<SystemDetails>;
};

export class OperationError extends Error {
  constructor(
    readonly code:
      | 'conflict'
      | 'invalid'
      | 'unavailable'
      | 'forbidden'
      | 'uncertain',
  ) {
    super(code);
  }
}

export type AlertInvestigationLink = {
  label: string;
  to: string;
};

export function alertInvestigationLinks(
  condition: AlertCondition,
): readonly AlertInvestigationLink[] {
  switch (condition) {
    case 'backup_stale':
    case 'backup_succeeded':
    case 'recovery_verification_failed':
      return [{ label: '查看恢复水位', to: '/system#drive-backup' }];
    case 'source_unavailable':
    case 'market_permission_denied':
    case 'disk_critical':
      return [
        { label: '查看源水位与恢复 ↗', to: '/system' },
        { label: '接口与生产机 ↗', to: '/settings/integrations' },
      ];
    case 'backfill_failed':
    case 'market_data_delayed':
      return [
        { label: '查看分钟空洞图 ↗', to: '/market/coverage' },
        { label: '查看采集水位 ↗', to: '/system' },
      ];
    case 'book_out_of_sync':
      return [{ label: '查看盘口同步状态 ↗', to: '/trading' }];
    case 'backtest_failed':
    case 'backtest_completed':
      return [{ label: '调查回测作业 ↗', to: '/backtests?view=strategy' }];
    case 'market_anomaly':
    case 'price_breakout':
    case 'price_breakdown':
    case 'rapid_price_move':
    case 'volume_spike':
      return [{ label: '打开市场雷达调查 ↗', to: '/market/radar' }];
    case 'option_premium_spike':
      return [
        { label: '调查期权流水 ↗', to: '/options/flow' },
        { label: '雷达期权大单 ↗', to: '/market/radar?view=tape' },
      ];
    case 'gamma_flip_touch':
    case 'call_wall_touch':
    case 'put_wall_touch':
      return [{ label: '调查 GEX 关键位 ↗', to: '/options/exposure' }];
    case 'smtp_unavailable':
      return [{ label: '检查邮件投递渠道 ↗', to: '/settings/notifications' }];
  }
}
