import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { requestStatus } from '../../api/adminWeb';
import { SymbolBadge } from '../../components/SymbolBadge';
import { DataState } from '../../components/TerminalStates';
import { exact, type RadarLink } from './model';

export function ReadState({
  error,
  offline,
  history = false,
  tape = false,
}: {
  error: unknown;
  offline: boolean;
  history?: boolean;
  tape?: boolean;
}) {
  const status = requestStatus(error);
  if (offline)
    return (
      <DataState
        kind="stale"
        title="网络离线"
        detail="恢复连接后可刷新读取。"
      />
    );
  if (!error)
    return (
      <DataState
        kind="loading"
        title={
          history
            ? '正在读取两日持仓量'
            : tape
              ? '正在读取期权大单'
              : '正在读取候选和信号'
        }
      />
    );
  if (status === 401 || status === 403)
    return (
      <DataState
        kind="denied"
        title="没有行情展示权限"
        detail="请核对管理员会话和产品许可。"
      />
    );
  if (status === 400)
    return (
      <DataState
        kind="empty"
        title="无法使用这些查询条件"
        detail={
          history
            ? '请核对实际期权根、最后交易日及两个有效的公布日。'
            : '请调整标的或筛选条件。'
        }
      />
    );
  if (status === 429)
    return (
      <DataState
        kind="stale"
        title="已达到请求上限"
        detail="已停止自动重试。请稍后手动刷新。"
      />
    );
  if (status === 503)
    return (
      <DataState
        kind="empty"
        title={
          history
            ? 'ThetaData 持仓量暂不可用'
            : tape
              ? '期权大单暂不可用'
              : '雷达尚未启用或暂不可用'
        }
        detail={
          history
            ? '请核对历史权限、期权根和交易日，稍后再试。'
            : '请核对采集端的市场雷达配置及各数据源授权。'
        }
      />
    );
  return (
    <DataState
      kind="stale"
      title="未能读取最新数据"
      detail="请检查行情服务状态后重试。"
    />
  );
}

export function Empty({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return <DataState kind="empty" title={title} detail={children} />;
}
export function SymbolLink({
  link,
  symbol,
  withMenu = false,
}: {
  link: RadarLink;
  symbol: string;
  withMenu?: boolean;
}) {
  const anchor = (
    <Link
      className="rd-symbol"
      to={link({ symbol })}
      title={'查看 ' + symbol + ' 的候选详情'}
    >
      {symbol}
    </Link>
  );
  if (!withMenu) return anchor;
  return (
    <span className="rd-symbol-row">
      {anchor}
      <SymbolBadge instrument={symbol} menuOnly />
    </span>
  );
}
export function InterestLink({
  link,
  root,
  expiry,
  children,
  day,
}: {
  link: RadarLink;
  root: string;
  expiry: string;
  day?: string;
  children?: ReactNode;
}) {
  return (
    <Link
      className="rd-oi-link"
      to={link({ view: 'oi', interest: { root, expiry, session_date: day } })}
      aria-label={root + ' ' + expiry + ' 两日 OI'}
    >
      {children ?? (
        <>
          {root} · {expiry} ↗
        </>
      )}
    </Link>
  );
}
export function Metric({
  title,
  value,
  detail,
  tone,
}: {
  title: string;
  value: string | number;
  detail?: ReactNode;
  tone?: string;
}) {
  return (
    <div className="rd-metric">
      <span>{title}</span>
      <strong className={tone}>
        {typeof value === 'number' ? exact(value) : value}
      </strong>
      {detail != null && <small>{detail}</small>}
    </div>
  );
}
export function RowDetail({
  label,
  value,
}: {
  label: string;
  value: ReactNode;
}) {
  return (
    <div className="rd-detail">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
export function ScrollTable({
  label,
  children,
  variant,
}: {
  label: string;
  children: ReactNode;
  variant?: 'prints' | 'pool' | 'interest' | 'scanner';
}) {
  return (
    <div
      className="rd-scroll"
      data-table={variant}
      role="region"
      aria-label={label}
      tabIndex={0}
    >
      <table aria-label={label}>{children}</table>
    </div>
  );
}
