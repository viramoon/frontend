import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import {
  alertInvestigationLinks,
  type Alert,
  type AlertCondition,
  type AlertsAdapter,
} from '../../domain/operations';
import { CausalLineageBar } from '../../components/CausalLineageBar';
import {
  conditionLabels,
  DeliveryDetails,
  FixtureNotice,
  OperationsReadState,
  severityLabels,
  UtcTime,
  useOperation,
} from '../../components/OperationsStates';
import { DataState } from '../../components/TerminalStates';
import { ManualSilence, SilenceStatus } from './ManualSilence';

function replayHref(path: string, search: string) {
  const active = extractReplayParams(search);
  if (!active.size) return path;
  const [beforeHash, hash] = path.split('#', 2);
  const [pathname, query] = beforeHash.split('?', 2);
  const params = new URLSearchParams(query);
  if (active.get('portfolio') === 'replay') {
    const sub = params.get('portfolio');
    if ((sub === 'accounts' || sub === 'subaccounts') && !params.has('view')) {
      params.set('view', sub);
    }
  }
  for (const [key, value] of active) params.set(key, value);
  return `${pathname}?${params}${hash !== undefined ? `#${hash}` : ''}`;
}

const inactiveLabels: Record<NonNullable<Alert['inactiveReason']>, string> = {
  backup_disabled: '异地备份已关闭',
  backup_no_alert: '当前备份水位未告警',
  backup_timeout_unconfirmed: '当前未确认恢复点超时',
};

const businessConditions = new Set<AlertCondition>([
  'backtest_failed',
  'backtest_completed',
  'market_anomaly',
  'price_breakout',
  'price_breakdown',
  'rapid_price_move',
  'volume_spike',
  'option_premium_spike',
  'gamma_flip_touch',
  'call_wall_touch',
  'put_wall_touch',
]);
const oneTimeConditions = new Set<AlertCondition>([
  'backtest_failed',
  'backtest_completed',
  'option_premium_spike',
]);
const categories = { operations: '运维告警', business: '业务告警' };
type Category = keyof typeof categories;
type AlertViewMode = 'cards' | 'table';

function categoryOf(condition: AlertCondition): Category {
  return businessConditions.has(condition) ? 'business' : 'operations';
}

function alertPhaseText(alert: Alert): string {
  const { condition, active, inactiveReason } = alert;
  if (active === null) {
    return condition === 'backup_stale' ? '恢复水位当前无法核验' : '未触发';
  }
  if (active) {
    return oneTimeConditions.has(condition) ? '已触发' : '持续中';
  }
  return inactiveReason ? inactiveLabels[inactiveReason] : '已恢复';
}

function AlertCard({
  alert,
  adapter,
  refresh,
}: {
  alert: Alert;
  adapter: AlertsAdapter;
  refresh: () => Promise<unknown>;
}) {
  const {
    id,
    condition,
    severity,
    active,
    observedAt,
    acknowledgedAt,
    silencedUntil,
    deliveries,
  } = alert;
  const { search } = useLocation();
  const { pending, error, message, run } = useOperation(refresh);
  const title = `alert-${id}`;
  const unverifiedBackup = condition === 'backup_stale' && active === null;
  const silence = adapter.silence;
  const links = alertInvestigationLinks(condition);

  return (
    <section className="operations-card" aria-labelledby={title}>
      <h2 id={title}>
        {unverifiedBackup ? 'Drive 恢复水位事件' : conditionLabels[condition]}
      </h2>
      <p>
        <span className="operations-badge">
          {categories[categoryOf(condition)]}
        </span>{' '}
        <span className="operations-badge" data-status={severity}>
          {severityLabels[severity]}
        </span>{' '}
        {alertPhaseText(alert)}
        {alert.duplicateCount !== undefined && alert.duplicateCount > 0 && (
          <>
            {' '}
            <span className="operations-badge">
              重复归并 ×{alert.duplicateCount}
            </span>
          </>
        )}
      </p>
      <dl className="operations-fields">
        <dt>观察时间</dt>
        <dd>
          <UtcTime value={observedAt} />
        </dd>
        {alert.duplicateCount !== undefined &&
          alert.duplicateCount > 0 &&
          alert.lastDuplicateAt && (
            <>
              <dt>最近重复时间</dt>
              <dd>
                <UtcTime value={alert.lastDuplicateAt} />
              </dd>
            </>
          )}
        <dt>确认状态</dt>
        <dd>
          {acknowledgedAt ? (
            <>
              已确认 · <UtcTime value={acknowledgedAt} />
            </>
          ) : (
            '待确认'
          )}
        </dd>
        <dt>静默状态</dt>
        <dd>
          {silence || adapter.manualSilence ? (
            <SilenceStatus
              until={silencedUntil}
              audit={alert.silenceAudit}
              targetId={id}
              loadAudit={adapter.readSilence}
            />
          ) : (
            '主动静默待 web 接口'
          )}
        </dd>
      </dl>
      <h3>邮件投递</h3>
      {deliveries.length ? (
        deliveries.map((delivery, index) => (
          <DeliveryDetails
            key={`${delivery.updatedAt}-${index}`}
            delivery={delivery}
          />
        ))
      ) : (
        <p>暂无投递记录。</p>
      )}
      <div className="operations-actions">
        <button
          type="button"
          className="refresh"
          disabled={pending || Boolean(acknowledgedAt)}
          onClick={() =>
            void run(() => adapter.acknowledge(id), '事件已确认。')
          }
        >
          确认告警
        </button>
        {silence && (
          <button
            type="button"
            className="refresh"
            disabled={pending || !active}
            onClick={() => {
              void run(
                () => silence(id, silencedUntil ? null : 60),
                silencedUntil ? '已解除静默。' : '事件已静默一小时。',
              );
            }}
          >
            {silencedUntil ? '解除静默' : '静默一小时'}
          </button>
        )}
        {links.map((item) => (
          <Link
            key={`${item.to}:${item.label}`}
            to={replayHref(item.to, search)}
          >
            {item.label}
          </Link>
        ))}
      </div>
      {adapter.manualSilence && (
        <ManualSilence
          actions={adapter.manualSilence}
          id={id}
          until={silencedUntil}
          pending={pending}
          run={run}
        />
      )}
      {error && (
        <p className="operations-feedback" role="alert">
          {error}
        </p>
      )}
      <div role="status">{pending ? '正在更新…' : message}</div>
    </section>
  );
}

