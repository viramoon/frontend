import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  EntityAccountDetailWithValuation,
  EntityAccountViewWithValuation,
  SubAccountOverviewWithValuation,
} from '../api/subaccountsWeb';
import { AppRoutes } from '../app/routes/AppRoutes';
import {
  aggregateEntityCohorts,
  previewAllocationDraft,
  summarizeBrokerValuation,
  summarizeEntityCapitalTree,
  summarizeEntityReconciliation,
  summarizeInitialFunding,
} from '../domain/subaccountAttribution';
import { SubaccountControlCenter } from '../features/portfolio/SubaccountControlCenter';
import {
  confirmationFor,
  executionBlock,
} from '../features/portfolio/accountControl';
import {
  syntheticSubaccountDetails,
  syntheticSubaccountOverview,
} from '../features/portfolio/subaccountSyntheticData';

let queryClient: QueryClient;

function makeMarginLiveEntity(
  overrides: Partial<EntityAccountViewWithValuation> = {},
): EntityAccountViewWithValuation {
  const base = structuredClone(syntheticSubaccountOverview.entities[1]);
  return {
    ...base,
    account_id: 'live-margin-ro',
    environment: 'live',
    currency: 'USD',
    connection: {
      venue: 'ibkr',
      state: 'connected_read_only',
      read_only_market_gateway: true,
      preflight_passed: false,
      preflight_digest: null,
      last_heartbeat_ns: 1_798_286_399_000_000_000,
    },
    verified_capital: '0',
    allocated_capital: '0',
    unallocated_cash: '0',
    entity_cash: '0',
    reserved_cash: '0',
    cost_basis: '0',
    equity: null,
    equity_peak: '0',
    realized_pnl: '0',
    unrealized_pnl: null,
    fees_paid: '0',
    execution_mode: 'disabled',
    execution_enabled: false,
    live_authorized: false,
    live_grant_expires_ns: null,
    block_reasons: ['initial_funding_unverified', 'live_grant_not_armed'],
    sub_accounts: [],
    reconciliation: {
      clean: false,
      invariant_holds: true,
      external_quarantined: false,
      quarantined_symbols: [],
      external_unassigned_cash: '0',
      external_unassigned_cost_basis: '0',
      external_unassigned_positions: {},
      reason: 'initial_funding_unverified',
      internal_tree_status: 'zero_capital_placeholder',
      broker_reconciled: false,
      broker_status: 'unverified_funding',
    },
    broker_valuation: {
      freshness: 'fresh',
      complete: true,
      missing_fields: [],
      account_type: 'margin',
      base_currency: 'USD',
      as_of_ms: 1_798_286_400_000,
      max_age_ms: 60_000,
      net_liquidation: '125430.55',
      cash_balance: '-18200.10',
      settled_cash: '-18200.10',
      available_funds: '42100.00',
      excess_liquidity: '38900.25',
      unrealized_pnl: '6420.30',
      position_count: 4,
      open_order_count: 0,
    },
    initial_funding: {
      status: 'unverified',
      verified: false,
      reason: 'account_type_not_cash',
      message: 'Margin account does not satisfy USD cash initial funding rule',
    },
    ...overrides,
  };
}

function makeDetail(
  entity: EntityAccountViewWithValuation,
): EntityAccountDetailWithValuation {
  const base = structuredClone(syntheticSubaccountDetails['live-main']);
  return {
    ...base,
    entity,
    open_orders: [],
    active_reservations: [],
    recent_fills: [],
    risk_block_history: [],
  };
}

