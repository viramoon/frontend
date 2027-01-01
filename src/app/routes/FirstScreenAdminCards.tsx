import { useQuery } from '@tanstack/react-query';
import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Product, SystemStatus } from '../../api/generated/types.gen';
import { dependencyNames, readDependencies } from '../../api/dependenciesWeb';
import { webIntegrations } from '../../api/integrationsWeb';
import { readAlertsOverview } from '../../api/notificationsWeb';
import { webRecovery } from '../../api/recoveryWeb';
import { readResearchCapacity } from '../../api/researchLineageWeb';
import { readSubaccountOverview } from '../../api/subaccountsWeb';
import { formatStat } from '../../domain/decimal';
import { dispatcherStatusLabels } from '../../domain/research/lineage';
import { safeCount } from '../../features/dashboard/Dashboard';
import { useCalendarView } from './CalendarView';
import { coverageLink } from './coverageLinks';
import { routeRegistry, terminalHref } from './registry';

type Tone = 'good' | 'warn' | 'fault' | 'locked';

function PostureCard({
  title,
  badge,
  tone,
  meterPct,
  children,
  actions,
}: {
  title: string;
  badge: string;
  tone: Tone;
  meterPct?: number | null;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <article className="posture-card" data-tone={tone}>
      <div className="posture-card-head">
        <h4>{title}</h4>
        <span className="posture-badge" data-tone={tone}>
          <span className="posture-dot" aria-hidden="true" />
          {badge}
        </span>
      </div>
      {meterPct != null && (
        <div className="posture-micro-meter" aria-hidden="true">
          <span
            data-tone={tone}
            style={{ width: `${Math.max(0, Math.min(100, meterPct))}%` }}
          />
        </div>
      )}
      <dl className="posture-metrics">{children}</dl>
      {actions && <div className="posture-actions">{actions}</div>}
    </article>
  );
}