function compactDeliverySummary(deliveries: Alert['deliveries']): {
  text: string;
  tone: 'ok' | 'warn' | 'fault' | 'muted';
} {
  const latest = deliveries[0];
  if (!latest) return { text: '暂无投递', tone: 'muted' };
  const suffix =
    latest.deferReason === 'quiet_hours'
      ? ' · DND 延后'
      : latest.deferReason
        ? ' · 频控延后'
        : latest.kind === 'outage_digest' || latest.status === 'summarized'
          ? ' · 故障汇总'
          : '';
  if (latest.status === 'accepted')
    return { text: `中继已收${suffix}`, tone: 'ok' };
  if (latest.status === 'failed')
    return { text: `投递失败${suffix}`, tone: 'fault' };
  if (latest.status === 'summarized')
    return { text: '已并入汇总', tone: 'warn' };
  if (latest.status === 'suppressed')
    return { text: '已按规则抑制', tone: 'muted' };
  return {
    text: `${latest.status === 'sending' ? '投递中' : '待投递'}${suffix}`,
    tone: 'warn',
  };
}

function AlertTableRow({
  alert,
  adapter,
  refresh,
}: {
  alert: Alert;
  adapter: AlertsAdapter;
  refresh: () => Promise<unknown>;
}) {
  const {
    id,
    condition,
    severity,
    active,
    observedAt,
    acknowledgedAt,
    silencedUntil,
    deliveries,
  } = alert;
  const { search } = useLocation();
  const { pending, error, message, run } = useOperation(refresh);
  const unverifiedBackup = condition === 'backup_stale' && active === null;
  const silence = adapter.silence;
  const links = alertInvestigationLinks(condition);
  const deliveryBrief = compactDeliverySummary(deliveries);

  return (
    <tr>
      <th scope="row">
        <strong>
          {unverifiedBackup ? 'Drive 恢复水位事件' : conditionLabels[condition]}
        </strong>
        <span className="operations-table-sub">
          {categories[categoryOf(condition)]}
        </span>
      </th>
      <td>
        <span className="operations-badge" data-status={severity}>
          {severityLabels[severity]}
        </span>
        <span className="operations-table-sub">
          {alertPhaseText(alert)}
          {alert.duplicateCount !== undefined && alert.duplicateCount > 0
            ? ` · 重复归并 ×${alert.duplicateCount}`
            : ''}
        </span>
        <span
          className="operations-delivery-mini"
          data-tone={deliveryBrief.tone}
        >
          投递：{deliveryBrief.text}
        </span>
      </td>
      <td>
        <UtcTime value={observedAt} />
        <span className="operations-table-sub">
          {acknowledgedAt ? (
            <>
              已确认 · <UtcTime value={acknowledgedAt} />
            </>
          ) : (
            '待确认'
          )}
        </span>
      </td>
      <td>
        <div>
          {silence || adapter.manualSilence ? (
            <SilenceStatus
              until={silencedUntil}
              audit={alert.silenceAudit}
              targetId={id}
              loadAudit={adapter.readSilence}
            />
          ) : (
            '主动静默待 web 接口'
          )}
        </div>
        {silence && (
          <div className="operations-inline-actions">
            <button
              type="button"
              className="refresh"
              disabled={pending || !active}
              onClick={() => {
                void run(
                  () => silence(id, silencedUntil ? null : 60),
                  silencedUntil ? '已解除静默。' : '事件已静默一小时。',
                );
              }}
            >
              {silencedUntil ? '解除静默' : '静默一小时'}
            </button>
          </div>
        )}
        {adapter.manualSilence &&
          (silencedUntil ? (
            <div className="operations-inline-actions">
              <ManualSilence
                actions={adapter.manualSilence}
                id={id}
                until={silencedUntil}
                pending={pending}
                run={run}
              />
            </div>
          ) : (
            <details
              className="operations-silence-popover"
              onKeyDown={(event) => {
                if (event.key === 'Escape' && event.currentTarget.open) {
                  event.preventDefault();
                  event.stopPropagation();
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector('summary')?.focus();
                }
              }}
            >
              <summary>内联静默 ▾</summary>
              <div className="operations-silence-popover-body">
                <ManualSilence
                  actions={adapter.manualSilence}
                  id={id}
                  until={silencedUntil}
                  pending={pending}
                  run={run}
                />
              </div>
            </details>
          ))}
      </td>
      <td>
        <div className="operations-inline-actions">
          <button
            type="button"
            className="refresh"
            disabled={pending || Boolean(acknowledgedAt)}
            onClick={() =>
              void run(() => adapter.acknowledge(id), '事件已确认。')
            }
          >
            确认告警
          </button>
          {links.map((item) => (
            <Link
              key={`${item.to}:${item.label}`}
              to={replayHref(item.to, search)}
            >
              {item.label}
            </Link>
          ))}
        </div>
        {error && (
          <p className="operations-feedback" role="alert">
            {error}
          </p>
        )}
        <div role="status">{pending ? '正在更新…' : message}</div>
      </td>
    </tr>
  );
}

