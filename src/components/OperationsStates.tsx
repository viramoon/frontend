import { useLayoutEffect, useRef, useState } from 'react';
import {
  OperationError,
  operationsFixtureSeed,
  type AlertCondition,
  type CheckOutcome,
  type Delivery,
  type Severity,
} from '../domain/operations';
import { DataState } from './TerminalStates';
import './operations.css';

type OperationStatus =
  | CheckOutcome
  | 'pending'
  | 'superseded'
  | 'disabled'
  | 'disabled_by_profile';

const checkLabels: Record<OperationStatus, string> = {
  verified: '已验证',
  pending_market_open: '收盘待验',
  permission_denied: '权限失败',
  delayed: '延迟行情',
  capacity_exhausted: '额度已满',
  unavailable: '源不可用',
  missing_credential: '待配置凭据',
  pending: '正在测试',
  superseded: '测试已被替换',
  disabled: '已停用',
  disabled_by_profile: '按配置关闭',
};

export const conditionLabels: Record<AlertCondition, string> = {
  source_unavailable: '采集源不可用',
  disk_critical: '磁盘空间临界',
  backup_stale: 'Drive 恢复点超过一小时',
  recovery_verification_failed: '恢复校验失败',
  market_data_delayed: '行情变为延迟',
  book_out_of_sync: '盘口簿失同步',
  backfill_failed: '回补失败',
  backtest_failed: '回测失败',
  backtest_completed: '回测完成',
  backup_succeeded: '备份成功',
  market_anomaly: '行情异动',
  price_breakout: '收盘价突破阈值',
  price_breakdown: '收盘价跌破阈值',
  rapid_price_move: '短时剧烈涨跌',
  volume_spike: '短时成交放量',
  option_premium_spike: '期权大额权利金信号',
  gamma_flip_touch: '触及 Gamma Flip',
  call_wall_touch: '触及 Call Wall',
  put_wall_touch: '触及 Put Wall',
  market_permission_denied: 'Nasdaq 盘口权限失败',
  smtp_unavailable: 'SMTP 投递失败',
};

export const severityLabels: Record<Severity, string> = {
  urgent: '紧急',
  important: '重要',
  informational: '信息',
};

const deliveryLabels: Record<Delivery['status'], string> = {
  pending: '等待投递',
  sending: '正在投递',
  accepted: 'SMTP 中继已接受',
  failed: '投递失败',
  summarized: '已并入汇总',
  suppressed: '已抑制',
};

export const attemptLabels: Record<
  Delivery['attempts'][number]['outcome'],
  string
> = {
  sending: '正在投递',
  accepted: '中继已接受',
  timeout: '中继超时',
  transient: '中继暂时不可用',
  rejected: '中继拒绝',
  configuration_error: '邮件配置错误',
  interrupted: '投递中断',
};

const errors: Record<OperationError['code'], string> = {
  conflict: '状态已更新，请根据最新版本再操作。',
  invalid: '配置不符合允许的范围。',
  unavailable: '操作暂不可用，请刷新状态。',
  forbidden: '当前会话没有操作权限。',
  uncertain: '写入结果待确认。请核对刷新后的状态。',
};

export function FixtureNotice() {
  return (
    <p className="operations-source" data-fixture-seed={operationsFixtureSeed}>
      合成演示 · 更改仅在当前页面会话中生效。
    </p>
  );
}

export function UtcTime({ value }: { value: string | null }) {
  if (!value) return <>未知</>;
  return (
    <time dateTime={value}>
      {value.replace('T', ' ').replace(/(?:\.0+)?Z$/, ' UTC')}
    </time>
  );
}

export function CheckStatus({ outcome }: { outcome: OperationStatus }) {
  return (
    <span className="operations-badge" data-status={outcome}>
      {checkLabels[outcome]}
    </span>
  );
}

const deliveryKindLabels: Record<NonNullable<Delivery['kind']>, string> = {
  alert: '事件首报',
  reminder: '重复提醒',
  recovery: '恢复通知',
  test: '通道测试',
  outage_digest: '故障汇总摘要',
};

