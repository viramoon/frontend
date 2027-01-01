import { guestBoardEnabled } from '../../api/guest';
import type { useProductionStatus } from '../../hooks/useProductionStatus';
import { Link, useLocation } from 'react-router-dom';
import type {
  ProductionComponent,
  ProductionCoverage,
  ProductionDetail,
  ProductionProduct,
  ProductionServiceState,
} from '../../api/generated/types.gen';
import { UtcTime } from '../../components/OperationsStates';
import { gapSamples } from '../../domain/market/reference';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import './production.css';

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

const components: Record<ProductionComponent, string> = {
  gateway: 'IB Gateway',
  databento: 'Databento 采集',
  terminal: 'Theta Terminal',
  drive: 'Google Drive',
  universe: '全市场名录',
  radar: '市场雷达',
  ibkr: 'IBKR 回补',
  theta: 'ThetaData 采集',
  options: '期权与指标',
  macro: '宏观与事件',
  archive: '历史归档',
  research: '研究任务',
};

const states: Record<ProductionServiceState, string> = {
  unconfigured: '待配置',
  waiting: '等待中',
  starting: '启动中',
  running: '运行中',
  recovering: '恢复中',
  attention: '需处理',
  retrying: '等待重试',
  disabled: '未启用',
};

const products: Record<ProductionProduct, string> = {
  ibkr: 'IBKR 行情',
  databento: 'Databento 股票与 ETF',
  theta: 'ThetaData 期权',
  flow: '期权流（成交流）',
  macro: '宏观与财报',
};

const backlogCauseLabels: Record<string, string> = {
  pacing: '供应商限速',
  not_entitled: '行情权限不足',
  timeout: '请求超时',
  disconnected: '连接中断',
  transport: '传输异常',
  partial: '部分返回',
  missing_minutes: '分钟缺报',
  empty: '空响应',
  terminal: '终端不可用',
  unreported: '待源端发布',
  contract: '合约待确认',
};

const equityCauses: Record<string, string> = {
  pending: '待核对',
  missing: '零回执，成交情况未知',
  incomplete: '未收齐',
  partial: '代码映射不完整',
  not_found: '未找到代码映射',
  unavailable: '请求未完成',
  not_entitled: '行情权限不足',
  payment_required: '需付费，已停止下载',
  rate_limited: '供应商限速',
  split_required: '需拆分请求',
  unreported: '待源端发布',
};

function backlogLabel(product: ProductionProduct, cause: string) {
  const match = /^(mini|daily)_(.+)$/.exec(cause);
  if (product === 'databento' && match) {
    const feed = match[1] === 'mini' ? 'MINI 分钟' : 'SUMMARY 日线';
    return feed + ' · ' + (equityCauses[match[2]] ?? '原因未知');
  }
  return backlogCauseLabels[cause] ?? cause;
}

function missingReceipt(row: ProductionCoverage) {
  return (
    row.product === 'databento' &&
    !row.first_day &&
    !row.last_day &&
    [row.completed, row.pending, row.gaps, row.blocked, row.archived].every(
      (n) => n === 0,
    )
  );
}

const count = new Intl.NumberFormat('zh-CN');
const size = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });

function storageSize(mib: number) {
  return mib < 1024
    ? count.format(mib) + ' MiB'
    : size.format(mib / 1024) + ' GiB';
}

function boundedRatioPercent(used: number, cap: number): number {
  if (!Number.isFinite(used) || !Number.isFinite(cap) || cap <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((used / cap) * 100)));
}

const postureOrder: readonly ProductionServiceState[] = [
  'running',
  'starting',
  'recovering',
  'waiting',
  'retrying',
  'attention',
  'unconfigured',
  'disabled',
];

