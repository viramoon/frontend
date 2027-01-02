import { SubaccountHoldings } from './HoldingUnits';
import { IBKRSetupLink } from './IBKRSetupLink';
import { useSubaccountDetails } from '../../hooks/useSubaccountDetails';
import { SubaccountDetailErrors } from '../../components/SubaccountDetailErrors';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { adminWriteSignal, recheckAdminSession } from '../../api/adminWeb';
import { useStudyLink } from '../../hooks/useStudyLink';
import { useAccountStrategies } from '../../hooks/useAccountStrategies';
import type {
  AccountStrategies,
  StrategyIdentity,
} from '../../domain/accountStrategies';
import { BindingActions } from './BindingActions';
import { StrategyHandoff } from './StrategyHandoff';
import { ExecutionModeControl } from './ExecutionModeControl';
import { sameTarget, targetKey } from './accountControl';
import {
  createSubaccountIdempotencyKey,
  normalizeSubaccountError,
  readSubaccountEntityDetail,
  type EntityAccountViewWithValuation as EntityAccountView,
  type TimedEntityDetail as EntityAccountDetail,
  readSubaccountOverview,
  submitSubaccountAllocation,
  type SubaccountControlError,
} from '../../api/subaccountsWeb';
import { CausalLineageBar } from '../../components/CausalLineageBar';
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
  formatCurrency,
  zeroDecimal,
} from '../../domain/decimal';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import { OperationError } from '../../domain/operations';
import {
  ENVIRONMENT_LABELS,
  aggregateEntityCohorts,
  computeRiskMeters,
  hasKnownFee,
  evaluateParentChildDominance,
  parseAgeNs,
  parseRiskInteger,
  validRiskAmounts,
  executionModeLabel,
  formatBlockReason,
  previewAllocationDraft,
  summarizeBrokerValuation,
  summarizeEntityCapitalTree,
  summarizeEntityReconciliation,
  summarizeInitialFunding,
  summarizeTradeAuthorization,
  switchStateLabel,
  type ExactBrokerMoneyReading,
} from '../../domain/subaccountAttribution';
import {
  formatFenceScopeLabel,
  formatOrderStatusLabel,
} from '../../domain/userFacingErrors';
import { useAdminSession } from '../../hooks/useAdminProduct';
import { Amount, Indicator, Stamp } from './AccountUI';
import { AccountStrategyReceipts } from './AccountStrategyReceipts';
import { PortfolioStopBar } from './PortfolioStopBar';
import { SubaccountAttributionPanel } from './SubaccountAttributionPanel';
import { SubaccountAuditLedgerPanel } from './SubaccountAuditLedgerPanel';
import {
  syntheticSubaccountDetails,
  syntheticSubaccountOverview,
} from './subaccountSyntheticData';

