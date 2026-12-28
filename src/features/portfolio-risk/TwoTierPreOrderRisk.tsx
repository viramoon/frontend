import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  EntityAccountDetail,
  EntityAccountView,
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
import { StrategyRefCapsule } from '../../components/EntityPopover';
import { SymbolBadge } from '../../components/SymbolBadge';
import { DataState } from '../../components/TerminalStates';
import { OperationError } from '../../domain/operations';
import {
  ENVIRONMENT_LABELS,
  EXTERNAL_UNASSIGNED_KEY,
  VIEWING_PRESETS_STORAGE_KEY,
  computeRiskMeters,
  evaluateParentChildDominance,
  executionModeLabel,
  projectDetailForViewingTarget,
  type RiskMeterRow,
  type SavedViewingPreset,
  type ViewingTargetSpec,
} from '../../domain/subaccountAttribution';

export function RiskStopNewOrdersBar({
  entities = [],
  defaultAccountId = '',
  onSettled,
}: {
  entities?: readonly EntityAccountView[];
  defaultAccountId?: string;
  onSettled?: () => void;
}) {
  const [accountInput, setAccountInput] = useState(defaultAccountId);
  const [subInput, setSubInput] = useState('');
  const [allowCloseOnly, setAllowCloseOnly] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<StopNewOrdersResponse | null>(null);
  const [error, setError] = useState<SubaccountControlError | null>(null);
  const [pending504, setPending504] = useState<{
    body: GatewayStopNewOrdersRequest;
    key: string;
    verified: boolean;
    error: SubaccountControlError;
  } | null>(null);

  const effectiveEntity =
    accountInput.trim() || defaultAccountId || entities[0]?.account_id || '';
  const entityObj = entities.find((e) => e.account_id === effectiveEntity);
  const effectiveSub =
    subInput.trim() || entityObj?.sub_accounts[0]?.sub_account_id || '';

  async function trigger(
    scope: 'sub_account' | 'entity' | 'global',
    retry?: NonNullable<typeof pending504>,
  ) {
    setError(null);
    const body: GatewayStopNewOrdersRequest = retry?.body ?? {
      scope,
      action: 'trigger',
      allow_close_only: allowCloseOnly,
      operator: 'web_admin',
      reason: 'risk_page_stop_new_orders',
      account_id: scope === 'global' ? null : effectiveEntity || null,
      sub_account_id: scope === 'sub_account' ? effectiveSub || null : null,
    };
    const key =
      retry?.key ?? createSubaccountIdempotencyKey(`risk-stop-${scope}`);
    setBusy(scope);
    try {
      const resp = await submitStopNewOrders(body, key);
      setReceipt(resp);
      setPending504(null);
      onSettled?.();
    } catch (err) {
      const norm = normalizeSubaccountError(err, {
        idempotencyKey: key,
        targetAccountId: body.account_id ?? undefined,
      });
      setError(norm);
      if (norm.isTimeoutReadBeforeRetry) {
        setPending504({ body, key, verified: false, error: norm });
      }
    } finally {
      setBusy(null);
    }
  }

  async function verify504() {
    if (!pending504) return;
    try {
      await readSubaccountOverview();
      setPending504((current) =>
        current === pending504 ? { ...pending504, verified: true } : current,
      );
      onSettled?.();
    } catch (err) {
      setError(normalizeSubaccountError(err));
    }
  }

  const remainingList = receipt
    ? Object.entries(receipt.remaining_positions).flatMap(([owner, map]) =>
        Object.entries(map).map(([sym, qty]) => `${owner} · ${sym}: ${qty}`),
      )
    : [];

  return (
    <section
      className="risk-panel risk-stop-bar"
      aria-label="三级一键停止新增委托"
    >
      <div className="risk-row">
        <div>
          <strong>三级一键停止新增委托</strong>
          <span className="risk-note">
            {' '}
            · 停止新增委托 ≠
            撤单或平仓（不自动撤销已在途订单、不自动平掉残余仓位）
          </span>
        </div>
        <div className="risk-actions">
          <button
            type="button"
            disabled={busy !== null || !effectiveEntity || !effectiveSub}
            onClick={() => void trigger('sub_account')}
          >
            {busy === 'sub_account' ? '提交中…' : '按虚拟子账户停止新增委托'}
          </button>
          <button
            type="button"
            disabled={busy !== null || !effectiveEntity}
            onClick={() => void trigger('entity')}
          >
            {busy === 'entity' ? '提交中…' : '按实体账户停止新增委托'}
          </button>
          <button
            type="button"
            className="risk-stop-global"
            disabled={busy !== null}
            onClick={() => void trigger('global')}
          >
            {busy === 'global' ? '全局停单中…' : '全局停止新增委托'}
          </button>
        </div>
      </div>

      <details>
        <summary className="risk-note">指定目标账户与平仓放行选项</summary>
        <div className="risk-form-row">
          <label>
            停单实体账户
            {entities.length > 0 ? (
              <select
                aria-label="风险页停单实体账户"
                value={effectiveEntity}
                onChange={(e) => {
                  setAccountInput(e.currentTarget.value);
                  setSubInput('');
                }}
              >
                {entities.map((ent) => (
                  <option key={ent.account_id} value={ent.account_id}>
                    {ent.account_id} ({ent.environment.toUpperCase()})
                  </option>
                ))}
              </select>
            ) : (
              <input
                aria-label="风险页停单实体账户"
                value={accountInput}
                onChange={(e) => setAccountInput(e.currentTarget.value)}
                placeholder="如 paper-core"
              />
            )}
          </label>
          <label>
            停单虚拟子账户
            {entityObj && entityObj.sub_accounts.length > 0 ? (
              <select
                aria-label="风险页停单虚拟子账户"
                value={effectiveSub}
                onChange={(e) => setSubInput(e.currentTarget.value)}
              >
                {entityObj.sub_accounts.map((sub) => (
                  <option key={sub.sub_account_id} value={sub.sub_account_id}>
                    {sub.sub_account_id}
                  </option>
                ))}
              </select>
            ) : (
              <input
                aria-label="风险页停单虚拟子账户"
                value={subInput}
                onChange={(e) => setSubInput(e.currentTarget.value)}
                placeholder="如 alpha-intraday"
              />
            )}
          </label>
          <label className="risk-inline-check">
            <input
              type="checkbox"
              checked={allowCloseOnly}
              onChange={(e) => setAllowCloseOnly(e.currentTarget.checked)}
            />
            仅放行减仓/平仓（allow_close_only）
          </label>
        </div>
      </details>

      {pending504 ? (
        <div className="risk-alert" role="alert">
          <strong>504 停单响应超时：请先回读核实再原键重试</strong>
          <p>{pending504.error.message}</p>
          <p>
            原停单范围 {pending504.body.account_id ?? '全局'}{' '}
            {pending504.body.sub_account_id ?? ''} ·{' '}
            {pending504.body.allow_close_only ? '允许减仓平仓' : '禁止一切新单'}
          </p>
          <div className="risk-actions">
            <button type="button" onClick={() => void verify504()}>
              1. 先回读核实当前状态
            </button>
            <button
              type="button"
              disabled={!pending504.verified || busy !== null}
              onClick={() =>
                void trigger(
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
        error && (
          <div className="risk-alert" role="alert">
            {error.message}
          </div>
        )
      )}

      {receipt && (
        <div className="risk-receipt" role="status">
          <strong>
            停单围栏已生效：{receipt.fence.scope}（{receipt.fence.account_id} /{' '}
            {receipt.fence.sub_account_id}）
          </strong>
          <p className="risk-note">
            当前仍在途未结订单：{receipt.in_flight_open_orders.length} 笔 ·
            残余持仓：{remainingList.length ? remainingList.join('；') : '无'}
          </p>
        </div>
      )}
    </section>
  );
}

function MeterList({ meters }: { meters: readonly RiskMeterRow[] }) {
  return (
    <div className="risk-meter-grid">
      {meters.map((m) => (
        <div
          key={m.key}
          className="risk-meter-card"
          data-breached={m.breached || undefined}
        >
          <div className="risk-row">
            <strong>{m.label}</strong>
            {m.utilizationPct !== null && (
              <span className="risk-number">占用 {m.utilizationPct}%</span>
            )}
          </div>
          <p className="risk-number">
            已用 {m.usedText} / 限额 {m.limitText}
          </p>
          <small className="risk-note">剩余额度：{m.remainingText}</small>
          {m.utilizationPct !== null && (
            <div className="risk-progress" aria-hidden="true">
              <span
                style={{
                  width: `${Math.min(100, Math.max(0, Number(m.utilizationPct) || 0))}%`,
                }}
              />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function readStoredPresets(): SavedViewingPreset[] {
  try {
    const raw = window.localStorage.getItem(VIEWING_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function TwoTierPreOrderRisk({
  initialAccount,
  initialSubaccount,
}: {
  initialAccount?: string;
  initialSubaccount?: string;
}) {
  const queryClient = useQueryClient();
  const overviewQuery = useQuery({
    queryKey: ['portfolio-risk', 'web', 'subaccounts-overview'],
    queryFn: ({ signal }) => readSubaccountOverview(signal),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: 30_000,
  });

  const entities = overviewQuery.data?.entities ?? [];
  const [focusedRiskEntity, setFocusedRiskEntity] = useState(
    initialAccount ?? '',
  );
  const riskEntity =
    entities.find((e) => e.account_id === focusedRiskEntity) ?? entities[0];

  const detailQueries = useQueries({
    queries: entities.map((e) => ({
      queryKey: ['portfolio-risk', 'web', 'subaccounts-detail', e.account_id],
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

  // Independent viewing target state for 5-bucket attribution & open/close/block trace
  const [viewTarget, setViewTarget] = useState<ViewingTargetSpec>({
    entityId: initialAccount ?? '',
    subAccountId: initialSubaccount ?? '',
    strategyVersion: '',
    symbol: '',
    fromDate: '',
    toDate: '',
  });
  const [compareOn, setCompareOn] = useState(false);
  const [compareEntityId, setCompareEntityId] = useState('');
  const [presets, setPresets] = useState<SavedViewingPreset[]>(() =>
    readStoredPresets(),
  );
  const [presetName, setPresetName] = useState('');
  const [selectedTraceId, setSelectedTraceId] = useState('');

  const denied =
    overviewQuery.error instanceof OperationError &&
    overviewQuery.error.code === 'forbidden';

  if (overviewQuery.isPending) {
    return (
      <DataState kind="loading" title="正在读取父子双层事前风控与拦截记录" />
    );
  }
  if (overviewQuery.isError) {
    return (
      <div className="risk-panel" role="alert">
        <DataState
          kind={denied ? 'denied' : 'empty'}
          title={
            denied
              ? '当前会话无权读取父子事前风控（401/403）'
              : '父子事前风控读取失败'
          }
        />
        {!denied && (
          <button
            type="button"
            className="refresh risk-retry"
            onClick={() => void overviewQuery.refetch()}
          >
            重新读取
          </button>
        )}
      </div>
    );
  }

  if (overviewQuery.data.state === 'disconnected' || entities.length === 0) {
    return (
      <div className="risk-panel">
        <DataState
          kind="empty"
          title="暂无已配置事前风控的实体账户"
          detail="接入实体账户并绑定父子风控规则后，剩余预算、支配核验与拦截审计将展示在此。"
        />
        <div className="risk-actions">
          <Link to="/portfolio?portfolio=subaccounts">
            前往虚拟子账户分配与绑定 ↗
          </Link>
          <Link to="/portfolio?portfolio=replay&view=subaccounts">
            切合成回放预览 ↗
          </Link>
        </div>
      </div>
    );
  }

  const riskDetail = riskEntity
    ? detailsByEntity[riskEntity.account_id]
    : undefined;
  const parentMeters = riskEntity
    ? computeRiskMeters(
        riskEntity.risk_profile,
        riskEntity.risk_utilization,
        riskEntity.currency,
      )
    : [];

  const resolvedViewEntityId = entities.some(
    (e) => e.account_id === viewTarget.entityId,
  )
    ? viewTarget.entityId
    : entities[0].account_id;
  const viewDetail = detailsByEntity[resolvedViewEntityId];
  const projected = viewDetail
    ? projectDetailForViewingTarget(viewDetail, {
        ...viewTarget,
        entityId: resolvedViewEntityId,
      })
    : null;

  const resolvedCompareId =
    compareEntityId && entities.some((e) => e.account_id === compareEntityId)
      ? compareEntityId
      : (entities[1]?.account_id ?? entities[0].account_id);
  const compareProjected =
    compareOn && detailsByEntity[resolvedCompareId]
      ? projectDetailForViewingTarget(detailsByEntity[resolvedCompareId]!, {
          entityId: resolvedCompareId,
          subAccountId: '',
          strategyVersion: '',
          symbol: '',
          fromDate: viewTarget.fromDate,
          toDate: viewTarget.toDate,
        })
      : null;

  const activeTrace =
    projected?.annotations.find((a) => a.id === selectedTraceId) ??
    projected?.annotations[0];

  return (
    <div className="portfolio-risk" aria-label="父子双层送单前风控与归因面板">
      <section className="risk-panel" aria-label="风控检查目标实体账户">
        <div className="risk-row">
          <div>
            <h2>父级（实体账户）与子级（虚拟子账户）双层送单前风控</h2>
            <p className="risk-note">
              每一笔委托在送达网关前均须同时通过子账户限额与父实体账户总限额核验；子级规则严禁放宽父级规则。
            </p>
          </div>
          <div className="risk-actions">
            {entities.map((ent) => (
              <button
                key={ent.account_id}
                type="button"
                aria-pressed={ent.account_id === riskEntity?.account_id}
                onClick={() => setFocusedRiskEntity(ent.account_id)}
              >
                {ent.account_id} ({ent.environment.toUpperCase()})
              </button>
            ))}
            <button
              type="button"
              onClick={() =>
                void queryClient.invalidateQueries({
                  queryKey: ['portfolio-risk', 'web'],
                })
              }
            >
              刷新风控快照
            </button>
          </div>
        </div>

        {riskEntity && (
          <>
            <div
              className="risk-tier-box"
              aria-label="父级实体账户事前风控规则"
            >
              <div className="risk-row">
                <h3>
                  父级实体账户：{riskEntity.account_id}（
                  {ENVIRONMENT_LABELS[riskEntity.environment] ??
                    riskEntity.environment}{' '}
                  · {riskEntity.currency}）
                </h3>
                <div className="risk-actions">
                  <span className="risk-number">
                    {riskEntity.risk_profile
                      ? `${riskEntity.risk_profile.risk_profile_id}@v${riskEntity.risk_profile.version} · 摘要 ${riskEntity.risk_profile.digest.slice(0, 16)}`
                      : '未绑定父级风控'}
                  </span>
                  <Link
                    to={`/portfolio?portfolio=subaccounts&account=${encodeURIComponent(riskEntity.account_id)}&tab=bind`}
                  >
                    调整父级风控 ↗
                  </Link>
                </div>
              </div>
              <p className="risk-note">
                执行状态：
                {executionModeLabel(
                  riskEntity.execution_mode,
                  riskEntity.execution_enabled,
                )}{' '}
                · 已核验本金：{riskEntity.verified_capital}{' '}
                {riskEntity.currency}（已分配 {riskEntity.allocated_capital} /
                未分配 {riskEntity.unallocated_cash} / 外部未归属现金{' '}
                {riskEntity.reconciliation.external_unassigned_cash}）
                {riskEntity.risk_profile?.emergency_disabled &&
                  ' · 紧急停用开关已激活'}
              </p>
              <MeterList meters={parentMeters} />
            </div>

            <div
              className="risk-children-list"
              aria-label="子级虚拟子账户事前风控列表"
            >
              {riskEntity.sub_accounts.length === 0 ? (
                <p className="risk-note">该实体账户下暂无虚拟子账户。</p>
              ) : (
                riskEntity.sub_accounts.map((sub) => {
                  const childMeters = computeRiskMeters(
                    sub.risk_profile,
                    sub.risk_utilization,
                    riskEntity.currency,
                  );
                  const dominance = sub.risk_profile
                    ? evaluateParentChildDominance(
                        riskEntity.risk_profile,
                        sub.risk_profile,
                        sub.allocated_capital,
                      )
                    : [];
                  return (
                    <div
                      key={sub.sub_account_id}
                      className="risk-tier-box"
                      aria-label={`子账户 ${sub.sub_account_id} 事前风控`}
                    >
                      <div className="risk-row">
                        <h4>
                          子级虚拟子账户：{sub.sub_account_id} · 策略{' '}
                          {sub.strategy_version_ref ? (
                            <StrategyRefCapsule
                              strategyRef={sub.strategy_version_ref}
                              accountId={riskEntity.account_id}
                              subAccountId={sub.sub_account_id}
                            />
                          ) : (
                            '未绑定'
                          )}
                        </h4>
                        <div className="risk-actions">
                          <span className="risk-number">
                            {sub.risk_profile
                              ? `${sub.risk_profile.risk_profile_id}@v${sub.risk_profile.version} · 摘要 ${sub.risk_profile.digest.slice(0, 16)}`
                              : '继承父级约束'}
                          </span>
                          <Link
                            to={`/portfolio?portfolio=subaccounts&account=${encodeURIComponent(riskEntity.account_id)}&subaccount=${encodeURIComponent(sub.sub_account_id)}&tab=bind`}
                          >
                            调整绑定与风控 ↗
                          </Link>
                        </div>
                      </div>
                      <p className="risk-note">
                        分配本金 {sub.allocated_capital} {riskEntity.currency} ·
                        执行状态{' '}
                        {executionModeLabel(
                          sub.execution_mode,
                          sub.execution_enabled,
                        )}{' '}
                        · 父子支配核验：
                        {dominance.length === 0
                          ? '符合父级支配约束'
                          : `违规（${dominance.join('；')}）`}
                        {sub.block_reasons.length > 0 &&
                          ` · 阻断原因：${sub.block_reasons.join('、')}`}
                      </p>
                      <MeterList meters={childMeters} />
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </section>

      <section className="risk-panel" aria-label="事前风控拦截审计记录">
        <h2>事前风控拦截审计记录</h2>
        {!riskDetail ? (
          <p className="risk-note">正在读取拦截审计明细…</p>
        ) : riskDetail.risk_block_history.length === 0 ? (
          <p className="risk-note">当前实体账户暂无事前风控拦截记录。</p>
        ) : (
          <div
            className="risk-table-scroll"
            role="region"
            aria-label="风控拦截审计表"
            tabIndex={0}
          >
            <table className="result-table">
              <thead>
                <tr>
                  <th scope="col">拦截时间 UTC</th>
                  <th scope="col">风控层级</th>
                  <th scope="col">虚拟子账户</th>
                  <th scope="col">生效规则版本</th>
                  <th scope="col">输入摘要</th>
                  <th scope="col">拦截原因</th>
                  <th scope="col">追溯编号</th>
                </tr>
              </thead>
              <tbody>
                {riskDetail.risk_block_history.map((entry, idx) => {
                  const subObj = riskEntity?.sub_accounts.find(
                    (s) => s.sub_account_id === entry.sub_account_id,
                  );
                  const ruleVer =
                    entry.source === 'entity' || entry.source === 'parent'
                      ? riskEntity?.risk_profile
                        ? `${riskEntity.risk_profile.risk_profile_id}@v${riskEntity.risk_profile.version}`
                        : '父级规则'
                      : subObj?.risk_profile
                        ? `${subObj.risk_profile.risk_profile_id}@v${subObj.risk_profile.version}`
                        : '子级规则';
                  const iso = new Date(
                    Number(BigInt(entry.at_ns) / 1_000_000n),
                  ).toISOString();
                  const adjustHref =
                    '/portfolio?portfolio=subaccounts' +
                    (riskEntity?.account_id
                      ? '&account=' + encodeURIComponent(riskEntity.account_id)
                      : '') +
                    (entry.sub_account_id
                      ? '&subaccount=' +
                        encodeURIComponent(entry.sub_account_id)
                      : '') +
                    '&tab=bind';
                  return (
                    <tr key={`${entry.tracking_id ?? idx}-${entry.at_ns}`}>
                      <td className="risk-number">
                        {iso.slice(0, 19).replace('T', ' ')}
                      </td>
                      <td>{entry.source}</td>
                      <td>
                        <span>{entry.sub_account_id}</span>{' '}
                        <Link to={adjustHref}>调整风控 ↗</Link>
                      </td>
                      <td className="risk-number">{ruleVer}</td>
                      <td>
                        {entry.side} {entry.quantity}{' '}
                        <SymbolBadge instrument={entry.symbol} />（
                        {entry.decision}）
                      </td>
                      <td>{entry.reason}</td>
                      <td>
                        <code>{entry.tracking_id ?? '—'}</code>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section
        className="risk-panel"
        aria-label="风险页独立查看对象归因与开平仓拦截追溯"
      >
        <div className="risk-row">
          <div>
            <h2>独立查看对象五桶归因与开平仓/拦截追溯</h2>
            <p className="risk-note">
              切换观察对象绝不修改任何活动执行目标、风控绑定或停单范围。
            </p>
          </div>
          <button
            type="button"
            aria-pressed={compareOn}
            onClick={() => setCompareOn(!compareOn)}
          >
            {compareOn ? '关闭并排对比' : '开启双对象并排对比'}
          </button>
        </div>

        <div className="risk-form-row">
          <label>
            观察实体账户
            <select
              aria-label="风险页观察实体账户"
              value={resolvedViewEntityId}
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
              aria-label="风险页观察虚拟子账户"
              value={viewTarget.subAccountId}
              onChange={(e) =>
                setViewTarget({
                  ...viewTarget,
                  entityId: resolvedViewEntityId,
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
              aria-label="风险页观察策略版本"
              value={viewTarget.strategyVersion}
              onChange={(e) =>
                setViewTarget({
                  ...viewTarget,
                  entityId: resolvedViewEntityId,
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
              aria-label="风险页观察标的"
              value={viewTarget.symbol}
              onChange={(e) =>
                setViewTarget({
                  ...viewTarget,
                  entityId: resolvedViewEntityId,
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
          <label>
            预设名称
            <input
              aria-label="风险页预设名称"
              value={presetName}
              onChange={(e) => setPresetName(e.currentTarget.value)}
              placeholder="保存观察预设"
            />
          </label>
          <button
            type="button"
            disabled={!presetName.trim()}
            onClick={() => {
              const next: SavedViewingPreset[] = [
                {
                  id: `risk-preset-${Date.now()}`,
                  name: presetName.trim(),
                  target: { ...viewTarget, entityId: resolvedViewEntityId },
                },
                ...presets.filter((p) => p.name !== presetName.trim()),
              ].slice(0, 10);
              setPresets(next);
              setPresetName('');
              try {
                window.localStorage.setItem(
                  VIEWING_PRESETS_STORAGE_KEY,
                  JSON.stringify(next),
                );
              } catch {
                /* ignore storage limit */
              }
            }}
          >
            保存预设
          </button>
        </div>

        {presets.length > 0 && (
          <div className="risk-actions">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setViewTarget(p.target)}
              >
                套用预设：{p.name}
              </button>
            ))}
          </div>
        )}

        {compareOn && (
          <div className="risk-form-row">
            <label>
              对比观察实体账户
              <select
                aria-label="风险页对比实体账户"
                value={resolvedCompareId}
                onChange={(e) => setCompareEntityId(e.currentTarget.value)}
              >
                {entities.map((ent) => (
                  <option key={ent.account_id} value={ent.account_id}>
                    {ent.account_id} ({ent.environment.toUpperCase()})
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {projected && (
          <>
            <div className="risk-columns">
              <div className="risk-tier-box">
                <h4>观察对象 A：{projected.scopeLabel}</h4>
                <p className="risk-number">
                  NAV {projected.navText} · 已实现 {projected.realizedPnlText} ·
                  未实现 {projected.unrealizedPnlText} · 费用{' '}
                  {projected.feesPaidText}
                </p>
              </div>
              {compareOn && compareProjected && (
                <div className="risk-tier-box">
                  <h4>对比对象 B：{compareProjected.scopeLabel}</h4>
                  <p className="risk-number">
                    NAV {compareProjected.navText} · 已实现{' '}
                    {compareProjected.realizedPnlText} · 未实现{' '}
                    {compareProjected.unrealizedPnlText} · 费用{' '}
                    {compareProjected.feesPaidText}
                  </p>
                </div>
              )}
            </div>

            <div
              className="risk-table-scroll"
              role="region"
              aria-label="风险页五桶归因表"
              tabIndex={0}
            >
              <table className="result-table">
                <thead>
                  <tr>
                    <th scope="col">归因分桶</th>
                    <th scope="col">完备状态</th>
                    <th scope="col">已实现净收益</th>
                    <th scope="col">未实现浮盈亏</th>
                    <th scope="col">手续费</th>
                    <th scope="col">未知原因</th>
                  </tr>
                </thead>
                <tbody>
                  {projected.buckets.map((b) => (
                    <tr key={b.key}>
                      <th scope="row">{b.label}</th>
                      <td>{b.completenessBadge}</td>
                      <td className="risk-number">{b.realizedDisplay}</td>
                      <td className="risk-number">{b.unrealizedDisplay}</td>
                      <td className="risk-number">{b.feesDisplay}</td>
                      <td>
                        {b.unknownReasonsText.length
                          ? b.unknownReasonsText.join('、')
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div
              className="risk-actions"
              role="group"
              aria-label="风险页图表标注事件"
            >
              {projected.annotations.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  aria-pressed={activeTrace?.id === ev.id}
                  onClick={() => setSelectedTraceId(ev.id)}
                >
                  {ev.kindLabel} · {ev.symbol} ({ev.trackingId})
                </button>
              ))}
            </div>

            {activeTrace && (
              <div className="risk-tier-box" aria-label="风险页标注追溯详情">
                <strong>
                  追溯详情：{activeTrace.kindLabel} ·{' '}
                  <SymbolBadge instrument={activeTrace.symbol} /> ·{' '}
                  <code>{activeTrace.trackingId}</code>
                </strong>
                <p className="risk-note">
                  时间：{activeTrace.isoTime} · 规则版本：
                  {activeTrace.riskRuleVersion} · 输入：
                  {activeTrace.inputSummary} · 结果：
                  {activeTrace.blockReason ?? activeTrace.pnlText}
                </p>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
