import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { statusOptions } from '../../api';
import {
  readMarketStatusDetail,
  readSubscriptionLineBudget,
  readSystemReadiness,
} from '../../api/systemProbesWeb';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import {
  type DriveBackup,
  type OperationsAdapter,
  type SystemDetails as Details,
} from '../../domain/operations';
import { CausalLineageBar } from '../../components/CausalLineageBar';
import {
  attemptLabels,
  CheckStatus,
  DeliveryDetails,
  FixtureNotice,
  OperationsReadState,
  UtcTime,
} from '../../components/OperationsStates';
import { SymbolBadge } from '../../components/SymbolBadge';
import { formatReadinessStatusLabel } from '../../domain/userFacingErrors';

function replayHref(path: string, search: string) {
  const active = extractReplayParams(search);
  if (!active.size) return path;
  const [beforeHash, hash] = path.split('#', 2);
  const [pathname, query] = beforeHash.split('?', 2);
  const params = new URLSearchParams(query);
  for (const [key, value] of active) params.set(key, value);
  return `${pathname}?${params}${hash !== undefined ? `#${hash}` : ''}`;
}

const coverageStatusLabels = {
  observed: '已观测',
  legacy: '旧版记录',
  missing: '缺失',
} as const;

function DriveAlertLink() {
  const { search } = useLocation();
  return <Link to={replayHref('/alerts', search)}>查看告警事件</Link>;
}

