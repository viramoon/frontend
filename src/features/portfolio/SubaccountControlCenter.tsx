import { SubaccountHoldings } from './HoldingUnits';
import { useSubaccountDetails } from '../../hooks/useSubaccountDetails';
import { SubaccountDetailErrors } from '../../components/SubaccountDetailErrors';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { readChannelPermit } from '../../api/channelPermit';
import { privateOptions, recheckAdminSession } from '../../api/adminWeb';
import { strategyVersions } from '../../api/generated/sdk.gen';
import type {
  EntityAccountView,
  StrategySwitchView,
  SubAccountBindingResponse,
} from '../../api/generated/types.gen';
import {
  createSubaccountIdempotencyKey,
  normalizeSubaccountError,
  readSubaccountEntityDetail,
  type TimedEntityDetail as EntityAccountDetail,
  readAccountStrategies,
  readSubaccountOverview,
  submitSubaccountAllocation,
  submitSubaccountBinding,
  submitSubaccountExecutionMode,
  submitSubaccountStrategySwitch,
  type SubaccountControlError,
} from '../../api/subaccountsWeb';
import { CausalLineageBar } from '../../components/CausalLineageBar';
import { BoundStrategyRefCapsule } from '../../components/BoundStrategyRefCapsule';
import { SymbolBadge } from '../../components/SymbolBadge';
import { DataState } from '../../components/TerminalStates';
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
  previewAllocationDraft,
  summarizeEntityCapitalTree,
} from '../../domain/subaccountAttribution';
import { usePaperBindings } from '../../hooks/usePaperBindings';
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

const DEFAULT_STRATEGY_DIGEST =
  'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';

function strategyIdentity(
  ref: string | null | undefined,
  digest: string | null | undefined,
  revision: number | undefined,
) {
  const parts = ref?.match(
    /^([a-z][a-z0-9_.-]{0,78})@v([A-Za-z0-9][A-Za-z0-9_.-]{0,31})$/,
  );
  if (
    !parts ||
    !digest ||
    !/^[0-9a-f]{64}$/.test(digest) ||
    !revision ||
    !Number.isInteger(revision) ||
    revision < 1 ||
    revision > 4294967295
  )
    return null;
  return {
    binding_revision: revision,
    new_strategy: {
      strategy_id: parts[1],
      strategy_version: parts[2],
      strategy_digest: digest,
    },
  };
}

type BindableStrategyOption = {
  key: string;
  kindLabel: string;
  strategyId: string;
  version: string;
  digest: string;
  title: string;
};

const SYNTHETIC_BINDABLE_STRATEGIES: readonly BindableStrategyOption[] = [
  {
    key: 'daily:momentum_orb@v2',
    kindLabel: '日线策略',
    strategyId: 'momentum_orb',
    version: 'v2',
    digest: DEFAULT_STRATEGY_DIGEST,
    title: '开盘区间动量日线',
  },
  {
    key: 'daily:breakout_v3@v3',
    kindLabel: '日线策略',
    strategyId: 'breakout_v3',
    version: 'v3',
    digest: 'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
    title: '波动收敛突破 v3',
  },
  {
    key: 'paper:orb_intraday@1.0.0',
    kindLabel: 'Paper 分钟',
    strategyId: 'orb_intraday',
    version: '1.0.0',
    digest: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
    title: 'Paper 分钟开盘突破',
  },
];

type AdminTab = 'allocate' | 'bind' | 'mode' | 'switch';

type PendingMutation = {
  label: string;
  targetAccountId: string;
  idempotencyKey: string;
  error: SubaccountControlError;
  readVerified: boolean;
  retry: (sameKey: string) => Promise<void>;
};

