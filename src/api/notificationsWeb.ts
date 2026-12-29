import { WebRequestError } from './index';
import {
  adminMutationHeaders,
  privateOptions as options,
  privateRequest as request,
  requestStatus as status,
} from './adminWeb';
import {
  ackAlert,
  deleteAlertSilence,
  deleteRuleSilence,
  getAlert,
  getAlertSilence,
  getChannelTest,
  getRule,
  getRuleSilence,
  listAlerts,
  listRules,
  putAlertSilence,
  putRule,
  putRuleSilence,
  startChannelTest,
} from './generated/sdk.gen';
import type {
  Alert as WebAlert,
  ChannelTestDelivery,
  Delivery as WebDelivery,
  Rule as WebRule,
  SilenceRequest,
  SilenceStatus,
} from './generated/types.gen';
import {
  OperationError,
  validRuleIntervals,
  type DriveBackup,
  type Alert,
  type AlertsAdapter,
  type Delivery,
  type ManualSilenceActions,
  type NotificationRule,
  type NotificationsAdapter,
  type SilenceAuditView,
} from '../domain/operations';
import { webRecovery } from './recoveryWeb';

async function allPages<T>(
  read: (
    cursor?: string,
  ) => Promise<{ items: T[]; next_cursor?: string | null }>,
) {
  const items: T[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await read(cursor);
    items.push(...page.items);
    cursor = page.next_cursor ?? undefined;
    if (cursor !== undefined) {
      if (seen.has(cursor)) throw new OperationError('unavailable');
      seen.add(cursor);
    }
  } while (cursor !== undefined);
  return items;
}

function deliveryView(delivery: ChannelTestDelivery | WebDelivery): Delivery {
  const isAlertDelivery = 'kind' in delivery;
  return {
    status: delivery.status,
    updatedAt: delivery.updated_at,
    availableAt: delivery.available_at,
    deferReason: delivery.defer_reason ?? null,
    deferrals: (delivery.deferrals ?? []).map((d) => ({
      deferredAt: d.deferred_at,
      availableAt: d.available_at,
      reason: d.reason,
    })),
    ...(isAlertDelivery
      ? {
          kind: delivery.kind,
          suppressionReason: delivery.suppression_reason ?? null,
          summaryId: delivery.summary_id ?? null,
          summaryAlertId: delivery.summary_alert_id ?? null,
          summaryStatus: delivery.summary_status ?? null,
          summaryAttempts: (delivery.summary_attempts ?? []).map(
            ({ started_at, outcome }) => ({
              startedAt: started_at,
              outcome,
            }),
          ),
          summaryDeferrals: (delivery.summary_deferrals ?? []).map((d) => ({
            deferredAt: d.deferred_at,
            availableAt: d.available_at,
            reason: d.reason,
          })),
          replacesId: delivery.replaces_id ?? null,
        }
      : {}),
    attempts: delivery.attempts.map(({ started_at, outcome }) => ({
      startedAt: started_at,
      outcome,
    })),
  };
}

type SilenceTarget = { id: string; silenced_until?: string | null };
type ReadSilence = (id: string) => Promise<SilenceStatus>;
type ResolvedSilence = {
  until: string | null;
  audit: SilenceAuditView | null;
};

function silenceAuditFromStatus(
  response: SilenceStatus,
): SilenceAuditView | null {
  if (!response.silence) return null;
  const s = response.silence;
  return {
    until: s.until,
    reason: s.reason,
    startedBy: s.started_by,
    startedAt: s.started_at,
    endedAt: s.ended_at ?? null,
    endedBy: s.ended_by ?? null,
    endAction: s.end_action ?? null,
  };
}

async function resolveSilence(
  entry: SilenceTarget,
  read: ReadSilence,
): Promise<ResolvedSilence> {
  // A null deadline is authoritative. Only older servers omit this field.
  if (entry.silenced_until !== undefined) {
    return { until: entry.silenced_until, audit: null };
  }
  const response = await read(entry.id);
  return {
    until: response.active ? (response.silence?.until ?? null) : null,
    audit: response.active ? silenceAuditFromStatus(response) : null,
  };
}

// Limit concurrent requests to the old per-target W5 endpoint during upgrades.
async function mapSilences<T extends SilenceTarget, View>(
  entries: T[],
  read: ReadSilence,
  view: (entry: T, resolved: ResolvedSilence) => View,
) {
  if (entries.every((entry) => entry.silenced_until !== undefined))
    return entries.map((entry) =>
      view(entry, { until: entry.silenced_until ?? null, audit: null }),
    );
  const items: View[] = [];
  for (let index = 0; index < entries.length; index += 4) {
    const batch = entries.slice(index, index + 4);
    items.push(
      ...(await Promise.all(
        batch.map(async (entry) =>
          view(entry, await resolveSilence(entry, read)),
        ),
      )),
    );
  }
  return items;
}

const readAlertSilence = (id: string, signal?: AbortSignal) =>
  getAlertSilence({ ...options, path: { id }, signal }).then(
    ({ data }) => data,
  );

