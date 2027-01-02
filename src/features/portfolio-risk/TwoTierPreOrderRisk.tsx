import { useAccountStrategies } from '../../hooks/useAccountStrategies';
import { useAdminSession } from '../../hooks/useAdminProduct';
import { useSubaccountDetails } from '../../hooks/useSubaccountDetails';
import { SubaccountDetailErrors } from '../../components/SubaccountDetailErrors';
import { useStopOrders, useStopTarget } from '../../hooks/useStopOrders';
import { StopOrderNotices } from '../../components/StopOrderNotices';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { EntityAccountView } from '../../api/generated/types.gen';
import { readSubaccountOverview } from '../../api/subaccountsWeb';
import { BoundStrategyRefCapsule } from '../../components/BoundStrategyRefCapsule';
import { SymbolBadge } from '../../components/SymbolBadge';
import { DataState } from '../../components/TerminalStates';
import {
  compareDecimals,
  decimalAdd,
  decimalBarPercent,
  decimalSign,
  fixedDecimal,
  fixedText,
  zeroDecimal,
  type FixedDecimal,
} from '../../domain/decimal';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import { OperationError } from '../../domain/operations';
import {
  ENVIRONMENT_LABELS,
  EXTERNAL_UNASSIGNED_KEY,
  VIEWING_PRESETS_STORAGE_KEY,
  computeRiskMeters,
  evaluateParentChildDominance,
  executionModeLabel,
  formatBlockReason,
  projectDetailForViewingTarget,
  type RiskMeterRow,
  type SavedViewingPreset,
  type ViewingTargetSpec,
} from '../../domain/subaccountAttribution';
import { formatFenceScopeLabel } from '../../domain/userFacingErrors';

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