function Metric({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function gapSymbol(instrumentId: string) {
  const dot = instrumentId.lastIndexOf('.');
  return dot < 1 ? instrumentId : instrumentId.slice(0, dot);
}

function CalendarHighImpactSummary() {
  const data = useCalendarView(undefined, false);
  if (data.loading) return <span>读取日历…</span>;
  if (data.rulesUnavailable && data.events.length === 0) {
    return <span>日历暂不可读</span>;
  }
  const now = Date.now();
  const h24 = now + 24 * 3600_000;
  const h72 = now + 72 * 3600_000;
  let high24 = 0;
  let high72 = 0;
  let nextTitle: string | undefined;
  let nextStart = Infinity;
  for (const event of data.events) {
    if (event.impact !== 'high') continue;
    const start = Date.parse(event.starts_at);
    const end = event.ends_at ? Date.parse(event.ends_at) : start;
    if (!Number.isFinite(start) || end < now) continue;
    if (start <= h72) {
      high72++;
      if (start <= h24) high24++;
      if (start < nextStart) {
        nextStart = start;
        nextTitle = event.title;
      }
    }
  }
  return (
    <span>
      24h {safeCount(high24)} 项 · 72h {safeCount(high72)} 项
      {nextTitle ? `（近期：${nextTitle}）` : ''}
    </span>
  );
}

export default function FirstScreenAdminCards({
  products,
  market,
  search,
  qualityOnDemand = false,
}: {
  products: readonly Product[];
  market?: SystemStatus['market'];
  search: string;
  qualityOnDemand?: boolean;
}) {
  const params = new URLSearchParams(search);
  const portfolioReplay = params.get('portfolio') === 'replay';
  const researchReplay = params.get('research') === 'replay';
  const calendarReplay = params.get('calendar') === 'replay';
  const hasPortfolio = products.includes('portfolio') && !portfolioReplay;
  const hasIntegrations = products.includes('integrations');
  const hasMarket = products.includes('restricted_market_data');
  const hasNotifications = products.includes('notifications');
  const hasResearch = products.includes('strategy_research') && !researchReplay;

  const subaccounts = useQuery({
    queryKey: ['portfolio', 'web', 'subaccounts-overview'],
    queryFn: ({ signal }) => readSubaccountOverview(signal),
    enabled: hasPortfolio,
    retry: false,
    refetchInterval: 30_000,
    meta: { healthDeck: true },
  });

  const production = useQuery({
    queryKey: ['u4', 'web', 'production'],
    queryFn: ({ signal }) => webIntegrations.production(signal),
    enabled: hasIntegrations,
    retry: false,
    refetchInterval: 30_000,
    meta: { healthDeck: true },
  });

  const gaps = useQuery({
    queryKey: ['u4', 'web', 'quality', 0],
    queryFn: ({ signal }) => webRecovery.gaps(0, signal),
    enabled: hasMarket && !qualityOnDemand,
    retry: false,
    refetchInterval: 30_000,
    meta: { healthDeck: true },
  });

  const alerts = useQuery({
    queryKey: ['u4', 'web', 'alerts', 'overview'],
    queryFn: ({ signal }) => readAlertsOverview(signal),
    enabled: hasNotifications,
    retry: false,
    refetchInterval: 30_000,
    meta: { healthDeck: true },
  });

  const backup = useQuery({
    queryKey: ['u4', 'web', 'backup'],
    queryFn: ({ signal }) => webRecovery.backup(signal),
    enabled: hasIntegrations,
    retry: false,
    refetchInterval: 30_000,
    meta: { healthDeck: true },
  });

  const dependencies = useQuery({
    queryKey: ['u4', 'web', 'dependencies'],
    queryFn: ({ signal }) => readDependencies(signal),
    enabled: hasIntegrations,
    retry: false,
    refetchInterval: 30_000,
    meta: { healthDeck: true },
  });

  const capacity = useQuery({
    queryKey: ['research', 'web', 'capacity'],
    queryFn: ({ signal }) => readResearchCapacity(signal),
    enabled: hasResearch,
    retry: false,
    refetchInterval: 30_000,
    meta: { healthDeck: true },
  });

  // Card 1: Portfolio & 3-level stop-new-orders
  let card1Tone: Tone = 'locked';
  let card1Badge = portfolioReplay
    ? '组合回放'
    : hasPortfolio
      ? '读取中'
      : '未授权 portfolio';
  let stopSummary = portfolioReplay
    ? '回放不读取正式子账户'
    : hasPortfolio
      ? '等待子账户总览'
      : '需授予组合与委托能力';
  let activeSubsSummary = '—';
  if (hasPortfolio) {
    if (subaccounts.isFetching) {
      card1Badge = '核对停单中';
    } else if (subaccounts.isError || subaccounts.isPaused) {
      card1Tone = 'warn';
      card1Badge = '读取降级';
      stopSummary = '子账户总览暂不可读';
    } else if (subaccounts.data) {
      const ov = subaccounts.data;
      const globalStop = Boolean(ov.global_fence?.active);
      const entityStops = ov.entities.filter((e) =>
        e.active_fences.some((f) => f.active && f.scope === 'entity'),
      ).length;
      const subStops = ov.entities.reduce(
        (acc, e) =>
          acc +
          e.active_fences.filter((f) => f.active && f.scope === 'sub_account')
            .length,
        0,
      );
      const activity = (environment: string) => {
        const subs = ov.entities
          .filter((e) => e.environment === environment)
          .flatMap((e) => e.sub_accounts);
        return (
          safeCount(subs.filter((s) => s.execution_enabled).length) +
          '/' +
          safeCount(subs.length)
        );
      };
      if (globalStop) {
        card1Tone = 'fault';
        card1Badge = '全局停单保护';
      } else if (entityStops > 0 || subStops > 0) {
        card1Tone = 'warn';
        card1Badge = '局部停单激活';
      } else {
        card1Tone = 'good';
        card1Badge = '三级停单正常';
      }
      stopSummary = `全局 ${globalStop ? '已停发' : '放行'} · 实体 ${safeCount(entityStops)} · 子账户 ${safeCount(subStops)}`;
      activeSubsSummary =
        'Paper ' +
        activity('paper') +
        ' · Live ' +
        activity('live') +
        (ov.entities.some((e) => e.environment === 'simulate')
          ? ' · 内部模拟 ' + activity('simulate')
          : '');
      if (!ov.entities.length || !['ready', 'available'].includes(ov.state)) {
        if (!globalStop) {
          card1Tone = 'warn';
          card1Badge = '停单状态未知';
        }
        stopSummary = globalStop
          ? '全局已停发，实体与子账户待核对'
          : '暂无有效子账户总览';
        activeSubsSummary = '—';
      }
    }
  }

  // Card 2: Data pipeline watermarks & minute gaps
  let card2Tone: Tone = 'locked';
  let card2Badge = hasIntegrations || hasMarket ? '核对中' : '未授权链路能力';
  let prodRatio = hasIntegrations ? '读取中' : '需授予 integrations';
  let watermarkSummary = market
    ? market.fresh
      ? `新鲜（${safeCount(market.instrument_count)} 跟踪 / ${safeCount(market.stale_count)} 陈旧）`
      : `待恢复（陈旧 ${safeCount(market.stale_count)}）`
    : '等待公共采集状态';
  let gapSummary = hasMarket ? '读取中' : '需授予 restricted_market_data';
  if (hasMarket && qualityOnDemand && gaps.isPending && !gaps.isFetching) {
    card2Badge = '缺口待核对';
    gapSummary = '按需读取';
  }
  const gapSymbols: string[] = [];

  if (
    (hasIntegrations || hasMarket) &&
    market &&
    (!market.fresh || market.stale_count > 0)
  ) {
    card2Tone = 'warn';
    card2Badge = '水位待核对';
  }
  if (hasIntegrations) {
    if (production.isError) {
      prodRatio = '生产摘要暂不可读';
      card2Tone = 'warn';
      card2Badge = '部分降级';
    } else if (production.data) {
      const services =
        production.data.state === 'current'
          ? (production.data.detail?.services ?? [])
          : [];
      if (services.length > 0) {
        const running = services.filter((s) => s.state === 'running').length;
        prodRatio = `${safeCount(running)} / ${safeCount(services.length)} 服务运行`;
        if (running < services.length) {
          card2Tone = 'warn';
          card2Badge = '服务需关注';
        }
      } else {
        prodRatio = '暂无有效服务快照';
        card2Tone = 'warn';
        card2Badge =
          production.data.state === 'stale' ? '生产快照陈旧' : '生产状态待核对';
      }
    }
  }
  if (hasMarket) {
    if (gaps.isError || gaps.data?.state === 'unavailable') {
      gapSummary = gaps.isError ? '缺口账本暂不可读' : '暂无采集质量观测';
      card2Tone = 'warn';
      card2Badge = '缺口待核查';
    } else if (gaps.data) {
      const items = gaps.data.items;
      const countLabel = `${safeCount(items.length)}${gaps.data.next_offset != null ? '+' : ''} 处缺口`;
      gapSummary = countLabel;
      const cov = gaps.data.coverage;
      if (cov.length > 0) {
        const synced = cov.filter(
          (c) =>
            c.watermarks &&
            c.watermarks.remote_verified != null &&
            c.watermarks.local_durable === c.watermarks.projected &&
            c.watermarks.local_durable === c.watermarks.remote_verified,
        ).length;
        watermarkSummary = `三级水位对齐 ${safeCount(synced)}/${safeCount(cov.length)} 源`;
        if (synced !== cov.length) {
          card2Tone = 'warn';
          card2Badge = '水位待核对';
        }
      } else {
        card2Tone = 'warn';
        card2Badge = '暂无水位证据';
      }
      for (const item of items) {
        const sym = gapSymbol(item.instrument_id);
        if (sym && !gapSymbols.includes(sym) && gapSymbols.length < 3) {
          gapSymbols.push(sym);
        }
      }
      if (items.length > 0) {
        card2Tone = 'warn';
        card2Badge = `${countLabel}`;
      }
    }
  }
  if (
    card2Tone === 'locked' &&
    (hasIntegrations || hasMarket) &&
    (!hasIntegrations || production.data) &&
    (!hasMarket || gaps.data)
  ) {
    const complete = hasIntegrations && hasMarket && market;
    card2Badge = complete ? '链路正常' : '部分可核验';
    card2Tone = complete ? 'good' : 'locked';
  }

  // Card 3: Unacknowledged alerts, Drive backup & external dependencies
  let card3Tone: Tone = hasNotifications || hasIntegrations ? 'good' : 'locked';
  let card3Badge = hasNotifications
    ? '无积压异常'
    : hasIntegrations
      ? '仅核对集成'
      : '未授权通知/集成';
  let alertText = hasNotifications ? '读取中' : '需授予 notifications';
  let backupText = hasIntegrations ? '读取中' : '需授予 integrations';
  let depText = hasIntegrations ? '读取中' : '需授予 integrations';

  if (hasNotifications) {
    if (alerts.isError) {
      alertText = '告警摘要暂不可读';
      card3Tone = 'warn';
      card3Badge = '告警待核对';
    } else if (alerts.data) {
      const { pendingCount, urgentPendingCount, hasMore } = alerts.data;
      alertText =
        pendingCount === 0
          ? hasMore
            ? '本页无待确认项'
            : '0 条未确认'
          : `${safeCount(pendingCount)}${hasMore ? '+' : ''} 条未确认${urgentPendingCount > 0 ? `（紧急 ${safeCount(urgentPendingCount)}）` : ''}`;
      if (urgentPendingCount > 0) {
        card3Tone = 'fault';
        card3Badge = `紧急告警 ${safeCount(urgentPendingCount)}`;
      } else if (pendingCount > 0) {
        card3Tone = 'warn';
        card3Badge = `待确认 ${safeCount(pendingCount)}`;
      } else if (hasMore) {
        card3Tone = 'warn';
        card3Badge = '仍有告警待核对';
      }
    }
  }
  if (hasIntegrations) {
    if (backup.isError) {
      backupText = '备份水位暂不可读';
      if (card3Tone === 'good') {
        card3Tone = 'warn';
        card3Badge = '备份待检查';
      }
    } else if (backup.data) {
      const b = backup.data;
      if (b.state === 'disabled') backupText = '未启用';
      else if (b.state === 'unavailable') {
        backupText = '不可用';
        if (card3Tone !== 'fault') card3Tone = b.alert ? 'fault' : 'warn';
        card3Badge = '备份不可用';
      } else if (b.noVerifiedPoint) {
        backupText = '暂无已核验恢复点';
        if (card3Tone === 'good') {
          card3Tone = 'warn';
          card3Badge = '备份待核验';
        }
      } else if (b.overdue) {
        backupText = '水位已超期';
        if (card3Tone === 'good') {
          card3Tone = 'warn';
          card3Badge = '备份超期';
        }
      } else if (b.state === 'degraded' || b.alert) {
        backupText = b.state === 'degraded' ? '降级可恢复' : '备份需核对';
        if (card3Tone === 'good') {
          card3Tone = 'warn';
          card3Badge = '备份降级';
        }
      } else {
        backupText = '水位已核验';
      }
    }

    if (dependencies.isError) {
      depText = '外部依赖暂不可读';
      if (card3Tone === 'good') {
        card3Tone = 'warn';
        card3Badge = '依赖待核对';
      }
    } else if (dependencies.data) {
      const slowOrDown = dependencies.data.checks.filter(
        (c) =>
          c.state === 'timeout' ||
          c.state === 'unreachable' ||
          c.state === 'http_error' ||
          c.state === 'slow' ||
          (c.latency_ms != null && c.latency_ms >= 500),
      );
      if (slowOrDown.length === 0) {
        const missing = dependencies.data.checks.filter(
          (c) => c.state === 'unconfigured',
        ).length;
        depText = missing
          ? `${safeCount(missing)} 项未配置`
          : '全部连通 (<500ms)';
        if (missing && card3Tone === 'good') {
          card3Tone = 'locked';
          card3Badge = '依赖未完整核验';
        }
      } else {
        const labels = slowOrDown
          .slice(0, 2)
          .map(
            (c) =>
              `${dependencyNames[c.dependency]}${c.latency_ms != null ? ` ${safeCount(c.latency_ms)}ms` : ` (${c.state})`}`,
          )
          .join('、');
        depText = `${safeCount(slowOrDown.length)} 项异常：${labels}`;
        const hasDown = slowOrDown.some(
          (c) =>
            c.state === 'timeout' ||
            c.state === 'unreachable' ||
            c.state === 'http_error',
        );
        if (hasDown) {
          card3Tone = 'fault';
          card3Badge = '外部依赖断连';
        } else if (card3Tone === 'good') {
          card3Tone = 'warn';
          card3Badge = '外部依赖高延迟';
        }
      }
    }
  }
  if (
    card3Tone === 'good' &&
    ((hasNotifications && alerts.isPending) ||
      (hasIntegrations && (backup.isPending || dependencies.isPending)))
  ) {
    card3Tone = 'locked';
    card3Badge = '读取中';
  }

  // Card 4: High-impact calendar & research compute queue
  let card4Tone: Tone = 'locked';
  let card4Badge = researchReplay
    ? '研究回放'
    : hasResearch
      ? '核对算力中'
      : hasMarket
        ? '未授权投研'
        : '未授权行情/投研';
  let researchText: ReactNode = researchReplay
    ? '回放不读取正式算力'
    : hasResearch
      ? '读取中'
      : '需授予 strategy_research';

  if (hasResearch) {
    if (capacity.isError) {
      researchText = '研究算力暂不可读';
      card4Tone = 'warn';
      card4Badge = '算力待核对';
    } else if (capacity.data) {
      const cap = capacity.data;
      if (cap.state === 'unconfigured') {
        researchText = '研究端暂无算力快照';
        card4Tone = 'warn';
        card4Badge = '算力未知';
      } else if (cap.state === 'invalid') {
        researchText = '算力回执校验失败';
        card4Tone = 'fault';
        card4Badge = '算力回执异常';
      } else {
        const rawCu = cap.dispatcher.remainingDailyCu;
        const rawCuText = rawCu == null ? null : String(rawCu);
        const cu = rawCuText !== null ? formatStat(rawCuText, 2) : '未提供';
        const hasDistinctRawCu = rawCuText !== null && cu !== rawCuText;
        const nodes = safeCount(cap.dispatcher.onlineResearchNodes);
        const { status, lowCuAlert } = cap.dispatcher;
        let prefix = '';
        if (cap.state === 'stale') {
          card4Tone = 'warn';
          card4Badge = '算力快照过期';
          prefix = '上次观测 ';
        } else if (cap.state !== 'current' || !cap.observedAt) {
          card4Tone = 'warn';
          card4Badge = '算力未知';
        } else if (lowCuAlert) {
          card4Tone = 'warn';
          card4Badge = 'Colab 低配额预警';
        } else {
          card4Tone = status === 'running' ? 'good' : 'warn';
          card4Badge = `调度器${dispatcherStatusLabels[status] ?? '状态未知'}`;
        }
        researchText =
          cap.state !== 'stale' &&
          (cap.state !== 'current' || !cap.observedAt) ? (
            '缺少有效观测时间'
          ) : rawCuText !== null ? (
            <span title={rawCuText}>
              {`${prefix}CU ${cu} · 24h 节点 ${nodes} 台`}
              {hasDistinctRawCu && (
                <small className="posture-raw-sub">{`（精确 ${rawCuText}）`}</small>
              )}
            </span>
          ) : (
            `${prefix}CU ${cu} · 24h 节点 ${nodes} 台`
          );
      }
    }
  }

  const attentionItems: {
    key: string;
    tone: 'fault' | 'warn';
    label: string;
    to: string;
  }[] = [];
  if (card1Tone === 'fault' || card1Tone === 'warn') {
    attentionItems.push({
      key: 'orders',
      tone: card1Tone,
      label:
        card1Tone === 'fault' ? '处置全局停单保护 →' : '核查局部停单围栏 →',
      to: terminalHref(
        `${routeRegistry.portfolio.path}?${portfolioReplay ? 'view' : 'portfolio'}=subaccounts`,
        search,
      ),
    });
  }
  if (card3Tone === 'fault' || card3Tone === 'warn') {
    attentionItems.push({
      key: 'alerts',
      tone: card3Tone,
      label:
        hasNotifications && (alerts.data?.pendingCount ?? 0) > 0
          ? '处置待审告警项 →'
          : '排查备份与外部连通 →',
      to: terminalHref(
        hasNotifications && (alerts.data?.pendingCount ?? 0) > 0
          ? routeRegistry.alerts.path
          : routeRegistry.system.path,
        search,
      ),
    });
  }
  if (card2Tone === 'warn') {
    attentionItems.push({
      key: 'pipeline',
      tone: 'warn',
      label:
        gapSymbols.length > 0
          ? `定位 ${gapSymbols[0]} 等缺口 →`
          : '核查采集水位链路 →',
      to:
        gapSymbols.length > 0
          ? coverageLink(search, false, gapSymbols[0])
          : terminalHref(routeRegistry.coverage.path, search),
    });
  }
  if (card4Tone === 'fault' || card4Tone === 'warn') {
    attentionItems.push({
      key: 'research',
      tone: card4Tone,
      label: '核查研究调度与配额 →',
      to: terminalHref(
        `${routeRegistry.strategies.path}?library=studies&capacity=1`,
        search,
      ),
    });
  }
  attentionItems.sort(
    (a, b) => Number(b.tone === 'fault') - Number(a.tone === 'fault'),
  );
  const overallAttentionTone: Tone = attentionItems.some(
    (item) => item.tone === 'fault',
  )
    ? 'fault'
    : attentionItems.length > 0
      ? 'warn'
      : [card1Tone, card2Tone, card3Tone, card4Tone].some((t) => t === 'good')
        ? 'good'
        : 'locked';

  const allSubs =
    hasPortfolio && subaccounts.data
      ? subaccounts.data.entities.flatMap((e) => e.sub_accounts)
      : [];
  const card1Meter =
    allSubs.length > 0
      ? Math.round(
          (allSubs.filter((s) => s.execution_enabled).length / allSubs.length) *
            100,
        )
      : null;

  const prodServices =
    hasIntegrations && production.data?.state === 'current'
      ? (production.data.detail?.services ?? [])
      : [];
  const gapCov = hasMarket && gaps.data ? gaps.data.coverage : [];
  const card2Meter =
    prodServices.length > 0
      ? Math.round(
          (prodServices.filter((s) => s.state === 'running').length /
            prodServices.length) *
            100,
        )
      : gapCov.length > 0
        ? Math.round(
            (gapCov.filter(
              (c) =>
                c.watermarks &&
                c.watermarks.remote_verified != null &&
                c.watermarks.local_durable === c.watermarks.projected &&
                c.watermarks.local_durable === c.watermarks.remote_verified,
            ).length /
              gapCov.length) *
              100,
          )
        : null;

  const depChecks =
    hasIntegrations && dependencies.data ? dependencies.data.checks : [];
  const card3Meter =
    depChecks.length > 0
      ? Math.round(
          (depChecks.filter(
            (c) =>
              c.state !== 'timeout' &&
              c.state !== 'unreachable' &&
              c.state !== 'http_error' &&
              c.state !== 'slow' &&
              (c.latency_ms == null || c.latency_ms < 500),
          ).length /
            depChecks.length) *
            100,
        )
      : null;

  const capDispatcher =
    hasResearch &&
    capacity.data &&
    capacity.data.state === 'current' &&
    capacity.data.observedAt
      ? capacity.data.dispatcher
      : null;
  const card4Meter =
    capDispatcher && capDispatcher.maxColabSessions > 0
      ? Math.round(
          (capDispatcher.activeColabSessions / capDispatcher.maxColabSessions) *
            100,
        )
      : null;

  return (
    <div
      className="posture-shell"
      role="region"
      aria-label="管理员全域安全与运行态势"
    >
      {overallAttentionTone !== 'locked' && (
        <div className="posture-attention-bar" data-tone={overallAttentionTone}>
          <span className="posture-attention-lead">
            <span className="posture-dot" aria-hidden="true" />
            {attentionItems.length > 0
              ? `重点提醒提取 · ${attentionItems.length} 项待跟进`
              : '已核验权限域运行平稳'}
          </span>
          {attentionItems.length > 0 && (
            <div className="posture-attention-pills">
              {attentionItems.map((item) => (
                <Link
                  key={item.key}
                  to={item.to}
                  className="posture-attention-pill"
                  data-tone={item.tone}
                >
                  {item.label}
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="posture-grid">
        <PostureCard
          title="委托与三级停单安全态"
          badge={card1Badge}
          tone={card1Tone}
          meterPct={card1Meter}
          actions={
            <>
              <Link
                to={terminalHref(
                  `${routeRegistry.portfolio.path}?${portfolioReplay ? 'view' : 'portfolio'}=subaccounts`,
                  search,
                )}
              >
                子账户管控 ↗
              </Link>
              <Link to={terminalHref(routeRegistry.trading.path, search)}>
                交易席位 ↗
              </Link>
            </>
          }
        >
          <Metric label="三级停单">{stopSummary}</Metric>
          <Metric label="活动子账户">{activeSubsSummary}</Metric>
        </PostureCard>

        <PostureCard
          title="数据链路水位与质量缺口"
          badge={card2Badge}
          tone={card2Tone}
          meterPct={card2Meter}
          actions={
            <>
              {hasMarket && qualityOnDemand && (
                <button
                  type="button"
                  className="deck-refresh-btn"
                  disabled={gaps.isFetching}
                  onClick={() => void gaps.refetch()}
                >
                  核对分钟缺口
                </button>
              )}
              {gapSymbols.length > 0 ? (
                gapSymbols.map((sym) => (
                  <Link key={sym} to={coverageLink(search, false, sym)}>
                    {sym} 空洞图 ↗
                  </Link>
                ))
              ) : (
                <Link to={terminalHref(routeRegistry.coverage.path, search)}>
                  分钟空洞图 ↗
                </Link>
              )}
              <Link to={terminalHref(routeRegistry.radar.path, search)}>
                市场雷达 ↗
              </Link>
            </>
          }
        >
          <Metric label="生产服务">{prodRatio}</Metric>
          <Metric label="水位新鲜度">{watermarkSummary}</Metric>
          <Metric label="分钟缺口">{gapSummary}</Metric>
        </PostureCard>

        <PostureCard
          title="未确认告警与外部依赖连通"
          badge={card3Badge}
          tone={card3Tone}
          meterPct={card3Meter}
          actions={
            <>
              <Link to={terminalHref(routeRegistry.alerts.path, search)}>
                事件告警 ↗
              </Link>
              <Link to={terminalHref(routeRegistry.system.path, search)}>
                系统与备份 ↗
              </Link>
            </>
          }
        >
          <Metric label="未确认告警">{alertText}</Metric>
          <Metric label="Drive 备份">{backupText}</Metric>
          <Metric label="依赖连通">{depText}</Metric>
        </PostureCard>

        <PostureCard
          title="近期高冲击日历与研究队列"
          badge={card4Badge}
          tone={card4Tone}
          meterPct={card4Meter}
          actions={
            <>
              <Link to={terminalHref(routeRegistry.calendar.path, search)}>
                事件日历 ↗
              </Link>
              <Link
                to={terminalHref(
                  `${routeRegistry.strategies.path}?library=studies&capacity=1`,
                  search,
                )}
              >
                研究算力 ↗
              </Link>
            </>
          }
        >
          <Metric label="NextUp 高冲击">
            {calendarReplay ? (
              '回放不读取正式日历'
            ) : hasMarket ? (
              <CalendarHighImpactSummary />
            ) : (
              '需授予 restricted_market_data'
            )}
          </Metric>
          <Metric label="研究算力队列">{researchText}</Metric>
        </PostureCard>
      </div>
    </div>
  );
}