export function DriveWatermark({ backup }: { backup: DriveBackup }) {
  if (backup.state === 'disabled' || backup.state === 'unavailable') {
    return (
      <section
        className="operations-card"
        id="drive-backup"
        aria-labelledby="drive-backup-title"
      >
        <h3 id="drive-backup-title">Google Drive 备份</h3>
        <p
          role={
            backup.state === 'unavailable' && backup.alert ? 'alert' : undefined
          }
        >
          {backup.state === 'disabled' ? '异地备份已关闭' : '备份状态不可用'}
        </p>
        <dl className="operations-fields">
          <dt>最后可恢复到</dt>
          <dd>未知</dd>
        </dl>
      </section>
    );
  }
  const {
    observedAt,
    lastRecoverableAt,
    lastRecoverablePoint,
    noVerifiedPoint,
    lastFullAt,
    lastHourlyAt,
    lastDrill,
    coverage,
    disasterRecovery,
    ageSeconds,
    overdue,
  } = backup;
  const degraded = backup.state === 'degraded';
  const drillFailed = lastDrill?.passed === false;
  const rpoPct =
    ageSeconds !== null
      ? Math.max(0, Math.min(100, Math.round((ageSeconds / 3600) * 100)))
      : null;
  const rpoTone =
    overdue || (ageSeconds !== null && ageSeconds > 3600) ? 'warn' : 'calm';
  const chainNodes = [
    ['全量', lastFullAt ? 'ready' : 'pending'],
    ['增量', lastHourlyAt ? 'ready' : 'pending'],
    [
      '恢复点',
      !lastRecoverableAt || noVerifiedPoint
        ? 'pending'
        : overdue || degraded
          ? 'warn'
          : 'ready',
    ],
    ['演练', !lastDrill ? 'pending' : drillFailed ? 'warn' : 'ready'],
  ] as const;

  return (
    <section
      className="operations-card"
      id="drive-backup"
      aria-labelledby="drive-backup-title"
    >
      <h3 id="drive-backup-title">Google Drive 备份</h3>
      <div className="operations-rpo-meter" aria-hidden="true">
        <div className="operations-rpo-track">
          {rpoPct !== null && (
            <span
              className="operations-rpo-fill"
              data-tone={rpoTone}
              style={{ width: `${rpoPct}%` }}
            />
          )}
        </div>
        <div className="operations-rpo-scale">
          <span>0m</span>
          <span>RPO 60m</span>
        </div>
      </div>
      <div className="operations-backup-chain" aria-hidden="true">
        {chainNodes.map(([label, nodeState]) => (
          <span
            key={label}
            className="operations-backup-node"
            data-node-state={nodeState}
          >
            {label}
          </span>
        ))}
      </div>
      <dl className="operations-fields">
        <dt>最后可恢复到</dt>
        <dd>
          <UtcTime value={lastRecoverableAt} />
        </dd>
        {lastRecoverablePoint && (
          <>
            <dt>最后可恢复点标识</dt>
            <dd>
              <code>{lastRecoverablePoint}</code>
            </dd>
          </>
        )}
        {noVerifiedPoint && (
          <>
            <dt>恢复点核验状态</dt>
            <dd>尚未生成已核验恢复点</dd>
          </>
        )}
        <dt>恢复点年龄</dt>
        <dd>
          {ageSeconds !== null
            ? `${Math.floor(ageSeconds / 60)} 分 ${ageSeconds % 60} 秒`
            : '待核实'}
        </dd>
        <dt>观测时间</dt>
        <dd>
          <UtcTime value={observedAt} />
        </dd>
        <dt>日全量</dt>
        <dd>
          <UtcTime value={lastFullAt} />
        </dd>
        <dt>小时增量</dt>
        <dd>
          <UtcTime value={lastHourlyAt} />
        </dd>
        <dt>最近恢复演练</dt>
        <dd>
          {lastDrill ? (
            <>
              {lastDrill.passed === undefined
                ? `已隔离还原核验${lastDrill.point ? ` (${lastDrill.point})` : ''}`
                : lastDrill.passed
                  ? '通过'
                  : '失败'}{' '}
              · <UtcTime value={lastDrill.finishedAt} />
              {lastDrill.recoverableAt && (
                <>
                  {' '}
                  · 恢复至 <UtcTime value={lastDrill.recoverableAt} />
                </>
              )}
            </>
          ) : (
            '暂无记录'
          )}
        </dd>
        {coverage && (
          <>
            <dt>恢复链覆盖摘要</dt>
            <dd>
              {coverageStatusLabels[coverage.status]} · 小时链长{' '}
              {coverage.hourlyChainLength}
              {coverage.currentRecoverablePoint
                ? ` · 点位 ${coverage.currentRecoverablePoint}`
                : ''}
              {coverage.ageSeconds !== null
                ? ` · 年龄 ${Math.floor(coverage.ageSeconds / 60)} 分 ${coverage.ageSeconds % 60} 秒`
                : ''}
              {coverage.alert ? ' · 需关注' : ' · 正常'}
            </dd>
          </>
        )}
        {disasterRecovery && (
          <>
            <dt>异地灾备副本</dt>
            <dd>
              <code>{disasterRecovery.point}</code> · 已核验记录{' '}
              {disasterRecovery.chainRecords} 条 · 可恢复至{' '}
              <UtcTime value={disasterRecovery.recoverableAt} /> · 核验于{' '}
              <UtcTime value={disasterRecovery.verifiedAt} /> · 年龄{' '}
              {Math.floor(disasterRecovery.ageSeconds / 60)} 分{' '}
              {disasterRecovery.ageSeconds % 60} 秒
              {disasterRecovery.alert ? ' · 超期或降级' : ' · 正常'}
            </dd>
          </>
        )}
      </dl>
      {backup.alert && (
        <div role="alert" className="operations-feedback">
          {overdue && <p>告警：最后可恢复点的年龄超过一小时。</p>}
          {ageSeconds === null && (
            <p>
              {lastRecoverableAt
                ? '告警：恢复点时间无法确认。'
                : '告警：暂无已验证恢复点。'}
            </p>
          )}
          {degraded && <p>告警：远端备份验证降级。</p>}
          {drillFailed && <p>告警：最近恢复演练失败。</p>}
          {!overdue && ageSeconds !== null && !degraded && !drillFailed && (
            <p>告警：备份恢复状态异常，请检查备份记录。</p>
          )}
          <DriveAlertLink />
        </div>
      )}
    </section>
  );
}