const deferReasonLabels: Record<
  NonNullable<NonNullable<Delivery['deferReason']>>,
  string
> = {
  quiet_hours: '静默时段（DND）延后',
  cooldown: '冷却窗口延后',
  rate_limit: '频控延后',
};

const suppressionReasonLabels: Record<
  NonNullable<NonNullable<Delivery['suppressionReason']>>,
  string
> = {
  rule_disabled: '规则已停用抑制',
  rule_changed: '规则修订变更抑制',
  incident_recovered: '事件已恢复抑制',
};

export function DeliveryDetails({ delivery }: { delivery: Delivery }) {
  return (
    <div className="operations-delivery">
      <span className="operations-badge" data-status={delivery.status}>
        {deliveryLabels[delivery.status]}
      </span>{' '}
      {delivery.kind &&
        delivery.kind !== 'alert' &&
        delivery.kind !== 'test' && (
          <>
            <span className="operations-badge">
              {deliveryKindLabels[delivery.kind]}
            </span>{' '}
          </>
        )}
      <UtcTime value={delivery.updatedAt} />
      {delivery.deferReason && (
        <p className="operations-note">
          延后原因：{deferReasonLabels[delivery.deferReason]}
          {delivery.availableAt && (
            <>
              {' '}
              · 预计可投递 <UtcTime value={delivery.availableAt} />
            </>
          )}
        </p>
      )}
      {delivery.suppressionReason && (
        <p className="operations-note">
          抑制原因：{suppressionReasonLabels[delivery.suppressionReason]}
        </p>
      )}
      {(delivery.summaryId || delivery.summaryStatus) && (
        <p className="operations-note">
          汇总摘要
          {delivery.summaryId ? ` #${delivery.summaryId}` : ''}
          {delivery.summaryStatus
            ? ` · 汇总状态：${deliveryLabels[delivery.summaryStatus]}`
            : ''}
          {delivery.summaryAlertId
            ? ` · 主事件 ${delivery.summaryAlertId}`
            : ''}
        </p>
      )}
      {delivery.deferrals && delivery.deferrals.length > 0 && (
        <ul className="operations-list">
          {delivery.deferrals.map((deferral, index) => (
            <li key={`${deferral.deferredAt}-${index}`}>
              延后记录 #{index + 1} · {deferReasonLabels[deferral.reason]} ·{' '}
              <UtcTime value={deferral.deferredAt} /> → 释放于{' '}
              <UtcTime value={deferral.availableAt} />
            </li>
          ))}
        </ul>
      )}
      {delivery.attempts.length > 0 && (
        <ul className="operations-list">
          {delivery.attempts.map((attempt, index) => (
            <li key={`${attempt.startedAt}-${index}`}>
              第 {index + 1} 次尝试 · {attemptLabels[attempt.outcome]} ·{' '}
              <UtcTime value={attempt.startedAt} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function OperationsReadState({
  failed,
  error,
  retry,
}: {
  failed: boolean;
  error?: Error | null;
  retry: () => void;
}) {
  if (!failed) return <DataState kind="loading" title="正在读取状态…" />;
  return (
    <div>
      <p className="operations-feedback" role="alert">
        {error instanceof OperationError && error.code === 'forbidden'
          ? '当前会话没有读取权限。'
          : '读取状态失败'}
      </p>
      <button type="button" className="refresh" onClick={retry}>
        重新读取
      </button>
    </div>
  );
}

// Request bodies stay out of React Query's mutation cache. Error bodies are
// never presented, even when an adapter throws an unexpected error.
export function useOperation(refresh?: () => Promise<unknown>) {
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function run(request: () => Promise<void>, success?: string) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError('');
    setMessage('');
    try {
      await request();
      setMessage(success ?? '');
    } catch (cause) {
      setError(
        cause instanceof OperationError
          ? errors[cause.code]
          : '操作未能完成，请检查最新状态。',
      );
    } finally {
      try {
        if (mounted.current) await refresh?.();
      } finally {
        busy.current = false;
        setPending(false);
      }
    }
  }

  return { pending, error, message, run };
}