const readRuleSilence = (id: string, signal?: AbortSignal) =>
  getRuleSilence({ ...options, path: { id }, signal }).then(({ data }) => data);

function manualSilence(target: 'alert' | 'rule'): ManualSilenceActions {
  const put = target === 'alert' ? putAlertSilence : putRuleSilence;
  const remove = target === 'alert' ? deleteAlertSilence : deleteRuleSilence;
  const read = target === 'alert' ? readAlertSilence : readRuleSilence;

  function change(id: string, body?: SilenceRequest) {
    return request(async () => {
      const headers = await adminMutationHeaders('notifications');
      const write = {
        ...options,
        path: { id },
        headers,
        signal: AbortSignal.timeout(10_000),
      };
      try {
        await (body ? put({ ...write, body }) : remove(write));
      } catch (error) {
        const code = status(error);
        if (code !== 504 && code !== undefined) throw error;
        // A timed-out write may have committed. Confirm against W5 before retrying.
        const current = await read(id, AbortSignal.timeout(10_000)).catch(
          () => null,
        );
        if (
          !current ||
          (body
            ? !current.active ||
              !current.silence ||
              Date.parse(current.silence.until) !== Date.parse(body.until) ||
              current.silence.reason !== body.reason
            : current.active)
        ) {
          throw new OperationError('uncertain');
        }
      }
    });
  }

  return {
    silence: (id, until, reason) =>
      change(id, { until, reason: reason.trim() }),
    unsilence: (id) => change(id),
  };
}

function incidentActive(alert: WebAlert) {
  if (alert.incident_active !== undefined) return alert.incident_active;
  // Older servers only expose the event phase and disposition.
  if (alert.phase === 'recovered') return false;
  return alert.disposition === 'observed' || alert.disposition === 'ignored'
    ? null
    : true;
}

function needsBackupStatus(alert: WebAlert) {
  return alert.condition === 'backup_stale' && incidentActive(alert) === true;
}

function backupForAlerts(alerts: WebAlert[], signal?: AbortSignal) {
  return alerts.some(needsBackupStatus)
    ? webRecovery.backup(signal).catch(() => null)
    : null;
}

function backupActivity(backup: DriveBackup | null) {
  if (backup?.state === 'disabled') return false;
  if (!backup || backup.state === 'unavailable' || backup.ageSeconds === null)
    return null;
  return backup.overdue;
}

function alertView(
  alert: WebAlert,
  backup: DriveBackup | null,
  resolved: ResolvedSilence,
): Alert {
  const checkBackup = needsBackupStatus(alert);
  const active = checkBackup ? backupActivity(backup) : incidentActive(alert);
  return {
    id: alert.id,
    condition: alert.condition,
    severity: alert.severity,
    active,
    inactiveReason:
      checkBackup && active === false
        ? backup?.state === 'disabled'
          ? 'backup_disabled'
          : backup?.alert
            ? 'backup_timeout_unconfirmed'
            : 'backup_no_alert'
        : undefined,
    observedAt: alert.observed_at,
    acknowledgedAt: alert.acknowledged_at ?? null,
    silencedUntil: resolved.until,
    silenceAudit: resolved.audit,
    duplicateCount: alert.duplicate_count,
    lastDuplicateAt: alert.last_duplicate_at ?? null,
    deliveries: alert.deliveries.map(deliveryView),
  };
}

function ruleView(rule: WebRule, resolved: ResolvedSilence): NotificationRule {
  return {
    id: rule.id,
    condition: rule.condition,
    severity: rule.severity,
    revision: rule.revision,
    enabled: rule.enabled,
    emailEnabled: rule.email_enabled,
    minOccurrences: rule.min_occurrences,
    cooldownSeconds: rule.cooldown_seconds ?? null,
    reminderSeconds: rule.reminder_seconds ?? null,
    silencedUntil: resolved.until,
    silenceAudit: resolved.audit,
  };
}

export const webAlerts = {
  list: (signal?: AbortSignal, filter?: { unacknowledged?: boolean }) =>
    request(async () => {
      const alerts = await allPages((cursor) =>
        listAlerts({
          ...options,
          signal,
          query: {
            cursor,
            limit: 100,
            ...(filter?.unacknowledged ? { unacknowledged: true } : {}),
          },
        }).then(({ data }) => data),
      );
      const backup = await backupForAlerts(alerts, signal);
      return mapSilences(
        alerts,
        (id) => readAlertSilence(id, signal),
        (alert, resolved) => alertView(alert, backup, resolved),
      );
    }),
  detail: (id, signal?: AbortSignal) =>
    request(async () => {
      const { data: alert } = await getAlert({
        ...options,
        path: { id },
        signal,
      });
      const [backup, resolved] = await Promise.all([
        backupForAlerts([alert], signal),
        resolveSilence(alert, (target) => readAlertSilence(target, signal)),
      ]);
      return alertView(alert, backup, resolved);
    }),
  readSilence: (id, signal?: AbortSignal) =>
    request(async () => {
      const data = await readAlertSilence(id, signal);
      return silenceAuditFromStatus(data);
    }),
  manualSilence: manualSilence('alert'),
  acknowledge: (id) =>
    request(async () => {
      const headers = await adminMutationHeaders('notifications');
      try {
        await ackAlert({
          ...options,
          path: { id },
          headers,
          signal: AbortSignal.timeout(10_000),
        });
      } catch (error) {
        const code = status(error);
        if (code !== 504 && code !== undefined) throw error;
        const { data } = await getAlert({ ...options, path: { id } });
        if (!data.acknowledged_at) throw error;
      }
    }),
} satisfies AlertsAdapter;

