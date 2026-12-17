import { useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  FeedState,
  RadarGroup,
  RadarResponse,
} from '../../api/generated/types.gen';
import { displayDataTime } from '../../components/TerminalStates';
import { clock, exact, feeds, groups, type RadarLink } from './model';
import { Metric } from './Common';

function Feed({ name, state }: { name: string; state: FeedState }) {
  return (
    <span className="rd-source" data-feed={state}>
      <i aria-hidden="true" />
      {name} <b>{feeds[state]}</b>
    </span>
  );
}
export function Snapshot({
  page,
  link,
  compact,
}: {
  page: RadarResponse;
  link: RadarLink;
  compact: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const { budget: b, totals: t } = page;
  const lines = b.lines ?? 0;
  const cap = lines - (b.reserve ?? 0);
  const status = page.regular
    ? '盘中'
    : !page.close_minute
      ? '休市'
      : page.minute < 570
        ? '盘前'
        : '盘后';
  const bands = [
    ['ready', t.ready, '指标就绪'],
    ['live', t.live - t.ready, '实时但指标未就绪'],
    ['subscribed', t.subscribed - t.live, '未确认实时'],
    ['open', Math.max(0, t.effective_capacity - t.subscribed), '可用余量'],
    [
      'limited',
      Math.max(0, cap - Math.max(t.subscribed, t.effective_capacity)),
      '临时降额',
    ],
    ['reserve', b.reserve ?? 0, '预留'],
  ] as const;
  return (
    <section className="rd-panel rd-summary" aria-label="全池概览">
      <div className="rd-between rd-stamp">
        <div className="rd-inline">
          <b className="rd-period">{status}</b>
          <time dateTime={page.generated_at}>
            {
              displayDataTime(page.generated_at, 'America/New_York').split(
                ' America/',
              )[0]
            }{' '}
            ET
          </time>
          <small>
            {page.close_minute > 0
              ? '收盘 ' + clock(page.close_minute)
              : '非交易日'}{' '}
            · 全池
          </small>
        </div>
        <div className="rd-inline rd-feeds">
          <Feed name="IBKR" state={page.ib} />
          <Feed name="分钟线" state={page.minutes} />
          <Feed name="期权流" state={page.theta} />
          <Feed name="到期目录" state={page.expirations} />
        </div>
      </div>
      {compact && (
        <button
          type="button"
          className="rd-summary-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? '▾ 收起全池概览' : '▸ 全池概览'} · {t.live} 实时 ·{' '}
          {t.ready} 就绪 · {exact(t.alerts)} 条大单
        </button>
      )}
      {(!compact || expanded) && (
        <div className="rd-overview">
          <div className="rd-capacity">
            <div className="rd-between">
              <span>已订阅 / 有效额度</span>
              <small>
                上限 {exact(b.lines)} · 预留 {exact(b.reserve)}
              </small>
            </div>
            <div className="rd-line-stats">
              <span>
                <strong>{t.subscribed}</strong> / {t.effective_capacity}
              </span>
              <span>
                <i className="rd-chip-ready" />
                {t.ready} 就绪
              </span>
              <span>
                <i className="rd-chip-live" />
                {t.live} 实时
              </span>
              <span>{t.selected} 入池</span>
            </div>
            <div
              className="rd-line-meter"
              role="img"
              aria-label={bands
                .map(([, n, label]) => label + ' ' + n)
                .join('，')}
            >
              {bands.map(([name, value, description]) =>
                value > 0 ? (
                  <i
                    key={name}
                    title={description + ' ' + value}
                    className={'rd-chip-' + name}
                    style={{ flexGrow: value }}
                  />
                ) : null,
              )}
            </div>
          </div>
          <Link to={link({ scope: 'all' })}>
            <Metric
              title="候选标的"
              value={t.candidates}
              detail={
                '日 RSI 可筛 ' +
                exact(t.daily_ready) +
                ' / ' +
                exact(t.universe)
              }
            />
          </Link>
          <Link to={link({ scope: 'expiring' })}>
            <Metric
              title="0DTE 标的"
              value={t.expiring}
              tone="rd-blue"
              detail="最后交易日"
            />
          </Link>
          <Link to={link({ view: 'tape' })}>
            <Metric
              title="期权大单"
              value={t.alerts}
              tone="rd-gold"
              detail={exact(t.trades) + ' 笔成交'}
            />
          </Link>
        </div>
      )}
      {page.positions !== 'disabled' && page.positions !== 'connected' && (
        <p className="rd-caution" role="status">
          持仓保护名单{feeds[page.positions]}
          。可能沿用当日上次成功读取的名单，首次读取失败时没有持仓保护。请核对
          held.txt。
        </p>
      )}
      {(t.protected_overflow > 0 ||
        cap > t.effective_capacity ||
        t.blocked > 0) && (
        <p className="rd-caution">
          保护或常驻未入池 {t.protected_overflow} · 暂时受限 {t.blocked} ·
          券商降额 {Math.max(0, cap - t.effective_capacity)}
        </p>
      )}
      {(!compact || expanded) && (
        <details className="rd-policy">
          <summary>线路配额与采集范围</summary>
          <div className="rd-inline">
            <Feed name="本机日线" state={page.history} />
            <Feed name="持仓保护名单" state={page.positions} />
            {(
              [
                'locked',
                'core',
                'premarket',
                'expiring',
                'flow',
                ...(b.scanner != null ? ['scanner'] : []),
              ] as RadarGroup[]
            ).map((g) => (
              <span key={g}>
                {groups[g]} {exact(b[g])}
              </span>
            ))}
          </div>
          <p>日 RSI 可筛数量来自连续日线，历史断档或长度不足会缩小筛选范围。</p>
          <p>
            未入池的保护或常驻标的也可能受权限限制。分组空位可借用，最短驻留{' '}
            {b.hold_minutes} 分钟，换入分差 {b.replacement_margin}
            。候选可来自盘前筛选、到期目录、市场扫描和逐笔成交。超出额度的标的没有实时分钟因子保证。
          </p>
          <p>
            实时要求真实行情类型和 90
            秒内收到的最新价回调。价格旁的时间为本机接收时刻。就绪还要求交易时段内已有新鲜闭合的
            1 分 RSI。预留用于其它 TWS 或 API 占用，请按实际账户额度配置。
          </p>
        </details>
      )}
    </section>
  );
}