function AlertPostureStrip({ items }: { items: readonly Alert[] }) {
  let ongoingUrgent = 0;
  let ongoingImportant = 0;
  let unackedOngoing = 0;
  let silenced = 0;
  let urgentTotal = 0;
  let importantTotal = 0;
  let infoTotal = 0;

  for (const item of items) {
    const ongoing =
      item.active === true && !oneTimeConditions.has(item.condition);
    if (ongoing) {
      if (item.severity === 'urgent') ongoingUrgent += 1;
      if (item.severity === 'important') ongoingImportant += 1;
      if (!item.acknowledgedAt) unackedOngoing += 1;
    }
    if (item.silencedUntil) silenced += 1;
    if (item.severity === 'urgent') urgentTotal += 1;
    else if (item.severity === 'important') importantTotal += 1;
    else infoTotal += 1;
  }

  return (
    <div className="operations-alert-posture" aria-hidden="true">
      <div className="operations-alert-posture-metrics">
        <span data-tone={ongoingUrgent > 0 ? 'fault' : 'muted'}>
          持续紧急 <strong>{ongoingUrgent}</strong>
        </span>
        <span data-tone={ongoingImportant > 0 ? 'warn' : 'muted'}>
          持续重要 <strong>{ongoingImportant}</strong>
        </span>
        <span data-tone={unackedOngoing > 0 ? 'accent' : 'muted'}>
          待确认持续 <strong>{unackedOngoing}</strong>
        </span>
        <span data-tone={silenced > 0 ? 'gold' : 'muted'}>
          已静默 <strong>{silenced}</strong>
        </span>
      </div>
      <div className="operations-alert-bar">
        {(
          [
            ['urgent', urgentTotal],
            ['important', importantTotal],
            ['informational', infoTotal],
          ] as const
        ).map(([sev, count]) =>
          count > 0 ? (
            <span key={sev} data-severity={sev} style={{ flexGrow: count }} />
          ) : null,
        )}
      </div>
    </div>
  );
}

