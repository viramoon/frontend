import { QueryClientContext, useQuery } from '@tanstack/react-query';
import { useContext, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  sampleOptions,
  statusOptions,
  WebRequestError,
  type SystemStatus,
  type BacktestSummary,
} from '../../api';
import { DataState } from '../../components/TerminalStates';
import { decimalSign, formatCurrency } from '../../domain/decimal';

import {
  formatCircuitPhaseLabel,
  formatUserFacingError,
} from '../../domain/userFacingErrors';

const utcFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'UTC',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

export function StatusTimestamp({ value }: { value: string }) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? (
    <span>{value}</span>
  ) : (
    <time dateTime={value} title={value}>
      {utcFormat.format(date)} UTC
    </time>
  );
}

export function safeCount(value: number) {
  // JSON numbers outside this range have already lost precision in the browser.
  return Number.isSafeInteger(value) ? String(value) : '超出精确显示范围';
}

function ReadError({ title, error }: { title: string; error: unknown }) {
  return (
    <div className="feedback fault" role="alert">
      <strong>{title}</strong>
      {error instanceof WebRequestError && (
        <span className="error-detail">
          {formatUserFacingError(error, {
            fallback: '服务暂不可用，请稍后刷新重试。',
          })}
        </span>
      )}
    </div>
  );
}

export function financeCircuitSummary(finance: SystemStatus['finance']) {
  const circuits = finance.circuits;
  if (!circuits) {
    return {
      allClosed: finance.circuit === 'closed',
      anyOpen: finance.circuit === 'open',
      closedCount: finance.circuit === 'closed' ? 1 : 0,
      totalCount: 1,
    };
  }
  const phases = [
    circuits.research.phase,
    circuits.market.phase,
    circuits.accounts.phase,
    circuits.radar.phase,
  ];
  return {
    allClosed:
      phases.every((phase) => phase === 'closed') &&
      finance.circuit === 'closed',
    anyOpen:
      phases.some((phase) => phase === 'open') || finance.circuit === 'open',
    closedCount: phases.filter((phase) => phase === 'closed').length,
    totalCount: phases.length,
  };
}