export const webNotifications = {
  read: (signal?: AbortSignal) =>
    request(async () => {
      const rules = await allPages((cursor) =>
        listRules({ ...options, signal, query: { cursor, limit: 100 } }).then(
          ({ data }) => data,
        ),
      );
      return {
        // W3 reads rules and test records. Channel settings are managed by web.
        recipientConfigured: null,
        timezone: null,
        quietStart: null,
        quietEnd: null,
        rules: await mapSilences(
          rules,
          (id) => readRuleSilence(id, signal),
          ruleView,
        ),
      };
    }),
  detail: (id, signal?: AbortSignal) =>
    request(async () => {
      const { data } = await getRule({ ...options, path: { id }, signal });
      return ruleView(
        data,
        await resolveSilence(data, (target) => readRuleSilence(target, signal)),
      );
    }),
  readRuleSilence: (id, signal?: AbortSignal) =>
    request(async () => {
      const data = await readRuleSilence(id, signal);
      return silenceAuditFromStatus(data);
    }),
  manualSilence: manualSilence('rule'),
  saveRule: (id, revision, settings) =>
    request(async () => {
      if (!Number.isSafeInteger(revision) || revision < 1)
        throw new OperationError('invalid');
      const headers = await adminMutationHeaders('notifications');
      const path = { id };
      const { data: current } = await getRule({ ...options, path });
      if (current.revision !== revision) throw new OperationError('conflict');
      const body = {
        condition: current.condition,
        severity: current.severity,
        reminder_seconds:
          settings.reminderSeconds !== undefined
            ? settings.reminderSeconds
            : (current.reminder_seconds ?? null),
        enabled: settings.enabled,
        email_enabled: settings.emailEnabled,
        min_occurrences: settings.minOccurrences,
        cooldown_seconds: settings.cooldownSeconds,
      };
      if (
        !validRuleIntervals(
          body.severity,
          body.cooldown_seconds,
          body.reminder_seconds,
        )
      )
        throw new OperationError('invalid');
      try {
        await putRule({
          ...options,
          path,
          headers: { ...headers, 'If-Match': `"${revision}"` },
          body,
          signal: AbortSignal.timeout(10_000),
        });
      } catch (error) {
        const code = status(error);
        if (code !== 504 && code !== undefined) throw error;
        const { data: confirmed } = await getRule({ ...options, path });
        if (
          confirmed.revision <= revision ||
          confirmed.condition !== body.condition ||
          confirmed.severity !== body.severity ||
          (confirmed.reminder_seconds ?? null) !== body.reminder_seconds ||
          confirmed.enabled !== body.enabled ||
          confirmed.email_enabled !== body.email_enabled ||
          confirmed.min_occurrences !== body.min_occurrences ||
          (confirmed.cooldown_seconds ?? null) !== body.cooldown_seconds
        )
          throw error;
      }
    }),
  startEmailTest: (key) =>
    request(async () => {
      const headers = await adminMutationHeaders('notifications');
      await startChannelTest({
        ...options,
        path: { id: 'email' },
        headers: { ...headers, 'Idempotency-Key': key },
        signal: AbortSignal.timeout(10_000),
      });
    }),
  readEmailTest: (key, signal) =>
    request(async () => {
      try {
        const { data } = await getChannelTest({
          ...options,
          path: { id: 'email', testId: key },
          signal,
        });
        return deliveryView(data);
      } catch (error) {
        if (
          error instanceof WebRequestError &&
          error.status === 404 &&
          error.code === 'notification_not_found'
        )
          return null;
        throw error;
      }
    }),
} satisfies NotificationsAdapter;

export type AlertsOverview = {
  pendingCount: number;
  urgentPendingCount: number;
  totalFetched: number;
  hasMore: boolean;
};

export function readAlertsOverview(
  signal?: AbortSignal,
): Promise<AlertsOverview> {
  return request(async () => {
    const { data } = await listAlerts({
      ...options,
      signal,
      query: { limit: 100, unacknowledged: true },
    });
    let pendingCount = 0;
    let urgentPendingCount = 0;
    for (const item of data.items) {
      if (
        !item.acknowledged_at &&
        (item.disposition === 'pending' || item.disposition === 'in_app') &&
        incidentActive(item) === true
      ) {
        pendingCount++;
        if (item.severity === 'urgent') urgentPendingCount++;
      }
    }
    return {
      pendingCount,
      urgentPendingCount,
      totalFetched: data.items.length,
      hasMore: Boolean(data.next_cursor),
    };
  });
}