export function RiskStopNewOrdersBar({
  entities,
  defaultAccountId,
  onSettled,
}: {
  entities?: readonly EntityAccountView[];
  defaultAccountId?: string;
  onSettled?: () => void;
}) {
  const {
    entity: accountInput,
    sub: subInput,
    selected: entityObj,
    setEntity: setAccountInput,
    setSub: setSubInput,
  } = useStopTarget(entities, defaultAccountId);
  const effectiveEntity = accountInput.trim();
  const effectiveSub = subInput.trim();
  const [allowCloseOnly, setAllowCloseOnly] = useState(true);
  const stop = useStopOrders({
    entity: effectiveEntity,
    sub: effectiveSub,
    reason: 'risk_page_stop_new_orders',
    allowCloseOnly,
    onSettled,
  });
  const receipt = stop.receipt;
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
            className="risk-stop-global"
            disabled={stop.blocked('global')}
            onClick={() => stop.fire('global')}
          >
            全局停止新增委托
          </button>
        </div>
      </div>

      <details>
        <summary className="risk-note">指定目标账户与平仓放行选项</summary>
        <div className="risk-form-row">
          <label>
            停单实体账户
            {entities ? (
              <select
                aria-label="风险页停单实体账户"
                value={effectiveEntity}
                onChange={(e) => {
                  setAccountInput(e.currentTarget.value);
                }}
              >
                {!effectiveEntity && (
                  <option value="">请重新选择实体账户</option>
                )}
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
            {entities ? (
              <select
                aria-label="风险页停单虚拟子账户"
                value={effectiveSub}
                onChange={(e) => setSubInput(e.currentTarget.value)}
              >
                {!effectiveSub && <option value="">请重新选择子账户</option>}
                {entityObj?.sub_accounts.map((sub) => (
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
            仅放行减仓/平仓
          </label>
        </div>
      </details>

      <StopOrderNotices control={stop} className="risk-alert" />
      {receipt && (
        <div className="risk-receipt" role="status">
          <strong>
            停单围栏已生效：{formatFenceScopeLabel(receipt.fence.scope)}（
            {receipt.fence.account_id}
            {receipt.fence.sub_account_id
              ? ` / ${receipt.fence.sub_account_id}`
              : ''}
            ）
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

function riskUtilizationTier(
  pct: string | null,
  breached: boolean,
): 'calm' | 'warn' | 'breach' {
  if (breached) return 'breach';
  if (!pct) return 'calm';
  if ((compareDecimals(pct, '100') ?? -1) >= 0) return 'breach';
  if ((compareDecimals(pct, '80') ?? -1) >= 0) return 'warn';
  return 'calm';
}

function MeterList({ meters }: { meters: readonly RiskMeterRow[] }) {
  return (
    <div className="risk-meter-grid">
      {meters.map((m) => {
        const tier = riskUtilizationTier(m.utilizationPct, m.breached);
        const widthPct =
          m.utilizationPct !== null && (decimalSign(m.utilizationPct) ?? 0) > 0
            ? decimalBarPercent(m.utilizationPct, '100')
            : 0;
        return (
          <div
            key={m.key}
            className="risk-meter-card"
            data-breached={m.breached || undefined}
            data-tier={tier}
          >
            <div className="risk-row">
              <strong>{m.label}</strong>
              {m.utilizationPct !== null && (
                <span className="risk-number" data-tier={tier}>
                  占用 {m.utilizationPct}%
                </span>
              )}
            </div>
            <p className="risk-number">
              已用 {m.usedText} / 限额 {m.limitText}
            </p>
            <small className="risk-note">剩余额度：{m.remainingText}</small>
            {m.utilizationPct !== null && (
              <div className="risk-progress" aria-hidden="true">
                <span
                  data-tier={tier}
                  style={{
                    width: `${widthPct}%`,
                  }}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function absMagnitudeDecimal(raw: string | null | undefined): FixedDecimal {
  if (!raw) return zeroDecimal;
  const parsed = fixedDecimal(raw.trim().replace(/^\+/, ''));
  if (!parsed) return zeroDecimal;
  return {
    units: parsed.units < 0n ? -parsed.units : parsed.units,
    places: parsed.places,
  };
}

function ParentCapitalPartitionBar({
  allocatedCapital,
  unallocatedCash,
  externalUnassignedCash,
}: {
  allocatedCapital: string;
  unallocatedCash: string;
  externalUnassignedCash: string;
}) {
  const allocAbs = absMagnitudeDecimal(allocatedCapital);
  const unallocAbs = absMagnitudeDecimal(unallocatedCash);
  const extAbs = absMagnitudeDecimal(externalUnassignedCash);
  const totalAbs = decimalAdd(decimalAdd(allocAbs, unallocAbs), extAbs);
  const totalText = fixedText(totalAbs);
  const hasTotal = totalAbs.units > 0n;

  const segments = (
    [
      ['allocated', allocAbs, allocatedCapital],
      ['unallocated', unallocAbs, unallocatedCash],
      ['external', extAbs, externalUnassignedCash],
    ] as const
  ).map(([part, absDec, raw]) => {
    const active = absDec.units > 0n;
    const rawPct = hasTotal
      ? decimalBarPercent(fixedText(absDec), totalText)
      : 0;
    const pct = active ? (rawPct > 0 ? rawPct : 0.5) : 0;
    const sign = (decimalSign(raw) ?? 0) < 0 ? 'neg' : 'pos';
    return { part, active, pct, sign };
  });

  return (
    <div className="risk-capital-partition-bar" aria-hidden="true">
      {segments.map((seg) => (
        <span
          key={seg.part}
          className="risk-capital-partition-seg"
          data-part={seg.part}
          data-sign={seg.sign}
          data-active={seg.active ? 'true' : 'false'}
          style={{
            width: `${seg.pct}%`,
            flexGrow: seg.pct,
          }}
        />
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
  const { search } = useLocation();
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

  const session = useAdminSession();
  const { catalog } = useAccountStrategies(
    Boolean(
      overviewQuery.isSuccess &&
        session?.products?.includes('strategy_research') &&
        riskEntity?.sub_accounts.some((sub) => sub.strategy_version_ref),
    ),
  );
  const { details: detailsByEntity, failures } = useSubaccountDetails(
    'portfolio-risk',
    entities.map((e) => e.account_id),
    overviewQuery.data?.generated_ms,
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
            denied ? '当前会话无权查看父子事前风控' : '父子事前风控读取失败'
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
          <Link to={replayHref('/portfolio?portfolio=subaccounts', search)}>
            前往虚拟子账户分配与绑定 ↗
          </Link>
          <Link
            to={replayHref(
              '/portfolio?portfolio=replay&view=subaccounts',
              search,
            )}
          >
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

  const visibleTarget = projected?.target ?? viewTarget;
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
    <div
      className="portfolio-risk"
      role="group"
      aria-label="父子双层送单前风控与归因面板"
    >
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
              role="group"
              aria-label="父级实体账户事前风控规则"
              data-env={riskEntity.environment}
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
                    to={replayHref(
                      `/portfolio?portfolio=subaccounts&account=${encodeURIComponent(riskEntity.account_id)}&tab=bind`,
                      search,
                    )}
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
              <ParentCapitalPartitionBar
                allocatedCapital={riskEntity.allocated_capital}
                unallocatedCash={riskEntity.unallocated_cash}
                externalUnassignedCash={
                  riskEntity.reconciliation.external_unassigned_cash
                }
              />
              <MeterList meters={parentMeters} />
            </div>

            <div
              className="risk-children-list"
              role="group"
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
                        riskEntity.verified_capital,
                      )
                    : ['缺少子级风控，无法完成核验'];
                  return (
                    <div
                      key={sub.sub_account_id}
                      className="risk-tier-box"
                      role="group"
                      aria-label={`子账户 ${sub.sub_account_id} 事前风控`}
                      data-env={riskEntity.environment}
                    >
                      <div className="risk-row">
                        <h4>
                          子级虚拟子账户：{sub.sub_account_id} · 策略{' '}
                          {sub.strategy_version_ref ? (
                            <BoundStrategyRefCapsule
                              catalog={catalog}
                              digest={sub.strategy_digest}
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
                            to={replayHref(
                              `/portfolio?portfolio=subaccounts&account=${encodeURIComponent(riskEntity.account_id)}&subaccount=${encodeURIComponent(sub.sub_account_id)}&tab=bind`,
                              search,
                            )}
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
                          : `未通过（${dominance.join('；')}）`}
                        {sub.block_reasons.length > 0 &&
                          ` · 阻断原因：${sub.block_reasons.map((r) => formatBlockReason(r).label).join('、')}`}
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
        <SubaccountDetailErrors failures={failures} />
        {riskEntity && Object.hasOwn(failures, riskEntity.account_id) ? (
          <p>拦截审计明细暂不可用</p>
        ) : !riskDetail ? (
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
                  const adjustHref = replayHref(
                    '/portfolio?portfolio=subaccounts' +
                      (riskEntity?.account_id
                        ? '&account=' +
                          encodeURIComponent(riskEntity.account_id)
                        : '') +
                      (entry.sub_account_id
                        ? '&subaccount=' +
                          encodeURIComponent(entry.sub_account_id)
                        : '') +
                      '&tab=bind',
                    search,
                  );
                  return (
                    <tr key={`${entry.tracking_id ?? idx}-${entry.at_ns}`}>
                      <td className="risk-number">
                        {iso.slice(0, 19).replace('T', ' ')}
                      </td>
                      <td>
                        {entry.source === 'entity' || entry.source === 'parent'
                          ? '账户级风控'
                          : entry.source === 'sub_account' ||
                              entry.source === 'child'
                            ? '子账户风控'
                            : '风控规则'}
                      </td>
                      <td>
                        <span>{entry.sub_account_id}</span>{' '}
                        <Link to={adjustHref}>调整风控 ↗</Link>
                      </td>
                      <td className="risk-number">{ruleVer}</td>
                      <td>
                        {entry.side} {entry.quantity}{' '}
                        <SymbolBadge instrument={entry.symbol} />（
                        {entry.decision === 'blocked' ||
                        entry.decision === 'rejected'
                          ? '已拦截'
                          : entry.decision === 'reduced'
                            ? '已缩量'
                            : entry.decision}
                        ）
                      </td>
                      <td>
                        {/^[a-z][a-z0-9_.-]{2,}$/.test(entry.reason.trim())
                          ? formatBlockReason(entry.reason).label
                          : entry.reason}
                      </td>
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
              aria-label="风险页观察虚拟子账户"
              value={visibleTarget.subAccountId}
              onChange={(e) =>
                setViewTarget({
                  ...visibleTarget,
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
              <option value={EXTERNAL_UNASSIGNED_KEY}>外部手工及未归属</option>
            </select>
          </label>
          <label>
            观察策略版本
            <select
              aria-label="风险页观察策略版本"
              value={visibleTarget.strategyVersion}
              onChange={(e) =>
                setViewTarget({
                  ...visibleTarget,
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
              value={visibleTarget.symbol}
              onChange={(e) =>
                setViewTarget({
                  ...visibleTarget,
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
                  target: { ...visibleTarget, entityId: resolvedViewEntityId },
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
              {projected.bucketNote ? (
                <p>{projected.bucketNote}</p>
              ) : (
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
              )}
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
              <div
                className="risk-tier-box"
                role="group"
                aria-label="风险页标注追溯详情"
              >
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