function Snapshot({
  detail,
  stale,
}: {
  detail: ProductionDetail;
  stale: boolean;
}) {
  const { search } = useLocation();
  const {
    storage,
    coverage,
    services,
    research_dispatcher: dispatcher,
  } = detail;
  const cachePct = boundedRatioPercent(storage.used_mib, storage.budget_mib);
  const diskUsedMib = Math.max(0, storage.total_mib - storage.free_mib);
  const diskPct = boundedRatioPercent(diskUsedMib, storage.total_mib);
  const colabPct = dispatcher
    ? boundedRatioPercent(
        dispatcher.active_colab_sessions,
        dispatcher.max_colab_sessions,
      )
    : 0;
  return (
    <>
      <div className="production-summary">
        <div>
          名录标的
          <strong>
            {detail.symbols_known === false ||
            (detail.symbols_known == null && !detail.symbols)
              ? '未知'
              : count.format(detail.symbols)}
          </strong>
        </div>
        <div>
          缓存用量 / 预算
          <strong>
            {storageSize(storage.used_mib)} / {storageSize(storage.budget_mib)}
          </strong>
          {storage.budget_mib > 0 && (
            <div className="production-micro-meter" aria-hidden="true">
              <span
                data-tone={cachePct >= 90 ? 'warn' : 'accent'}
                style={{ width: `${cachePct}%` }}
              />
            </div>
          )}
        </div>
        <div>
          磁盘可用 / 总容量
          <strong>
            {storageSize(storage.free_mib)} / {storageSize(storage.total_mib)}
          </strong>
          {storage.total_mib > 0 && (
            <div className="production-micro-meter" aria-hidden="true">
              <span
                data-tone={diskPct >= 88 ? 'warn' : 'calm'}
                style={{ width: `${diskPct}%` }}
              />
            </div>
          )}
        </div>
      </div>
      <p className="operations-source">
        进程存活与数据完整度独立核验：下方组件仅代表本机进程存活，实际历史完整度以各源三级数据水位、双副本归档回执与缺口积压为准。
      </p>
      {services.length > 0 && (
        <div className="production-posture-bar" aria-hidden="true">
          {postureOrder.map((state) => {
            const segmentCount = services.filter(
              (item) => item.state === state,
            ).length;
            return segmentCount > 0 ? (
              <span
                key={state}
                data-posture={stale ? 'stale' : state}
                style={{ flexGrow: segmentCount }}
              />
            ) : null;
          })}
        </div>
      )}
      <dl className="production-services">
        {services.map(({ component, state }) => (
          <div key={component}>
            <dt>{components[component]}</dt>
            <dd data-state={stale ? 'stale' : state}>{states[state]}</dd>
          </div>
        ))}
      </dl>
      {dispatcher && (
        <div
          className="production-dispatcher"
          role="region"
          aria-label="研究调度与算力节点"
        >
          <h3>研究任务调度器（Colab 与 24h 研究节点）</h3>
          <dl className="production-services">
            <div>
              <dt>研究调度状态</dt>
              <dd data-state={stale ? 'stale' : dispatcher.status}>
                {states[dispatcher.status]}
              </dd>
            </div>
            <div className="production-service-meter-item">
              <div className="production-service-meter-row">
                <dt>Colab 活跃 / 上限会话</dt>
                <dd>
                  {count.format(dispatcher.active_colab_sessions)} /{' '}
                  {count.format(dispatcher.max_colab_sessions)}
                </dd>
              </div>
              {dispatcher.max_colab_sessions > 0 && (
                <div className="production-micro-meter" aria-hidden="true">
                  <span
                    data-tone={colabPct >= 100 ? 'warn' : 'gold'}
                    style={{ width: `${colabPct}%` }}
                  />
                </div>
              )}
            </div>
            <div>
              <dt>孤儿会话回收</dt>
              <dd>
                累计 {count.format(dispatcher.reaped_orphans)} 个 ·{' '}
                {dispatcher.last_orphan_reap_at ? (
                  <UtcTime value={dispatcher.last_orphan_reap_at} />
                ) : (
                  '尚无回收记录'
                )}
              </dd>
            </div>
            <div>
              <dt>在线 24h 研究节点</dt>
              <dd>{count.format(dispatcher.online_research_nodes)} 台</dd>
            </div>
          </dl>
        </div>
      )}
      {coverage.length ? (
        <>
          <div
            className="production-scroll"
            tabIndex={0}
            role="region"
            aria-label="历史数据覆盖"
          >
            <table>
              <caption>历史数据覆盖</caption>
              <thead>
                <tr>
                  <th scope="col">产品</th>
                  <th scope="col">首日 – 末日</th>
                  <th scope="col">已完成</th>
                  <th scope="col">待处理</th>
                  <th scope="col">缺口</th>
                  <th scope="col">受限</th>
                  <th scope="col">已归档</th>
                </tr>
              </thead>
              <tbody>
                {coverage.map((row) => {
                  if (missingReceipt(row))
                    return (
                      <tr key={row.product}>
                        <th scope="row">{products[row.product]}</th>
                        <td colSpan={6}>暂无历史分区回执，覆盖未知</td>
                      </tr>
                    );
                  const firstGapSymbol =
                    row.product === 'ibkr' && row.gaps > 0
                      ? gapSamples(row.sample_gap_symbols, true)[0]
                      : undefined;
                  return (
                    <tr key={row.product}>
                      <th scope="row">{products[row.product]}</th>
                      <td>
                        {row.first_day && row.last_day
                          ? row.first_day + ' – ' + row.last_day
                          : '暂无日期'}
                      </td>
                      <td>{count.format(row.completed)}</td>
                      <td>{count.format(row.pending)}</td>
                      <td
                        className={row.gaps ? 'operations-feedback' : undefined}
                      >
                        {firstGapSymbol ? (
                          <Link
                            to={replayHref(
                              `/market/coverage?symbol=${encodeURIComponent(firstGapSymbol)}`,
                              search,
                            )}
                          >
                            {count.format(row.gaps)}
                          </Link>
                        ) : (
                          count.format(row.gaps)
                        )}
                      </td>
                      <td
                        className={
                          row.blocked ? 'operations-feedback' : undefined
                        }
                      >
                        {count.format(row.blocked)}
                      </td>
                      <td>{count.format(row.archived)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div
            className="production-watermarks"
            role="region"
            aria-label="数据源水位与缺口下钻"
          >
            {coverage.map((row) => {
              const causes = Object.entries(row.backlog_by_cause ?? {}).filter(
                ([, n]) => n > 0,
              );
              const ib = row.product === 'ibkr';
              const unresolved =
                missingReceipt(row) ||
                (row.product === 'databento' &&
                  (row.gaps > 0 || row.pending > 0 || row.blocked > 0));
              const gapSymbols = gapSamples(row.sample_gap_symbols, ib);
              const covTotal =
                row.completed + row.pending + row.gaps + row.blocked;
              return (
                <article
                  key={row.product}
                  className="production-watermark-card"
                  aria-label={`${products[row.product]}水位`}
                >
                  <h3>{products[row.product]} · 水位与回补</h3>
                  {!missingReceipt(row) && covTotal > 0 && (
                    <div className="production-cov-bar" aria-hidden="true">
                      {(
                        [
                          ['completed', row.completed],
                          ['pending', row.pending],
                          ['gaps', row.gaps],
                          ['blocked', row.blocked],
                        ] as const
                      ).map(([part, value]) =>
                        value > 0 ? (
                          <span
                            key={part}
                            data-part={part}
                            style={{ flexGrow: value }}
                          />
                        ) : null,
                      )}
                    </div>
                  )}
                  <dl>
                    <div>
                      <dt>最新数据水位</dt>
                      <dd>
                        {row.latest_data_at ? (
                          <UtcTime value={row.latest_data_at} />
                        ) : (
                          '未记录'
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>双副本归档（history-drive）</dt>
                      <dd>
                        {row.verified_archive_at ? (
                          <UtcTime value={row.verified_archive_at} />
                        ) : (
                          '未校验'
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>Drive 研究快照</dt>
                      <dd>
                        {row.research_snapshot_at ? (
                          <UtcTime value={row.research_snapshot_at} />
                        ) : (
                          '未发布'
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>下次重试时间</dt>
                      <dd>
                        {row.next_retry_at ? (
                          <UtcTime value={row.next_retry_at} />
                        ) : unresolved ? (
                          '未记录'
                        ) : (
                          '无待重试'
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>积压原因分布</dt>
                      <dd>
                        {causes.length
                          ? causes
                              .map(
                                ([cause, n]) =>
                                  `${backlogLabel(row.product, cause)} ${count.format(n)}`,
                              )
                              .join(' · ')
                          : unresolved
                            ? '原因未记录'
                            : '无积压'}
                      </dd>
                    </div>
                    <div>
                      <dt>{ib ? '缺口样本下钻' : '缺口样本'}</dt>
                      <dd className="production-gap-links">
                        {gapSymbols.length ? (
                          ib && row.gaps > 0 ? (
                            gapSymbols.map((sym) => (
                              <Link
                                key={sym}
                                to={replayHref(
                                  `/market/coverage?symbol=${encodeURIComponent(sym)}`,
                                  search,
                                )}
                              >
                                {sym}
                              </Link>
                            ))
                          ) : (
                            <span>{gapSymbols.join('、')}</span>
                          )
                        ) : (
                          <span>
                            {row.gaps
                              ? '已记录缺口，暂无可用样本'
                              : '无缺口样本'}
                          </span>
                        )}
                      </dd>
                    </div>
                  </dl>
                </article>
              );
            })}
          </div>
        </>
      ) : (
        <p className="operations-source">
          尚无历史数据统计。完成账户和数据许可配置后，采集与回补会自动启动。
        </p>
      )}
    </>
  );
}

export function productionManagementUrl(
  protocol: string,
  hostname: string,
  sameSiteManagement = true,
) {
  if (protocol === 'https:')
    return sameSiteManagement
      ? '/manage/production/'
      : 'http://127.0.0.1:8091/';
  if (
    protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
  )
    return 'http://127.0.0.1:8091/';
  return null;
}

export function ProductionPanel({
  snapshot,
}: {
  snapshot: ReturnType<typeof useProductionStatus>;
}) {
  const { search } = useLocation();
  const data = snapshot.data;
  if (data?.state === 'unmanaged' || snapshot.isPending) return null;
  const manage =
    guestBoardEnabled() &&
    !data?.sameSiteManagement &&
    window.location.protocol === 'https:'
      ? null
      : productionManagementUrl(
          window.location.protocol,
          window.location.hostname,
          data?.sameSiteManagement === true,
        );
  const local = manage?.startsWith('http:');
  const stale = data?.state === 'stale';
  return (
    <section
      className="operations-card production-panel"
      aria-labelledby="production-heading"
    >
      <header>
        <h2 id="production-heading">生产机</h2>
        {data?.observed_at && (
          <span className="operations-source">
            上次更新 <UtcTime value={data.observed_at} />
          </span>
        )}
        <button
          type="button"
          className="refresh"
          disabled={snapshot.isFetching}
          onClick={() => void snapshot.refetch()}
        >
          刷新状态
        </button>
      </header>
      {data && !snapshot.isError && (
        <>
          <div className="operations-actions">
            {manage && (
              <a
                href={manage}
                target={local ? '_blank' : undefined}
                rel="noopener noreferrer"
              >
                {local ? '打开本机配置' : '管理生产机'}
              </a>
            )}
            {manage && !local && (
              <a href={manage + '#channels'}>接入 IBKR Paper / Live</a>
            )}
            <Link
              to={replayHref(
                '/portfolio?portfolio=subaccounts&tab=bind',
                search,
              )}
            >
              账户与策略绑定
            </Link>
          </div>
          <p>
            在「连接与凭据」录入 Databento、ThetaData
            密钥，在「采集与存储」选择产品和范围。
          </p>
          <dl className="production-services production-sources">
            <div>
              <dt>美股与 ETF</dt>
              <dd>Databento</dd>
            </div>
            <div>
              <dt>个股与指数期权</dt>
              <dd>ThetaData</dd>
            </div>
            <div>
              {data.sameSiteManagement ? (
                <>
                  <dt>定月期货与现金指数</dt>
                  <dd>IBKR</dd>
                </>
              ) : (
                <>
                  <dt>指定期货、参考指数与市场宽度</dt>
                  <dd>IBKR · 旧版分类</dd>
                </>
              )}
            </div>
          </dl>
          <p className="operations-source">
            市场宽度按当时的股票成分计算。旧宽度记录可查，不新增 IBKR 宽度订阅。
          </p>
          {data.sameSiteManagement && (
            <p>
              在「采集与存储 → Drive 品种清单」预览根代码变化。
              应用后分别核对许可、实时回执和历史缺口。行情自动换月不会移动持仓。
            </p>
          )}
          <p>
            在「双通道与停单」分别保存 IBKR Paper 或 Live
            凭据。按提示完成手机验证，系统自动只读检查并建账。检查不会开启交易。
            需要 IBKR 行情时另选行情通道。
            按账户绑定策略并设置交易开关，实盘还需本机授权和风控许可。
          </p>
          <p className="operations-source">
            {local
              ? '当前服务未提供同站配置入口。本机维护仅限回环地址，远程操作请先升级并配置 HTTPS 管理通道。'
              : manage
                ? '更改凭据或恢复快照时需要再次验证。'
                : '远程管理需要已配置的 HTTPS 地址。'}
          </p>
        </>
      )}
      {snapshot.isError ? (
        <p role="alert">暂时无法读取生产机状态，请稍后刷新。</p>
      ) : data?.state === 'invalid' ? (
        <p role="alert">生产机状态校验失败，请检查配置服务和目录权限。</p>
      ) : data?.state === 'unconfigured' ? (
        <p>等待生产机初始化。请先配置账户、数据许可和历史存储。</p>
      ) : (
        data?.detail && (
          <>
            {stale && (
              <p role="alert" className="operations-feedback">
                状态已过期。以下为上次记录，不能据此判断服务是否在线。
              </p>
            )}
            <Snapshot detail={data.detail} stale={stale} />
          </>
        )
      )}
      {data && !snapshot.isError && (
        <div className="operations-actions">
          <Link to={replayHref('/system', search)}>系统运行与恢复水位 ↗</Link>
          <Link to={replayHref('/market/radar', search)}>查看市场雷达</Link>
          <Link to={replayHref('/strategies?library=studies', search)}>
            研究任务与结果
          </Link>
        </div>
      )}
    </section>
  );
}
