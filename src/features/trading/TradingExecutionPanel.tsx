import {
  QueryClientContext,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useContext, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type {
  EntityAccountDetail,
  GatewayStopNewOrdersRequest,
  StopNewOrdersResponse,
} from '../../api/generated/types.gen';
import {
  createSubaccountIdempotencyKey,
  normalizeSubaccountError,
  readSubaccountEntityDetail,
  readSubaccountOverview,
  submitStopNewOrders,
  type SubaccountControlError,
} from '../../api/subaccountsWeb';
import { SymbolBadge } from '../../components/SymbolBadge';
import {
  ENVIRONMENT_LABELS,
  EXTERNAL_UNASSIGNED_KEY,
  executionModeLabel,
  projectDetailForViewingTarget,
  type ViewingTargetSpec,
} from '../../domain/subaccountAttribution';
import { useAdminSession } from '../../hooks/useAdminProduct';
import './trading-execution.css';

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
  const detailQueries = useQueries({
    queries: entities.map((e) => ({
      queryKey: ['trading', 'web', 'subaccounts-detail', e.account_id],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        readSubaccountEntityDetail(e.account_id, signal),
      staleTime: 0,
      gcTime: 0,
      retry: false,
    })),
  });

  const detailsByEntity: Record<string, EntityAccountDetail | undefined> =
    Object.fromEntries(
      entities.map((e, i) => [e.account_id, detailQueries[i]?.data]),
    );

  // Stop-new-orders target state
  const [stopEntity, setStopEntity] = useState('');
  const [stopSub, setStopSub] = useState('');
  const [busyStop, setBusyStop] = useState<string | null>(null);
  const [stopReceipt, setStopReceipt] = useState<StopNewOrdersResponse | null>(
    null,
  );
  const [stopError, setStopError] = useState<SubaccountControlError | null>(
    null,
  );
  const [pending504, setPending504] = useState<{
    body: GatewayStopNewOrdersRequest;
    key: string;
    verified: boolean;
    error: SubaccountControlError;
  } | null>(null);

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

  const effectiveStopEntity =
    stopEntity && entities.some((e) => e.account_id === stopEntity)
      ? stopEntity
      : (entities[0]?.account_id ?? '');
  const stopEntityObj = entities.find(
    (e) => e.account_id === effectiveStopEntity,
  );
  const effectiveStopSub =
    stopSub &&
    stopEntityObj?.sub_accounts.some((s) => s.sub_account_id === stopSub)
      ? stopSub
      : (stopEntityObj?.sub_accounts[0]?.sub_account_id ?? '');

  async function fireStop(
    scope: 'sub_account' | 'entity' | 'global',
    retry?: NonNullable<typeof pending504>,
  ) {
    setStopError(null);
    const body: GatewayStopNewOrdersRequest = retry?.body ?? {
      scope,
      action: 'trigger',
      allow_close_only: true,
      operator: 'web_admin',
      reason: 'trading_terminal_stop_new_orders',
      account_id: scope === 'global' ? null : effectiveStopEntity || null,
      sub_account_id: scope === 'sub_account' ? effectiveStopSub || null : null,
    };
    const key =
      retry?.key ?? createSubaccountIdempotencyKey(`trading-stop-${scope}`);
    setBusyStop(scope);
    try {
      const resp = await submitStopNewOrders(body, key);
      setStopReceipt(resp);
      setPending504(null);
      await queryClient.invalidateQueries({ queryKey: ['trading', 'web'] });
    } catch (err) {
      const norm = normalizeSubaccountError(err, {
        idempotencyKey: key,
        targetAccountId: body.account_id ?? undefined,
      });
      setStopError(norm);
      if (norm.isTimeoutReadBeforeRetry) {
        setPending504({ body, key, verified: false, error: norm });
      }
    } finally {
      setBusyStop(null);
    }
  }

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
            disabled={
              busyStop !== null || !effectiveStopEntity || !effectiveStopSub
            }
            onClick={() => void fireStop('sub_account')}
          >
            {busyStop === 'sub_account'
              ? '提交中…'
              : '按虚拟子账户停止新增委托'}
          </button>
          <button
            type="button"
            disabled={busyStop !== null || !effectiveStopEntity}
            onClick={() => void fireStop('entity')}
          >
            {busyStop === 'entity' ? '提交中…' : '按实体账户停止新增委托'}
          </button>
          <button
            type="button"
            className="tr-stop-global"
            disabled={busyStop !== null}
            onClick={() => void fireStop('global')}
          >
            {busyStop === 'global' ? '全局停单中…' : '全局停止新增委托'}
          </button>
          <button
            type="button"
            aria-pressed={showTrace}
            onClick={() => setShowTrace(!showTrace)}
          >
            {showTrace ? '收起归因与开平仓追溯' : '展开归因与开平仓追溯'}
          </button>
          <Link
            to={
              '/portfolio/risk?view=preorder' +
              (effectiveStopEntity
                ? '&account=' + encodeURIComponent(effectiveStopEntity)
                : '')
            }
          >
            父子风控与拦截审计 ↗
          </Link>
          <Link to="/portfolio?portfolio=subaccounts">账户与委托管控 ↗</Link>
        </div>
      </div>

      {entities.length > 0 && (
        <div className="tr-exec-row">
          <div className="tr-exec-actions">
            {entities.map((ent) => (
              <span key={ent.account_id} className="tr-exec-muted tr-exec-mono">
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
                setStopSub('');
              }}
            >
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

      {pending504 ? (
        <div className="tr-exec-alert" role="alert">
          <strong>504 停单请求超时：请先回读核实再以原幂等键重试</strong>
          <p className="tr-exec-muted">{pending504.error.message}</p>
          <p>
            原停单范围 {pending504.body.account_id ?? '全局'}{' '}
            {pending504.body.sub_account_id ?? ''} ·{' '}
            {pending504.body.allow_close_only ? '允许减仓平仓' : '禁止一切新单'}
          </p>
          <div className="tr-exec-actions">
            <button
              type="button"
              onClick={() =>
                void readSubaccountOverview().then(
                  () =>
                    setPending504((current) =>
                      current === pending504
                        ? { ...pending504, verified: true }
                        : current,
                    ),
                  () =>
                    setPending504((current) =>
                      current === pending504
                        ? {
                            ...pending504,
                            verified: false,
                            error: normalizeSubaccountError(
                              new Error('unavailable'),
                            ),
                          }
                        : current,
                    ),
                )
              }
            >
              1. 先回读核实当前状态
            </button>
            <button
              type="button"
              disabled={!pending504.verified || busyStop !== null}
              onClick={() =>
                void fireStop(
                  pending504.body.scope as 'sub_account' | 'entity' | 'global',
                  pending504,
                )
              }
            >
              2. 以原幂等键对账重试
            </button>
          </div>
        </div>
      ) : (
        stopError && (
          <div className="tr-exec-alert" role="alert">
            {stopError.message}
          </div>
        )
      )}

      {stopReceipt && (
        <div className="tr-exec-box" role="status">
          <strong>
            停单围栏已生效：{stopReceipt.fence.scope}（
            {stopReceipt.fence.account_id} / {stopReceipt.fence.sub_account_id}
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
                    ...viewTarget,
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
                value={viewTarget.subAccountId}
                onChange={(e) =>
                  setViewTarget({
                    ...viewTarget,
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
                  external_unassigned（外部手工及未归属）
                </option>
              </select>
            </label>
            <label>
              观察策略版本
              <select
                aria-label="交易页观察策略版本"
                value={viewTarget.strategyVersion}
                onChange={(e) =>
                  setViewTarget({
                    ...viewTarget,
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
                value={viewTarget.symbol}
                onChange={(e) =>
                  setViewTarget({
                    ...viewTarget,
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

          {projected && (
            <>
              <p className="tr-exec-muted tr-exec-mono">
                {projected.scopeLabel} · NAV {projected.navText} · 已实现{' '}
                {projected.realizedPnlText} · 未实现{' '}
                {projected.unrealizedPnlText} · 手续费 {projected.feesPaidText}
              </p>

              <div className="tr-exec-scroll">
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
                    {projected.buckets.map((b) => (
                      <tr key={b.key}>
                        <th scope="row">{b.label}</th>
                        <td>{b.completenessBadge}</td>
                        <td className="tr-exec-mono">{b.realizedDisplay}</td>
                        <td className="tr-exec-mono">{b.feesDisplay}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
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