function stubAdminFetch(
  overview: SubAccountOverviewWithValuation,
  details: Record<string, EntityAccountDetailWithValuation>,
) {
  const calls: Array<{ method: string; pathname: string }> = [];
  const fetchMock = vi.fn(async (req: Request) => {
    const u = new URL(req.url);
    calls.push({ method: req.method, pathname: u.pathname });
    if (u.pathname === '/api/v1/me/capabilities') {
      return Response.json({
        subject: 'admin',
        products: ['portfolio'],
        csrf_token: 'csrf-margin-test',
      });
    }
    if (u.pathname === '/api/v1/accounts/subaccounts') {
      return Response.json(overview);
    }
    if (u.pathname.startsWith('/api/v1/accounts/subaccounts/')) {
      const id = decodeURIComponent(u.pathname.split('/')[5] ?? '');
      const detail = details[id];
      return detail
        ? Response.json(detail)
        : Response.json(
            { error: { code: 'not_found', message: 'not found' } },
            { status: 404 },
          );
    }
    if (u.pathname === '/api/v1/strategy-lab/account-strategies') {
      return Response.json({
        schema: 'account-strategies.v1',
        as_of_ms: overview.generated_ms,
        strategies: [],
        receipts: [],
      });
    }
    return Response.json(
      { error: { code: 'unhandled', message: u.pathname } },
      { status: 404 },
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

function renderControlCenter() {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/portfolio?portfolio=subaccounts']}>
        <SubaccountControlCenter />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  queryClient?.clear();
  vi.unstubAllGlobals();
});

describe('broker valuation, initial funding & dual reconciliation domain helpers', () => {
  it('preserves exact decimal precision for Margin positive NetLiquidation & negative cash without inflating verified_capital', () => {
    const margin = makeMarginLiveEntity({
      broker_valuation: {
        freshness: 'fresh',
        complete: true,
        missing_fields: [],
        account_type: 'margin',
        base_currency: 'USD',
        as_of_ms: 1_798_286_400_000,
        max_age_ms: 60_000,
        net_liquidation: '9007199254740993.000000000000000001',
        cash_balance: '-18200.10',
        settled_cash: '-18200.10',
        available_funds: '42100.00',
        excess_liquidity: '38900.25',
        unrealized_pnl: '6420.30',
        position_count: 4,
        open_order_count: 0,
      },
    });
    const paper = syntheticSubaccountOverview.entities[0];

    const valuation = summarizeBrokerValuation(margin.broker_valuation);
    expect(valuation.freshness).toBe('fresh');
    expect(valuation.freshnessLabel).toBe('新鲜');
    expect(valuation.accountType).toBe('margin');
    expect(valuation.netLiquidation.text).toBe(
      '9007199254740993.000000000000000001',
    );
    expect(valuation.netLiquidation.sign).toBe(1);
    expect(valuation.cashBalance.text).toBe('-18200.10');
    expect(valuation.cashBalance.isNegative).toBe(true);
    expect(valuation.availableFunds.text).toBe('42100.00');
    expect(valuation.excessLiquidity.text).toBe('38900.25');

    const funding = summarizeInitialFunding(margin);
    expect(funding.verified).toBe(false);
    expect(funding.statusLabel).toBe('待核验');
    expect(funding.reasonCode).toBe('account_type_not_cash');
    expect(funding.reasonLabel).toContain('保证金（Margin）');

    const tree = summarizeEntityCapitalTree(margin);
    expect(tree.canonicalVerifiedCapital).toBe('0');
    expect(tree.capitalPartitionBalanced).toBe(true);

    const recon = summarizeEntityReconciliation(margin, tree);
    expect(recon.internalTree.status).toBe('zero_capital_placeholder');
    expect(recon.internalTree.label).toBe('零本金占位（内部账本守恒）');
    expect(recon.broker.status).toBe('unverified_funding');
    expect(recon.broker.reconciled).toBe(false);
    expect(recon.broker.label).toBe('待核验初始资金，未与券商完成执行对账');

    // Cohorts and allocation preview strictly use verified_capital ("0"), never NetLiquidation/AvailableFunds
    const cohorts = aggregateEntityCohorts([paper, margin]);
    expect(cohorts).toEqual([
      expect.objectContaining({ key: 'paper/USD', verifiedCapital: '100000' }),
      expect.objectContaining({ key: 'live/USD', verifiedCapital: '0' }),
    ]);

    const draft = previewAllocationDraft(margin.verified_capital, 'fixed', [
      { subAccountId: 'sub-margin-try', value: '100.00' },
    ]);
    expect(draft.valid).toBe(false);
    expect(draft.overAllocatedBy).toBe('100');

    // Execution remains blocked even with positive NetLiquidation
    const catalog = {
      schema: 'account-strategies.v1' as const,
      receipts: [],
      strategies: [],
    };
    expect(executionBlock(margin, undefined, catalog)).toContain(
      '初始资金尚未核验',
    );
    expect(() =>
      confirmationFor(margin, undefined, catalog, 'grant-1'),
    ).toThrow();
  });

  it('distinguishes negative NetLiquidation, missing, stale, incomplete, and genuine zero values', () => {
    const negative = summarizeBrokerValuation({
      freshness: 'fresh',
      complete: true,
      missing_fields: [],
      account_type: 'margin',
      base_currency: 'USD',
      as_of_ms: 1_798_286_400_000,
      max_age_ms: 60_000,
      net_liquidation: '-520.25',
      cash_balance: '-1200.00',
      settled_cash: '-1200.00',
      available_funds: '0',
      excess_liquidity: '-50.10',
      unrealized_pnl: '-800.00',
      position_count: 1,
      open_order_count: 0,
    });
    expect(negative.netLiquidation).toMatchObject({
      text: '-520.25',
      sign: -1,
      isNegative: true,
      isZero: false,
      state: 'fresh',
    });

    const missing = summarizeBrokerValuation({
      freshness: 'missing',
      complete: false,
      missing_fields: ['net_liquidation', 'cash_balance'],
      account_type: null,
      base_currency: null,
      as_of_ms: null,
      max_age_ms: 60_000,
      net_liquidation: null,
      cash_balance: null,
      settled_cash: null,
      available_funds: null,
      excess_liquidity: null,
      unrealized_pnl: null,
      position_count: null,
      open_order_count: null,
    });
    expect(missing.freshness).toBe('missing');
    expect(missing.netLiquidation.text).toBeNull();
    expect(missing.netLiquidation.isZero).toBe(false);
    expect(missing.baseCurrencyText).toBe('缺失');
    expect(missing.missingFields.map((f) => f.key)).toEqual([
      'net_liquidation',
      'cash_balance',
    ]);

    const stale = summarizeBrokerValuation({
      freshness: 'stale',
      complete: false,
      missing_fields: ['settled_cash', 'excess_liquidity'],
      account_type: 'margin',
      base_currency: 'USD',
      as_of_ms: 1_798_280_000_000,
      max_age_ms: 60_000,
      net_liquidation: '80000.00',
      cash_balance: '10000.00',
      settled_cash: null,
      available_funds: '10000.00',
      excess_liquidity: null,
      unrealized_pnl: '0.00',
      position_count: 2,
      open_order_count: 0,
    });
    expect(stale.freshness).toBe('stale');
    expect(stale.freshnessLabel).toBe('已过期');
    expect(stale.netLiquidation).toMatchObject({
      text: '80000.00',
      state: 'stale',
      isZero: false,
    });
    expect(stale.settledCash.text).toBeNull();
    expect(stale.excessLiquidity.text).toBeNull();

    const realZero = summarizeBrokerValuation({
      freshness: 'fresh',
      complete: true,
      missing_fields: [],
      account_type: 'cash',
      base_currency: 'USD',
      as_of_ms: 1_798_286_400_000,
      max_age_ms: 60_000,
      net_liquidation: '0',
      cash_balance: '0',
      settled_cash: '0',
      available_funds: '0',
      excess_liquidity: '0',
      unrealized_pnl: '0',
      position_count: 0,
      open_order_count: 0,
    });
    expect(realZero.netLiquidation).toMatchObject({
      text: '0',
      sign: 0,
      isZero: true,
      isNegative: false,
      state: 'fresh',
    });
  });

  it('supports backward compatibility with legacy entities lacking optional valuation fields', () => {
    const legacy = structuredClone(syntheticSubaccountOverview.entities[1]);
    delete legacy.broker_valuation;
    delete legacy.initial_funding;
    delete legacy.reconciliation.internal_tree_status;
    delete legacy.reconciliation.broker_reconciled;
    delete legacy.reconciliation.broker_status;

    const val = summarizeBrokerValuation(legacy.broker_valuation);
    expect(val.freshness).toBe('missing');
    expect(val.netLiquidation.text).toBeNull();

    const funding = summarizeInitialFunding(legacy);
    expect(funding.verified).toBe(true);

    const recon = summarizeEntityReconciliation(legacy);
    expect(recon.internalTree.status).toBe('balanced');
    expect(recon.broker.status).toBe('reconciled');
    expect(recon.broker.reconciled).toBe(true);
  });
});

describe('SubaccountControlCenter broker valuation, initial funding & dual reconciliation UI', () => {
  it('renders Margin Live read-only valuation, negative cash, unverified reason, dual reconciliation, and isolates Paper Cash verified account', async () => {
    const paperCash = structuredClone(syntheticSubaccountOverview.entities[0]);
    const marginLive = makeMarginLiveEntity();
    const overview: SubAccountOverviewWithValuation = {
      state: 'ready',
      generated_ms: 1_798_286_400_000,
      global_fence: null,
      entities: [paperCash, marginLive],
    };
    stubAdminFetch(overview, {
      'paper-core': makeDetail(paperCash),
      'live-margin-ro': makeDetail(marginLive),
    });

    renderControlCenter();

    const liveCard = await screen.findByRole('article', {
      name: '实体账户 live-margin-ro',
    });
    const paperCard = screen.getByRole('article', {
      name: '实体账户 paper-core',
    });

    // Live Margin broker read-only valuation section
    const liveValuation = within(liveCard).getByRole('region', {
      name: 'live-margin-ro 券商只读估值与流动性',
    });
    expect(liveValuation).toHaveTextContent('保证金账户（Margin）');
    expect(liveValuation).toHaveTextContent('基币：USD');
    expect(liveValuation).toHaveTextContent('新鲜度：新鲜');
    expect(liveValuation).toHaveTextContent('UTC');
    expect(liveValuation).toHaveTextContent('本地');
    expect(liveValuation).toHaveTextContent('125430.55 USD');
    expect(liveValuation).toHaveTextContent('-18200.10 USD');
    expect(liveValuation).toHaveTextContent('42100.00 USD');
    expect(liveValuation).toHaveTextContent('38900.25 USD');
    expect(liveValuation).toHaveTextContent('+6420.30 USD');
    expect(liveValuation).toHaveTextContent('券商持仓：4 笔');
    const negCashEl = within(liveValuation).getAllByText('-18200.10 USD')[0];
    expect(negCashEl).toHaveAttribute('data-sign', '-1');

    // Initial funding unverified with Margin-specific reason
    const liveFunding = within(liveCard).getByRole('region', {
      name: 'live-margin-ro 初始资金核验状态',
    });
    expect(liveFunding).toHaveTextContent('待核验');
    expect(liveFunding).not.toHaveTextContent('account_type_not_cash');
    expect(liveFunding).toHaveTextContent(
      '保证金（Margin）账户不符合美元现金建账条件',
    );

    // Dual reconciliation clearly separates zero-capital placeholder vs broker unverified funding
    const liveRecon = within(liveCard).getByRole('region', {
      name: 'live-margin-ro 内部资金树与券商对账状态',
    });
    expect(liveRecon).toHaveTextContent('零本金占位（内部账本守恒）');
    expect(liveRecon).toHaveTextContent('待核验初始资金，未与券商完成执行对账');
    expect(liveRecon).not.toHaveTextContent('已与券商对账');

    // Live cohort stays 0 USD (read-only NetLiquidation never leaks into verified_capital!)
    const liveCohort = screen.getByRole('region', { name: 'live USD 汇总' });
    expect(liveCohort).toHaveTextContent('0 USD');
    expect(liveCohort).not.toHaveTextContent('125430.55');

    // Paper Cash verified account stays completely isolated and reconciled
    const paperCohort = screen.getByRole('region', { name: 'paper USD 汇总' });
    expect(paperCohort).toHaveTextContent('100000 USD');
    const paperFunding = within(paperCard).getByRole('region', {
      name: 'paper-core 初始资金核验状态',
    });
    expect(paperFunding).toHaveTextContent('已核验');
    const paperRecon = within(paperCard).getByRole('region', {
      name: 'paper-core 内部资金树与券商对账状态',
    });
    expect(paperRecon).toHaveTextContent('内部资金树平衡');
    expect(paperRecon).toHaveTextContent('已与券商对账');

    // Selecting Margin Live in admin panel keeps allocation cap at 0 and blocks execution
    fireEvent.change(screen.getByLabelText('管理目标实体账户'), {
      target: { value: 'live-margin-ro' },
    });
    fireEvent.change(screen.getByLabelText('分配数值'), {
      target: { value: '100.00' },
    });
    expect(screen.getByText(/超额分配 100/)).toBeVisible();

    fireEvent.click(
      screen.getByRole('button', { name: '3. 配置 / 信号 / 委托三分离控制' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: '开启委托（需核对预检摘要）' }),
    );
    expect(screen.getByText(/初始资金尚未核验，不能开启委托/)).toBeVisible();
    expect(
      screen.getByRole('button', { name: '核对预检摘要并确认开启委托' }),
    ).toBeDisabled();
  });

  it('renders negative NetLiquidation, missing snapshot, stale incomplete snapshot, and genuine zero distinctly', async () => {
    const negEntity = makeMarginLiveEntity({
      account_id: 'live-neg-nlv',
      broker_valuation: {
        freshness: 'fresh',
        complete: true,
        missing_fields: [],
        account_type: 'margin',
        base_currency: 'USD',
        as_of_ms: 1_798_286_400_000,
        max_age_ms: 60_000,
        net_liquidation: '-520.25',
        cash_balance: '-900.00',
        settled_cash: '-900.00',
        available_funds: '-100.00',
        excess_liquidity: '-50.00',
        unrealized_pnl: '-420.25',
        position_count: 1,
        open_order_count: 0,
      },
    });
    const missingEntity = makeMarginLiveEntity({
      account_id: 'live-missing-snap',
      broker_valuation: {
        freshness: 'missing',
        complete: false,
        missing_fields: ['net_liquidation', 'cash_balance'],
        account_type: null,
        base_currency: null,
        as_of_ms: null,
        max_age_ms: 60_000,
        net_liquidation: null,
        cash_balance: null,
        settled_cash: null,
        available_funds: null,
        excess_liquidity: null,
        unrealized_pnl: null,
        position_count: null,
        open_order_count: null,
      },
      initial_funding: {
        status: 'unverified',
        verified: false,
        reason: 'snapshot_missing',
        message: 'Waiting for initial IBKR account snapshot',
      },
      reconciliation: {
        clean: false,
        invariant_holds: true,
        external_quarantined: false,
        quarantined_symbols: [],
        external_unassigned_cash: '0',
        external_unassigned_cost_basis: '0',
        external_unassigned_positions: {},
        reason: 'snapshot_missing',
        internal_tree_status: 'zero_capital_placeholder',
        broker_reconciled: false,
        broker_status: 'pending_broker_snapshot',
      },
    });
    const staleEntity = makeMarginLiveEntity({
      account_id: 'paper-stale-snap',
      environment: 'paper',
      broker_valuation: {
        freshness: 'stale',
        complete: false,
        missing_fields: ['settled_cash', 'excess_liquidity'],
        account_type: 'margin',
        base_currency: 'USD',
        as_of_ms: 1_798_280_000_000,
        max_age_ms: 60_000,
        net_liquidation: '50100.00',
        cash_balance: '12000.00',
        settled_cash: null,
        available_funds: '12000.00',
        excess_liquidity: null,
        unrealized_pnl: '100.00',
        position_count: 1,
        open_order_count: 0,
      },
      initial_funding: {
        status: 'unverified',
        verified: false,
        reason: 'snapshot_stale',
        message: 'Broker snapshot exceeded max age',
      },
      reconciliation: {
        clean: false,
        invariant_holds: true,
        external_quarantined: false,
        quarantined_symbols: [],
        external_unassigned_cash: '0',
        external_unassigned_cost_basis: '0',
        external_unassigned_positions: {},
        reason: 'snapshot_stale',
        internal_tree_status: 'zero_capital_placeholder',
        broker_reconciled: false,
        broker_status: 'stale_broker_snapshot',
      },
    });
    const zeroEntity = makeMarginLiveEntity({
      account_id: 'paper-real-zero',
      environment: 'paper',
      broker_valuation: {
        freshness: 'fresh',
        complete: true,
        missing_fields: [],
        account_type: 'cash',
        base_currency: 'USD',
        as_of_ms: 1_798_286_400_000,
        max_age_ms: 60_000,
        net_liquidation: '0',
        cash_balance: '0',
        settled_cash: '0',
        available_funds: '0',
        excess_liquidity: '0',
        unrealized_pnl: '0',
        position_count: 0,
        open_order_count: 0,
      },
      initial_funding: {
        status: 'unverified',
        verified: false,
        reason: 'zero_cash_balance',
        message: 'Cash balance is zero',
      },
    });

    const overview: SubAccountOverviewWithValuation = {
      state: 'ready',
      generated_ms: 1_798_286_400_000,
      global_fence: null,
      entities: [negEntity, missingEntity, staleEntity, zeroEntity],
    };
    stubAdminFetch(overview, {
      'live-neg-nlv': makeDetail(negEntity),
      'live-missing-snap': makeDetail(missingEntity),
      'paper-stale-snap': makeDetail(staleEntity),
      'paper-real-zero': makeDetail(zeroEntity),
    });

    renderControlCenter();

    // 1. Negative NetLiquidation preserves minus sign
    const negCard = await screen.findByRole('article', {
      name: '实体账户 live-neg-nlv',
    });
    const negValuation = within(negCard).getByRole('region', {
      name: 'live-neg-nlv 券商只读估值与流动性',
    });
    const negNlvEl = within(negValuation).getByText('-520.25 USD');
    expect(negNlvEl).toHaveAttribute('data-sign', '-1');
    expect(negValuation).toHaveTextContent('负净清算价值 · 保留原始负号');

    // 2. Missing snapshot never renders as 0 USD and distinguishes snapshot_missing
    const missingCard = screen.getByRole('article', {
      name: '实体账户 live-missing-snap',
    });
    const missingValuation = within(missingCard).getByRole('region', {
      name: 'live-missing-snap 券商只读估值与流动性',
    });
    expect(missingValuation).toHaveTextContent('新鲜度：缺失');
    expect(missingValuation).toHaveTextContent('基币：缺失');
    expect(missingValuation).toHaveTextContent('快照或字段缺失（不按 0 显示）');
    expect(missingValuation).toHaveTextContent('净清算价值（NetLiquidation）');
    expect(missingValuation).not.toHaveTextContent('0 USD');
    const missingFunding = within(missingCard).getByRole('region', {
      name: 'live-missing-snap 初始资金核验状态',
    });
    expect(missingFunding).not.toHaveTextContent('snapshot_missing');
    expect(missingFunding).toHaveTextContent('快照缺失');
    const missingRecon = within(missingCard).getByRole('region', {
      name: 'live-missing-snap 内部资金树与券商对账状态',
    });
    expect(missingRecon).toHaveTextContent('等待券商快照，尚未完成券商对账');

    // 3. Stale & incomplete snapshot shows stale badge + missing field names
    const staleCard = screen.getByRole('article', {
      name: '实体账户 paper-stale-snap',
    });
    const staleValuation = within(staleCard).getByRole('region', {
      name: 'paper-stale-snap 券商只读估值与流动性',
    });
    expect(staleValuation).toHaveTextContent('新鲜度：已过期');
    expect(staleValuation).toHaveTextContent('50100.00 USD');
    expect(staleValuation).toHaveTextContent('已结算现金（SettledCash）');
    expect(staleValuation).toHaveTextContent('剩余流动性（ExcessLiquidity）');
    const staleFunding = within(staleCard).getByRole('region', {
      name: 'paper-stale-snap 初始资金核验状态',
    });
    expect(staleFunding).not.toHaveTextContent('snapshot_stale');
    expect(staleFunding).toHaveTextContent('快照已过期');
    const staleRecon = within(staleCard).getByRole('region', {
      name: 'paper-stale-snap 内部资金树与券商对账状态',
    });
    expect(staleRecon).toHaveTextContent('券商快照已过期，暂停券商对账确认');

    // 4. Genuine zero displays real zero explicitly distinguished from missing/stale
    const zeroCard = screen.getByRole('article', {
      name: '实体账户 paper-real-zero',
    });
    const zeroValuation = within(zeroCard).getByRole('region', {
      name: 'paper-real-zero 券商只读估值与流动性',
    });
    expect(zeroValuation).toHaveTextContent('新鲜度：新鲜');
    expect(zeroValuation).toHaveTextContent('0 USD');
    expect(zeroValuation).toHaveTextContent('真实零值 · 仅作券商只读净值参考');
  });

  it('blocks anonymous visitors from requesting or viewing any private entity accounts or broker valuation', async () => {
    const calls: string[] = [];
    const fetchMock = vi.fn(async (req: Request) => {
      const u = new URL(req.url);
      calls.push(u.pathname);
      if (u.pathname === '/api/v1/me/capabilities') {
        return Response.json({
          subject: 'anonymous',
          products: [],
          csrf_token: null,
        });
      }
      return Response.json({}, { status: 403 });
    });
    vi.stubGlobal('fetch', fetchMock);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/portfolio?portfolio=subaccounts']}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByText('此页面需要 web 管理员会话。', undefined, {
        timeout: 10_000,
      }),
    ).toBeVisible();
    expect(calls.some((p) => p.includes('/subaccounts'))).toBe(false);
    expect(screen.queryByText(/券商只读估值与流动性/)).not.toBeInTheDocument();
    expect(screen.queryByText(/NetLiquidation/)).not.toBeInTheDocument();
    expect(screen.queryByText(/125430\.55/)).not.toBeInTheDocument();
  });
});