function EntityCard({
  entity,
  detail,
  replay = false,
  isAdminSelected,
  onSelectAdminTarget,
}: {
  entity: EntityAccountView;
  detail?: EntityAccountDetail;
  replay?: boolean;
  isAdminSelected: boolean;
  onSelectAdminTarget: (entityId: string, subId: string) => void;
}) {
  const tree = summarizeEntityCapitalTree(entity);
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
            to={`/portfolio/risk?view=preorder&account=${encodeURIComponent(entity.account_id)}`}
          >
            父子事前风控 ↗
          </Link>
        </div>
      </div>

      <dl className="ac-strip">
        <Indicator
          name="已核验本金"
          caption="父级唯一总本金（不与子账户重复相加）"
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

      <div className="ac-row ac-muted">
        <span>
          父级风控：
          {entity.risk_profile
            ? `${entity.risk_profile.risk_profile_id}@v${entity.risk_profile.version} (${entity.risk_profile.digest.slice(0, 12)})`
            : '未绑定'}
        </span>
        <span>
          资金树核验：
          {tree.capitalPartitionBalanced
            ? '逐分对齐（子账户分配 + 未分配留存 = 实体核验本金）'
            : `分配本金不一致，请核对。子账户分配合计 ${tree.childrenAllocatedSum} ${entity.currency}`}
        </span>
        {entity.environment === 'live' && (
          <span>
            Live 临时授权：
            {entity.live_authorized
              ? `有效（到期 ${
                  entity.live_grant_expires_ns
                    ? new Date(
                        Number(
                          BigInt(entity.live_grant_expires_ns) / 1_000_000n,
                        ),
                      ).toISOString()
                    : '短期'
                }）`
              : '未启用（只读行情网关隔离）'}
          </span>
        )}
      </div>

      {entity.block_reasons.length > 0 && (
        <p className="ac-muted">
          实体级阻断原因：{entity.block_reasons.join('、')}
        </p>
      )}

      {entity.active_fences.length > 0 && (
        <div className="ac-alert" role="status">
          生效停单围栏：
          {entity.active_fences
            .map(
              (f) =>
                `${f.scope} (${f.account_id}/${f.sub_account_id} · ${f.reason})`,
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
          <strong>
            external_unassigned（外部手工交易及未归属余额 · 单列隔离）
          </strong>
          <span className="ac-unit">
            对账状态：
            {entity.reconciliation.clean &&
            tree.capitalPartitionBalanced &&
            tree.bookBalancesMatch &&
            entity.reconciliation.invariant_holds
              ? '逐分闭合'
              : `待核查 (${entity.reconciliation.reason ?? '存在差异'})`}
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
                          digest={sub.strategy_digest}
                          strategyRef={sub.strategy_version_ref}
                          replay={replay}
                          accountId={entity.account_id}
                          subAccountId={sub.sub_account_id}
                        />{' '}
                        (rev {sub.binding_revision})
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
                    · {sub.switch_state}
                  </td>
                  <td>
                    {sub.block_reasons.length
                      ? sub.block_reasons.join('、')
                      : '无'}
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
                        to={`/portfolio/risk?view=preorder&account=${encodeURIComponent(entity.account_id)}&subaccount=${encodeURIComponent(sub.sub_account_id)}`}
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
          return (
            <div key={ent.account_id} className="ac-reconcile-block">
              <div className="ac-row">
                <strong>
                  {ent.account_id} ({ent.environment.toUpperCase()} ·{' '}
                  {ent.currency})
                </strong>
                <span className="ac-muted">
                  不变量核验：
                  {ent.reconciliation.invariant_holds ? '一致' : '不一致'} ·
                  账本洁净：{ent.reconciliation.clean ? '是' : '存在待核项'} ·
                  外部未归属现金 {ent.reconciliation.external_unassigned_cash}{' '}
                  {ent.currency}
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
                            @ {ord.limit_price}（状态 {ord.status}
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
                              : f.attribution_source}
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
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const session = useAdminSession();
  const hasStrategyResearch = Boolean(
    session?.products?.includes('strategy_research'),
  );

  const urlAccount = searchParams.get('account')?.trim() || '';
  const urlSubaccount = searchParams.get('subaccount')?.trim() || '';
  const urlTabRaw = searchParams.get('tab')?.trim() || '';
  const urlBindStrategy = searchParams.get('bind_strategy')?.trim() || '';
  const urlBindVersion = searchParams.get('bind_version')?.trim() || '';
  const urlBindDigest = searchParams.get('bind_digest')?.trim() || '';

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

  const canReadReceipts =
    !replay &&
    !session?.offline &&
    !session?.failed &&
    Boolean(session?.products?.includes('portfolio')) &&
    overviewQuery.isSuccess &&
    entities.length > 0;
  const accountStrategiesQuery = useQuery({
    queryKey: ['portfolio', 'web', 'account-strategies', session?.generation],
    queryFn: ({ signal }) => readAccountStrategies(signal),
    enabled: canReadReceipts,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: canReadReceipts ? 15_000 : false,
  });
  const catalog =
    canReadReceipts && accountStrategiesQuery.isSuccess
      ? accountStrategiesQuery.data
      : undefined;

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

  const canQueryStrategyCatalogs =
    !dailyDenied &&
    !replay &&
    hasStrategyResearch &&
    (adminTab === 'bind' || adminTab === 'switch');

  const dailyStrategiesQuery = useQuery({
    queryKey: ['portfolio', 'web', 'bindable-daily-strategies'],
    queryFn: async ({ signal }) => {
      const { data } = await strategyVersions({
        ...privateOptions,
        signal,
        query: { limit: 100 },
      });
      return data.items;
    },
    enabled: canQueryStrategyCatalogs,
    staleTime: 30_000,
    gcTime: 0,
    retry: false,
  });

  const paperStrategiesQuery = usePaperBindings(canQueryStrategyCatalogs);

  const bindableStrategies: readonly BindableStrategyOption[] = replay
    ? SYNTHETIC_BINDABLE_STRATEGIES
    : [
        ...(catalog?.strategies ?? []).map((item) => ({
          key:
            'approved:' +
            item.strategy_id +
            '@' +
            item.strategy_version +
            ':' +
            item.strategy_digest,
          kindLabel: '账户已核准 · ' + item.frequency,
          strategyId: item.strategy_id,
          version: item.strategy_version,
          digest: item.strategy_digest,
          title:
            item.title +
            ' · ' +
            item.instrument +
            ' · 依赖 ' +
            item.inputs.join('、'),
        })),
        ...(canQueryStrategyCatalogs
          ? (dailyStrategiesQuery.data ?? [])
          : []
        ).map((item) => ({
          key: `daily:${item.id}@${item.version}`,
          kindLabel: '日线策略',
          strategyId: item.id,
          version: item.version,
          digest: item.content_sha256,
          title: item.id,
        })),
        ...(canQueryStrategyCatalogs
          ? (paperStrategiesQuery.data ?? [])
          : []
        ).map((item) => ({
          key: `paper:${item.id}@${item.version}`,
          kindLabel: 'Paper 分钟',
          strategyId: item.id,
          version: item.version,
          digest: item.content_sha256,
          title: item.title || item.id,
        })),
      ];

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
  const [bindStrategyId, setBindStrategyId] = useState(
    () => urlBindStrategy || 'momentum_orb',
  );
  const [bindStrategyVersion, setBindStrategyVersion] = useState(
    () => urlBindVersion || 'v2',
  );
  const [bindStrategyDigest, setBindStrategyDigest] = useState(
    () => urlBindDigest || DEFAULT_STRATEGY_DIGEST,
  );
  const [bindingResult, setBindingReceipt] = useState<{
    draft: object;
    response: SubAccountBindingResponse;
  } | null>(null);

  // Form 3: Execution Mode & Live Grant Confirmation
  const [targetExecMode, setTargetExecMode] = useState<
    'disabled' | 'signal_only' | 'execution_enabled'
  >('disabled');
  const [liveGrantRef, setLiveGrantRef] = useState('');
  const [liveGrantOperator, setLiveGrantOperator] = useState('local_admin');
  const [liveGrantTtlMinutes, setLiveGrantTtlMinutes] = useState('60');
  const [liveGrantExpiresNsText, setLiveGrantExpiresNsText] = useState('');

  const managed =
    !replay &&
    window.location.protocol === 'https:' &&
    (adminEntity?.environment === 'live' ||
      adminEntity?.environment === 'paper');
  const permitQuery = useQuery({
    queryKey: [
      'portfolio',
      'web',
      'channel-permit',
      adminEntity?.environment,
      adminEntityId,
      adminSubId,
    ],
    queryFn: ({ signal }) =>
      readChannelPermit(adminEntity?.environment ?? '', adminEntityId, signal),
    enabled:
      managed && adminTab === 'mode' && targetExecMode === 'execution_enabled',
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchInterval: 10000,
  });
  const permit =
    permitQuery.isError || permitQuery.isPaused || permitQuery.isFetching
      ? null
      : permitQuery.data;

  // Form 4: Safe Strategy Switch FSM
  const [switchNewStrategyId, setSwitchNewStrategyId] = useState('');
  const [switchNewVersion, setSwitchNewVersion] = useState('');
  const [switchNewDigest, setSwitchNewDigest] = useState('');
  const revision = adminSub?.binding_revision;
  const active =
    adminSub?.switch_state === 'steady'
      ? strategyIdentity(
          adminSub.strategy_version_ref,
          adminSub.strategy_digest,
          revision,
        )
      : null;
  const begin =
    active &&
    !adminSub?.pending_strategy_ref &&
    !adminSub?.pending_strategy_digest
      ? strategyIdentity(
          switchNewStrategyId + '@v' + switchNewVersion,
          switchNewDigest,
          revision,
        )
      : null;
  const pending =
    adminSub &&
    ['pausing_old_binding', 'awaiting_handoff'].includes(adminSub.switch_state)
      ? strategyIdentity(
          adminSub.pending_strategy_ref,
          adminSub.pending_strategy_digest,
          revision,
        )
      : null;
  const [handoffMode, setHandoffMode] = useState<
    'retain_legacy' | 'transfer_to_new_binding'
  >('retain_legacy');
  const [switchSnapshot, setSwitchSnapshot] =
    useState<StrategySwitchView | null>(null);

  // Unified mutation feedback & 504 read-before-retry state
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<SubaccountControlError | null>(
    null,
  );
  const [pending504, setPending504] = useState<PendingMutation | null>(null);
  const [verifying504, setVerifying504] = useState(false);

  function chooseTarget(account: string, sub: string) {
    if (busyAction || pending504) return;
    setSelectedAdminEntity(account);
    setSelectedAdminSub(sub);
    setTargetExecMode('disabled');
    setLiveGrantRef('');
    setLiveGrantExpiresNsText('');
    setStatusMessage(null);
    setActionError(null);
    setBindingReceipt(null);
    setSwitchSnapshot(null);
    setSwitchNewStrategyId('');
    setSwitchNewVersion('');
    setSwitchNewDigest('');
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
    fn: (key: string) => Promise<void>,
    existingKey?: string,
  ) {
    if (pending504 && !existingKey) return;
    if (replay) {
      setStatusMessage(
        `合成回放模式仅演示界面交互，未发起真实写请求（${label}）。`,
      );
      return;
    }
    const key = existingKey ?? createSubaccountIdempotencyKey(prefix);
    setBusyAction(label);
    setActionError(null);
    setStatusMessage(null);
    try {
      await fn(key);
      setPending504(null);
      await refreshAll();
    } catch (err) {
      const norm = normalizeSubaccountError(err, {
        idempotencyKey: key,
        targetAccountId,
      });
      setActionError(norm);
      if (norm.isTimeoutReadBeforeRetry) {
        setPending504({
          label,
          targetAccountId,
          idempotencyKey: key,
          error: norm,
          readVerified: false,
          retry: (sameKey: string) =>
            runGuardedWrite(label, targetAccountId, prefix, fn, sameKey),
        });
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function verify504State() {
    if (!pending504) return;
    setVerifying504(true);
    try {
      await readSubaccountOverview();
      if (pending504.targetAccountId) {
        await readSubaccountEntityDetail(pending504.targetAccountId);
      }
      await refreshAll();
      setPending504({ ...pending504, readVerified: true });
      setStatusMessage(
        `已完成账户 ${pending504.targetAccountId} 最新状态回读核实；若变更尚未生效，可点击「以原幂等键对账重试」。`,
      );
    } catch (err) {
      setActionError(normalizeSubaccountError(err));
    } finally {
      setVerifying504(false);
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
  const candidateRiskSpec =
    riskProfileId.trim() &&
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
  // Changing the draft and then reverting it still requires a fresh receipt.
  const signature = JSON.stringify([
    adminEntityId,
    adminSubId,
    bindTarget,
    candidateRiskSpec,
    bindStrategyId,
    bindStrategyVersion,
    bindStrategyDigest,
    adminEntity?.verified_capital,
    adminEntity?.risk_profile?.digest,
    adminSub?.allocated_capital,
    adminSub?.binding_revision,
    adminSub?.risk_profile?.digest,
  ]);
  const draft = useMemo(() => ({ signature }), [signature]);
  const bindingReceipt =
    bindingResult?.draft === draft ? bindingResult.response : null;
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
  // Precheck values for execution_enabled confirmation card
  const precheckRiskProfile = adminSub
    ? adminSub.risk_profile
    : adminEntity?.risk_profile;
  const precheckCapital =
    adminSub?.allocated_capital ?? adminEntity?.verified_capital ?? '0';

  const safetyStep = pending504
    ? 4
    : statusMessage
      ? 3
      : clientDominanceIssues.length > 0 || bindingReceipt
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
              ? '当前会话无权读取虚拟子账户与执行状态（401/403）'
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
    <div className="ac-workspace" aria-label="多账户与虚拟子账户管控工作台">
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
          title: '实体本金不重复累加 & external_unassigned 隔离',
          detail: `${entities.length} 个实体账户 · 账本逐分核验`,
          to: replay
            ? '/portfolio?portfolio=replay&view=accounts'
            : '/portfolio?portfolio=accounts',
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
          to:
            '/portfolio/risk?view=preorder' +
            (adminEntityId
              ? '&account=' + encodeURIComponent(adminEntityId)
              : ''),
          links: [
            { label: '已登记策略库 ↗', to: '/strategies' },
            { label: '交易页执行状态栏 ↗', to: '/trading' },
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
          实盘必须核验本机短期临时授权引用。
          <br />
          3. <strong>五桶收益归因隔离</strong>：假设信号（
          <code>signal_hypothetical</code>
          ）绝不计入已实现盈亏；缺少佣金回报的仿真/外部成交显式标为「未知」。
        </p>
      </CausalLineageBar>

      {overview.state === 'disconnected' || entities.length === 0 ? (
        <div className="ac-panel">
          <DataState
            kind="empty"
            title="尚未接入可用实体账户或虚拟子账户"
            detail="启用受管 Paper 或只读核验的实体账户后，可在此分配虚拟子账户资金、配置父子双层事前风控并核对五桶收益归因。"
          />
          <div className="ac-row">
            <Link to="/settings/integrations">查看接口与数据源配置 ↗</Link>
            <Link to="/system">查看系统与源水位 ↗</Link>
            <Link to="/portfolio?portfolio=replay&view=subaccounts">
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
                <button type="button" onClick={() => void refreshAll()}>
                  刷新子账户与风控状态
                </button>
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
                detail={detailsByEntity[ent.account_id]}
                replay={replay}
                isAdminSelected={ent.account_id === adminEntityId}
                onSelectAdminTarget={chooseTarget}
              />
            ))}
          </div>

          {canReadReceipts && (
            <AccountStrategyReceipts
              entities={entities}
              catalog={catalog}
              asOf={accountStrategiesQuery.dataUpdatedAt}
              failed={accountStrategiesQuery.isError}
              refresh={() => void accountStrategiesQuery.refetch()}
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
            className="ac-panel"
            aria-label="管理员子账户分配、风控与委托控制"
          >
            <div className="ac-row">
              <div>
                <h3>管理员虚拟子账户分配、风控绑定与执行控制</h3>
                <p className="ac-muted">
                  当前执行管理目标：
                  <strong data-testid="active-execution-target">
                    {adminEntityId
                      ? adminEntityId +
                        (adminSubId ? ` / ${adminSubId}` : '（实体账户级）')
                      : '原目标不可用，请重新选择'}
                  </strong>{' '}
                  · 复用受信任管理员会话与 CSRF 校验，无需上传 JSON 或手工改文件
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
                <strong>② 父子支配核验</strong> · 子级严禁放宽父级约束
              </li>
              <li data-active={safetyStep === 3 || undefined}>
                <strong>③ 幂等确认</strong> · 默认关闭委托 / Live 独立临时授权
              </li>
              <li data-active={safetyStep === 4 || undefined}>
                <strong>④ 504 超时恢复</strong> · 先回读核实再原幂等键重试
              </li>
            </ol>

            {urlBindStrategy && (
              <p className="ac-note" role="status">
                已从投研策略页预填候选策略{' '}
                <code>
                  {bindStrategyId}@{bindStrategyVersion}
                </code>
                （仅预填绑定草稿，未修改运行状态、绝不自动开启委托）。
              </p>
            )}

            {pending504 && (
              <div className="ac-alert" role="alert">
                <strong>
                  504 写请求超时恢复（{pending504.label} ·
                  先回读核实再原键重试）
                </strong>
                <p>{pending504.error.message}</p>
                <p>
                  目标账户：<code>{pending504.targetAccountId}</code> ·
                  保留原幂等键：
                  <code>{pending504.idempotencyKey}</code>
                </p>
                <div className="ac-row">
                  <button
                    type="button"
                    disabled={verifying504}
                    onClick={() => void verify504State()}
                  >
                    {verifying504 ? '正在回读核实…' : '1. 先回读核实当前状态'}
                  </button>
                  <button
                    type="button"
                    className="ac-primary"
                    disabled={
                      !pending504.readVerified ||
                      busyAction !== null ||
                      pending504.targetAccountId !== adminEntityId
                    }
                    onClick={() =>
                      void pending504.retry(pending504.idempotencyKey)
                    }
                  >
                    2. 以原幂等键对账重试
                  </button>
                  <button type="button" onClick={() => setPending504(null)}>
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
                      <option value="fixed">定额分配（fixed）</option>
                      <option value="ratios">比例分配（ratios）</option>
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
                      最小舍入步进（quantum）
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
                    合并保留其余子账户既有分配（merge）
                  </label>
                </div>

                {allocPreview && (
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
                        · 新建子账户默认执行状态为「已关闭（execution_enabled =
                        false）」。
                      </>
                    ) : (
                      allocPreview.errorReason
                    )}
                  </div>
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
                        async (key) => {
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
                          );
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
                  <label>
                    风控配置标识（risk_profile_id）
                    <input
                      aria-label="风控配置标识"
                      value={riskProfileId}
                      onChange={(e) => setRiskProfileId(e.currentTarget.value)}
                    />
                  </label>
                  <label>
                    风控版本号
                    <input
                      aria-label="风控版本号"
                      value={riskVersion}
                      onChange={(e) => setRiskVersion(e.currentTarget.value)}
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
                      onChange={(e) => setMaxDailyBuy(e.currentTarget.value)}
                    />
                  </label>
                  <label>
                    日内最大委托笔数
                    <input
                      aria-label="日内最大委托笔数"
                      value={maxDailyOrders}
                      onChange={(e) => setMaxDailyOrders(e.currentTarget.value)}
                    />
                  </label>
                  <label>
                    日亏损熔断线（{adminEntity.currency}）
                    <input
                      aria-label="日亏损熔断线"
                      value={maxDailyLoss}
                      onChange={(e) => setMaxDailyLoss(e.currentTarget.value)}
                    />
                  </label>
                  <label>
                    回撤熔断（bps）
                    <input
                      aria-label="回撤熔断"
                      value={maxDrawdownBps}
                      onChange={(e) => setMaxDrawdownBps(e.currentTarget.value)}
                    />
                  </label>
                  <label>
                    行情最大时效（秒）
                    <input
                      aria-label="行情最大时效"
                      value={maxQuoteAgeSec}
                      onChange={(e) => setMaxQuoteAgeSec(e.currentTarget.value)}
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
                </div>

                {bindTarget === 'sub_account' && (
                  <>
                    <div className="ac-filters">
                      {replay ||
                      hasStrategyResearch ||
                      catalog?.strategies.length ? (
                        <label>
                          从已登记策略选择（自动带出版本与 64 位 SHA-256）
                          <select
                            aria-label="从已登记策略选择"
                            value={
                              bindableStrategies.find(
                                (item) =>
                                  item.strategyId === bindStrategyId &&
                                  item.version === bindStrategyVersion &&
                                  item.digest === bindStrategyDigest,
                              )?.key ?? ''
                            }
                            onChange={(e) => {
                              const picked = bindableStrategies.find(
                                (item) => item.key === e.currentTarget.value,
                              );
                              if (!picked) return;
                              setBindStrategyId(picked.strategyId);
                              setBindStrategyVersion(picked.version);
                              setBindStrategyDigest(picked.digest);
                            }}
                          >
                            <option value="">
                              {bindableStrategies.length > 0
                                ? '手动填写或选择已登记策略版本…'
                                : '正在读取或暂无已登记策略…'}
                            </option>
                            {bindableStrategies.map((item) => (
                              <option key={item.key} value={item.key}>
                                [{item.kindLabel}] {item.title} (
                                {item.strategyId}@{item.version} ·{' '}
                                {item.digest.slice(0, 12)})
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : null}
                      <label>
                        策略标识（strategy_id）
                        <input
                          aria-label="策略标识"
                          value={bindStrategyId}
                          onChange={(e) =>
                            setBindStrategyId(e.currentTarget.value)
                          }
                        />
                      </label>
                      <label>
                        策略版本（strategy_version）
                        <input
                          aria-label="策略版本"
                          value={bindStrategyVersion}
                          onChange={(e) =>
                            setBindStrategyVersion(e.currentTarget.value)
                          }
                        />
                      </label>
                    </div>
                    <details className="ac-advanced-digest" open>
                      <summary className="ac-muted">
                        锁定 64 位 SHA-256 摘要：
                        <code>{bindStrategyDigest.slice(0, 16)}…</code>
                        （高级：核对或覆盖完整摘要）
                      </summary>
                      <div className="ac-filters">
                        <label>
                          策略内容摘要（64位 SHA-256）
                          <input
                            aria-label="策略内容摘要"
                            value={bindStrategyDigest}
                            onChange={(e) =>
                              setBindStrategyDigest(e.currentTarget.value)
                            }
                          />
                        </label>
                      </div>
                    </details>
                  </>
                )}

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

                {bindingReceipt && (
                  <div
                    className={bindingReceipt.valid ? 'ac-note' : 'ac-alert'}
                    role={bindingReceipt.valid ? 'status' : 'alert'}
                  >
                    <strong>
                      绑定{bindingReceipt.applied ? '已生效' : '预检结果'}：
                      {bindingReceipt.valid ? '支配校验通过' : '存在约束违规'}
                    </strong>
                    {bindingReceipt.dominance_violations.length > 0 && (
                      <p>
                        父子支配违规：
                        {bindingReceipt.dominance_violations.join('；')}
                      </p>
                    )}
                    {bindingReceipt.state_breaches.length > 0 && (
                      <p>
                        现存仓位越界：{bindingReceipt.state_breaches.join('；')}
                      </p>
                    )}
                  </div>
                )}

                <div className="ac-row">
                  <button
                    type="button"
                    disabled={!candidateRiskSpec || busyAction !== null}
                    onClick={() =>
                      candidateRiskSpec &&
                      void runGuardedWrite(
                        '风控与策略预检',
                        adminEntity.account_id,
                        'bind-dry',
                        async (key) => {
                          setBindingReceipt(null);
                          const resp = await submitSubaccountBinding(
                            adminEntity.account_id,
                            {
                              target: bindTarget,
                              sub_account_id:
                                bindTarget === 'sub_account'
                                  ? adminSubId
                                  : null,
                              dry_run: true,
                              operator: 'web_admin',
                              risk_profile: candidateRiskSpec,
                              strategy:
                                bindTarget === 'sub_account' &&
                                bindStrategyId.trim()
                                  ? {
                                      strategy_id: bindStrategyId.trim(),
                                      strategy_version:
                                        bindStrategyVersion.trim(),
                                      strategy_digest:
                                        bindStrategyDigest.trim(),
                                    }
                                  : null,
                            },
                            key,
                          );
                          setBindingReceipt({ draft, response: resp });
                        },
                      )
                    }
                  >
                    预检校验（dry_run）
                  </button>
                  <button
                    type="button"
                    className="ac-primary"
                    disabled={
                      !candidateRiskSpec ||
                      busyAction !== null ||
                      (bindTarget === 'sub_account' && !adminSubId)
                    }
                    onClick={() =>
                      candidateRiskSpec &&
                      void runGuardedWrite(
                        '确认绑定风控与策略',
                        adminEntity.account_id,
                        'bind',
                        async (key) => {
                          setBindingReceipt(null);
                          const resp = await submitSubaccountBinding(
                            adminEntity.account_id,
                            {
                              target: bindTarget,
                              sub_account_id:
                                bindTarget === 'sub_account'
                                  ? adminSubId
                                  : null,
                              dry_run: false,
                              operator: 'web_admin',
                              risk_profile: candidateRiskSpec,
                              strategy:
                                bindTarget === 'sub_account' &&
                                bindStrategyId.trim()
                                  ? {
                                      strategy_id: bindStrategyId.trim(),
                                      strategy_version:
                                        bindStrategyVersion.trim(),
                                      strategy_digest:
                                        bindStrategyDigest.trim(),
                                    }
                                  : null,
                            },
                            key,
                          );
                          setBindingReceipt({ draft, response: resp });
                        },
                      )
                    }
                  >
                    确认保存绑定
                  </button>
                </div>
              </div>
            )}

            {adminTab === 'mode' && adminEntity && (
              <div
                className="ac-admin-box"
                role="region"
                aria-label="配置、信号与委托三分离控制"
              >
                <p className="ac-muted">
                  配置登记与策略绑定默认关闭委托（disabled /
                  signal_only）。开启委托（execution_enabled）必须核对下方自动生成的预检摘要并单次明确确认；Live
                  实盘额外核验本机预授权短期临时授权引用，严禁输入券商密码，重启绝不自动开启。
                </p>
                <div
                  className="ac-toggle"
                  role="group"
                  aria-label="目标执行模式"
                >
                  {(
                    [
                      ['disabled', '已关闭（disabled）'],
                      ['signal_only', '仅运行信号（signal_only）'],
                      ['execution_enabled', '开启委托（需核对预检摘要）'],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={targetExecMode === m}
                      onClick={() => setTargetExecMode(m)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {targetExecMode !== 'execution_enabled' ? (
                  <div className="ac-row">
                    <button
                      type="button"
                      className="ac-primary"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void runGuardedWrite(
                          `切换至${EXECUTION_MODE_LABELS_LOCAL[targetExecMode]}`,
                          adminEntity.account_id,
                          'mode',
                          async (key) => {
                            const receipt = await submitSubaccountExecutionMode(
                              adminEntity.account_id,
                              {
                                mode: targetExecMode,
                                sub_account_id: adminSubId || null,
                                operator: 'web_admin',
                                confirmation: null,
                                live_grant: null,
                              },
                              key,
                            );
                            const observed = adminSubId
                              ? receipt.sub_accounts.find(
                                  (sub) => sub.sub_account_id === adminSubId,
                                )
                              : receipt;
                            if (
                              receipt.account_id !== adminEntityId ||
                              receipt.environment !== adminEntity.environment ||
                              observed?.execution_enabled !== false ||
                              observed.execution_mode !== targetExecMode
                            ) {
                              setStatusMessage(
                                '尚未确认目标账户生效，请回读并核对风控，不要重复提交。',
                              );
                              return;
                            }
                            setStatusMessage(
                              `已将 ${adminEntity.account_id}${adminSubId ? ` / ${adminSubId}` : ''} 切换为 ${executionModeLabel(targetExecMode)}。`,
                            );
                          },
                        )
                      }
                    >
                      确认切换为{executionModeLabel(targetExecMode)}
                    </button>
                  </div>
                ) : (
                  <div
                    className="ac-precheck-card"
                    role="region"
                    aria-label="开启委托预检确认摘要卡"
                  >
                    <h4>开启委托前预检摘要确认卡</h4>
                    {!precheckRiskProfile ? (
                      <p className="ac-alert" role="alert">
                        当前目标尚未绑定版本化风控配置，无法开启委托；请先在「2.
                        策略与父子风控绑定」完成绑定。
                      </p>
                    ) : (
                      <>
                        <dl className="ac-detail-grid">
                          <Indicator name="目标交易环境">
                            {ENVIRONMENT_LABELS[adminEntity.environment] ??
                              adminEntity.environment}
                          </Indicator>
                          <Indicator name="脱敏实体账户别名">
                            {adminEntity.account_id}
                          </Indicator>
                          <Indicator name="目标虚拟子账户">
                            {adminSubId || '实体账户级'}
                          </Indicator>
                          <Indicator name="绑定策略版本">
                            {adminSub?.strategy_version_ref ?? '未绑定'}
                          </Indicator>
                          <Indicator name="核验/分配本金">
                            {precheckCapital} {adminEntity.currency}
                          </Indicator>
                          <Indicator name="生效风控版本与摘要">
                            {precheckRiskProfile.risk_profile_id}@v
                            {precheckRiskProfile.version} (
                            {precheckRiskProfile.digest.slice(0, 12)})
                          </Indicator>
                          <Indicator name="单笔 / 总敞口上限">
                            {precheckRiskProfile.max_order_notional} /{' '}
                            {precheckRiskProfile.max_gross_exposure}{' '}
                            {adminEntity.currency}
                          </Indicator>
                          <Indicator name="日亏损 / 回撤熔断">
                            {precheckRiskProfile.max_daily_loss}{' '}
                            {adminEntity.currency} /{' '}
                            {precheckRiskProfile.max_drawdown_bps} bps
                          </Indicator>
                        </dl>

                        {managed && (
                          <div className="ac-note">
                            <p>
                              {permit
                                ? `主机许可已核验 · ${adminEntityId}${permit.expiry ? ' · 到期 ' + permit.expiry : ''}`
                                : '尚未核实此通道与账户的主机许可。请在生产机双通道页面核对账户并单独确认授权。'}
                            </p>
                            <a href="/manage/production/">打开生产机授权</a>{' '}
                            <button
                              type="button"
                              onClick={() => {
                                void permitQuery.refetch();
                                void refreshAll();
                              }}
                            >
                              回读许可与执行状态
                            </button>
                            <p>
                              许可和预检仅是开启条件。实际执行以目标账户的委托模式及风控回读为准。
                            </p>
                          </div>
                        )}
                        {!managed && adminEntity.environment === 'live' && (
                          <div className="ac-filters">
                            <label>
                              本机临时实盘授权引用（live_grant_ref）
                              <input
                                aria-label="本机临时实盘授权引用"
                                value={liveGrantRef}
                                maxLength={79}
                                onChange={(e) =>
                                  setLiveGrantRef(e.currentTarget.value)
                                }
                                placeholder="如 grant-20261226-01（非券商密码）"
                              />
                            </label>
                            <label>
                              授权签发人（operator）
                              <input
                                aria-label="授权签发人"
                                value={liveGrantOperator}
                                maxLength={64}
                                onChange={(e) =>
                                  setLiveGrantOperator(e.currentTarget.value)
                                }
                              />
                            </label>
                            <label>
                              授权有效时长（分钟，≤ 480）
                              <input
                                aria-label="授权有效时长"
                                value={liveGrantTtlMinutes}
                                onChange={(e) =>
                                  setLiveGrantTtlMinutes(e.currentTarget.value)
                                }
                              />
                            </label>
                            <label>
                              上游签发到期纳秒（expires_ns，留空则按当前有效授权或时长核算）
                              <input
                                aria-label="上游签发到期纳秒"
                                value={liveGrantExpiresNsText}
                                onChange={(e) =>
                                  setLiveGrantExpiresNsText(
                                    e.currentTarget.value,
                                  )
                                }
                                placeholder={
                                  adminEntity.live_grant_expires_ns
                                    ? String(adminEntity.live_grant_expires_ns)
                                    : '如 1798290000000000000'
                                }
                              />
                            </label>
                          </div>
                        )}

                        <div className="ac-row">
                          <button
                            type="button"
                            className="ac-primary"
                            disabled={
                              busyAction !== null ||
                              Boolean(adminSub && !active) ||
                              (managed
                                ? !permit ||
                                  Boolean(pending504) ||
                                  (adminEntity.environment === 'live' &&
                                    !adminEntity.live_authorized)
                                : adminEntity.environment === 'live' &&
                                  !liveGrantRef.trim())
                            }
                            onClick={() =>
                              void runGuardedWrite(
                                '核对预检摘要开启委托',
                                adminEntity.account_id,
                                'arm',
                                async (key) => {
                                  if (adminSub && !active)
                                    throw new OperationError('invalid');
                                  if (
                                    managed &&
                                    (!permit ||
                                      (permit.expiry &&
                                        Date.parse(permit.expiry) <=
                                          Date.now()))
                                  ) {
                                    void permitQuery.refetch();
                                    throw new OperationError('forbidden');
                                  }
                                  const ttlMin = Math.min(
                                    480,
                                    Math.max(
                                      1,
                                      Number.parseInt(
                                        liveGrantTtlMinutes,
                                        10,
                                      ) || 60,
                                    ),
                                  );
                                  const ttlNs = ttlMin * 60 * 1_000_000_000;
                                  const explicitExpires =
                                    liveGrantExpiresNsText.trim()
                                      ? Number(liveGrantExpiresNsText.trim())
                                      : adminEntity.live_grant_expires_ns;
                                  const nowNs = Date.now() * 1_000_000;
                                  const expiresNs =
                                    adminEntity.environment === 'live'
                                      ? (explicitExpires ?? nowNs + ttlNs)
                                      : null;
                                  const issuedNs =
                                    expiresNs !== null
                                      ? expiresNs - ttlNs
                                      : nowNs;

                                  const receipt =
                                    await submitSubaccountExecutionMode(
                                      adminEntity.account_id,
                                      {
                                        mode: 'execution_enabled',
                                        sub_account_id: adminSubId || null,
                                        operator: 'web_admin',
                                        confirmation: {
                                          environment: adminEntity.environment,
                                          masked_account_id:
                                            adminEntity.account_id,
                                          sub_account_id: adminSubId || null,
                                          ...(adminSub && active
                                            ? {
                                                strategy_version_ref:
                                                  adminSub.strategy_version_ref,
                                                strategy_digest:
                                                  active.new_strategy
                                                    .strategy_digest,
                                                binding_revision:
                                                  active.binding_revision,
                                              }
                                            : {}),
                                          capital: precheckCapital,
                                          risk_limits_digest:
                                            precheckRiskProfile.digest,
                                          max_order_notional:
                                            precheckRiskProfile.max_order_notional,
                                          max_gross_exposure:
                                            precheckRiskProfile.max_gross_exposure,
                                          max_daily_loss:
                                            precheckRiskProfile.max_daily_loss,
                                          max_drawdown_bps:
                                            precheckRiskProfile.max_drawdown_bps,
                                          live_grant_ref:
                                            adminEntity.environment === 'live'
                                              ? managed
                                                ? (permit?.reference ?? null)
                                                : liveGrantRef.trim()
                                              : null,
                                          expires_ns: managed
                                            ? null
                                            : expiresNs,
                                        },
                                        live_grant:
                                          !managed &&
                                          adminEntity.environment === 'live'
                                            ? {
                                                operator:
                                                  liveGrantOperator.trim() ||
                                                  'local_admin',
                                                issued_ns: issuedNs,
                                                ttl_ns: ttlNs,
                                              }
                                            : null,
                                      },
                                      key,
                                    );
                                  if (managed) {
                                    const verified = adminSubId
                                      ? receipt.sub_accounts.find(
                                          (item) =>
                                            item.sub_account_id === adminSubId,
                                        )
                                      : receipt;
                                    const enabled =
                                      receipt.account_id === adminEntityId &&
                                      receipt.environment ===
                                        adminEntity.environment &&
                                      verified?.execution_enabled &&
                                      verified.execution_mode ===
                                        'execution_enabled' &&
                                      (receipt.environment !== 'live' ||
                                        receipt.live_authorized);
                                    setStatusMessage(
                                      enabled
                                        ? '执行端已确认所选目标开启。'
                                        : '尚未确认目标账户生效，请回读并核对风控，不要重复提交。',
                                    );
                                    return;
                                  }
                                  setStatusMessage(
                                    `已核对预检摘要并开启 ${adminEntity.account_id}${adminSubId ? ` / ${adminSubId}` : ''} 委托模式。`,
                                  );
                                },
                              )
                            }
                          >
                            核对预检摘要并确认开启委托
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {adminTab === 'switch' && adminEntity && (
              <div
                className="ac-admin-box"
                role="region"
                aria-label="安全策略切换向导"
              >
                <p className="ac-muted">
                  安全切换顺序：第一步先暂停旧绑定新单（begin），核查在途未结委托、残余持仓与保留中的当日风控占用（不静默平仓、不重置当日风控配额）；在途单结清后，显式选择旧仓处理方式完成交接（complete），交接后自动落入「仅运行信号」。
                </p>
                <div className="ac-filters">
                  {replay ||
                  hasStrategyResearch ||
                  catalog?.strategies.length ? (
                    <label>
                      从已登记新策略选择（自动带出版本与 64 位 SHA-256）
                      <select
                        aria-label="从已登记新策略选择"
                        value={
                          bindableStrategies.find(
                            (item) =>
                              item.strategyId === switchNewStrategyId &&
                              item.version === switchNewVersion &&
                              item.digest === switchNewDigest,
                          )?.key ?? ''
                        }
                        onChange={(e) => {
                          const picked = bindableStrategies.find(
                            (item) => item.key === e.currentTarget.value,
                          );
                          if (!picked) return;
                          setSwitchNewStrategyId(picked.strategyId);
                          setSwitchNewVersion(picked.version);
                          setSwitchNewDigest(picked.digest);
                        }}
                      >
                        <option value="">
                          {bindableStrategies.length > 0
                            ? '手动填写或选择已登记策略版本…'
                            : '正在读取或暂无已登记策略…'}
                        </option>
                        {bindableStrategies.map((item) => (
                          <option key={item.key} value={item.key}>
                            [{item.kindLabel}] {item.title} ({item.strategyId}@
                            {item.version} · {item.digest.slice(0, 12)})
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  <label>
                    新策略标识
                    <input
                      aria-label="新策略标识"
                      value={switchNewStrategyId}
                      onChange={(e) =>
                        setSwitchNewStrategyId(e.currentTarget.value)
                      }
                    />
                  </label>
                  <label>
                    新策略版本
                    <input
                      aria-label="新策略版本"
                      value={switchNewVersion}
                      onChange={(e) =>
                        setSwitchNewVersion(e.currentTarget.value)
                      }
                    />
                  </label>
                </div>
                <details className="ac-advanced-digest" open>
                  <summary className="ac-muted">
                    锁定新策略 64 位 SHA-256 摘要：
                    <code>{switchNewDigest.slice(0, 16)}…</code>
                    （高级：核对或覆盖完整摘要）
                  </summary>
                  <div className="ac-filters">
                    <label>
                      新策略摘要（64位 SHA-256）
                      <input
                        aria-label="新策略摘要"
                        value={switchNewDigest}
                        onChange={(e) =>
                          setSwitchNewDigest(e.currentTarget.value)
                        }
                      />
                    </label>
                  </div>
                </details>

                <div
                  className="ac-filters"
                  role="radiogroup"
                  aria-label="残余持仓交接方式"
                >
                  <label className="ac-check-inline">
                    <input
                      type="radio"
                      name="handoff_mode"
                      checked={handoffMode === 'retain_legacy'}
                      onChange={() => setHandoffMode('retain_legacy')}
                    />
                    保留原归属（retain_legacy：旧仓隔离保留，不混入新策略开仓）
                  </label>
                  <label className="ac-check-inline">
                    <input
                      type="radio"
                      name="handoff_mode"
                      checked={handoffMode === 'transfer_to_new_binding'}
                      onChange={() => setHandoffMode('transfer_to_new_binding')}
                    />
                    显式交接转移（transfer_to_new_binding：移交新策略统一管理）
                  </label>
                </div>

                {switchSnapshot && (
                  <div
                    className="ac-precheck-card"
                    role="region"
                    aria-label="策略切换在途与残余仓位检查摘要"
                  >
                    <strong>
                      切换状态：{switchSnapshot.switch_state} · 执行状态：
                      {executionModeLabel(
                        switchSnapshot.execution_mode,
                        switchSnapshot.execution_enabled,
                      )}{' '}
                      · 绑定修订号 rev {switchSnapshot.binding_revision}
                    </strong>
                    <p className="ac-muted">
                      在途未结订单：{switchSnapshot.in_flight_orders.length} 笔
                      · 残余持仓：
                      {Object.entries(switchSnapshot.residual_positions)
                        .map(([s, q]) => `${s}:${q}`)
                        .join(', ') || '无'}{' '}
                      · 当日已用风控预算（保留不重置）：
                      {switchSnapshot.daily_orders_used} 笔 /{' '}
                      {switchSnapshot.daily_buy_notional_used}{' '}
                      {adminEntity.currency}
                    </p>
                  </div>
                )}

                <div className="ac-row">
                  <button
                    type="button"
                    disabled={busyAction !== null || !begin}
                    onClick={() =>
                      void runGuardedWrite(
                        '暂停旧绑定新单',
                        adminEntity.account_id,
                        'sw-begin',
                        async (key) => {
                          if (!begin) throw new OperationError('invalid');
                          const snap = await submitSubaccountStrategySwitch(
                            adminEntity.account_id,
                            {
                              sub_account_id: adminSubId,
                              action: 'begin',
                              operator: 'web_admin',
                              ...begin,
                              handoff_mode: null,
                            },
                            key,
                          );
                          setSwitchSnapshot(snap);
                          setStatusMessage(
                            `已暂停 ${adminSubId} 旧策略新增委托，请核对在途单与残余持仓后确认交接。`,
                          );
                        },
                      )
                    }
                  >
                    1. 暂停旧绑定新单并检查仓位（begin）
                  </button>
                  <button
                    type="button"
                    className="ac-primary"
                    disabled={busyAction !== null || !pending}
                    onClick={() =>
                      void runGuardedWrite(
                        '完成策略交接',
                        adminEntity.account_id,
                        'sw-complete',
                        async (key) => {
                          if (!pending) throw new OperationError('invalid');
                          const snap = await submitSubaccountStrategySwitch(
                            adminEntity.account_id,
                            {
                              sub_account_id: adminSubId,
                              action: 'complete',
                              operator: 'web_admin',
                              handoff_mode: handoffMode,
                              ...pending,
                            },
                            key,
                          );
                          setSwitchSnapshot(snap);
                          setStatusMessage(
                            `已完成 ${adminSubId} 策略交接（${handoffMode}），当前处于仅运行信号模式。`,
                          );
                        },
                      )
                    }
                  >
                    2. 确认交接并切入仅运行信号（complete）
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null || !pending}
                    onClick={() =>
                      void runGuardedWrite(
                        '中止策略切换',
                        adminEntity.account_id,
                        'sw-abort',
                        async (key) => {
                          if (!pending) throw new OperationError('invalid');
                          const snap = await submitSubaccountStrategySwitch(
                            adminEntity.account_id,
                            {
                              sub_account_id: adminSubId,
                              action: 'abort',
                              operator: 'web_admin',
                              handoff_mode: null,
                              ...pending,
                            },
                            key,
                          );
                          setSwitchSnapshot(snap);
                          setStatusMessage(`已中止 ${adminSubId} 策略切换。`);
                        },
                      )
                    }
                  >
                    中止切换（abort）
                  </button>
                </div>
              </div>
            )}
          </section>

          <SubaccountAttributionPanel
            onDailyDenied={
              replay
                ? undefined
                : () => {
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

const EXECUTION_MODE_LABELS_LOCAL: Record<string, string> = {
  disabled: '已关闭',
  signal_only: '仅运行信号',
  execution_enabled: '已开启委托',
};