function SourceCard({ source }: { source: Details['sources'][number] }) {
  const id = `source-${source.id}`;
  const lagMs =
    source.durableAt && source.projectedAt
      ? Date.parse(source.durableAt) - Date.parse(source.projectedAt)
      : NaN;
  return (
    <section className="operations-card" aria-labelledby={id}>
      <h4 id={id}>{source.name}</h4>
      <dl className="operations-fields">
        <dt>采集状态</dt>
        <dd>
          <CheckStatus outcome={source.status} />
        </dd>
        <dt>产品权限</dt>
        <dd>
          {source.permissions.length ? (
            <ul className="operations-list source-permissions">
              {source.permissions.map(({ name, outcome }) => (
                <li key={name}>
                  {name} · <CheckStatus outcome={outcome} />
                </li>
              ))}
            </ul>
          ) : (
            '暂无验证明细'
          )}
        </dd>
        <dt>行情行数</dt>
        <dd>
          {source.lines
            ? `${source.lines.inUse} / ${source.lines.limit}`
            : '未知'}
        </dd>
        <dt>深度名额</dt>
        <dd>
          {source.depth
            ? `${source.depth.inUse} / ${source.depth.limit}`
            : '未知'}
        </dd>
        <dt>最新事件</dt>
        <dd>
          <UtcTime value={source.lastEventAt} />
        </dd>
        <dt>日志已落盘</dt>
        <dd>
          <UtcTime value={source.durableAt} />
        </dd>
        <dt>投影已处理</dt>
        <dd>
          <UtcTime value={source.projectedAt} />
        </dd>
        <dt>投影滞后</dt>
        <dd>
          {Number.isFinite(lagMs) && lagMs >= 0 ? `${lagMs / 1000} 秒` : '未知'}
        </dd>
        <dt>最近缺口</dt>
        <dd>
          {source.gap ? (
            <>
              {source.gap.status === 'bar_only'
                ? '仅 K 线补齐'
                : '历史缺口不可补'}
              {' · '}
              <UtcTime value={source.gap.start} /> 至{' '}
              <UtcTime value={source.gap.end} />
            </>
          ) : (
            '暂无记录'
          )}
        </dd>
      </dl>
    </section>
  );
}

const emailHealth = {
  idle: '暂无投递',
  healthy: '可用',
  degraded: '降级',
  unavailable: '不可用',
};

export function SystemDetails({
  read,
  fixture = false,
}: {
  fixture?: boolean;
  read: OperationsAdapter['readSystem'];
}) {
  const { search } = useLocation();
  const details = useQuery({
    queryKey: ['u4', 'system'],
    queryFn: () => read(),
    refetchInterval: 30_000,
    staleTime: 0,
  });
  const data = details.data;
  return (
    <section className="operations-section" aria-labelledby="operations-system">
      <div className="operations-header-row">
        <h2 id="operations-system">运行与恢复</h2>
        <nav className="operations-nav-links" aria-label="系统关联页面">
          <Link
            to={replayHref('/settings/integrations', search)}
            className="operations-nav-link"
          >
            查看接口与生产机配置 ↗
          </Link>
          <Link
            to={replayHref('/alerts', search)}
            className="operations-nav-link"
          >
            查看告警事件 ↗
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
        }}
        focus={{
          stageLabel: '当前聚焦对象',
          title: '采集运行与备份恢复',
          detail: data ? `${data.sources.length} 个数据源` : '核验中',
        }}
        downstream={{
          stageLabel: '下游消费 / 去向',
          title: '分钟空洞与告警巡检',
          to: replayHref('/market/coverage', search),
          links: [
            { label: '活动告警 ↗', to: replayHref('/alerts', search) },
            { label: '市场雷达 ↗', to: replayHref('/market/radar', search) },
          ],
        }}
      />
      {fixture && <FixtureNotice />}
      <button
        type="button"
        className="refresh"
        disabled={details.isFetching}
        onClick={() => void details.refetch()}
      >
        刷新运行与恢复
      </button>
      {!data || details.isError ? (
        <OperationsReadState
          failed={details.isError}
          retry={() => void details.refetch()}
        />
      ) : (
        <>
          <div className="operations-grid operations-section">
            <DriveWatermark backup={data.backup} />
            <section className="operations-card" aria-labelledby="system-email">
              <h3 id="system-email">邮件投递状态</h3>
              <p>邮件渠道 · {emailHealth[data.email.status]}</p>
              {data.email.lastAttempt ? (
                <DeliveryDetails delivery={data.email.lastAttempt} />
              ) : (
                <p>暂无投递记录。</p>
              )}
              <Link to={replayHref('/settings/notifications', search)}>
                打开通知设置
              </Link>
            </section>
          </div>
          <section aria-labelledby="quality-heading">
            <h3 id="quality-heading">数据质量</h3>
            <p>当前展示示例分区水位与数据缺口。</p>
            <div className="operations-grid">
              {data.sources.map((source) => (
                <SourceCard key={source.id} source={source} />
              ))}
            </div>
          </section>
        </>
      )}
    </section>
  );
}