export function Alerts({
  adapter,
  fixture = false,
}: {
  adapter: AlertsAdapter;
  fixture?: boolean;
}) {
  const { search } = useLocation();
  const [onlyUnacknowledged, setOnlyUnacknowledged] = useState(false);
  const [serverUnacknowledged, setServerUnacknowledged] = useState(false);
  const [category, setCategory] = useState<Category | 'all'>('all');
  const [viewMode, setViewMode] = useState<AlertViewMode>('cards');
  const alerts = useQuery({
    queryKey: serverUnacknowledged
      ? ['u4', fixture ? 'fixture' : 'web', 'alerts', 'unacknowledged']
      : ['u4', fixture ? 'fixture' : 'web', 'alerts'],
    queryFn: ({ signal }) =>
      adapter.list(signal, {
        unacknowledged: serverUnacknowledged || undefined,
      }),
    staleTime: 0,
    refetchInterval: 30_000,
  });
  const visible = alerts.data?.filter(
    (alert) =>
      (category === 'all' || categoryOf(alert.condition) === category) &&
      (!onlyUnacknowledged ||
        (alert.active &&
          !alert.acknowledgedAt &&
          !oneTimeConditions.has(alert.condition))),
  );

  return (
    <section className="operations-page" aria-labelledby="alerts-title">
      <div className="operations-header-row">
        <h1 id="alerts-title">事件</h1>
        <nav className="operations-nav-links" aria-label="事件关联页面">
          <Link
            to={replayHref('/settings/notifications', search)}
            className="operations-nav-link"
          >
            配置通知规则与静默 ↗
          </Link>
          <Link
            to={replayHref('/system', search)}
            className="operations-nav-link"
          >
            系统运行与恢复水位 ↗
          </Link>
        </nav>
      </div>
      <CausalLineageBar
        ariaLabel="数据采集供给链"
        chainName="数据采集供给链"
        upstream={{
          stageLabel: '上游输入 / 来源',
          title: '外部源连接与额度',
          detail: 'IBKR · ThetaData · Drive',
          to: replayHref('/settings/integrations', search),
          links: [
            {
              label: '通知规则 ↗',
              to: replayHref('/settings/notifications', search),
            },
          ],
        }}
        focus={{
          stageLabel: '当前聚焦对象',
          title: '告警事件与投递证据',
          detail: visible ? `${visible.length} 条可见事件` : '读取中',
        }}
        downstream={{
          stageLabel: '下游消费 / 去向',
          title: '源水位与空洞排查',
          to: replayHref('/system', search),
          links: [
            {
              label: '分钟空洞图 ↗',
              to: replayHref('/market/coverage', search),
            },
            { label: '市场雷达 ↗', to: replayHref('/market/radar', search) },
          ],
        }}
      />
      {fixture && <FixtureNotice />}
      {visible && !alerts.isError ? (
        <>
          <div className="operations-actions">
            <label>
              告警类别
              <select
                value={category}
                onChange={(event) =>
                  setCategory(event.target.value as Category | 'all')
                }
              >
                <option value="all">全部类别</option>
                <option value="operations">{categories.operations}</option>
                <option value="business">{categories.business}</option>
              </select>
            </label>
            <label className="operations-checkbox">
              <input
                type="checkbox"
                checked={onlyUnacknowledged}
                onChange={(event) =>
                  setOnlyUnacknowledged(event.target.checked)
                }
              />
              只看尚未确认的持续告警
            </label>
            {!fixture && (
              <button
                type="button"
                className="refresh"
                aria-pressed={serverUnacknowledged}
                onClick={() => setServerUnacknowledged((prev) => !prev)}
              >
                {serverUnacknowledged
                  ? '恢复拉取全部事件'
                  : '服务端仅拉取未确认'}
              </button>
            )}
            <div
              className="operations-view-switch"
              role="group"
              aria-label="事件视图模式"
            >
              <button
                type="button"
                aria-pressed={viewMode === 'cards'}
                onClick={() => setViewMode('cards')}
              >
                卡片视图
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'table'}
                onClick={() => setViewMode('table')}
              >
                紧凑表格
              </button>
            </div>
          </div>
          {visible.length ? (
            <>
              <AlertPostureStrip items={visible} />
              {viewMode === 'table' ? (
                <div className="operations-table-scroll">
                  <table className="operations-table" aria-label="告警事件列表">
                    <thead>
                      <tr>
                        <th scope="col">事件 / 类别</th>
                        <th scope="col">级别 / 状态</th>
                        <th scope="col">观察时间 / 确认</th>
                        <th scope="col">静默状态与内联操作</th>
                        <th scope="col">定位与确认</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((alert) => (
                        <AlertTableRow
                          key={alert.id}
                          alert={alert}
                          adapter={adapter}
                          refresh={alerts.refetch}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="operations-grid">
                  {visible.map((alert) => (
                    <AlertCard
                      key={alert.id}
                      alert={alert}
                      adapter={adapter}
                      refresh={alerts.refetch}
                    />
                  ))}
                </div>
              )}
            </>
          ) : (
            <DataState kind="empty" title="没有符合条件的告警" />
          )}
        </>
      ) : (
        <OperationsReadState
          failed={alerts.isError}
          error={alerts.error}
          retry={() => void alerts.refetch()}
        />
      )}
    </section>
  );
}