function replayHref(
  path: string,
  search: string,
  forcePortfolioReplay = false,
) {
  const active = extractReplayParams(search);
  if (forcePortfolioReplay) active.set('portfolio', 'replay');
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

// The explicit replay route never queries the holder projection.
const replayCatalog: AccountStrategies = {
  schema: 'account-strategies.v1',
  receipts: [],
  strategies: [
    {
      strategy_id: 'momentum_orb',
      strategy_version: '2',
      strategy_digest: 'a'.repeat(64),
      title: '开盘区间动量日线',
      kind: 'declaration',
      instrument: 'ALPHA.XNYS',
      inputs: ['ALPHA.XNYS'],
      frequency: '1d',
      holding_bars: 7,
    },
    {
      strategy_id: 'breakout_v3',
      strategy_version: 'v3',
      strategy_digest: 'd'.repeat(64),
      title: '波动收敛突破 v3',
      kind: 'lab',
      instrument: 'BETA.XNAS',
      inputs: ['BETA.XNAS', 'ALPHA.XNYS'],
      frequency: '1d',
      holding_bars: 5,
    },
    {
      strategy_id: 'orb_intraday',
      strategy_version: '1.0.0',
      strategy_digest: 'e'.repeat(64),
      title: '分钟开盘突破',
      kind: 'minute',
      instrument: 'ALPHA.XNYS',
      inputs: ['ALPHA.XNYS'],
      frequency: '1m',
      holding_bars: null,
    },
  ],
};

type AdminTab = 'allocate' | 'bind' | 'mode' | 'switch';

type PendingMutation = {
  label: string;
  targetAccountId: string;
  review: object;
  changed: boolean;
  failedRead?: boolean;
  idempotencyKey: string;
  error: SubaccountControlError;
  readVerified: boolean;
  retry: (sameKey: string) => Promise<void>;
};

function CapitalTreeBar({
  allocated,
  unallocated,
  external,
  currency,
}: {
  allocated: string;
  unallocated: string;
  external: string;
  currency: string;
}) {
  const rawParts = [
    { key: 'allocated', label: '已分配', value: allocated },
    { key: 'unallocated', label: '未分配', value: unallocated },
    { key: 'external', label: '外部单列', value: external },
  ] as const;
  const posParts = rawParts.flatMap((part) => {
    if (decimalSign(part.value) !== 1) return [];
    const parsed = fixedDecimal(part.value.trim().replace(/^\+/, ''));
    return parsed && parsed.units > 0n ? [{ ...part, parsed }] : [];
  });
  const total = posParts.reduce(
    (acc, part) => decimalAdd(acc, part.parsed),
    zeroDecimal,
  );
  const totalText = total.units > 0n ? fixedText(total) : null;
  return (
    <div className="ac-capital-tree-bar" aria-hidden="true">
      {totalText !== null && (
        <div className="ac-capital-tree-track">
          {posParts.map((part) => {
            const pct = decimalBarPercent(part.value, totalText);
            return (
              <span
                key={part.key}
                className="ac-capital-tree-seg"
                data-part={part.key}
                style={{ width: `${pct}%`, flexGrow: pct }}
              />
            );
          })}
        </div>
      )}
      <div className="ac-capital-tree-legend">
        {rawParts.map((part) => (
          <span
            key={part.key}
            className="ac-capital-tree-chip"
            data-part={part.key}
          >
            <i />
            {part.label} ≈ {formatCurrency(part.value, currency)}
          </span>
        ))}
      </div>
    </div>
  );
}

function AllocationPreviewBar({
  totalRequested,
  remainingUnallocated,
  currency,
}: {
  totalRequested: string;
  remainingUnallocated: string;
  currency: string;
}) {
  const reqFixed =
    fixedDecimal(totalRequested.trim().replace(/^\+/, '')) ?? zeroDecimal;
  const remFixed =
    fixedDecimal(remainingUnallocated.trim().replace(/^\+/, '')) ?? zeroDecimal;
  const capTotal = decimalAdd(
    reqFixed.units > 0n ? reqFixed : zeroDecimal,
    remFixed.units > 0n ? remFixed : zeroDecimal,
  );
  const capText = capTotal.units > 0n ? fixedText(capTotal) : null;
  const reqPct =
    capText && decimalSign(totalRequested) === 1
      ? decimalBarPercent(totalRequested, capText)
      : 0;
  const remPct =
    capText && decimalSign(remainingUnallocated) === 1
      ? decimalBarPercent(remainingUnallocated, capText)
      : 0;
  return (
    <div className="ac-alloc-preview-bar" aria-hidden="true">
      {capText !== null && (
        <div className="ac-alloc-preview-track">
          {reqPct > 0 && (
            <span
              className="ac-alloc-preview-seg"
              data-part="requested"
              style={{ width: `${reqPct}%`, flexGrow: reqPct }}
            />
          )}
          {remPct > 0 && (
            <span
              className="ac-alloc-preview-seg"
              data-part="remaining"
              style={{ width: `${remPct}%`, flexGrow: remPct }}
            />
          )}
        </div>
      )}
      <div className="ac-alloc-preview-legend">
        <span className="ac-alloc-preview-chip" data-part="requested">
          <i />
          分配后合计 {reqPct}%（≈ {formatCurrency(totalRequested, currency)}）
        </span>
        <span className="ac-alloc-preview-chip" data-part="remaining">
          <i />
          剩余未分配 {remPct}%（≈{' '}
          {formatCurrency(remainingUnallocated, currency)}）
        </span>
      </div>
    </div>
  );
}

function formatLocalTimestamp(ms: number): string {
  const dt = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  const offsetMin = -dt.getTimezoneOffset();
  const offsetSign = offsetMin >= 0 ? '+' : '-';
  const absOffset = Math.abs(offsetMin);
  const tz = `UTC${offsetSign}${pad(Math.floor(absOffset / 60))}:${pad(absOffset % 60)}`;
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())} ${tz}`;
}

function BrokerMoneyValue({
  reading,
  unit,
  signedTone = false,
}: {
  reading: ExactBrokerMoneyReading;
  unit: string;
  signedTone?: boolean;
}) {
  if (reading.text == null) {
    return (
      <span className="ac-empty" data-state="missing">
        缺失
      </span>
    );
  }
  const suffix = unit ? ` ${unit}` : '';
  const signAttr = signedTone
    ? (reading.sign ?? 0)
    : reading.isNegative
      ? -1
      : 0;
  const prefix = signedTone && reading.sign === 1 ? '+' : '';
  return (
    <span
      className="ac-amount"
      data-sign={signAttr}
      data-freshness={reading.state}
      title={`${reading.text}${suffix}`}
    >
      {prefix}
      {reading.text}
      {suffix}
    </span>
  );
}

function EntityCard({
  entity,
  catalog,
  detail,
  replay = false,
  isAdminSelected,
  onSelectAdminTarget,
  onOpenRiskSetup,
}: {
  entity: EntityAccountView;
  catalog?: AccountStrategies;
  detail?: EntityAccountDetail;
  replay?: boolean;
  isAdminSelected: boolean;
  onSelectAdminTarget: (entityId: string, subId: string) => void;
  onOpenRiskSetup: (entityId: string, subId?: string) => void;
}) {
  const { search } = useLocation();
  const tree = summarizeEntityCapitalTree(entity);
  const brokerValuation = summarizeBrokerValuation(entity.broker_valuation);
  const initialFunding = summarizeInitialFunding(entity);
  const reconSummary = summarizeEntityReconciliation(entity, tree);
  const tradeAuth = summarizeTradeAuthorization(entity);
  const meters = computeRiskMeters(
    entity.risk_profile,
    entity.risk_utilization,
    entity.currency,
  );
  const extPositions = Object.entries(
    entity.reconciliation.external_unassigned_positions,
  );

  return (
    <article
      className="ac-panel ac-entity-card"
      data-env={entity.environment}
      data-selected={isAdminSelected}
      aria-label={`实体账户 ${entity.account_id}`}
    >
      <div className="ac-row">
        <div className="ac-row">
          <h3>{entity.account_id}</h3>
          <span className="ac-unit">
            {ENVIRONMENT_LABELS[entity.environment] ?? entity.environment}
          </span>
          <span className="ac-unit">{entity.currency}</span>
          <span
            className="ac-badge"
            data-state={
              entity.connection.state === 'connected' ? 'ready' : 'stale'
            }
          >
            {entity.connection.venue.toUpperCase()} ·{' '}
            {entity.connection.state === 'connected'
              ? '已连接'
              : entity.connection.state}
            {entity.connection.preflight_passed ? ' · 预检通过' : ' · 预检未过'}
          </span>
        </div>
        <div className="ac-row">
          <span className="ac-unit">
            执行状态：
            {executionModeLabel(
              entity.execution_mode,
              entity.execution_enabled,
            )}
          </span>
          <Link
            to={replayHref(
              `/portfolio/risk?view=preorder&account=${encodeURIComponent(entity.account_id)}`,
              search,
              replay,
            )}
          >
            父子事前风控 ↗
          </Link>
        </div>
      </div>

      <section
        className="ac-broker-valuation-box"
        data-freshness={brokerValuation.freshness}
        aria-label={`${entity.account_id} 券商只读估值与流动性`}
      >
        <div className="ac-row">
          <div className="ac-row">
            <h4>
              {entity.connection.venue.toUpperCase()} 券商只读估值与流动性
            </h4>
            <span className="ac-unit">{brokerValuation.accountTypeLabel}</span>
            <span className="ac-unit">
              基币：{brokerValuation.baseCurrencyText}
            </span>
          </div>
          <span
            className="ac-badge"
            data-state={brokerValuation.freshnessBadgeState}
          >
            新鲜度：{brokerValuation.freshnessLabel}
          </span>
        </div>

        <p className="ac-muted ac-broker-meta">
          <span>
            快照时间：
            {brokerValuation.asOfMs != null ? (
              <>
                <Stamp at={brokerValuation.asOfMs} /> UTC（本地{' '}
                {formatLocalTimestamp(brokerValuation.asOfMs)}）
              </>
            ) : (
              '缺失'
            )}
          </span>
          {brokerValuation.maxAgeText && (
            <span> · 有效期上限：{brokerValuation.maxAgeText}</span>
          )}
          <span>
            {' '}
            · 券商持仓：
            {brokerValuation.positionCount != null
              ? `${brokerValuation.positionCount} 笔`
              : '缺失'}
          </span>
          <span>
            {' '}
            · 券商未结委托：
            {brokerValuation.openOrderCount != null
              ? `${brokerValuation.openOrderCount} 笔`
              : '缺失'}
          </span>
        </p>

        {brokerValuation.freshness === 'missing' && (
          <p className="ac-alert" role="status">
            当前缺失券商只读估值快照，以下估值与流动性字段按「缺失」展示，不按 0
            处理。
          </p>
        )}
        {brokerValuation.freshness === 'stale' && (
          <p className="ac-alert" role="status">
            券商快照已过期，以下金额为过期只读读数，不可当作实时净值或策略可分配本金。
          </p>
        )}
        {!brokerValuation.complete &&
          brokerValuation.missingFields.length > 0 && (
            <p className="ac-alert" role="status">
              券商快照字段不完整，缺口字段：
              {brokerValuation.missingFields.map((f) => f.label).join('、')}
            </p>
          )}

        <dl className="ac-strip">
          <Indicator
            name="净清算价值（NetLiquidation）"
            caption={
              brokerValuation.netLiquidation.text == null
                ? '快照或字段缺失（不按 0 显示）'
                : brokerValuation.netLiquidation.state === 'stale'
                  ? '已过期只读净值 · 不计入可分配本金'
                  : brokerValuation.netLiquidation.isZero
                    ? '真实零值 · 仅作券商只读净值参考'
                    : brokerValuation.netLiquidation.isNegative
                      ? '负净清算价值 · 保留原始负号'
                      : '券商只读净值 · 不计入可分配本金'
            }
          >
            <BrokerMoneyValue
              reading={brokerValuation.netLiquidation}
              unit={brokerValuation.amountUnit}
            />
          </Indicator>
          <Indicator
            name="券商现金（TotalCashValue）"
            caption={
              brokerValuation.cashBalance.text == null
                ? '字段缺失'
                : brokerValuation.cashBalance.state === 'stale'
                  ? '已过期只读读数'
                  : brokerValuation.cashBalance.isNegative
                    ? '负现金（保证金融资/借入）'
                    : brokerValuation.cashBalance.isZero
                      ? '真实零值'
                      : '券商现金余额'
            }
          >
            <BrokerMoneyValue
              reading={brokerValuation.cashBalance}
              unit={brokerValuation.amountUnit}
            />
          </Indicator>
          <Indicator
            name="已结算现金（SettledCash）"
            caption={
              brokerValuation.settledCash.text == null
                ? '字段缺失'
                : brokerValuation.settledCash.state === 'stale'
                  ? '已过期只读读数'
                  : brokerValuation.settledCash.isZero
                    ? '真实零值'
                    : '券商已结算现金'
            }
          >
            <BrokerMoneyValue
              reading={brokerValuation.settledCash}
              unit={brokerValuation.amountUnit}
            />
          </Indicator>
          <Indicator
            name="可用资金（AvailableFunds）"
            caption={
              brokerValuation.availableFunds.text == null
                ? '字段缺失'
                : '只读流动性 · 不计入可分配本金'
            }
          >
            <BrokerMoneyValue
              reading={brokerValuation.availableFunds}
              unit={brokerValuation.amountUnit}
            />
          </Indicator>
          <Indicator
            name="剩余流动性（ExcessLiquidity）"
            caption={
              brokerValuation.excessLiquidity.text == null
                ? '字段缺失'
                : '只读风控缓冲 · 不计入可分配本金'
            }
          >
            <BrokerMoneyValue
              reading={brokerValuation.excessLiquidity}
              unit={brokerValuation.amountUnit}
            />
          </Indicator>
          <Indicator
            name="券商未实现盈亏（UnrealizedPnL）"
            caption={
              brokerValuation.unrealizedPnl.text == null
                ? '字段缺失'
                : brokerValuation.unrealizedPnl.state === 'stale'
                  ? '已过期只读读数'
                  : '券商账户浮动盈亏'
            }
          >
            <BrokerMoneyValue
              reading={brokerValuation.unrealizedPnl}
              unit={brokerValuation.amountUnit}
              signedTone
            />
          </Indicator>
        </dl>

        <p className="ac-muted">
          券商只读估值与流动性仅供核对实际资产，独立于策略可分配已核验本金与执行预检，不改变子账户分配上限，也不开启交易。
        </p>
      </section>

      <div
        className="ac-funding-box"
        role="region"
        aria-label={`${entity.account_id} 初始资金核验状态`}
        data-verified={initialFunding.verified}
      >
        <div className="ac-row">
          <strong>初始资金核验（策略可分配本金门槛）</strong>
          <span
            className="ac-badge"
            data-state={initialFunding.verified ? 'ready' : 'stale'}
          >
            {initialFunding.statusLabel}
          </span>
        </div>
        {initialFunding.verified ? (
          <p className="ac-muted">
            {initialFunding.serverMessage ??
              '已完成初始资金核验，策略可分配上限按下方已核验本金执行。'}
          </p>
        ) : (
          <>
            <p className="ac-funding-reason">{initialFunding.reasonLabel}</p>
            {initialFunding.serverMessage &&
              initialFunding.serverMessage !== initialFunding.reasonLabel && (
                <p className="ac-muted">{initialFunding.serverMessage}</p>
              )}
            <p className="ac-muted">
              未核验期间策略可分配已核验本金保持为 {entity.verified_capital}{' '}
              {entity.currency}
              ，不会把券商净清算价值、可用资金或剩余流动性计入分配额度。
            </p>
          </>
        )}
      </div>

      <dl className="ac-strip">
        <Indicator
          name="已核验本金"
          caption="策略可分配已核验本金（独立于券商只读估值，不与子账户重复相加）"
        >
          <Amount
            value={entity.verified_capital}
            unit={entity.currency}
            exact
          />
        </Indicator>
        <Indicator name="实体可用现金">
          <Amount value={entity.entity_cash} unit={entity.currency} exact />
        </Indicator>
        <Indicator
          name="已分配子账户合计"
          caption={`${entity.sub_accounts.length} 个虚拟子账户`}
        >
          <Amount
            value={entity.allocated_capital}
            unit={entity.currency}
            exact
          />
        </Indicator>
        <Indicator name="未分配留存现金">
          <Amount
            value={entity.unallocated_cash}
            unit={entity.currency}
            exact
          />
        </Indicator>
        <Indicator name="在途预留现金">
          <Amount value={entity.reserved_cash} unit={entity.currency} exact />
        </Indicator>
        <Indicator name="已实现 / 未实现盈亏">
          <Amount value={entity.realized_pnl} tone exact /> /{' '}
          <Amount value={entity.unrealized_pnl} tone exact />
        </Indicator>
      </dl>

      <CapitalTreeBar
        allocated={entity.allocated_capital}
        unallocated={entity.unallocated_cash}
        external={tree.externalUnassignedTotal}
        currency={entity.currency}
      />

      <div
        className="ac-recon-dual"
        role="region"
        aria-label={`${entity.account_id} 内部资金树与券商对账状态`}
      >
        <div
          className="ac-recon-card"
          data-status={reconSummary.internalTree.status}
        >
          <div className="ac-row">
            <strong>内部资金树状态</strong>
            <span
              className="ac-badge"
              data-state={reconSummary.internalTree.badgeState}
            >
              {reconSummary.internalTree.label}
            </span>
          </div>
          <p className="ac-muted">{reconSummary.internalTree.detail}</p>
        </div>
        <div className="ac-recon-card" data-status={reconSummary.broker.status}>
          <div className="ac-row">
            <strong>券商对账状态</strong>
            <span
              className="ac-badge"
              data-state={reconSummary.broker.badgeState}
            >
              {reconSummary.broker.label}
            </span>
          </div>
          <p className="ac-muted">
            {reconSummary.broker.detail
              ? `对账明细：${reconSummary.broker.detail}`
              : reconSummary.broker.reconciled
                ? '已与券商最新回执核对一致，满足执行对账条件'
                : '尚未与券商完成执行对账，保持执行拦截'}
          </p>
        </div>
      </div>

      <div
        className="ac-auth-triad"
        role="region"
        aria-label={`${entity.account_id} 交易授权、执行状态与阻断原因`}
      >
        <div className="ac-recon-card" data-status={tradeAuth.authState}>
          <div className="ac-row">
            <strong>交易授权状态</strong>
            <span className="ac-badge" data-state={tradeAuth.authBadgeState}>
              {tradeAuth.authLabel}
            </span>
          </div>
          <p className="ac-muted">{tradeAuth.authDetail}</p>
          <p className="ac-muted">{tradeAuth.sessionIndependenceNote}</p>
        </div>

        <div
          className="ac-recon-card"
          data-status={tradeAuth.executionEnabled ? 'enabled' : 'paused'}
        >
          <div className="ac-row">
            <strong>实际执行状态</strong>
            <span
              className="ac-badge"
              data-state={tradeAuth.executionBadgeState}
            >
              {tradeAuth.executionLabel}
            </span>
          </div>
          <p className="ac-muted">{tradeAuth.closeBoundaryNote}</p>
        </div>

        <div
          className="ac-recon-card"
          data-status={tradeAuth.blockReasons.length > 0 ? 'blocked' : 'clear'}
        >
          <div className="ac-row">
            <strong>阻断原因</strong>
            <span
              className="ac-badge"
              data-state={tradeAuth.blockReasons.length > 0 ? 'stale' : 'ready'}
            >
              {tradeAuth.blockReasons.length > 0
                ? `${tradeAuth.blockReasons.length} 项阻断`
                : '无阻断'}
            </span>
          </div>
          {tradeAuth.blockReasons.length > 0 ? (
            <ul className="ac-block-reason-list">
              {tradeAuth.blockReasons.map((reason) => (
                <li key={reason.code}>
                  <span>{reason.label}</span>
                  {reason.actionKind === 'setup_entity_risk' && (
                    <>
                      {' '}
                      <button
                        type="button"
                        onClick={() => onOpenRiskSetup(entity.account_id)}
                      >
                        设置风控
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="ac-muted">当前无账户级阻断原因。</p>
          )}
        </div>
      </div>

      <div className="ac-row ac-muted">
        <span>
          父级风控：
          {entity.risk_profile
            ? `${entity.risk_profile.risk_profile_id}@v${entity.risk_profile.version} (${entity.risk_profile.digest.slice(0, 12)})`
            : '尚未设置'}
        </span>
      </div>

      {entity.active_fences.length > 0 && (
        <div className="ac-alert" role="status">
          生效停单围栏：
          {entity.active_fences
            .map(
              (f) =>
                `${formatFenceScopeLabel(f.scope)}（${f.account_id}${f.sub_account_id ? ` / ${f.sub_account_id}` : ''}）`,
            )
            .join('；')}
        </div>
      )}

      <div className="ac-meter-grid">
        {meters.slice(0, 4).map((m) => (
          <div key={m.key} className="ac-meter-chip">
            <span>{m.label}</span>
            <strong className="ac-amount">
              已用 {m.usedText} / 限额 {m.limitText}
            </strong>
            {m.utilizationPct !== null && (
              <div
                className="ac-meter-fill-track"
                data-tone={
                  m.breached || compareDecimals(m.utilizationPct, '100') !== -1
                    ? 'danger'
                    : compareDecimals(m.utilizationPct, '80') !== -1
                      ? 'warn'
                      : 'ok'
                }
                aria-hidden="true"
              >
                <span
                  className="ac-meter-fill"
                  style={{
                    width: `${decimalBarPercent(m.utilizationPct, '100')}%`,
                  }}
                />
              </div>
            )}
            <small>
              剩余 {m.remainingText}
              {m.utilizationPct !== null ? `（占用 ${m.utilizationPct}%）` : ''}
            </small>
          </div>
        ))}
      </div>

      <div
        className="ac-external-box"
        role="region"
        aria-label={`${entity.account_id} 外部手工交易及未归属余额`}
      >
        <div className="ac-row">
          <strong>外部手工交易及未归属余额（单列隔离）</strong>
          <span className="ac-unit">
            内部：{reconSummary.internalTree.label} · 券商：
            {reconSummary.broker.label}
          </span>
        </div>
        <p className="ac-muted">
          未归属现金：{entity.reconciliation.external_unassigned_cash}{' '}
          {entity.currency} · 未归属持仓成本：
          {entity.reconciliation.external_unassigned_cost_basis}{' '}
          {entity.currency} · 外部单列合计：{tree.externalUnassignedTotal}{' '}
          {entity.currency}
          {entity.reconciliation.external_quarantined && (
            <>
              {' '}
              · 隔离标的：
              {entity.reconciliation.quarantined_symbols.length
                ? entity.reconciliation.quarantined_symbols.map((sym, idx) => (
                    <span key={sym}>
                      {idx > 0 && ', '}
                      <SymbolBadge instrument={sym} replay={replay} />
                    </span>
                  ))
                : '有'}
            </>
          )}
        </p>
        {extPositions.length > 0 && (
          <p className="ac-muted">
            外部手工持仓：
            {extPositions.map(([sym, qty], idx) => (
              <span key={sym}>
                {idx > 0 && ' · '}
                <SymbolBadge instrument={sym} replay={replay} />: {qty}
              </span>
            ))}
          </p>
        )}
      </div>

      <div
        className="ac-scroll"
        role="region"
        aria-label={`${entity.account_id} 虚拟子账户列表`}
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              <th scope="col">虚拟子账户</th>
              <th scope="col">分配本金</th>
              <th scope="col">可用 / 预留</th>
              <th scope="col">策略版本</th>
              <th scope="col">子级风控</th>
              <th scope="col">最新信号</th>
              <th scope="col">敞口 / 日内笔数</th>
              <th scope="col">执行与切换状态</th>
              <th scope="col">阻断原因</th>
              <th scope="col">管理选择</th>
            </tr>
          </thead>
          <tbody>
            {entity.sub_accounts.length === 0 ? (
              <tr>
                <td colSpan={10} className="ac-muted">
                  暂无虚拟子账户，可在下方管理面板按定额或比例创建。
                </td>
              </tr>
            ) : (
              entity.sub_accounts.map((sub) => (
                <tr key={sub.sub_account_id}>
                  <th scope="row">{sub.sub_account_id}</th>
                  <td className="ac-amount">
                    {sub.allocated_capital} {entity.currency}
                  </td>
                  <td className="ac-amount">
                    {sub.available_cash} / {sub.reserved_cash}
                  </td>
                  <td>
                    {sub.strategy_version_ref ? (
                      <>
                        <BoundStrategyRefCapsule
                          catalog={catalog}
                          digest={sub.strategy_digest}
                          strategyRef={sub.strategy_version_ref}
                          replay={replay}
                          accountId={entity.account_id}
                          subAccountId={sub.sub_account_id}
                        />{' '}
                        （修订 {sub.binding_revision}）
                      </>
                    ) : (
                      '未绑定'
                    )}
                  </td>
                  <td>
                    {sub.risk_profile
                      ? `${sub.risk_profile.risk_profile_id}@v${sub.risk_profile.version}`
                      : '继承父级'}
                  </td>
                  <td>
                    {sub.latest_signal ? (
                      <>
                        <SymbolBadge
                          instrument={sub.latest_signal.symbol}
                          replay={replay}
                        />{' '}
                        Δ{sub.latest_signal.delta_shares} @{' '}
                        {sub.latest_signal.reference_price ?? '市价'}
                      </>
                    ) : (
                      '无信号'
                    )}
                  </td>
                  <td className="ac-amount">
                    {sub.risk_utilization.gross_exposure} /{' '}
                    {sub.risk_utilization.daily_orders_used}笔
                  </td>
                  <td>
                    {executionModeLabel(
                      sub.execution_mode,
                      sub.execution_enabled,
                    )}{' '}
                    · {switchStateLabel(sub.switch_state)}
                  </td>
                  <td>
                    {sub.block_reasons.length ? (
                      <ul className="ac-block-reason-list">
                        {sub.block_reasons.map((r) => {
                          const formatted = formatBlockReason(r);
                          return (
                            <li key={formatted.code}>
                              <span>{formatted.label}</span>
                              {formatted.actionKind === 'setup_entity_risk' && (
                                <>
                                  {' '}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenRiskSetup(entity.account_id)
                                    }
                                  >
                                    设置风控
                                  </button>
                                </>
                              )}
                              {formatted.actionKind === 'setup_child_risk' && (
                                <>
                                  {' '}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenRiskSetup(
                                        entity.account_id,
                                        sub.sub_account_id,
                                      )
                                    }
                                  >
                                    设置风控
                                  </button>
                                </>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      '无'
                    )}
                  </td>
                  <td>
                    <div className="ac-row">
                      <button
                        type="button"
                        onClick={() =>
                          onSelectAdminTarget(
                            entity.account_id,
                            sub.sub_account_id,
                          )
                        }
                      >
                        设为管理目标
                      </button>
                      <Link
                        to={replayHref(
                          `/portfolio/risk?view=preorder&account=${encodeURIComponent(entity.account_id)}&subaccount=${encodeURIComponent(sub.sub_account_id)}`,
                          search,
                          replay,
                        )}
                      >
                        拦截审计 ↗
                      </Link>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <SubaccountHoldings accounts={entity.sub_accounts} />
      {detail && (
        <div className="ac-row ac-muted">
          <span>在途母单：{detail.open_orders.length} 笔</span>
          <span>在途资金预留：{detail.active_reservations.length} 笔</span>
          <span>最近分摊成交：{detail.recent_fills.length} 笔</span>
          <span>事前风控拦截记录：{detail.risk_block_history.length} 条</span>
        </div>
      )}
    </article>
  );
}

function OrderReconciliationTabs({
  failedDetails,
  entities,
  detailsByEntity,
  replay = false,
}: {
  entities: readonly EntityAccountView[];
  failedDetails: Record<string, () => void>;
  detailsByEntity: Readonly<Record<string, EntityAccountDetail | undefined>>;
  replay?: boolean;
}) {
  const [envTab, setEnvTab] = useState<'paper' | 'live'>('paper');
  const matchingEntities = entities.filter((e) => e.environment === envTab);

  return (
    <section className="ac-panel" aria-label="Paper 与 Live 委托对账">
      <div className="ac-row">
        <h3>Paper 与 Live 委托及成交分摊对账</h3>
        <div className="ac-toggle" role="group" aria-label="对账环境页签">
          <button
            type="button"
            aria-pressed={envTab === 'paper'}
            onClick={() => setEnvTab('paper')}
          >
            Paper 委托对账
          </button>
          <button
            type="button"
            aria-pressed={envTab === 'live'}
            onClick={() => setEnvTab('live')}
          >
            Live 委托对账
          </button>
        </div>
      </div>

      {matchingEntities.length === 0 ? (
        <p className="ac-note">
          当前没有已接入的 {envTab === 'paper' ? 'Paper' : 'Live'} 实体账户。
        </p>
      ) : (
        matchingEntities.map((ent) => {
          const detail = detailsByEntity[ent.account_id];
          const recon = summarizeEntityReconciliation(ent);
          return (
            <div key={ent.account_id} className="ac-reconcile-block">
              <div className="ac-row">
                <strong>
                  {ent.account_id} ({ent.environment.toUpperCase()} ·{' '}
                  {ent.currency})
                </strong>
                <span className="ac-muted">
                  内部资金树：{recon.internalTree.label} · 券商对账：
                  {recon.broker.label} · 外部未归属现金{' '}
                  {ent.reconciliation.external_unassigned_cash} {ent.currency}
                </span>
              </div>
              {Object.hasOwn(failedDetails, ent.account_id) ? (
                <p>对账明细暂不可用</p>
              ) : !detail ? (
                <p className="ac-muted">正在读取该实体账户对账明细…</p>
              ) : (
                <div className="ac-strip">
                  <div>
                    <h4>在途协调母单与子腿（{detail.open_orders.length}）</h4>
                    {detail.open_orders.length === 0 ? (
                      <p className="ac-muted">当前无在途未结委托。</p>
                    ) : (
                      <ul>
                        {detail.open_orders.map((ord) => (
                          <li key={ord.parent_tracking_id}>
                            <code>{ord.parent_tracking_id}</code> · {ord.side}{' '}
                            {ord.filled_quantity}/{ord.total_quantity}{' '}
                            <SymbolBadge
                              instrument={ord.symbol}
                              replay={replay}
                            />{' '}
                            @ {ord.limit_price}（状态{' '}
                            {formatOrderStatusLabel(ord.status)}
                            ，子腿：
                            {ord.children
                              .map(
                                (c) =>
                                  `${c.sub_account_id}:${c.requested_quantity}股`,
                              )
                              .join(', ')}
                            ）
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div>
                    <h4>最近成交与费用分摊（{detail.recent_fills.length}）</h4>
                    {detail.recent_fills.length === 0 ? (
                      <p className="ac-muted">当前无最近成交记录。</p>
                    ) : (
                      <ul>
                        {detail.recent_fills.map((f) => (
                          <li key={f.broker_fill_id}>
                            <code>{f.broker_fill_id}</code> · {f.side}{' '}
                            {f.filled_quantity}{' '}
                            <SymbolBadge
                              instrument={f.symbol}
                              replay={replay}
                            />{' '}
                            @ {f.fill_price} · 佣金{' '}
                            {hasKnownFee(f)
                              ? `${f.broker_fee} ${ent.currency}`
                              : '未知（缺佣金回报）'}{' '}
                            · 归属{' '}
                            {f.allocations.length
                              ? f.allocations
                                  .map(
                                    (a) =>
                                      `${a.sub_account_id}(${a.filled_shares}股, 费${hasKnownFee(f) ? a.apportioned_fee : '未知'})`,
                                  )
                                  .join(', ')
                              : f.attribution_source === 'external_unassigned'
                                ? '外部手工及未归属'
                                : '系统归属'}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })
      )}
    </section>
  );
}

export function SubaccountControlCenter({
  initialAccount,
  replay = false,
}: {
  initialAccount?: string;
  replay?: boolean;
}) {
  const { search: rawSearch } = useLocation();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const session = useAdminSession();
  const link = useStudyLink();
  const writing = useRef<AbortController | null>(null);
  useEffect(() => () => writing.current?.abort(), [session?.generation]);

  const urlAccount = searchParams.get('account')?.trim() || '';
  const urlSubaccount = searchParams.get('subaccount')?.trim() || '';
  const urlTabRaw = searchParams.get('tab')?.trim() || '';
  const urlBindStrategy = searchParams.get('bind_strategy') ?? '';
  const paperVersion =
    searchParams.get('bind_kind') === 'paper' &&
    (replay || link.target?.page !== 'binding');
  const [requested, setRequested] = useState<StrategyIdentity | undefined>(
    () => {
      if (link.lost) return;
      if (!replay && link.target?.page === 'binding')
        return link.target.strategy;
      const version = searchParams.get('bind_version') ?? '';
      const digest = searchParams.get('bind_digest') ?? '';
      if (
        ['bind_strategy', 'bind_version', 'bind_digest', 'bind_kind'].some(
          (key) => searchParams.getAll(key).length > 1,
        ) ||
        !/^[a-z][a-z0-9_.-]{0,78}$/.test(urlBindStrategy) ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,31}$/.test(version) ||
        /(?:^|[^a-z0-9])(?:d?u[0-9]{4,}|0x[a-f0-9]{40})(?:$|[^a-z0-9])/i.test(
          urlBindStrategy + '@' + version,
        )
      )
        return;
      return {
        strategy_id: urlBindStrategy,
        strategy_version: version,
        strategy_digest:
          !paperVersion && /^[a-f0-9]{64}$/.test(digest) ? digest : '',
      };
    },
  );
  const [switchChoice, setSwitchChoice] = useState<StrategyIdentity>();

  const [dailyDenied, denyDaily] = useState(false);
  const overviewQuery = useQuery({
    queryKey: ['portfolio', 'web', 'subaccounts-overview'],
    queryFn: ({ signal }) => readSubaccountOverview(signal),
    enabled: !replay && !dailyDenied,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: replay || dailyDenied ? false : 30_000,
  });

  const overview = replay
    ? syntheticSubaccountOverview
    : dailyDenied
      ? undefined
      : overviewQuery.data;
  const entities = overview?.entities ?? [];

  const strategies = useAccountStrategies(
    !replay && !dailyDenied && overviewQuery.isSuccess && entities.length > 0,
  );
  const catalog = replay ? replayCatalog : strategies.catalog;

  const { details, failures } = useSubaccountDetails(
    'portfolio',
    replay ? [] : entities.map((e) => e.account_id),
    overview?.generated_ms,
  );
  const detailsByEntity = replay ? syntheticSubaccountDetails : details;

  // Admin execution target state (strictly decoupled from ViewingTargetSpec!)
  const [selectedAdminEntity, setSelectedAdminEntity] = useState(
    () => urlAccount || initialAccount || '',
  );
  const [selectedAdminSub, setSelectedAdminSub] = useState(() => urlSubaccount);
  const [adminTab, setAdminTab] = useState<AdminTab>(() => {
    if (
      urlTabRaw === 'allocate' ||
      urlTabRaw === 'bind' ||
      urlTabRaw === 'mode' ||
      urlTabRaw === 'switch'
    ) {
      return urlTabRaw;
    }
    return urlBindStrategy ? 'bind' : 'allocate';
  });

  // Pin the initial choice once. Refreshes may reorder or remove accounts.
  // Never silently move an execution draft to another entity or subaccount.
  const selectedEntity = selectedAdminEntity
    ? entities.find((e) => e.account_id === selectedAdminEntity)
    : entities[0];
  const adminSub = selectedAdminSub
    ? selectedEntity?.sub_accounts.find(
        (s) => s.sub_account_id === selectedAdminSub,
      )
    : selectedEntity?.sub_accounts[0];
  const missingSub = Boolean(
    selectedAdminSub && selectedAdminSub !== ':entity:' && !adminSub,
  );
  const adminEntity = missingSub ? undefined : selectedEntity;
  const adminEntityId = adminEntity?.account_id ?? '';
  const adminSubId = adminSub?.sub_account_id ?? '';
  useEffect(() => {
    if (!selectedEntity) return;
    if (!selectedAdminEntity) setSelectedAdminEntity(selectedEntity.account_id);
    if (!selectedAdminSub) setSelectedAdminSub(adminSubId || ':entity:');
  }, [selectedAdminEntity, selectedAdminSub, selectedEntity, adminSubId]);

  // Form 1: Virtual Sub-Account Allocation
  const [allocMode, setAllocMode] = useState<'fixed' | 'ratios'>('fixed');
  const [allocSubAlias, setAllocSubAlias] = useState('gamma-trend');
  const [allocValue, setAllocValue] = useState('10000.00');
  const [allocQuantum, setAllocQuantum] = useState('0.01');
  const [allocMerge, setAllocMerge] = useState(true);

  // Form 2: Strategy & Parent/Child Risk Profile Binding
  const [bindTarget, setBindTarget] = useState<'sub_account' | 'entity'>(
    'sub_account',
  );
  const [editRisk, setEditRisk] = useState<string>();
  const [riskProfileId, setRiskProfileId] = useState('sub-custom-guard');
  const [riskVersion, setRiskVersion] = useState('2');
  const [maxOrderNotional, setMaxOrderNotional] = useState('12000.00');
  const [maxSymbolNotional, setMaxSymbolNotional] = useState('20000.00');
  const [maxGrossExposure, setMaxGrossExposure] = useState('30000.00');
  const [maxDailyBuy, setMaxDailyBuy] = useState('25000.00');
  const [maxDailyOrders, setMaxDailyOrders] = useState('8');
  const [maxDailyLoss, setMaxDailyLoss] = useState('1000.00');
  const [maxDrawdownBps, setMaxDrawdownBps] = useState('250');
  const [maxQuoteAgeSec, setMaxQuoteAgeSec] = useState('3');
  const [maxSignalAgeSec, setMaxSignalAgeSec] = useState('15');
  // Unified mutation feedback & 504 read-before-retry state
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<SubaccountControlError | null>(
    null,
  );
  const [pending504, setPending504] = useState<PendingMutation | null>(null);
  const [verifying504, setVerifying504] = useState(false);
  const identity = adminEntity && targetKey(adminEntity, adminSub);
  // An observed change invalidates a timed-out request even after A → B → A.
  const review = useMemo(() => ({ identity }), [identity]);
  const changed =
    pending504 && (pending504.review !== review || pending504.changed);
  const canRetry =
    !!pending504 &&
    pending504.readVerified &&
    !changed &&
    !verifying504 &&
    !busyAction &&
    pending504.targetAccountId === adminEntityId;

  const adminSectionRef = useRef<HTMLElement | null>(null);

  function chooseTarget(account: string, sub: string) {
    if (busyAction || pending504) return;
    setSelectedAdminEntity(account);
    setSelectedAdminSub(sub);
    setRequested(undefined);
    setSwitchChoice(undefined);
    setEditRisk(undefined);
    setStatusMessage(null);
    setActionError(null);
  }

  function openRiskSetup(account: string, sub?: string) {
    if (busyAction || pending504) return;
    chooseTarget(account, sub ?? ':entity:');
    setAdminTab('bind');
    setBindTarget(sub ? 'sub_account' : 'entity');
    adminSectionRef.current?.scrollIntoView?.({
      behavior: 'smooth',
      block: 'start',
    });
  }

  async function refreshAll() {
    if (replay) return;
    await queryClient.invalidateQueries({
      queryKey: ['portfolio', 'web', 'subaccounts-overview'],
    });
    await queryClient.invalidateQueries({
      queryKey: ['portfolio', 'web', 'subaccounts-detail'],
    });
    await queryClient.invalidateQueries({
      queryKey: ['portfolio', 'web', 'account-strategies'],
    });
  }

  async function runGuardedWrite(
    label: string,
    targetAccountId: string,
    prefix: string,
    fn: (key: string, signal: AbortSignal) => Promise<void>,
    existingKey?: string,
  ) {
    if (writing.current || (pending504 && !existingKey)) return;
    if (replay) {
      setStatusMessage(
        `合成回放模式仅演示界面交互，未发起真实写请求（${label}）。`,
      );
      return;
    }
    const controller = new AbortController();
    writing.current = controller;
    const signal = AbortSignal.any([controller.signal, adminWriteSignal()]);
    const key = existingKey ?? createSubaccountIdempotencyKey(prefix);
    setBusyAction(label);
    setActionError(null);
    setStatusMessage(null);
    if (existingKey)
      setPending504(
        (pending) => pending && { ...pending, readVerified: false },
      );
    try {
      await fn(key, signal);
      signal.throwIfAborted();
      setPending504(null);
      if (prefix !== 'bind-dry') await refreshAll();
    } catch (err) {
      if (signal.aborted) return;
      const norm = normalizeSubaccountError(err, {
        idempotencyKey: key,
        targetAccountId,
      });
      setActionError(norm);
      if (
        [
          'switch_state_changed_read_first',
          'strategy_switch_in_progress',
          'strategy_switch_required',
          'in_flight_orders_pending',
          'subaccount_state_conflict',
          'reconciliation_or_quarantine_block',
          'stop_new_orders_active',
          'missing_strategy_binding',
          'missing_parent_risk_profile',
          'missing_child_risk_profile',
          'strategy_approval_required',
          'confirmation_mismatch',
          'host_channel_mismatch',
          'readback_mismatch',
        ].includes(norm.code)
      ) {
        await refreshAll();
      }
      if (norm.isTimeoutReadBeforeRetry || norm.code === 'readback_mismatch') {
        setPending504({
          label,
          targetAccountId,
          review,
          changed: norm.code === 'readback_mismatch',
          idempotencyKey: key,
          error: norm,
          readVerified: false,
          retry: (sameKey: string) =>
            runGuardedWrite(label, targetAccountId, prefix, fn, sameKey),
        });
      }
    } finally {
      writing.current = null;
      if (!controller.signal.aborted) setBusyAction(null);
    }
  }

  async function verify504State() {
    if (!pending504 || writing.current) return;
    const controller = new AbortController();
    writing.current = controller;
    const signal = AbortSignal.any([controller.signal, adminWriteSignal()]);
    setPending504({ ...pending504, readVerified: false, failedRead: false });
    setActionError(null);
    setStatusMessage(null);
    setVerifying504(true);
    try {
      const id = pending504.targetAccountId;
      const latest = await readSubaccountOverview(signal);
      const detail = await readSubaccountEntityDetail(id, signal);
      signal.throwIfAborted();
      const targets = latest.entities.filter((e) => e.account_id === id);
      const stale =
        !!changed ||
        !adminEntity ||
        targets.length !== 1 ||
        !sameTarget(adminEntity, adminSub, targets[0]) ||
        !sameTarget(adminEntity, adminSub, detail.entity);
      await refreshAll();
      signal.throwIfAborted();
      setPending504({
        ...pending504,
        readVerified: true,
        failedRead: false,
        changed: stale,
      });
    } catch (err) {
      if (signal.aborted) return;
      setPending504({ ...pending504, readVerified: false, failedRead: true });
      setActionError(normalizeSubaccountError(err));
    } finally {
      writing.current = null;
      if (!controller.signal.aborted) setVerifying504(false);
    }
  }

  // Exact BigInt allocation draft preview
  const existingOtherAllocated =
    adminEntity && allocMerge
      ? (summarizeEntityCapitalTree({
          ...adminEntity,
          sub_accounts: adminEntity.sub_accounts.filter(
            (s) => s.sub_account_id !== allocSubAlias.trim(),
          ),
        }).childrenAllocatedSum ?? '0')
      : '0';

  const allocPreview = adminEntity
    ? previewAllocationDraft(
        adminEntity.verified_capital,
        allocMode,
        [{ subAccountId: allocSubAlias, value: allocValue }],
        existingOtherAllocated,
        allocQuantum,
      )
    : null;

  // Exact parent-child dominance precheck
  const riskAmounts = {
    max_order_notional: maxOrderNotional.trim(),
    max_symbol_notional: maxSymbolNotional.trim() || null,
    max_symbol_weight: null,
    max_gross_exposure: maxGrossExposure.trim(),
    max_daily_buy_notional: maxDailyBuy.trim(),
    max_daily_loss: maxDailyLoss.trim(),
    max_drawdown_bps: maxDrawdownBps.trim(),
  };
  const version = parseRiskInteger(riskVersion, 1);
  const orders = parseRiskInteger(maxDailyOrders, 0);
  const quoteNs = parseAgeNs(maxQuoteAgeSec, 86400);
  const signalNs = parseAgeNs(maxSignalAgeSec, 96 * 3600);
  // A holder arriving from the lab can bind an approved strategy to a funded
  // child without replacing its existing limits with the editor defaults.
  const existingRisk =
    bindTarget === 'sub_account' &&
    adminSub &&
    adminSub.strategy_version_ref == null &&
    adminSub.strategy_digest == null &&
    adminSub.risk_profile &&
    /^[a-f0-9]{64}$/.test(adminSub.risk_profile.digest)
      ? adminSub.risk_profile
      : undefined;
  const preserveRisk = !!existingRisk && editRisk !== existingRisk.digest;
  const candidateRiskSpec = preserveRisk
    ? existingRisk
    : riskProfileId.trim() &&
        version !== null &&
        orders !== null &&
        quoteNs !== null &&
        signalNs !== null &&
        validRiskAmounts(riskAmounts)
      ? {
          ...riskAmounts,
          risk_profile_id: riskProfileId.trim(),
          version,
          max_daily_orders: orders,
          max_quote_age_ns: quoteNs,
          max_signal_age_ns: signalNs,
          emergency_disabled: false,
        }
      : null;
  const clientDominanceIssues =
    candidateRiskSpec && adminEntity
      ? bindTarget === 'sub_account'
        ? evaluateParentChildDominance(
            adminEntity.risk_profile,
            candidateRiskSpec,
            adminSub?.allocated_capital,
            adminEntity.verified_capital,
          )
        : adminEntity.sub_accounts.flatMap((sub) =>
            sub.risk_profile
              ? evaluateParentChildDominance(
                  candidateRiskSpec,
                  sub.risk_profile,
                  sub.allocated_capital,
                  adminEntity.verified_capital,
                ).map((message) => sub.sub_account_id + '：' + message)
              : [],
          )
      : [];
  const controls = adminEntity && {
    entity: adminEntity,
    sub: adminSub,
    catalog,
    readCatalog: strategies.readCatalog,
    write: runGuardedWrite,
    standalone:
      window.location.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname),
    notify: setStatusMessage,
    busy: !!busyAction || !!pending504,
    replay,
  };

  const safetyStep = pending504
    ? 4
    : statusMessage
      ? 3
      : adminTab === 'bind'
        ? 2
        : 1;

  const denied =
    dailyDenied ||
    (overviewQuery.error instanceof OperationError &&
      overviewQuery.error.code === 'forbidden');

  if (!replay && (dailyDenied || overviewQuery.isError)) {
    return (
      <div className="ac-alert" role="alert">
        <DataState
          kind={denied ? 'denied' : 'empty'}
          title={
            denied
              ? '当前会话无权查看虚拟子账户与交易控制'
              : '虚拟子账户与执行总览读取失败'
          }
        />
        {!denied && (
          <button type="button" onClick={() => void overviewQuery.refetch()}>
            重新读取
          </button>
        )}
      </div>
    );
  }

  if (!overview) {
    return <DataState kind="loading" title="正在读取多账户与虚拟子账户总览" />;
  }

  const cohorts = aggregateEntityCohorts(entities);

  return (
    <div
      className="ac-workspace"
      role="group"
      aria-label="多账户与虚拟子账户管控工作台"
    >
      <PortfolioStopBar
        entities={entities}
        defaultAccountId={adminEntityId}
        defaultSubAccountId={adminSubId}
        replay={replay}
        onSettled={() => void refreshAll()}
      />

      <CausalLineageBar
        ariaLabel="资金风控与五桶归因脉络"
        chainName="资金风控与五桶归因链"
        upstream={{
          stageLabel: '上游输入 / 来源',
          title: '实体本金不重复累加 & 外部手工单列隔离',
          detail: `${entities.length} 个实体账户 · 账本逐分核验`,
          to: replayHref(
            replay
              ? '/portfolio?portfolio=replay&view=accounts'
              : '/portfolio?portfolio=accounts',
            rawSearch,
            replay,
          ),
        }}
        focus={{
          stageLabel: '当前聚焦对象',
          title: '虚拟子账户分配与锁定策略版本绑定',
          detail: adminEntityId
            ? `${adminEntityId}${adminSubId ? ` / ${adminSubId}` : ''}`
            : '待接入实体账户',
        }}
        downstream={{
          stageLabel: '下游消费 / 去向',
          title: '父子双层事前风控拦截审计 & 五桶收益归因',
          detail: '信号/回测/仿真/Paper/Live 五桶严格分离',
          to: replayHref(
            '/portfolio/risk?view=preorder' +
              (adminEntityId
                ? '&account=' + encodeURIComponent(adminEntityId)
                : ''),
            rawSearch,
            replay,
          ),
          links: [
            {
              label: '已登记策略库 ↗',
              to: replayHref('/strategies', rawSearch, replay),
            },
            {
              label: '交易页执行状态栏 ↗',
              to: replayHref('/trading', rawSearch, replay),
            },
          ],
        }}
        expandLabel="展开资金分区与五桶隔离准则"
        collapseLabel="收起资金与五桶准则"
      >
        <p className="ac-muted">
          1. <strong>父子资金不重复累加</strong>
          ：同环境、同币种总本金仅统计顶层实体账户核验本金（子账户分配额 +
          未分配留存现金 =
          实体核验本金）。外部未归属只参与账面现金和持仓成本核对。
          <br />
          2. <strong>配置、信号与委托三分离</strong>
          ：策略预填与绑定默认落入关闭或仅运行信号，绝不自动开启模拟或实盘下单；Live
          实盘须独立开启交易授权并核验风控与对账。
          <br />
          3. <strong>五桶收益归因隔离</strong>
          ：信号假设收益绝不计入已实现盈亏；缺少佣金回报的仿真/外部成交显式标为「未知」。
        </p>
      </CausalLineageBar>

      {overview.state === 'disconnected' || entities.length === 0 ? (
        <div className="ac-panel">
          <DataState
            kind="empty"
            title="尚未接入可用实体账户或虚拟子账户"
            detail="在生产机保存 Paper 或 Live 凭据并完成手机验证。只读核验通过后自动建账，即可在此分配资金和配置风控。"
          />
          <div className="ac-row">
            {!replay && <IBKRSetupLink />}
            <Link to={replayHref('/settings/integrations', rawSearch, replay)}>
              查看接口与数据源配置 ↗
            </Link>
            <Link to={replayHref('/system', rawSearch, replay)}>
              查看系统运行与备份恢复 ↗
            </Link>
            <Link
              to={replayHref(
                '/portfolio?portfolio=replay&view=subaccounts',
                rawSearch,
              )}
            >
              切合成回放预览 ↗
            </Link>
          </div>
        </div>
      ) : (
        <>
          <section className="ac-panel" aria-label="分环境与币种本金隔离汇总">
            <div className="ac-row">
              <div>
                <h2>Paper 与 Live 资金隔离汇总（父子不重复累加）</h2>
                <p className="ac-muted">
                  生成时间 <Stamp at={overview.generated_ms} /> UTC ·
                  汇总仅计入同环境、同币种顶层实体账户核验本金，绝不重复叠加下属虚拟子账户分配额
                </p>
              </div>
              {!replay && (
                <>
                  <IBKRSetupLink />
                  <button type="button" onClick={() => void refreshAll()}>
                    刷新子账户与风控状态
                  </button>
                </>
              )}
            </div>
            <div className="ac-totals">
              {cohorts.map((c) => (
                <section
                  key={c.key}
                  className="ac-panel ac-total"
                  data-mode={c.environment}
                  aria-label={`${c.environment} ${c.currency} 汇总`}
                >
                  <div className="ac-row">
                    <h3>
                      {ENVIRONMENT_LABELS[c.environment] ?? c.environment} ·{' '}
                      {c.currency}
                    </h3>
                    <span className="ac-muted">
                      {c.entityCount} 个实体账户 / {c.subAccountCount}{' '}
                      个虚拟子账户
                    </span>
                  </div>
                  <strong>
                    <Amount value={c.verifiedCapital} unit={c.currency} exact />
                  </strong>
                  <div className="ac-row">
                    <span>
                      已分配{' '}
                      <Amount
                        value={c.allocatedCapital}
                        unit={c.currency}
                        exact
                      />
                    </span>
                    <span>
                      未分配{' '}
                      <Amount
                        value={c.unallocatedCash}
                        unit={c.currency}
                        exact
                      />
                    </span>
                    <span>
                      外部单列{' '}
                      <Amount
                        value={c.externalUnassignedTotal}
                        unit={c.currency}
                        exact
                      />
                    </span>
                  </div>
                </section>
              ))}
            </div>
          </section>

          <div
            className="ac-entity-grid"
            role="region"
            aria-label="Paper 与 Live 实体账户并排总览"
          >
            {entities.map((ent) => (
              <EntityCard
                key={ent.account_id}
                entity={ent}
                catalog={catalog}
                detail={detailsByEntity[ent.account_id]}
                replay={replay}
                isAdminSelected={ent.account_id === adminEntityId}
                onSelectAdminTarget={chooseTarget}
                onOpenRiskSetup={openRiskSetup}
              />
            ))}
          </div>

          {strategies.available && (
            <AccountStrategyReceipts
              entities={entities}
              catalog={catalog}
              asOf={strategies.asOf}
              failed={strategies.failed}
              refresh={strategies.refresh}
            />
          )}
          <SubaccountDetailErrors failures={failures} />
          <OrderReconciliationTabs
            failedDetails={failures}
            entities={entities}
            detailsByEntity={detailsByEntity}
            replay={replay}
          />

          <section
            ref={adminSectionRef}
            className="ac-panel"
            aria-label="管理员子账户分配、风控与委托控制"
          >
            <div className="ac-row">
              <div>
                <h3>子账户分配、风控绑定与委托控制</h3>
                <p className="ac-muted">
                  当前管理目标：
                  <strong data-testid="active-execution-target">
                    {adminEntityId
                      ? adminEntityId +
                        (adminSubId ? ` / ${adminSubId}` : '（实体账户级）')
                      : '原目标不可用，请重新选择'}
                  </strong>
                </p>
              </div>
              <div className="ac-filters">
                <label>
                  管理目标实体账户
                  <select
                    aria-label="管理目标实体账户"
                    value={selectedEntity?.account_id ?? ''}
                    disabled={Boolean(busyAction || pending504)}
                    onChange={(e) => chooseTarget(e.currentTarget.value, '')}
                  >
                    {!selectedEntity && (
                      <option value="" disabled>
                        请选择实体账户
                      </option>
                    )}
                    {entities.map((ent) => (
                      <option key={ent.account_id} value={ent.account_id}>
                        {ent.account_id} ({ent.environment.toUpperCase()})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  管理目标虚拟子账户
                  <select
                    aria-label="管理目标虚拟子账户"
                    value={missingSub ? '' : adminSubId || ':entity:'}
                    disabled={
                      !selectedEntity || Boolean(busyAction || pending504)
                    }
                    onChange={(e) =>
                      chooseTarget(
                        selectedEntity!.account_id,
                        e.currentTarget.value,
                      )
                    }
                  >
                    {missingSub && (
                      <option value="" disabled>
                        请选择目标
                      </option>
                    )}
                    <option value=":entity:">实体账户级</option>
                    {selectedEntity?.sub_accounts.map((sub) => (
                      <option
                        key={sub.sub_account_id}
                        value={sub.sub_account_id}
                      >
                        {sub.sub_account_id}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <ol
              className="ac-safety-stepper"
              aria-label="受控写操作四步安全导引"
            >
              <li data-active={safetyStep === 1 || undefined}>
                <strong>① 预检摘要</strong> · 精确核对资金与限额
              </li>
              <li data-active={safetyStep === 2 || undefined}>
                <strong>② 父子风控核验</strong> · 子级不可放宽父级约束
              </li>
              <li data-active={safetyStep === 3 || undefined}>
                <strong>③ 显式确认</strong> · 默认关闭委托 / Live 独立授权
              </li>
              <li data-active={safetyStep === 4 || undefined}>
                <strong>④ 超时核实恢复</strong> · 先核实状态，确认未生效后再重试
              </li>
            </ol>

            {link.lost && (
              <p className="ac-alert" role="alert">
                会话内的策略引用已失效，请从已审核目录重新选择。
              </p>
            )}

            {pending504 && (
              <div className="ac-alert" role="alert">
                <strong>
                  {pending504.error.status === 504
                    ? '请求响应超时，结果待核实'
                    : '操作结果待核实'}
                  （{pending504.label} · 请先回读核实）
                </strong>
                <p>{pending504.error.message}</p>
                {pending504.failedRead && (
                  <p>回读核实失败，不能重试。请恢复连接后重新核对。</p>
                )}
                {changed ? (
                  <p>
                    原确认已失效。请求可能已生效，请核对账户开关、绑定修订和交易控制记录，不要重复提交。
                  </p>
                ) : (
                  canRetry && (
                    <p>
                      已完成账户 {pending504.targetAccountId}{' '}
                      最新状态回读核实。若变更尚未生效，可安全重试原操作。
                    </p>
                  )
                )}
                {actionError &&
                  actionError !== pending504.error &&
                  !pending504.failedRead && <p>{actionError.message}</p>}
                <details className="ac-muted">
                  <summary>查看追踪编号</summary>
                  <p>
                    目标账户：<code>{pending504.targetAccountId}</code> ·
                    追踪编号：<code>{pending504.idempotencyKey}</code>
                  </p>
                </details>
                <div className="ac-row">
                  <button
                    type="button"
                    disabled={verifying504 || !!busyAction}
                    onClick={() => void verify504State()}
                  >
                    {verifying504 ? '正在回读核实…' : '1. 先回读核实当前状态'}
                  </button>
                  <button
                    type="button"
                    className="ac-primary"
                    disabled={!canRetry}
                    onClick={() =>
                      canRetry &&
                      void pending504.retry(pending504.idempotencyKey)
                    }
                  >
                    2. 确认未生效后重试
                  </button>
                  <button
                    type="button"
                    disabled={
                      verifying504 || !!busyAction || !pending504.readVerified
                    }
                    onClick={() => {
                      setPending504(null);
                      setActionError(null);
                    }}
                  >
                    清除挂起提示
                  </button>
                </div>
              </div>
            )}

            {!pending504 && actionError && (
              <div className="ac-alert" role="alert">
                {actionError.message}
              </div>
            )}

            {statusMessage && (
              <p className="ac-note" role="status">
                {statusMessage}
              </p>
            )}

            <div className="ac-toggle" role="group" aria-label="管理工作流切换">
              {(
                [
                  ['allocate', '1. 虚拟子账户创建与资金分配'],
                  ['bind', '2. 策略与父子风控绑定'],
                  ['mode', '3. 配置 / 信号 / 委托三分离控制'],
                  ['switch', '4. 安全策略切换向导'],
                ] as const
              ).map(([key, title]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={adminTab === key}
                  disabled={!!busyAction || !!pending504}
                  onClick={() => setAdminTab(key)}
                >
                  {title}
                </button>
              ))}
            </div>

            {adminTab === 'allocate' && adminEntity && (
              <div
                className="ac-admin-box"
                role="region"
                aria-label="虚拟子账户资金分配表单"
              >
                <div className="ac-filters">
                  <label>
                    分配方式
                    <select
                      aria-label="分配方式"
                      value={allocMode}
                      onChange={(e) =>
                        setAllocMode(
                          e.currentTarget.value as 'fixed' | 'ratios',
                        )
                      }
                    >
                      <option value="fixed">定额分配</option>
                      <option value="ratios">比例分配</option>
                    </select>
                  </label>
                  <label>
                    虚拟子账户别名
                    <input
                      aria-label="虚拟子账户别名"
                      value={allocSubAlias}
                      maxLength={64}
                      onChange={(e) => setAllocSubAlias(e.currentTarget.value)}
                      placeholder="如 gamma-trend"
                    />
                  </label>
                  <label>
                    {allocMode === 'fixed'
                      ? `定额本金（${adminEntity.currency}）`
                      : '比例值（0 ≤ r ≤ 1，如 0.25）'}
                    <input
                      aria-label="分配数值"
                      value={allocValue}
                      onChange={(e) => setAllocValue(e.currentTarget.value)}
                    />
                  </label>
                  {allocMode === 'ratios' && (
                    <label>
                      最小舍入步进
                      <input
                        aria-label="最小舍入步进"
                        value={allocQuantum}
                        onChange={(e) => setAllocQuantum(e.currentTarget.value)}
                      />
                    </label>
                  )}
                  <label className="ac-check-inline">
                    <input
                      type="checkbox"
                      checked={allocMerge}
                      onChange={(e) => setAllocMerge(e.currentTarget.checked)}
                    />
                    合并保留其余子账户既有分配
                  </label>
                </div>

                {allocPreview && (
                  <>
                    <div
                      className={allocPreview.valid ? 'ac-note' : 'ac-alert'}
                      role={allocPreview.valid ? 'status' : 'alert'}
                    >
                      {allocPreview.valid ? (
                        <>
                          精确分配预检通过：分配后合计{' '}
                          <strong>
                            {allocPreview.totalRequested} {adminEntity.currency}
                          </strong>{' '}
                          · 预计剩余未分配本金{' '}
                          <strong>
                            {allocPreview.remainingUnallocated}{' '}
                            {adminEntity.currency}
                          </strong>{' '}
                          · 新建子账户默认关闭委托。
                        </>
                      ) : (
                        allocPreview.errorReason
                      )}
                    </div>
                    {allocPreview.valid &&
                      allocPreview.totalRequested !== null &&
                      allocPreview.remainingUnallocated !== null && (
                        <AllocationPreviewBar
                          totalRequested={allocPreview.totalRequested}
                          remainingUnallocated={
                            allocPreview.remainingUnallocated
                          }
                          currency={adminEntity.currency}
                        />
                      )}
                  </>
                )}

                <div className="ac-row">
                  <button
                    type="button"
                    className="ac-primary"
                    disabled={
                      busyAction !== null ||
                      !allocSubAlias.trim() ||
                      !allocValue.trim()
                    }
                    onClick={() =>
                      void runGuardedWrite(
                        '虚拟子账户资金分配',
                        adminEntity.account_id,
                        'alloc',
                        async (key, signal) => {
                          const updated = await submitSubaccountAllocation(
                            adminEntity.account_id,
                            {
                              mode: allocMode,
                              merge: allocMerge,
                              allocations: {
                                [allocSubAlias.trim()]: allocValue.trim(),
                              },
                              quantum:
                                allocMode === 'ratios' && allocQuantum.trim()
                                  ? allocQuantum.trim()
                                  : null,
                              operator: 'web_admin',
                            },
                            key,
                            signal,
                          );
                          signal.throwIfAborted();
                          setStatusMessage(
                            `账户 ${updated.account_id} 子账户资金分配已更新（当前已分配合计 ${updated.allocated_capital} ${updated.currency}，新子账户默认关闭委托）。`,
                          );
                        },
                      )
                    }
                  >
                    {busyAction === '虚拟子账户资金分配'
                      ? '提交分配中…'
                      : '提交虚拟子账户资金分配'}
                  </button>
                </div>
              </div>
            )}

            {adminTab === 'bind' && adminEntity && (
              <div
                className="ac-admin-box"
                role="region"
                aria-label="策略与版本化风控绑定表单"
              >
                <div className="ac-filters">
                  <label>
                    绑定层级
                    <select
                      aria-label="绑定层级"
                      value={bindTarget}
                      onChange={(e) =>
                        setBindTarget(
                          e.currentTarget.value as 'sub_account' | 'entity',
                        )
                      }
                    >
                      <option value="sub_account">
                        虚拟子账户（策略 + 子级风控）
                      </option>
                      <option value="entity">实体账户（父级总风控）</option>
                    </select>
                  </label>
                  {existingRisk && (
                    <label className="ac-check-inline">
                      <input
                        type="checkbox"
                        disabled={!!busyAction || !!pending504}
                        checked={preserveRisk}
                        onChange={(e) =>
                          setEditRisk(
                            e.currentTarget.checked
                              ? undefined
                              : existingRisk.digest,
                          )
                        }
                      />
                      沿用现有子账户风控，仅绑定策略
                    </label>
                  )}
                  {preserveRisk ? (
                    <p className="ac-strategy">
                      当前风控 {existingRisk.risk_profile_id} · 版本{' '}
                      {existingRisk.version} ·{' '}
                      <code>{existingRisk.digest}</code>
                    </p>
                  ) : (
                    <>
                      <label>
                        风控配置标识
                        <input
                          aria-label="风控配置标识"
                          value={riskProfileId}
                          onChange={(e) =>
                            setRiskProfileId(e.currentTarget.value)
                          }
                        />
                      </label>
                      <label>
                        风控版本号
                        <input
                          aria-label="风控版本号"
                          value={riskVersion}
                          onChange={(e) =>
                            setRiskVersion(e.currentTarget.value)
                          }
                        />
                      </label>
                      <label>
                        单笔上限（{adminEntity.currency}）
                        <input
                          aria-label="单笔上限"
                          value={maxOrderNotional}
                          onChange={(e) =>
                            setMaxOrderNotional(e.currentTarget.value)
                          }
                        />
                      </label>
                      <label>
                        单标的上限（{adminEntity.currency}）
                        <input
                          aria-label="单标的上限"
                          value={maxSymbolNotional}
                          onChange={(e) =>
                            setMaxSymbolNotional(e.currentTarget.value)
                          }
                        />
                      </label>
                      <label>
                        总敞口上限（{adminEntity.currency}）
                        <input
                          aria-label="总敞口上限"
                          value={maxGrossExposure}
                          onChange={(e) =>
                            setMaxGrossExposure(e.currentTarget.value)
                          }
                        />
                      </label>
                      <label>
                        日内买入上限（{adminEntity.currency}）
                        <input
                          aria-label="日内买入上限"
                          value={maxDailyBuy}
                          onChange={(e) =>
                            setMaxDailyBuy(e.currentTarget.value)
                          }
                        />
                      </label>
                      <label>
                        日内最大委托笔数
                        <input
                          aria-label="日内最大委托笔数"
                          value={maxDailyOrders}
                          onChange={(e) =>
                            setMaxDailyOrders(e.currentTarget.value)
                          }
                        />
                      </label>
                      <label>
                        日亏损熔断线（{adminEntity.currency}）
                        <input
                          aria-label="日亏损熔断线"
                          value={maxDailyLoss}
                          onChange={(e) =>
                            setMaxDailyLoss(e.currentTarget.value)
                          }
                        />
                      </label>
                      <label>
                        回撤熔断（bps）
                        <input
                          aria-label="回撤熔断"
                          value={maxDrawdownBps}
                          onChange={(e) =>
                            setMaxDrawdownBps(e.currentTarget.value)
                          }
                        />
                      </label>
                      <label>
                        行情最大时效（秒）
                        <input
                          aria-label="行情最大时效"
                          value={maxQuoteAgeSec}
                          onChange={(e) =>
                            setMaxQuoteAgeSec(e.currentTarget.value)
                          }
                        />
                      </label>
                      <label>
                        信号最大时效（秒）
                        <input
                          aria-label="信号最大时效"
                          value={maxSignalAgeSec}
                          onChange={(e) =>
                            setMaxSignalAgeSec(e.currentTarget.value)
                          }
                        />
                      </label>
                    </>
                  )}
                </div>

                {!candidateRiskSpec && (
                  <div className="ac-alert" role="alert">
                    风控输入无效。请填写标识、正整数版本、合法限额及非负整数笔数（最多
                    100 万）。行情与信号时效须为正数，最多 9 位小数，分别不超过
                    24 和 96 小时。
                  </div>
                )}
                {clientDominanceIssues.length > 0 && (
                  <div className="ac-alert" role="alert">
                    <strong>检测到父子风控支配约束违规：</strong>
                    <ul>
                      {clientDominanceIssues.map((issue) => (
                        <li key={issue}>{issue}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {controls && (
                  <BindingActions
                    {...controls}
                    level={bindTarget}
                    preserveRisk={preserveRisk}
                    profile={candidateRiskSpec}
                    allowSave={!clientDominanceIssues.length}
                    requested={requested}
                    paperVersion={paperVersion}
                    clearRequested={() => {
                      setRequested(undefined);
                      setSwitchChoice(undefined);
                    }}
                    switchInstead={(choice) => {
                      setSwitchChoice(choice);
                      setAdminTab('switch');
                    }}
                  />
                )}
              </div>
            )}
            {adminTab === 'mode' && controls && (
              <ExecutionModeControl {...controls} />
            )}
            {adminTab === 'switch' &&
              controls &&
              (adminSub ? (
                <StrategyHandoff
                  {...controls}
                  sub={adminSub}
                  detail={detailsByEntity[adminEntityId]}
                  requested={switchChoice ?? requested}
                />
              ) : (
                <p className="ac-note">请选择要交接策略的虚拟子账户。</p>
              ))}
          </section>

          <SubaccountAttributionPanel
            onDailyDenied={
              replay
                ? undefined
                : () => {
                    writing.current?.abort();
                    denyDaily(true);
                    queryClient.removeQueries({
                      queryKey: ['portfolio', 'web'],
                    });
                    recheckAdminSession();
                  }
            }
            entities={entities}
            detailsByEntity={detailsByEntity}
            failedDetails={failures}
            executionTargetBadge={`当前执行管理目标：${adminEntityId}${adminSubId ? ` / ${adminSubId}` : ''}`}
          />

          <SubaccountAuditLedgerPanel replay={replay} entities={entities} />
        </>
      )}
    </div>
  );
}