function ReadinessBreakdownSection() {
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: ['system', 'web', 'readiness-probe'],
    queryFn: ({ signal }) => readSystemReadiness(signal),
    enabled: open,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  return (
    <section
      className="operations-card operations-section"
      aria-labelledby="system-readiness-heading"
    >
      <div className="operations-inline-actions">
        <h2 id="system-readiness-heading">就绪探针拆解</h2>
        {open && (
          <button
            type="button"
            className="refresh"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {query.isFetching ? '刷新中…' : '刷新探针'}
          </button>
        )}
        <button
          type="button"
          className="refresh"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          {open ? '收起就绪探针拆解' : '展开就绪探针拆解'}
        </button>
      </div>
      {open && (
        <>
          {query.isPending ? (
            <p role="status">正在读取服务就绪检查项…</p>
          ) : query.isError ? (
            <OperationsReadState failed retry={() => void query.refetch()} />
          ) : query.data ? (
            <>
              <p>
                总体就绪状态：
                <strong>{formatReadinessStatusLabel(query.data.status)}</strong>
              </p>
              {query.data.checks.length > 0 ? (
                <div className="result-table-wrap">
                  <table
                    className="result-table"
                    aria-label="服务就绪探针分项表"
                  >
                    <thead>
                      <tr>
                        <th>探针项</th>
                        <th>结果</th>
                        <th>级别</th>
                      </tr>
                    </thead>
                    <tbody>
                      {query.data.checks.map((check) => (
                        <tr key={check.name}>
                          <td>
                            <code>{check.name}</code>
                          </td>
                          <td>{check.ok ? '就绪通过' : '未就绪'}</td>
                          <td>{check.required ? '必需项' : '可选项'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>当前未返回具体就绪检查子项。</p>
              )}
            </>
          ) : null}
        </>
      )}
    </section>
  );
}

function MarketStalenessSection() {
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: ['system', 'web', 'market-status-detail'],
    queryFn: ({ signal }) => readMarketStatusDetail(signal),
    enabled: open,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  return (
    <section
      className="operations-card operations-section"
      aria-labelledby="market-staleness-heading"
    >
      <div className="operations-inline-actions">
        <h2 id="market-staleness-heading">逐标的时效与陈旧度明细</h2>
        {open && (
          <button
            type="button"
            className="refresh"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {query.isFetching ? '刷新中…' : '刷新标的时效'}
          </button>
        )}
        <button
          type="button"
          className="refresh"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          {open ? '收起逐标的时效明细' : '展开逐标的时效明细'}
        </button>
      </div>
      {open && (
        <>
          {query.isPending ? (
            <p role="status">正在读取逐标的行情采集时效…</p>
          ) : query.isError ? (
            <OperationsReadState failed retry={() => void query.refetch()} />
          ) : query.data ? (
            <>
              <dl className="operations-fields">
                <dt>采集总状态 / 数据源</dt>
                <dd>
                  {query.data.state} · {query.data.source ?? '暂无'}
                </dd>
                {query.data.max_age_seconds != null && (
                  <>
                    <dt>陈旧判定阈值</dt>
                    <dd>{query.data.max_age_seconds} 秒</dd>
                  </>
                )}
                <dt>最近更新时间</dt>
                <dd>
                  <UtcTime value={query.data.updated_at ?? null} />
                </dd>
              </dl>
              {query.data.instruments.length > 0 ? (
                <div className="result-table-wrap">
                  <table
                    className="result-table"
                    aria-label="逐标的时效与陈旧度表"
                  >
                    <thead>
                      <tr>
                        <th>标的</th>
                        <th>陈旧状态</th>
                        <th>当前滞后年龄</th>
                        <th>最新 K 线时间</th>
                      </tr>
                    </thead>
                    <tbody>
                      {query.data.instruments.map((inst) => (
                        <tr key={inst.instrument}>
                          <td>
                            <SymbolBadge instrument={inst.instrument} />
                          </td>
                          <td>{inst.stale ? '陈旧' : '新鲜'}</td>
                          <td>
                            {inst.age_seconds != null
                              ? `${inst.age_seconds} 秒`
                              : '未知'}
                          </td>
                          <td>
                            <UtcTime value={inst.last_bar_at ?? null} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>当前暂无逐标的采集跟踪记录。</p>
              )}
            </>
          ) : null}
        </>
      )}
    </section>
  );
}

function quotaPercent(used: number, total: number): number {
  if (!Number.isFinite(used) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((used / total) * 100)));
}

function SubscriptionBudgetSection() {
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: ['system', 'web', 'subscription-line-budget'],
    queryFn: ({ signal }) => readSubscriptionLineBudget(signal),
    enabled: open,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  const webQuota = query.data?.webQuota;
  const broker = query.data?.brokerBudget;
  const brokerAllocated = broker
    ? broker.stock_lines +
      broker.hot_lines +
      broker.rotation_lines +
      broker.reserve_lines
    : 0;
  const brokerCap = broker
    ? Math.max(broker.account_lines, brokerAllocated, 1)
    : 1;

  return (
    <section
      className="operations-card operations-section"
      aria-labelledby="subscription-budget-heading"
    >
      <div className="operations-inline-actions">
        <h2 id="subscription-budget-heading">行情订阅槽位与券商线路预算</h2>
        {open && (
          <button
            type="button"
            className="refresh"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {query.isFetching ? '刷新中…' : '刷新线路预算'}
          </button>
        )}
        <button
          type="button"
          className="refresh"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          {open ? '收起订阅与线路预算' : '展开订阅与线路预算'}
        </button>
      </div>
      {open && (
        <>
          {query.isPending ? (
            <p role="status">正在核对 Web 订阅槽位与券商线路预算…</p>
          ) : query.isError ? (
            <OperationsReadState failed retry={() => void query.refetch()} />
          ) : query.data && webQuota ? (
            <div className="operations-meter-grid">
              <div className="operations-meter-card">
                <div className="operations-meter-head">
                  <strong>Web 实时订阅槽位</strong>
                  <span>
                    已用 {webQuota.active} / {webQuota.limit}（余{' '}
                    {webQuota.available}）
                  </span>
                </div>
                <div className="operations-meter-track" aria-hidden="true">
                  <span
                    className="operations-meter-fill"
                    data-tone={
                      webQuota.available === 0
                        ? 'warn'
                        : webQuota.active > 0
                          ? 'accent'
                          : 'calm'
                    }
                    style={{
                      width: `${quotaPercent(webQuota.active, webQuota.limit)}%`,
                    }}
                  />
                </div>
              </div>

              {broker ? (
                <div className="operations-meter-card">
                  <div className="operations-meter-head">
                    <strong>券商总线路预算（阶段：{broker.phase}）</strong>
                    <span>
                      账户上限 {broker.account_lines} 条 ·{' '}
                      {broker.discovery_complete ? '发现已完成' : '发现进行中'}
                    </span>
                  </div>
                  <div
                    className="operations-meter-track operations-broker-segmented"
                    aria-hidden="true"
                  >
                    {(
                      [
                        ['stock', broker.stock_lines],
                        ['hot', broker.hot_lines],
                        ['rotation', broker.rotation_lines],
                        ['reserve', broker.reserve_lines],
                      ] as const
                    ).map(([part, count]) =>
                      count > 0 ? (
                        <span
                          key={part}
                          className="operations-broker-seg"
                          data-part={part}
                          style={{
                            width: `${quotaPercent(count, brokerCap)}%`,
                          }}
                        />
                      ) : null,
                    )}
                  </div>
                  <dl className="operations-fields">
                    <dt>股票 / 热点 / 轮动 / 预留线路</dt>
                    <dd>
                      股票 {broker.stock_lines} · 热点期权 {broker.hot_lines} ·
                      轮动 {broker.rotation_lines} · 预留 {broker.reserve_lines}
                    </dd>
                    <dt>已确认 / 已观测期权合约</dt>
                    <dd>
                      <div>
                        已确认 {broker.confirmed_options} / 已观测{' '}
                        {broker.observed_options}
                      </div>
                      {broker.observed_options > 0 && (
                        <div
                          className="operations-meter-track operations-option-confirm-track"
                          aria-hidden="true"
                        >
                          <span
                            className="operations-meter-fill"
                            data-tone="calm"
                            style={{
                              width: `${quotaPercent(broker.confirmed_options, broker.observed_options)}%`,
                            }}
                          />
                        </div>
                      )}
                    </dd>
                    <dt>许可来源与观测时点</dt>
                    <dd>
                      {broker.access.source} · {broker.access.product}（
                      {broker.access.license}） ·{' '}
                      <UtcTime value={broker.as_of} />
                    </dd>
                  </dl>
                </div>
              ) : (
                <p className="operations-source" role="status">
                  {query.data.brokerUnavailableReason}
                </p>
              )}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

export function WebSystemDetails() {
  const { search } = useLocation();
  // The overview owns polling even when the details finish loading later.
  const system = useQuery({ ...statusOptions(), enabled: false });
  const health = system.isSuccess ? system.data.notifications : undefined;

  return (
    <>
      <CausalLineageBar
        ariaLabel="数据采集供给链"
        chainName="数据采集供给链"
        upstream={{
          stageLabel: '上游输入 / 来源',
          title: '外部源连接与生产机配置',
          detail: 'IBKR · ThetaData · Drive',
          to: replayHref('/settings/integrations', search),
        }}
        focus={{
          stageLabel: '当前聚焦对象',
          title: '外部依赖与备份恢复',
        }}
        downstream={{
          stageLabel: '下游消费 / 去向',
          title: '分钟空洞与告警巡检',
          to: replayHref('/market/coverage', search),
          links: [
            { label: '活动告警 ↗', to: replayHref('/alerts', search) },
            { label: '市场雷达 ↗', to: replayHref('/market/radar', search) },
          ],
        }}
      />
      <ReadinessBreakdownSection />
      <MarketStalenessSection />
      <SubscriptionBudgetSection />
      <section
        className="operations-card operations-section"
        aria-labelledby="system-email"
      >
        <h2 id="system-email">邮件投递状态</h2>
        {health ? (
          <>
            <p>邮件渠道 · {emailHealth[health.state]}</p>
            <dl className="operations-fields">
              <dt>最近尝试</dt>
              <dd>
                <UtcTime value={health.last_attempt_at ?? null} />
              </dd>
              <dt>最近结果</dt>
              <dd>
                {health.last_outcome
                  ? attemptLabels[health.last_outcome]
                  : '未知'}
              </dd>
              <dt>最近中继接受</dt>
              <dd>
                <UtcTime value={health.last_accepted_at ?? null} />
              </dd>
              {health.failure_since && (
                <>
                  <dt>连续失败始于</dt>
                  <dd>
                    <UtcTime value={health.failure_since} />
                  </dd>
                </>
              )}
            </dl>
          </>
        ) : (
          <p>{system.isPending ? '正在读取邮件状态…' : '邮件状态不可用'}</p>
        )}
        <div className="operations-inline-actions">
          <Link to={replayHref('/settings/notifications', search)}>
            打开通知设置
          </Link>
          <Link to={replayHref('/settings/integrations', search)}>
            查看接口与生产机配置 ↗
          </Link>
          <Link to={replayHref('/alerts', search)}>查看活动告警 ↗</Link>
        </div>
      </section>
    </>
  );
}