function StatusCard({
  title,
  value,
  ok,
  heading: Heading,
  footer,
  children,
}: {
  title: string;
  value: string;
  ok: boolean;
  heading: 'h3' | 'h4';
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <article className="status-card">
      <Heading>{title}</Heading>
      <div className={ok ? 'reading good' : 'reading degraded'}>
        <span className="signal" aria-hidden="true" />
        {value}
      </div>
      <dl className="card-details">{children}</dl>
      {footer}
    </article>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Services({
  data: { web, database, finance, market },
  heading,
  standalone = false,
}: {
  data: SystemStatus;
  heading: 'h3' | 'h4';
  standalone?: boolean;
}) {
  const circuitSummary = financeCircuitSummary(finance);
  const circuits = finance.circuits;
  return (
    <div className="status-grid">
      <StatusCard title="Web 服务" value="已响应" heading={heading} ok>
        <Row label="版本">{web.version}</Row>
        <Row label="提交">
          <span title={web.commit}>
            {web.commit ? web.commit.slice(0, 12) : '—'}
          </span>
        </Row>
        <Row label="启动时间">
          <StatusTimestamp value={web.started_at} />
        </Row>
      </StatusCard>
      <StatusCard
        title="数据库"
        heading={heading}
        value={database.ok ? '可用' : '不可用'}
        ok={database.ok}
      >
        <Row label="响应时间">
          {database.latency_ms == null ? '暂无' : database.latency_ms + ' ms'}
        </Row>
      </StatusCard>
      <StatusCard
        title="Finance 服务"
        heading={heading}
        value={finance.ok ? '可用' : '不可用'}
        ok={finance.ok && circuitSummary.allClosed}
        footer={
          circuits ? (
            <details
              className="finance-circuits-details"
              open={standalone || undefined}
            >
              <summary className="finance-circuits-summary">
                四路独立熔断明细（{circuitSummary.closedCount}/
                {circuitSummary.totalCount} 正常）
              </summary>
              <dl className="card-details finance-circuits-list">
                <Row label="研究通道">
                  <span
                    className="circuit-phase-pill"
                    data-phase={circuits.research.phase}
                  >
                    {formatCircuitPhaseLabel(circuits.research.phase)} ·
                    连续失败 {safeCount(circuits.research.consecutive_failures)}
                  </span>
                </Row>
                <Row label="行情通道">
                  <span
                    className="circuit-phase-pill"
                    data-phase={circuits.market.phase}
                  >
                    {formatCircuitPhaseLabel(circuits.market.phase)} · 连续失败{' '}
                    {safeCount(circuits.market.consecutive_failures)}
                  </span>
                </Row>
                <Row label="账户通道">
                  <span
                    className="circuit-phase-pill"
                    data-phase={circuits.accounts.phase}
                  >
                    {formatCircuitPhaseLabel(circuits.accounts.phase)} ·
                    连续失败 {safeCount(circuits.accounts.consecutive_failures)}
                  </span>
                </Row>
                <Row label="雷达通道">
                  <span
                    className="circuit-phase-pill"
                    data-phase={circuits.radar.phase}
                  >
                    {formatCircuitPhaseLabel(circuits.radar.phase)} ·{' '}
                    {circuits.radar.independent ? '独立通道' : '共享行情通道'} ·
                    连续失败 {safeCount(circuits.radar.consecutive_failures)}
                  </span>
                </Row>
              </dl>
            </details>
          ) : null
        }
      >
        <Row label="响应时间">{finance.latency_ms} ms</Row>
        <Row label="熔断状态">
          <span className="circuit-phase-pill" data-phase={finance.circuit}>
            {formatCircuitPhaseLabel(finance.circuit)}
          </span>
        </Row>
      </StatusCard>
      <StatusCard
        title="行情采集"
        heading={heading}
        value={market.fresh ? '新鲜' : '待恢复'}
        ok={market.fresh}
        footer={
          Number.isSafeInteger(market.instrument_count) &&
          Number.isSafeInteger(market.stale_count) &&
          market.instrument_count > 0 ? (
            <div className="status-fresh-bar" aria-hidden="true">
              <span
                className="status-fresh-fill"
                data-tone={
                  market.fresh && market.stale_count === 0 ? 'good' : 'warn'
                }
                style={{
                  width: `${Math.max(
                    0,
                    Math.min(
                      100,
                      Math.round(
                        (Math.max(
                          0,
                          market.instrument_count -
                            Math.max(0, market.stale_count),
                        ) *
                          100) /
                          market.instrument_count,
                      ),
                    ),
                  )}%`,
                }}
              />
            </div>
          ) : null
        }
      >
        <Row label="采集状态">{market.state}</Row>
        <Row label="数据源">{market.source ?? '暂无'}</Row>
        <Row label="跟踪 / 陈旧">
          {safeCount(market.instrument_count)} / {safeCount(market.stale_count)}
        </Row>
        {market.updated_at && (
          <Row label="更新时间">
            <StatusTimestamp value={market.updated_at} />
          </Row>
        )}
      </StatusCard>
    </div>
  );
}

function Sample({ data }: { data: BacktestSummary }) {
  const sign = decimalSign(data.pnl);
  const tone =
    sign == null || sign === 0 ? 'neutral' : sign > 0 ? 'up' : 'down';
  const humanPnl = formatCurrency(data.pnl, undefined, { signed: true });
  const showHumanBadge =
    humanPnl !== '—' && humanPnl !== data.pnl && humanPnl !== `+${data.pnl}`;

  return (
    <div className="sample-grid">
      <div className="pnl-panel">
        <div className="metric-label">回测盈亏</div>
        <div className="pnl-reading">
          <span className="pnl-value" data-tone={tone}>
            {data.pnl}
          </span>
          <span className="currency">{data.currency}</span>
          {showHumanBadge && (
            <span className="pnl-human-badge" data-tone={tone}>
              约 {humanPnl}
            </span>
          )}
        </div>
        <div className="generated-at">
          生成时间 <StatusTimestamp value={data.generated_at} />
        </div>
      </div>
      <dl className="sample-details">
        <Row label="标的">{data.instrument}</Row>
        <Row label="策略">{data.strategy}</Row>
        <Row label="订单数">{safeCount(data.total_orders)}</Row>
        <Row label="持仓数">{safeCount(data.total_positions)}</Row>
        <Row label="开始时间">
          <StatusTimestamp value={data.start} />
        </Row>
        <Row label="结束时间">
          <StatusTimestamp value={data.end} />
        </Row>
        <Row label="运行 ID">{data.run_id}</Row>
      </dl>
    </div>
  );
}

export type StatusStripLinks = {
  systemHref: string;
  alertsHref: string;
  coverageHref: string;
};

const defaultStripLinks: StatusStripLinks = {
  systemHref: '/system',
  alertsHref: '/alerts',
  coverageHref: '/market/coverage',
};

export function SystemStatusStrip(
  props: {
    autoFetch?: boolean;
    links?: StatusStripLinks;
    wideLayout?: boolean;
  } = {},
) {
  const client = useContext(QueryClientContext);
  if (!client) return null;
  return <ConnectedSystemStatusStrip {...props} />;
}

function ConnectedSystemStatusStrip({
  autoFetch = true,
  links = defaultStripLinks,
  wideLayout = false,
}: {
  autoFetch?: boolean;
  links?: StatusStripLinks;
  wideLayout?: boolean;
}) {
  const system = useQuery({ ...statusOptions(), enabled: autoFetch });
  let summary = '正在读取';
  if (!autoFetch && !system.data && !system.isFetching && !system.isError) {
    summary = '按需核对';
  } else if (system.isError) {
    summary = '状态未能更新';
  } else if (system.data) {
    const { database, finance, market } = system.data;
    const circuitInfo = financeCircuitSummary(finance);
    summary =
      database.ok &&
      finance.ok &&
      circuitInfo.allClosed &&
      market.fresh &&
      market.stale_count === 0
        ? '全链路就绪'
        : '部分服务需检查';
  }

  const data = system.isError ? undefined : system.data;
  const circuitInfo = data ? financeCircuitSummary(data.finance) : null;
  const dbTone = !data ? 'idle' : data.database.ok ? 'good' : 'fault';
  const financeTone =
    !data || !circuitInfo
      ? 'idle'
      : !data.finance.ok || circuitInfo.anyOpen
        ? 'fault'
        : !circuitInfo.allClosed
          ? 'warn'
          : 'good';
  const marketTone = !data
    ? 'idle'
    : data.market.fresh && data.market.stale_count === 0
      ? 'good'
      : data.market.state === 'error' || data.market.state === 'unavailable'
        ? 'fault'
        : 'warn';
  const serviceAbnormal = Boolean(
    data &&
      circuitInfo &&
      (!data.database.ok || !data.finance.ok || !circuitInfo.allClosed),
  );
  const marketAbnormal = Boolean(
    data && (!data.market.fresh || data.market.stale_count > 0),
  );

  return (
    <div className="system-strip" data-wide-layout={wideLayout || undefined}>
      <span className="system-strip-label">系统状态</span>
      <span className="system-strip-summary" aria-live="polite">
        {summary}
      </span>
      {data ? (
        <div
          className="system-strip-pills"
          role="group"
          aria-label="核心服务健康指示"
        >
          <Link
            className="system-strip-pill"
            data-tone="good"
            to={links.systemHref}
            aria-label={`Web 网关已响应 (${data.web.version}) · 查看系统详情`}
          >
            <span className="system-strip-dot" aria-hidden="true" />
            <span className="system-strip-text" data-label="Web" />
          </Link>
          <Link
            className="system-strip-pill"
            data-tone={dbTone}
            to={links.systemHref}
            aria-label={
              data.database.ok
                ? '数据库连通正常 · 查看系统详情'
                : '数据库连通异常 · 下钻系统排查'
            }
          >
            <span className="system-strip-dot" aria-hidden="true" />
            <span className="system-strip-text" data-label="DB" />
          </Link>
          <Link
            className="system-strip-pill"
            data-tone={financeTone}
            to={financeTone === 'good' ? links.systemHref : links.alertsHref}
            aria-label={
              financeTone === 'good'
                ? 'Finance 熔断闭合正常 · 查看系统详情'
                : `Finance 熔断或连通异常 (${data.finance.circuit}) · 下钻事件告警`
            }
          >
            <span className="system-strip-dot" aria-hidden="true" />
            <span className="system-strip-text" data-label="熔断" />
          </Link>
          <Link
            className="system-strip-pill"
            data-tone={marketTone}
            to={marketTone === 'good' ? links.systemHref : links.coverageHref}
            aria-label={
              marketTone === 'good'
                ? '行情采集新鲜 · 查看系统详情'
                : '行情采集陈旧或待恢复 · 下钻分钟空洞图'
            }
          >
            <span className="system-strip-dot" aria-hidden="true" />
            <span className="system-strip-text" data-label="采集" />
          </Link>
          {serviceAbnormal && (
            <>
              <Link
                className="system-strip-drill"
                to={links.systemHref}
                aria-label="下钻系统状态排查"
              >
                <span className="system-strip-text" data-label="系统排查 ↗" />
              </Link>
              <Link
                className="system-strip-drill"
                to={links.alertsHref}
                aria-label="下钻事件告警"
              >
                <span className="system-strip-text" data-label="告警 ↗" />
              </Link>
            </>
          )}
          {marketAbnormal && (
            <Link
              className="system-strip-drill"
              to={links.coverageHref}
              aria-label="下钻分钟空洞图"
            >
              <span className="system-strip-text" data-label="空洞图 ↗" />
            </Link>
          )}
        </div>
      ) : system.isError ? (
        <Link
          className="system-strip-drill"
          to={links.systemHref}
          aria-label="下钻系统状态排查"
        >
          <span className="system-strip-text" data-label="系统排查 ↗" />
        </Link>
      ) : !autoFetch && !system.isFetching ? (
        <button
          type="button"
          className="system-strip-check"
          onClick={() => void system.refetch()}
          aria-label="按需核对系统状态"
        >
          <span className="system-strip-text" data-label="核对" />
        </button>
      ) : null}
    </div>
  );
}

export function SystemServicesSection({
  sectionHeading: SectionHeading = 'h3',
  cardHeading = 'h4',
  headingId = 'system-heading',
}: {
  sectionHeading?: 'h2' | 'h3';
  cardHeading?: 'h3' | 'h4';
  headingId?: string;
}) {
  const system = useQuery({ ...statusOptions(), refetchInterval: 30_000 });
  return (
    <section aria-labelledby={headingId} className="dashboard-section">
      <SectionHeading id={headingId}>系统状态</SectionHeading>
      {system.isPending && (
        <DataState kind="loading" title="正在加载系统状态…" />
      )}
      {system.isError && (
        <ReadError title="系统状态加载失败" error={system.error} />
      )}
      {system.isSuccess && (
        <Services data={system.data} heading={cardHeading} />
      )}
    </section>
  );
}

export function SystemOverview({
  standalone = false,
  hideServices = false,
}: {
  standalone?: boolean;
  hideServices?: boolean;
}) {
  const system = useQuery({
    ...statusOptions(),
    enabled: !hideServices,
    refetchInterval: hideServices ? false : 30_000,
  });
  const sample = useQuery(sampleOptions());
  const fetching = (!hideServices && system.isFetching) || sample.isFetching;
  const Heading = standalone ? 'h1' : 'h2';
  const SectionHeading = standalone ? 'h2' : 'h3';

  return (
    <section
      className={standalone ? 'system-overview' : 'system-overview embedded'}
      aria-labelledby="overview-heading"
    >
      <div className="page-heading">
        <div>
          <Heading id="overview-heading">
            {standalone
              ? '系统'
              : hideServices
                ? '示例回测参考'
                : '服务与示例回测'}
          </Heading>
          {!hideServices && system.dataUpdatedAt > 0 && (
            <p className="last-check">
              系统上次响应{' '}
              <StatusTimestamp
                value={new Date(system.dataUpdatedAt).toISOString()}
              />
            </p>
          )}
        </div>
        <button
          type="button"
          className="refresh"
          disabled={fetching}
          onClick={() => {
            if (!hideServices) void system.refetch();
            void sample.refetch();
          }}
        >
          {fetching ? '刷新中' : '刷新'}
        </button>
      </div>
      {!hideServices && (
        <section aria-labelledby="system-heading" className="dashboard-section">
          <SectionHeading id="system-heading">系统状态</SectionHeading>
          {system.isPending && (
            <DataState kind="loading" title="正在加载系统状态…" />
          )}
          {system.isError && (
            <ReadError title="系统状态加载失败" error={system.error} />
          )}
          {system.isSuccess && (
            <Services
              data={system.data}
              heading={standalone ? 'h3' : 'h4'}
              standalone={standalone}
            />
          )}
        </section>
      )}
      <section aria-labelledby="sample-heading" className="dashboard-section">
        <SectionHeading id="sample-heading">示例回测</SectionHeading>
        {sample.isPending && (
          <DataState kind="loading" title="正在加载示例回测…" />
        )}
        {sample.isError &&
          (sample.error instanceof WebRequestError &&
          sample.error.status === 404 ? (
            <DataState kind="empty" title="暂无示例回测" />
          ) : (
            <ReadError title="示例回测加载失败" error={sample.error} />
          ))}
        {sample.isSuccess && <Sample data={sample.data} />}
      </section>
    </section>
  );
}
