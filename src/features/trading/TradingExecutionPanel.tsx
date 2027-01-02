import { useSubaccountDetails } from '../../hooks/useSubaccountDetails';
import { SubaccountDetailErrors } from '../../components/SubaccountDetailErrors';
import { useStopOrders, useStopTarget } from '../../hooks/useStopOrders';
import { StopOrderNotices } from '../../components/StopOrderNotices';
import {
  QueryClientContext,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useContext, useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { readSubaccountOverview } from '../../api/subaccountsWeb';
import { SymbolBadge } from '../../components/SymbolBadge';
import {
  decimalBarPercent,
  decimalSign,
  maxDecimalMagnitude,
} from '../../domain/decimal';
import {
  ENVIRONMENT_LABELS,
  EXTERNAL_UNASSIGNED_KEY,
  executionModeLabel,
  projectDetailForViewingTarget,
  type ViewingTargetSpec,
} from '../../domain/subaccountAttribution';
import { useAdminSession } from '../../hooks/useAdminProduct';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import { formatFenceScopeLabel } from '../../domain/userFacingErrors';
import './trading-execution.css';

function terminalHref(path: string, search: string) {
  const [pathname, query] = path.split('?', 2);
  const replay = new URLSearchParams(query);
  for (const [key, value] of extractReplayParams(search)) {
    replay.set(key, value);
  }
  return replay.size ? `${pathname}?${replay}` : path;
}

export function TradingExecutionPanel() {
  const [search] = useSearchParams();
  const isMarketReplay = search.get('market') === 'replay';
  const session = useAdminSession();
  const queryClient = useContext(QueryClientContext);
  const hasPortfolioAccess = Boolean(session?.products?.includes('portfolio'));

  if (isMarketReplay || !hasPortfolioAccess || !queryClient) {
    return null;
  }

  return <AuthorizedTradingExecutionBar />;
}

function AuthorizedTradingExecutionBar() {
  const [search] = useSearchParams();
  const searchText = search.toString();
  const portfolioReplay = search.get('portfolio') === 'replay';
  const queryClient = useQueryClient();

  const overviewQuery = useQuery({
    queryKey: ['trading', 'web', 'subaccounts-overview'],
    queryFn: ({ signal }) => readSubaccountOverview(signal),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: 30_000,
  });

  const entities = overviewQuery.data?.entities ?? [];
  const { details: detailsByEntity, failures } = useSubaccountDetails(
    'trading',
    entities.map((e) => e.account_id),
    overviewQuery.data?.generated_ms,
  );

  const {
    entity: effectiveStopEntity,
    sub: effectiveStopSub,
    selected: stopEntityObj,
    setEntity: setStopEntity,
    setSub: setStopSub,
  } = useStopTarget(overviewQuery.isError ? [] : entities);
  const stop = useStopOrders({
    entity: effectiveStopEntity,
    sub: effectiveStopSub,
    reason: 'trading_terminal_stop_new_orders',
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: ['trading', 'web'] }),
  });
  const stopReceipt = stop.receipt;

  // Independent viewing target state (never alters market depth focus or execution target!)
  const [showTrace, setShowTrace] = useState(search.get('execution') === '1');
  const [viewTarget, setViewTarget] = useState<ViewingTargetSpec>({
    entityId: '',
    subAccountId: '',
    strategyVersion: '',
    symbol: '',
    fromDate: '',
    toDate: '',
  });
  const [selectedEventId, setSelectedEventId] = useState('');

  const resolvedViewEntity =
    viewTarget.entityId &&
    entities.some((e) => e.account_id === viewTarget.entityId)
      ? viewTarget.entityId
      : (entities[0]?.account_id ?? '');
  const viewDetail = resolvedViewEntity
    ? detailsByEntity[resolvedViewEntity]
    : undefined;
  const projected = viewDetail
    ? projectDetailForViewingTarget(viewDetail, {
        ...viewTarget,
        entityId: resolvedViewEntity,
      })
    : null;
  const visibleTarget = projected?.target ?? viewTarget;
  const activeEvent =
    projected?.annotations.find((a) => a.id === selectedEventId) ??
    projected?.annotations[0];

  const remainingPositionsList = stopReceipt
    ? Object.entries(stopReceipt.remaining_positions).flatMap(([owner, pos]) =>
        Object.entries(pos).map(([sym, qty]) => `${owner}·${sym}:${qty}`),
      )
    : [];

  return (
    <section
      className="tr-exec-bar"
      aria-label="交易页只读执行状态与三级一键停发新单"
    >
      <div className="tr-exec-row">
        <div>
          <strong>只读执行状态与三级一键停止新增委托</strong>
          <p className="tr-exec-muted">
            停止新增委托 ≠
            撤单或平仓（不自动撤销已在途委托，不自动平掉现有持仓）·
            看盘与观察对象选择完全独立于后台执行
          </p>
        </div>
        <div className="tr-exec-actions">
          <button
            type="button"
            disabled={stop.blocked('sub_account')}
            onClick={() => stop.fire('sub_account')}
          >
            按虚拟子账户停止新增委托
          </button>
          <button
            type="button"
            disabled={stop.blocked('entity')}
            onClick={() => stop.fire('entity')}
          >
            按实体账户停止新增委托
          </button>
          <button
            type="button"
            className="tr-stop-global"
            disabled={stop.blocked('global')}
            onClick={() => stop.fire('global')}
          >
            全局停止新增委托
          </button>
          <button
            type="button"
            aria-pressed={showTrace}
            onClick={() => setShowTrace(!showTrace)}
          >
            {showTrace ? '收起归因与开平仓追溯' : '展开归因与开平仓追溯'}
          </button>
          <Link
            to={terminalHref(
              '/portfolio/risk?view=preorder' +
                (effectiveStopEntity
                  ? '&account=' + encodeURIComponent(effectiveStopEntity)
                  : ''),
              searchText,
            )}
          >
            父子风控与拦截审计 ↗
          </Link>
          <Link
            to={terminalHref(
              `/portfolio?${portfolioReplay ? 'view' : 'portfolio'}=subaccounts`,
              searchText,
            )}
          >
            账户与委托管控 ↗
          </Link>
        </div>
      </div>

      {entities.length > 0 && (
        <div className="tr-exec-row">
          <div className="tr-exec-actions">
            {entities.map((ent) => (
              <span
                key={ent.account_id}
                className="tr-exec-entity-chip tr-exec-muted tr-exec-mono"
                data-env={ent.environment}
              >
                [{ent.account_id} ·{' '}
                {ENVIRONMENT_LABELS[ent.environment] ?? ent.environment} ·{' '}
                {executionModeLabel(ent.execution_mode, ent.execution_enabled)}{' '}
                · 子账户 {ent.sub_accounts.length}]
              </span>
            ))}
          </div>
          <div className="tr-exec-actions">
            <select
              aria-label="交易页停单实体账户"
              value={effectiveStopEntity}
              onChange={(e) => {
                setStopEntity(e.currentTarget.value);
              }}
            >
              {!effectiveStopEntity && (
                <option value="">请重新选择实体账户</option>
              )}
              {entities.map((ent) => (
                <option key={ent.account_id} value={ent.account_id}>
                  停单实体：{ent.account_id}
                </option>
              ))}
            </select>
            {stopEntityObj && stopEntityObj.sub_accounts.length > 0 && (
              <select
                aria-label="交易页停单虚拟子账户"
                value={effectiveStopSub}
                onChange={(e) => setStopSub(e.currentTarget.value)}
              >
                {!effectiveStopSub && (
                  <option value="">请重新选择子账户</option>
                )}
                {stopEntityObj.sub_accounts.map((sub) => (
                  <option key={sub.sub_account_id} value={sub.sub_account_id}>
                    停单子账户：{sub.sub_account_id}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      )}

      <StopOrderNotices control={stop} className="tr-exec-alert" />
      {stopReceipt && (
        <div className="tr-exec-box" role="status">
          <strong>
            停单围栏已生效：{formatFenceScopeLabel(stopReceipt.fence.scope)}（
            {stopReceipt.fence.account_id}
            {stopReceipt.fence.sub_account_id
              ? ` / ${stopReceipt.fence.sub_account_id}`
              : ''}
            ）
          </strong>
          <p className="tr-exec-muted">
            仍在途未结订单：{stopReceipt.in_flight_open_orders.length} 笔 ·
            残余持仓：
            {remainingPositionsList.length
              ? remainingPositionsList.join('；')
              : '无'}
          </p>
        </div>
      )}

      {showTrace && entities.length > 0 && (
        <div
          className="tr-exec-box"
          role="region"
          aria-label="交易页独立视角收益归因与开平仓拦截追溯"
        >
          <div className="tr-exec-filters">
            <label>
              观察实体账户
              <select
                aria-label="交易页观察实体账户"
                value={resolvedViewEntity}
                onChange={(e) =>
                  setViewTarget({
                    ...visibleTarget,
                    entityId: e.currentTarget.value,
                    subAccountId: '',
                    strategyVersion: '',
                    symbol: '',
                  })
                }
              >
                {entities.map((ent) => (
                  <option key={ent.account_id} value={ent.account_id}>
                    {ent.account_id} ({ent.environment.toUpperCase()})
                  </option>
                ))}
              </select>
            </label>
            <label>
              观察虚拟子账户
              <select
                aria-label="交易页观察虚拟子账户"
                value={visibleTarget.subAccountId}
                onChange={(e) =>
                  setViewTarget({
                    ...visibleTarget,
                    entityId: resolvedViewEntity,
                    subAccountId: e.currentTarget.value,
                  })
                }
              >
                <option value="">全部子账户汇总</option>
                {(projected?.availableSubAccounts ?? []).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
                <option value={EXTERNAL_UNASSIGNED_KEY}>
                  外部手工及未归属
                </option>
              </select>
            </label>
            <label>
              观察策略版本
              <select
                aria-label="交易页观察策略版本"
                value={visibleTarget.strategyVersion}
                onChange={(e) =>
                  setViewTarget({
                    ...visibleTarget,
                    entityId: resolvedViewEntity,
                    strategyVersion: e.currentTarget.value,
                  })
                }
              >
                <option value="">全部策略版本</option>
                {(projected?.availableStrategies ?? []).map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </label>
            <label>
              观察标的
              <select
                aria-label="交易页观察标的"
                value={visibleTarget.symbol}
                onChange={(e) =>
                  setViewTarget({
                    ...visibleTarget,
                    entityId: resolvedViewEntity,
                    symbol: e.currentTarget.value,
                  })
                }
              >
                <option value="">全部标的</option>
                {(projected?.availableSymbols ?? []).map((sym) => (
                  <option key={sym} value={sym}>
                    {sym}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <SubaccountDetailErrors failures={failures} />
          {projected && (
            <>
              <p className="tr-exec-muted tr-exec-mono">
                {projected.scopeLabel} · NAV {projected.navText} · 已实现{' '}
                {projected.realizedPnlText} · 未实现{' '}
                {projected.unrealizedPnlText} · 手续费 {projected.feesPaidText}
              </p>

              <div className="tr-exec-scroll">
                {projected.bucketNote ? (
                  <p>{projected.bucketNote}</p>
                ) : (
                  (() => {
                    const rawValues = projected.buckets.map((b) =>
                      b.countsTowardRealizedPnl && b.isComplete
                        ? b.realizedDisplay.split(' ')[0]
                        : null,
                    );
                    const peakBucket = maxDecimalMagnitude(rawValues);
                    return (
                      <table className="result-table">
                        <thead>
                          <tr>
                            <th scope="col">归因分桶</th>
                            <th scope="col">状态</th>
                            <th scope="col">已实现净收益</th>
                            <th scope="col">手续费</th>
                          </tr>
                        </thead>
                        <tbody>
                          {projected.buckets.map((b, idx) => {
                            const raw = rawValues[idx];
                            const sign = decimalSign(raw);
                            const tone =
                              sign == null || sign === 0
                                ? undefined
                                : sign > 0
                                  ? 'up'
                                  : 'down';
                            const pct = raw
                              ? decimalBarPercent(raw, peakBucket)
                              : 0;
                            return (
                              <tr key={b.key}>
                                <th scope="row">{b.label}</th>
                                <td>
                                  <span
                                    className="tr-bucket-status"
                                    data-complete={
                                      b.countsTowardRealizedPnl && b.isComplete
                                        ? 'true'
                                        : undefined
                                    }
                                  >
                                    {b.completenessBadge}
                                  </span>
                                </td>
                                <td
                                  className="tr-exec-mono tr-bucket-pnl"
                                  data-tone={tone}
                                  style={
                                    pct > 0
                                      ? ({
                                          '--bar-pct': `${pct}%`,
                                        } as CSSProperties)
                                      : undefined
                                  }
                                >
                                  {b.realizedDisplay}
                                </td>
                                <td className="tr-exec-mono">
                                  {b.feesDisplay}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    );
                  })()
                )}
              </div>

              <div
                className="tr-exec-actions"
                role="group"
                aria-label="交易页开平仓与拦截标注"
              >
                {projected.annotations.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    aria-pressed={activeEvent?.id === ev.id}
                    onClick={() => setSelectedEventId(ev.id)}
                  >
                    {ev.kindLabel} · {ev.symbol} ({ev.trackingId})
                  </button>
                ))}
              </div>

              {activeEvent && (
                <p className="tr-exec-muted tr-exec-mono">
                  追溯 <code>{activeEvent.trackingId}</code> ·{' '}
                  <SymbolBadge instrument={activeEvent.symbol} /> ·{' '}
                  {activeEvent.isoTime} · 规则 {activeEvent.riskRuleVersion} ·{' '}
                  {activeEvent.inputSummary} ·{' '}
                  {activeEvent.blockReason ?? activeEvent.pnlText}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
