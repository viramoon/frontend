import { useQuery, useQueryClient, useIsFetching } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAdminLogin } from './useAdminLogin';
import { statusOptions } from '../../api';
import { closeAdminSession } from '../../api/adminWeb';
import { OperationsReadState } from '../../components/OperationsStates';
import {
  financeCircuitSummary,
  StatusTimestamp,
  SystemServicesSection,
} from '../../features/dashboard/Dashboard';
import { useAdminProduct, useAdminSession } from '../../hooks/useAdminProduct';
import { routeRegistry } from './registry';

const FirstScreenAdminCards = lazy(() => import('./FirstScreenAdminCards'));

function isMobileViewport() {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    if (window.matchMedia('(max-width: 767px)').matches) return true;
  }
  return window.innerWidth > 0 && window.innerWidth < 768;
}

export function useHealthDeckCollapsed(replay: boolean) {
  const [state, setState] = useState<{
    replay: boolean;
    manual: boolean;
    collapsed: boolean;
  }>(() => ({
    replay,
    manual: false,
    collapsed: replay || isMobileViewport(),
  }));

  const collapsed =
    state.replay !== replay ? replay || isMobileViewport() : state.collapsed;

  useEffect(() => {
    if (state.replay !== replay) {
      setState({
        replay,
        manual: false,
        collapsed: replay || isMobileViewport(),
      });
    }
  }, [replay, state.replay]);

  useEffect(() => {
    if (replay || typeof window === 'undefined' || !window.matchMedia) return;
    const media = window.matchMedia('(max-width: 767px)');
    const onChange = (event: MediaQueryListEvent) => {
      setState((prev) =>
        prev.manual ? prev : { ...prev, collapsed: event.matches },
      );
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [replay]);

  function toggle() {
    setState((prev) => {
      const current =
        prev.replay !== replay ? replay || isMobileViewport() : prev.collapsed;
      return { replay, manual: true, collapsed: !current };
    });
  }

  return { collapsed, toggle };
}

function ProgressiveUnlockCard({
  access,
  replayHref,
}: {
  access: ReturnType<typeof useAdminProduct>;
  replayHref: string;
}) {
  const [formOpen, setFormOpen] = useState(true);
  const { pending, error, login } = useAdminLogin('restricted_market_data');

  return (
    <div
      className="deck-unlock-card"
      role="region"
      aria-labelledby="deck-unlock-heading"
    >
      <div className="deck-unlock-head">
        <div>
          <h3 id="deck-unlock-heading">解锁受限行情与全域管理员态势</h3>
          <p className="deck-unlock-desc">此页面需要 web 管理员会话。</p>
        </div>
        <div className="deck-unlock-actions">
          <Link className="deck-replay-cta" to={replayHref}>
            进入合成回放预览 ↗
          </Link>
          {!access.signOut &&
            !access.offline &&
            !access.isPending &&
            !access.isError && (
              <button
                type="button"
                className="deck-unlock-toggle"
                aria-expanded={formOpen}
                onClick={() => setFormOpen((prev) => !prev)}
              >
                {formOpen ? '收起令牌输入' : '展开令牌输入'}
              </button>
            )}
        </div>
      </div>

      {access.signOut === 'pending' ? (
        <p role="status">私有内容已隐藏，正在核对退出结果…</p>
      ) : access.signOut === 'failed' ? (
        <div className="deck-unlock-body">
          <p role="alert">
            已清除本页私有内容，无法确认服务端会话已退出。请恢复连接并重试。
          </p>
          <button
            className="refresh"
            type="button"
            disabled={access.offline}
            onClick={() => void closeAdminSession()}
          >
            重试退出
          </button>
        </div>
      ) : access.offline ? (
        <p role="status">网络离线，恢复连接后将重新核对管理员会话。</p>
      ) : !access.signOut && (access.isPending || access.isError) ? (
        <>
          {access.isError && error && <p role="alert">{error}</p>}
          <OperationsReadState
            failed={access.isError}
            retry={() => void access.refetch()}
          />
        </>
      ) : (
        <div className="deck-unlock-body">
          {access.signOut === 'closed' && (
            <p role="status">管理员会话已退出。</p>
          )}
          {formOpen && (
            <form
              className="deck-unlock-form"
              onSubmit={login}
              autoComplete="off"
            >
              <label>
                <span>管理令牌</span>
                <input
                  type="password"
                  name="token"
                  autoComplete="new-password"
                  placeholder="输入管理员 Bearer 令牌"
                  required
                  disabled={pending}
                />
              </label>
              <button type="submit" className="refresh" disabled={pending}>
                建立管理员会话
              </button>
            </form>
          )}
          {error && (
            <p className="operations-feedback" role="alert">
              {error}
            </p>
          )}
          {pending && <div role="status">正在建立会话…</div>}
        </div>
      )}
    </div>
  );
}

export function FirstScreenHealthDeck({
  replay,
  collapsed,
  onToggleCollapsed,
}: {
  replay: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}) {
  const [search] = useSearchParams();
  const queryClient = useQueryClient();
  const activeCards = {
    type: 'active' as const,
    predicate: (query: { meta?: Record<string, unknown> }) =>
      query.meta?.healthDeck === true,
  };
  const cardsRefreshing = useIsFetching(activeCards) > 0;
  const system = useQuery({
    ...statusOptions(),
    enabled: !collapsed,
    refetchInterval: collapsed ? false : 30_000,
  });
  // Refetch errors retain the previous response in the query cache.
  const statusData = system.isError ? undefined : system.data;

  const marketAccess = useAdminProduct('restricted_market_data', !replay);
  const session = useAdminSession();
  const grantedProducts =
    !replay && !session?.signOut && !session?.offline
      ? (session?.products ?? [])
      : [];
  const isAdmin =
    !replay &&
    (grantedProducts.length > 0 ||
      (!marketAccess.signOut &&
        marketAccess.isSuccess &&
        marketAccess.data === true));

  const nextReplay = new URLSearchParams(search);
  nextReplay.set('market', 'replay');
  const replayHref = `${routeRegistry.dashboard.path}?${nextReplay.toString()}`;

  const modeBadge = replay
    ? '合成回放'
    : isAdmin
      ? `管理员态势 · ${grantedProducts.length || 1} 项能力`
      : '公共健康 · 待解锁';

  const overallHealthy = Boolean(
    statusData &&
      statusData.database.ok &&
      statusData.finance.ok &&
      financeCircuitSummary(statusData.finance).allClosed &&
      statusData.market.fresh &&
      statusData.market.stale_count === 0,
  );

  return (
    <section
      className={collapsed ? 'health-deck collapsed' : 'health-deck'}
      aria-labelledby="health-deck-heading"
    >
      <div className="health-deck-bar">
        <div className="health-deck-title-group">
          <span
            className="health-deck-orb"
            data-tone={!statusData ? 'idle' : overallHealthy ? 'good' : 'warn'}
            aria-hidden="true"
          />
          <h2 id="health-deck-heading" className="health-deck-heading">
            全局健康与态势总览舱
          </h2>
          <span
            className="health-deck-mode"
            data-mode={replay ? 'replay' : isAdmin ? 'admin' : 'guest'}
            data-label={modeBadge}
          />
        </div>
        <div className="health-deck-controls">
          {!collapsed && statusData && system.dataUpdatedAt > 0 && (
            <span className="health-deck-updated">
              <StatusTimestamp
                value={new Date(system.dataUpdatedAt).toISOString()}
              />
            </span>
          )}
          {!collapsed && (
            <button
              type="button"
              className="deck-refresh-btn"
              disabled={system.isFetching || cardsRefreshing}
              onClick={() => {
                void system.refetch();
                if (isAdmin) void queryClient.refetchQueries(activeCards);
              }}
            >
              {system.isFetching || cardsRefreshing ? '刷新中' : '刷新态势'}
            </button>
          )}
          <button
            type="button"
            className="deck-collapse-toggle"
            aria-expanded={!collapsed}
            onClick={onToggleCollapsed}
          >
            {collapsed ? '展开态势舱' : '收起态势舱'}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="health-deck-body">
          <SystemServicesSection
            sectionHeading="h3"
            cardHeading="h4"
            headingId="deck-system-heading"
          />
          {!replay && isAdmin && (
            <Suspense
              fallback={
                <div
                  className="posture-grid posture-grid-skeleton"
                  aria-hidden="true"
                >
                  <div className="posture-card posture-skeleton-card" />
                  <div className="posture-card posture-skeleton-card" />
                  <div className="posture-card posture-skeleton-card" />
                  <div className="posture-card posture-skeleton-card" />
                </div>
              }
            >
              <FirstScreenAdminCards
                products={
                  grantedProducts.length > 0
                    ? grantedProducts
                    : ['restricted_market_data']
                }
                qualityOnDemand={!grantedProducts.includes('integrations')}
                market={statusData?.market}
                search={search.toString()}
              />
            </Suspense>
          )}
        </div>
      )}

      {!replay && !isAdmin && (
        <ProgressiveUnlockCard access={marketAccess} replayHref={replayHref} />
      )}
    </section>
  );
}
