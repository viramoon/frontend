import { readSubaccountEntityDetail } from '../api/subaccountsWeb';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';
import {
  EXTERNAL_UNASSIGNED_KEY,
  VIEWING_PRESETS_STORAGE_KEY,
  aggregateEntityCohorts,
  computeRiskMeters,
  evaluateParentChildDominance,
  formatFiveBucketAttribution,
  previewAllocationDraft,
  projectDetailForViewingTarget,
  summarizeEntityCapitalTree,
} from '../domain/subaccountAttribution';
import {
  syntheticSubaccountDetails,
  syntheticSubaccountOverview,
} from '../features/portfolio/subaccountSyntheticData';

let queryClient: QueryClient;

type CapturedCall = {
  method: string;
  pathname: string;
  search: string;
  headers: Headers;
  body: unknown;
};

function mountRoute(
  initialUrl: string,
  options: {
    subject?: 'admin' | 'anonymous';
    products?: string[];
    csrfToken?: string;
    handler?: (call: CapturedCall) => Response | Promise<Response>;
  } = {},
) {
  const {
    subject = 'admin',
    products = ['portfolio', 'restricted_market_data'],
    csrfToken = 'csrf-w5b-token',
    handler,
  } = options;

  const calls: CapturedCall[] = [];

  const fetchMock = vi.fn(async (req: Request) => {
    const u = new URL(req.url);
    expect(u.origin).toBe(window.location.origin);
    let parsedBody: unknown = undefined;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const txt = await req.clone().text();
      parsedBody = txt ? JSON.parse(txt) : undefined;
    }
    const call: CapturedCall = {
      method: req.method,
      pathname: u.pathname,
      search: u.search,
      headers: req.headers,
      body: parsedBody,
    };
    calls.push(call);

    if (u.pathname === '/api/v1/me/capabilities') {
      return Response.json({
        subject,
        products: subject === 'admin' ? products : [],
        csrf_token: subject === 'admin' ? csrfToken : null,
      });
    }
    if (u.pathname === '/api/v1/system/status') {
      return Response.json({}, { status: 503 });
    }
    if (u.pathname === '/api/v1/backtests/sample') {
      return Response.json({}, { status: 404 });
    }

    if (handler) {
      return handler(call);
    }

    if (u.pathname === '/api/v1/accounts/subaccounts') {
      return Response.json(syntheticSubaccountOverview);
    }
    if (u.pathname.startsWith('/api/v1/accounts/subaccounts/')) {
      const segs = u.pathname.split('/');
      const accountId = decodeURIComponent(segs[5]);
      if (segs.length === 6 && req.method === 'GET') {
        const detail = syntheticSubaccountDetails[accountId];
        return detail
          ? Response.json(detail)
          : Response.json(
              { error: { code: 'not_found', message: 'not found' } },
              { status: 404 },
            );
      }
    }

    return Response.json(
      { error: { code: 'unhandled', message: u.pathname } },
      { status: 404 },
    );
  });

  vi.stubGlobal('fetch', fetchMock);
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialUrl]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return { calls, fetchMock };
}

afterEach(() => {
  cleanup();
  queryClient?.clear();
  window.localStorage.removeItem(VIEWING_PRESETS_STORAGE_KEY);
  vi.unstubAllGlobals();
});

describe('exact BigInt subaccount domain math, non-double-counting & 5-bucket isolation', () => {
  it('reconciles parent entity and child virtual sub-accounts penny-for-penny without double-counting and isolates Paper vs Live', () => {
    const paper = syntheticSubaccountOverview.entities[0];
    const live = syntheticSubaccountOverview.entities[1];

    const tree = summarizeEntityCapitalTree(paper);
    // 45000 + 30000 = 75000 allocated + 25000 unallocated = 100000; external_unassigned is separate
    expect(tree.canonicalVerifiedCapital).toBe('100000.00');
    expect(tree.childrenAllocatedSum).toBe('75000');
    expect(tree.externalUnassignedTotal).toBe('5000');
    expect(tree.childAllocationMatchesEntity).toBe(true);
    expect(tree.capitalPartitionBalanced).toBe(true);

    // Extreme precision > Number.MAX_SAFE_INTEGER
    const highPrecisionEntity = {
      ...paper,
      account_id: 'paper-hp',
      verified_capital: '9007199254740993.000000000000000001',
      allocated_capital: '9007199254740991.000000000000000001',
      unallocated_cash: '2',
    };
    const cohorts = aggregateEntityCohorts([paper, highPrecisionEntity, live]);
    expect(cohorts.map((c) => c.key)).toEqual(['paper/USD', 'live/USD']);
    // Paper cohort sums ONLY top-level entity verified_capital (100000 + 9007199254740993.000000000000000001), NEVER adding child sub_accounts!
    expect(cohorts[0].verifiedCapital).toBe(
      '9007199254840993.000000000000000001',
    );
    expect(cohorts[1].verifiedCapital).toBe('250000');
  });

  it('detects over-allocation, parent-child dominance violations, and enforces 5-bucket hypothetical/unknown rules', () => {
    const overFixed = previewAllocationDraft(
      '100000.00',
      'fixed',
      [{ subAccountId: 'gamma', value: '30000.01' }],
      '75000.00',
    );
    expect(overFixed.valid).toBe(false);
    expect(overFixed.overAllocatedBy).toBe('5000.01');

    const okRatio = previewAllocationDraft('100000.00', 'ratios', [
      { subAccountId: 'a', value: '0.45' },
      { subAccountId: 'b', value: '0.30' },
    ]);
    expect(okRatio.valid).toBe(true);
    expect(okRatio.remainingUnallocated).toBe('25000');

    const parentProfile = syntheticSubaccountOverview.entities[0].risk_profile!;
    const childRelaxed = {
      ...syntheticSubaccountOverview.entities[0].sub_accounts[0].risk_profile!,
      max_order_notional: '26000.00', // > parent 25000.00
      max_daily_orders: 25, // > parent 20
    };
    const violations = evaluateParentChildDominance(
      parentProfile,
      childRelaxed,
      '45000.00',
    );
    expect(violations.some((v) => v.includes('单笔委托上限'))).toBe(true);
    expect(violations.some((v) => v.includes('日内委托笔数'))).toBe(true);

    const meters = computeRiskMeters(
      parentProfile,
      syntheticSubaccountOverview.entities[0].risk_utilization,
      'USD',
    );
    expect(meters.find((m) => m.key === 'gross_exposure')).toMatchObject({
      remainingText: '49500 USD',
      utilizationPct: '34',
      breached: false,
    });

    const buckets = formatFiveBucketAttribution(
      syntheticSubaccountDetails['paper-core'].attribution,
      'USD',
    );
    expect(buckets.map((b) => b.key)).toEqual([
      'signal_hypothetical',
      'backtest',
      'simulation',
      'paper',
      'live',
    ]);
    expect(buckets[0].countsTowardRealizedPnl).toBe(false);
    expect(buckets[0].realizedDisplay).toBe('不计入已实现（仅假设信号）');
    // Simulation bucket has fee_missing -> must show '未知'
    expect(buckets[2].completenessBadge).toBe('未知');
    expect(buckets[2].realizedDisplay).toBe('未知');
    expect(buckets[2].unknownReasonsText).toContain('缺手续费回报');
    // Paper bucket is complete
    expect(buckets[3].realizedDisplay).toBe('620.50 USD');

    const projectedExternal = projectDetailForViewingTarget(
      syntheticSubaccountDetails['paper-core'],
      {
        entityId: 'paper-core',
        subAccountId: EXTERNAL_UNASSIGNED_KEY,
        strategyVersion: '',
        symbol: '',
        fromDate: '',
        toDate: '',
      },
    );
    expect(projectedExternal.annotations).toHaveLength(1);
    expect(projectedExternal.annotations[0].symbol).toBe('MANUAL.XNYS');
    expect(projectedExternal.annotations[0].feeText).toContain('未知');
  });
});

describe('multi-account & virtual subaccount workspace, risk, 3-tier stop & attribution UI', () => {
  it('rejects unauthenticated access on /portfolio?portfolio=subaccounts and /portfolio/risk?view=preorder without leaking subaccount calls', async () => {
    const first = mountRoute('/portfolio?portfolio=subaccounts', {
      subject: 'anonymous',
    });
    expect(
      await screen.findByText('此页面需要 web 管理员会话。'),
    ).toBeVisible();
    expect(first.calls.some((c) => c.pathname.includes('/subaccounts'))).toBe(
      false,
    );

    cleanup();
    const second = mountRoute('/portfolio/risk?view=preorder', {
      subject: 'anonymous',
    });
    expect(
      await screen.findByText('此页面需要 web 管理员会话。'),
    ).toBeVisible();
    expect(second.calls.some((c) => c.pathname.includes('/subaccounts'))).toBe(
      false,
    );
  });

  it('renders empty/disconnected subaccount state cleanly while keeping global 1-click stop-new-orders operable', async () => {
    const { calls } = mountRoute('/portfolio?portfolio=subaccounts', {
      handler: (call) => {
        if (call.pathname === '/api/v1/accounts/subaccounts') {
          return Response.json({
            state: 'disconnected',
            generated_ms: 1_798_286_400_000,
            global_fence: null,
            entities: [],
          });
        }
        if (call.pathname === '/api/v1/execution/stop-new-orders') {
          expect(call.method).toBe('POST');
          expect(call.headers.get('X-CSRF-Token')).toBe('csrf-w5b-token');
          expect(call.headers.get('Idempotency-Key')).toMatch(/^stop-global-/);
          return Response.json({
            fence: {
              scope: 'global',
              account_id: '*',
              sub_account_id: '*',
              active: true,
              allow_close_only: true,
              operator: 'web_admin',
              reason: 'manual_risk_fence',
              triggered_at_ns: 1_798_286_401_000_000_000,
            },
            in_flight_open_orders: [],
            remaining_positions: {},
          });
        }
        return Response.json({}, { status: 404 });
      },
    });

    expect(
      await screen.findByText(
        '尚未接入可用实体账户或虚拟子账户',
        {},
        { timeout: 5000 },
      ),
    ).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '全局停止新增委托' }));
    expect(await screen.findByText(/围栏已生效 · 范围 全局/)).toBeVisible();
    expect(
      calls.some((c) => c.pathname === '/api/v1/execution/stop-new-orders'),
    ).toBe(true);
  });

  it('executes allocation, dominance-checked binding, Paper & Live precheck execution arming, and safe strategy switch with CSRF & Idempotency-Key', async () => {
    const overview = structuredClone(syntheticSubaccountOverview);
    const [paper, live] = overview.entities;
    const original = {
      strategy_id: 'momentum_orb',
      strategy_version: '2',
      strategy_digest: 'a'.repeat(64),
    };
    const next = {
      strategy_id: 'breakout_v3',
      strategy_version: 'v3',
      strategy_digest: 'b'.repeat(64),
    };
    const approved = [original, next].map((identity) => ({
      ...identity,
      title: '合成策略',
      kind: 'lab',
      frequency: '1d',
      holding_bars: 3,
      instrument: 'ALPHA.XNYS',
      inputs: ['ALPHA.XNYS'],
    }));
    const { calls } = mountRoute('/portfolio?portfolio=subaccounts', {
      handler: (call) => {
        if (call.pathname === '/api/v1/strategy-lab/account-strategies')
          return Response.json({
            schema: 'account-strategies.v1',
            strategies: approved,
            receipts: [],
          });
        if (call.method === 'POST') {
          expect(call.headers.get('X-CSRF-Token')).toBe('csrf-w5b-token');
          expect(call.headers.get('Origin')).toBe(window.location.origin);
          expect(call.headers.get('Idempotency-Key')).toBeTruthy();
        }
        if (
          call.pathname === '/api/v1/accounts/subaccounts' &&
          call.method === 'GET'
        ) {
          return Response.json(overview);
        }
        if (
          call.pathname.startsWith('/api/v1/accounts/subaccounts/') &&
          call.method === 'GET'
        ) {
          const id = call.pathname.split('/')[5];
          return Response.json({
            ...syntheticSubaccountDetails[id],
            active_reservations: [],
            entity: overview.entities.find((row) => row.account_id === id),
          });
        }
        if (
          call.pathname ===
            '/api/v1/accounts/subaccounts/paper-core/allocations' &&
          call.method === 'POST'
        ) {
          expect(call.headers.get('X-CSRF-Token')).toBe('csrf-w5b-token');
          expect(call.headers.get('Origin')).toBe(window.location.origin);
          expect(call.headers.get('Idempotency-Key')).toBeTruthy();
          const body = call.body as { allocations: Record<string, string> };
          if (body.allocations['gamma-trend'] === '99000.00') {
            return Response.json(
              {
                error: {
                  code: 'over_allocation',
                  message: 'requested 174000.00 > verified 100000.00',
                },
              },
              { status: 409 },
            );
          }
          return Response.json({
            ...syntheticSubaccountOverview.entities[0],
            allocated_capital: '85000.00',
            unallocated_cash: '10000.00',
          });
        }
        if (
          call.pathname ===
            '/api/v1/accounts/subaccounts/paper-core/bindings' &&
          call.method === 'POST'
        ) {
          expect(call.body).toMatchObject({
            dry_run: true,
            target: 'sub_account',
            sub_account_id: 'alpha-intraday',
            strategy: null,
          });
          return Response.json(
            {
              error: {
                code: 'parent_child_dominance_violation',
                message: 'child max_order_notional exceeds parent',
              },
            },
            { status: 409 },
          );
        }
        if (
          call.pathname === '/api/v1/execution/subaccounts/live-main/mode' &&
          call.method === 'POST'
        ) {
          const body = call.body as {
            mode: string;
            confirmation: { live_grant_ref: string; environment: string };
          };
          expect(body.mode).toBe('execution_enabled');
          expect(body.confirmation.environment).toBe('live');
          expect(body.confirmation.live_grant_ref).toBe('grant-local-2026-01');
          expect(body.confirmation).toMatchObject({
            sub_account_id: 'live-quant-a',
            strategy_version_ref: 'momentum_orb@v2',
            strategy_digest: original.strategy_digest,
            binding_revision: 1,
          });
          expect(body).toMatchObject({
            sub_account_id: 'live-quant-a',
            live_grant: { operator: 'local_admin', ttl_ns: 3600000000000 },
          });
          live.live_authorized = true;
          live.sub_accounts[0].execution_mode = 'execution_enabled';
          live.sub_accounts[0].execution_enabled = true;
          return Response.json(live);
        }
        if (
          call.pathname ===
            '/api/v1/execution/subaccounts/paper-core/strategy-switch' &&
          call.method === 'POST'
        ) {
          const body = call.body as {
            action: string;
            handoff_mode?: string | null;
          };
          expect(call.body).toMatchObject({
            binding_revision: 3,
            new_strategy: next,
            sub_account_id: 'alpha-intraday',
            handoff_mode:
              body.action === 'begin' ? null : 'transfer_to_new_binding',
          });
          const beginning = body.action === 'begin';
          const child = Object.assign(paper.sub_accounts[0], {
            switch_state: beginning ? 'pausing_old_binding' : 'steady',
            execution_mode: beginning ? 'pausing_old_binding' : 'signal_only',
            execution_enabled: false,
            binding_revision: beginning ? 3 : 4,
            strategy_version_ref: beginning
              ? 'momentum_orb@v2'
              : 'breakout_v3@vv3',
            strategy_digest: beginning
              ? original.strategy_digest
              : next.strategy_digest,
            pending_strategy_ref: beginning ? 'breakout_v3@vv3' : null,
            pending_strategy_digest: beginning ? next.strategy_digest : null,
          });
          return Response.json({
            account_id: 'paper-core',
            sub_account_id: 'alpha-intraday',
            switch_state: child.switch_state,
            execution_mode: child.execution_mode,
            execution_enabled: child.execution_enabled,
            binding_revision: child.binding_revision,
            pending_strategy_ref: child.pending_strategy_ref,
            pending_strategy_digest: child.pending_strategy_digest,
            active_strategy_ref: child.strategy_version_ref,
            legacy_positions: { 'ALPHA.XNYS': '100' },
            in_flight_orders: [],
            residual_positions: { 'ALPHA.XNYS': '100' },
            daily_orders_used: 3,
            daily_buy_notional_used: '13250.00',
            day_start_equity: '45000.00',
            equity_peak: '45900.00',
            handoff_options: ['retain_legacy', 'transfer_to_new_binding'],
          });
        }
        return Response.json({}, { status: 404 });
      },
    });

    // Side-by-side Paper & Live entities + external_unassigned single-listed
    expect(
      await screen.findByRole('article', { name: '实体账户 paper-core' }),
    ).toBeVisible();
    expect(
      screen.getByRole('article', { name: '实体账户 live-main' }),
    ).toBeVisible();
    expect(
      screen.getAllByText(/外部手工交易及未归属余额（单列隔离）/).length,
    ).toBeGreaterThanOrEqual(1);

    // Paper & Live order reconciliation tabs
    const reconSection = within(
      screen.getByRole('region', { name: 'Paper 与 Live 委托对账' }),
    );
    expect(reconSection.getByText(/ord-parent-901/)).toBeVisible();
    fireEvent.click(
      reconSection.getByRole('button', { name: 'Live 委托对账' }),
    );
    expect(reconSection.getByText(/live-main \(LIVE · USD\)/)).toBeVisible();

    // 1. Over-allocation rejection then valid allocation
    fireEvent.change(screen.getByLabelText('分配数值'), {
      target: { value: '99000.00' },
    });
    expect(screen.getByText(/超额分配 74000/)).toBeVisible();
    fireEvent.click(
      screen.getByRole('button', { name: '提交虚拟子账户资金分配' }),
    );
    expect(
      await screen.findByText(/分配总额超出账户已核验可用本金/),
    ).toBeVisible();

    fireEvent.change(screen.getByLabelText('分配数值'), {
      target: { value: '10000.00' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: '提交虚拟子账户资金分配' }),
    );
    expect(await screen.findByText(/子账户资金分配已更新/)).toBeVisible();

    // 2. Parent-child dominance rejection
    fireEvent.click(
      screen.getByRole('button', { name: '2. 策略与父子风控绑定' }),
    );
    fireEvent.change(screen.getByLabelText('单笔上限'), {
      target: { value: '30000.00' },
    });
    expect(screen.getByText(/检测到父子风控支配约束违规/)).toBeVisible();
    fireEvent.click(screen.getByLabelText(/仅更新子账户风控/));
    const bindingSave = screen.getByRole('button', { name: '确认保存绑定' });
    expect(bindingSave).toBeDisabled();
    fireEvent.click(bindingSave);
    expect(
      calls.filter((call) => call.pathname.endsWith('/bindings')),
    ).toHaveLength(0);
    fireEvent.click(screen.getByText('预检校验'));
    expect(
      await screen.findByText(/子账户风控限额不得超出账户总风控约束/),
    ).toBeVisible();

    // 3. Safe Strategy Switch wizard (begin -> inspect -> complete)
    fireEvent.click(
      screen.getByRole('button', { name: '4. 安全策略切换向导' }),
    );
    expect(screen.getByText(/暂停旧绑定新单并检查仓位/)).toBeDisabled();
    expect(
      screen.getByRole('button', { name: /1\. 暂停旧绑定新单并检查仓位/ }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: /2\. 确认交接并切入仅运行信号/ }),
    ).toBeDisabled();
    expect(screen.getByRole('button', { name: '中止切换' })).toBeDisabled();
    expect(screen.queryByLabelText('新策略标识')).toBeNull();
    expect(screen.queryByLabelText('新策略版本')).toBeNull();
    expect(screen.queryByLabelText('新策略摘要')).toBeNull();
    // A version alone is never an approved choice.
    const picker = screen.getByLabelText('选择换绑策略');
    fireEvent.change(picker, { target: { value: 'breakout_v3@vv3' } });
    expect(
      screen.getByRole('button', { name: /1\. 暂停旧绑定新单并检查仓位/ }),
    ).toBeDisabled();
    fireEvent.change(screen.getByLabelText('选择换绑策略'), {
      target: { value: 'breakout_v3@vv3#' + next.strategy_digest },
    });
    fireEvent.click(
      screen.getByRole('button', {
        name: '1. 暂停旧绑定新单并检查仓位',
      }),
    );
    expect(
      await screen.findByText(/切换状态 · 正在暂停旧绑定 · 修订 3/),
    ).toBeVisible();
    expect(screen.getByText(/确认交接并切入仅运行信号/)).toBeDisabled();
    await waitFor(() =>
      expect(screen.getByLabelText(/显式交接转移/)).toBeEnabled(),
    );
    // A different approved selection cannot replace the pending target.
    expect(picker).toBeDisabled();
    fireEvent.change(picker, {
      target: { value: 'momentum_orb@v2#' + original.strategy_digest },
    });
    expect(picker).toHaveValue('breakout_v3@vv3#' + next.strategy_digest);
    fireEvent.click(screen.getByLabelText(/显式交接转移（移交新策略管理）/));
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /2\. 确认交接并切入仅运行信号/ }),
      ).toBeEnabled(),
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: '2. 确认交接并切入仅运行信号',
      }),
    );
    expect(
      await screen.findByText(/已完成 alpha-intraday 策略交接/),
    ).toBeVisible();

    expect(paper.sub_accounts[0]).toMatchObject({
      binding_revision: 4,
      execution_mode: 'signal_only',
      execution_enabled: false,
      strategy_digest: next.strategy_digest,
    });
    await waitFor(() =>
      expect(screen.getByLabelText('管理目标实体账户')).toBeEnabled(),
    );
    // 4. Live execution mode requires temporary local live_grant_ref
    fireEvent.change(screen.getByLabelText('管理目标实体账户'), {
      target: { value: 'live-main' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: '3. 配置 / 信号 / 委托三分离控制' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: '开启委托（需核对预检摘要）' }),
    );
    const armBtn = screen.getByRole('button', {
      name: '核对预检摘要并确认开启委托',
    });
    expect(armBtn).toBeDisabled();
    fireEvent.change(screen.getByLabelText('本机临时实盘授权引用'), {
      target: { value: 'grant-local-2026-01' },
    });
    expect(armBtn).not.toBeDisabled();
    fireEvent.click(armBtn);
    expect(
      await screen.findByText(/已核对预检摘要并开启 live-main/),
    ).toBeVisible();
    expect(calls.length).toBeGreaterThan(4);
    const posts = calls.filter((call) => call.method === 'POST');
    expect(
      posts.filter((call) => call.pathname.endsWith('/mode')),
    ).toHaveLength(1);
    expect(
      new Set(posts.map((call) => call.headers.get('Idempotency-Key'))).size,
    ).toBe(posts.length);
    expect(live.execution_enabled).toBe(false);
    expect(live.sub_accounts[0].execution_enabled).toBe(true);
  }, 15_000);

  it.each([
    { revision: 0, digest: 'e'.repeat(64), allowed: false },
    { revision: 7, digest: null, allowed: false },
    { revision: 7, digest: 'e'.repeat(64), allowed: true },
  ])(
    'requires the exact pending binding for an abort ($revision, permission $allowed)',
    async ({ revision, digest, allowed }) => {
      const overview = structuredClone(syntheticSubaccountOverview);
      Object.assign(overview.entities[0].sub_accounts[0], {
        switch_state: 'pausing_old_binding',
        binding_revision: revision,
        pending_strategy_ref: 'replacement@vv2',
        pending_strategy_digest: digest,
      });
      const { calls } = mountRoute(
        '/portfolio?portfolio=subaccounts&bind_strategy=replacement&bind_version=unrelated&bind_digest=' +
          'f'.repeat(64),
        {
          handler(call) {
            if (call.pathname === '/api/v1/accounts/subaccounts')
              return Response.json(overview);
            if (call.pathname === '/api/v1/accounts/subaccounts/paper-core') {
              return Response.json({
                ...syntheticSubaccountDetails['paper-core'],
                entity: overview.entities[0],
              });
            }
            return Response.json({}, { status: 409 });
          },
        },
      );
      fireEvent.click(
        await screen.findByRole('button', { name: '4. 安全策略切换向导' }),
      );
      expect(
        screen.getByRole('button', { name: /1\. 暂停旧绑定新单并检查仓位/ }),
      ).toBeDisabled();
      const abort = screen.getByRole('button', { name: '中止切换' });
      const write = () => calls.filter((c) => c.method === 'POST');
      if (!allowed) {
        expect(
          screen.getByRole('button', { name: /2\. 确认交接并切入仅运行信号/ }),
        ).toBeDisabled();
        expect(abort).toBeDisabled();
        fireEvent.click(abort);
        expect(write()).toHaveLength(0);
        return;
      }
      // The unrelated deep link must not override a retired pending target.
      expect(screen.queryByLabelText('新策略版本')).toBeNull();
      expect(screen.getByText(/待交接版本/)).toHaveTextContent(
        'replacement@vv2',
      );
      expect(screen.getByText(/待交接版本/)).toHaveTextContent('e'.repeat(64));
      fireEvent.click(abort);
      await waitFor(() => expect(write()).toHaveLength(1));
      expect(write()[0].body).toEqual({
        action: 'abort',
        operator: 'web_admin',
        sub_account_id: 'alpha-intraday',
        handoff_mode: null,
        binding_revision: 7,
        new_strategy: {
          strategy_id: 'replacement',
          strategy_version: 'v2',
          strategy_digest: digest,
        },
      });
    },
  );

  it('enforces 504 read-before-retry recovery and reuses the exact original Idempotency-Key', async () => {
    const seenKeys: string[] = [];
    let attempt = 0;

    mountRoute('/portfolio?portfolio=subaccounts', {
      handler: (call) => {
        if (call.pathname === '/api/v1/accounts/subaccounts') {
          return Response.json(syntheticSubaccountOverview);
        }
        if (
          call.pathname.startsWith('/api/v1/accounts/subaccounts/') &&
          call.method === 'GET'
        ) {
          const id = call.pathname.split('/')[5];
          return Response.json(syntheticSubaccountDetails[id]);
        }
        if (
          call.pathname ===
            '/api/v1/accounts/subaccounts/paper-core/allocations' &&
          call.method === 'POST'
        ) {
          seenKeys.push(call.headers.get('Idempotency-Key') ?? '');
          attempt += 1;
          if (attempt === 1) {
            return Response.json(
              {
                error: {
                  code: 'finance_timeout_read_before_retry',
                  message: 'read state before retrying with same key',
                },
              },
              { status: 504 },
            );
          }
          return Response.json(syntheticSubaccountOverview.entities[0]);
        }
        return Response.json({}, { status: 404 });
      },
    });

    const submitBtn = await screen.findByRole('button', {
      name: '提交虚拟子账户资金分配',
    });
    fireEvent.click(submitBtn);

    expect(await screen.findByText(/④ 超时核实恢复/)).toBeVisible();
    const retryBtn = screen.getByRole('button', {
      name: '2. 确认未生效后重试',
    });
    expect(retryBtn).toBeDisabled();

    fireEvent.click(
      screen.getByRole('button', { name: '1. 先回读核实当前状态' }),
    );
    await waitFor(() => expect(retryBtn).not.toBeDisabled());

    fireEvent.click(retryBtn);
    expect(await screen.findByText(/子账户资金分配已更新/)).toBeVisible();
    expect(seenKeys).toHaveLength(2);
    expect(seenKeys[0]).toBeTruthy();
    expect(seenKeys[1]).toBe(seenKeys[0]);
  });

  it('keeps the independent viewing target selector, presets, comparison & trace chart completely decoupled from active execution targets and works at 375px narrow screen', async () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 375,
    });

    const { calls } = mountRoute('/portfolio?portfolio=subaccounts');

    const execBadge = await screen.findByTestId('active-execution-target');
    expect(execBadge).toHaveTextContent('paper-core / alpha-intraday');

    const attributionPanel = within(
      screen.getByRole('region', { name: '独立查看对象收益归因与追溯' }),
    );

    // Switch viewing entity to live-main, then back to paper-core / beta-swing
    fireEvent.change(attributionPanel.getByLabelText('观察实体账户'), {
      target: { value: 'live-main' },
    });
    expect(execBadge).toHaveTextContent('paper-core / alpha-intraday');

    fireEvent.change(attributionPanel.getByLabelText('观察实体账户'), {
      target: { value: 'paper-core' },
    });
    fireEvent.change(attributionPanel.getByLabelText('观察虚拟子账户'), {
      target: { value: 'alpha-intraday' },
    });

    // Save and apply preset
    fireEvent.change(attributionPanel.getByLabelText('视角预设名称'), {
      target: { value: 'Alpha日内观察' },
    });
    fireEvent.click(
      attributionPanel.getByRole('button', { name: '保存视角预设' }),
    );
    expect(
      attributionPanel.getByRole('button', { name: '套用预设：Alpha日内观察' }),
    ).toBeVisible();

    // Enable side-by-side comparison
    fireEvent.click(
      attributionPanel.getByRole('button', { name: '开启双对象并排对比' }),
    );
    expect(attributionPanel.getByText('对比观察对象 B')).toBeVisible();

    // Click pre-order risk block marker to inspect provenance trace
    fireEvent.click(
      attributionPanel.getByRole('button', {
        name: '事前风控拦截 · ALPHA.XNYS',
      }),
    );
    const traceDrawer = within(
      attributionPanel.getByRole('region', { name: '选中标注追溯详情' }),
    );
    expect(traceDrawer.getByText(/blk-trace-401/)).toBeVisible();
    expect(traceDrawer.getByText(/max_order_notional_exceeded/)).toBeVisible();

    // Active execution target NEVER changed and ZERO POST mutations occurred!
    expect(execBadge).toHaveTextContent('paper-core / alpha-intraday');
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('renders two-tier parent/child pre-order risk rules, interception audit, and 3-tier stop-new-orders on /portfolio/risk?view=preorder and /trading', async () => {
    const stopScopes: string[] = [];
    mountRoute('/portfolio/risk?view=preorder', {
      handler: (call) => {
        if (call.pathname === '/api/v1/accounts/subaccounts') {
          return Response.json(syntheticSubaccountOverview);
        }
        if (call.pathname.startsWith('/api/v1/accounts/subaccounts/')) {
          const id = call.pathname.split('/')[5];
          return Response.json(syntheticSubaccountDetails[id]);
        }
        if (call.pathname === '/api/v1/execution/stop-new-orders') {
          const body = call.body as { scope: string };
          stopScopes.push(body.scope);
          return Response.json({
            fence: {
              scope: body.scope,
              account_id: 'paper-core',
              sub_account_id: 'alpha-intraday',
              active: true,
              allow_close_only: true,
              operator: 'web_admin',
              reason: 'stop',
              triggered_at_ns: 1_798_286_402_000_000_000,
            },
            in_flight_open_orders:
              syntheticSubaccountDetails['paper-core'].active_reservations,
            remaining_positions: {
              'alpha-intraday': { 'ALPHA.XNYS': '100' },
            },
          });
        }
        return Response.json({}, { status: 404 });
      },
    });

    expect(
      await screen.findByRole('heading', {
        name: /父级（实体账户）与子级（虚拟子账户）双层送单前风控/,
      }),
    ).toBeVisible();
    expect(
      within(screen.getByLabelText('父级实体账户事前风控规则')).getByText(
        /entity-paper-guard@v2/,
      ),
    ).toBeVisible();
    expect(
      within(screen.getByLabelText('子账户 alpha-intraday 事前风控')).getByText(
        /sub-alpha-guard@v1/,
      ),
    ).toBeVisible();
    expect(
      within(screen.getByRole('region', { name: '风控拦截审计表' })).getByText(
        /blk-trace-401/,
      ),
    ).toBeVisible();

    // Trigger entity stop on /portfolio/risk
    fireEvent.change(screen.getByLabelText('风险页停单实体账户'), {
      target: { value: 'paper-core' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: '按实体账户停止新增委托' }),
    );
    expect(await screen.findByText(/当前仍在途未结订单：1 笔/)).toBeVisible();
    expect(stopScopes).toEqual(['entity']);

    // Now verify /trading 3-tier stop bar & open/close/block trace panel
    cleanup();
    class StubEventSource {
      close() {}
      addEventListener() {}
      removeEventListener() {}
    }
    class StubWebSocket {
      readyState = 1;
      close() {}
      send() {}
      addEventListener() {}
      removeEventListener() {}
    }
    vi.stubGlobal('EventSource', StubEventSource);
    vi.stubGlobal('WebSocket', StubWebSocket);
    mountRoute('/trading?execution=1', {
      handler: (call) => {
        if (call.pathname === '/api/v1/accounts/subaccounts') {
          return Response.json(syntheticSubaccountOverview);
        }
        if (call.pathname.startsWith('/api/v1/accounts/subaccounts/')) {
          const id = call.pathname.split('/')[5];
          return Response.json(syntheticSubaccountDetails[id]);
        }
        if (call.pathname === '/api/v1/market/instruments') {
          return Response.json({ state: 'ready', source: 'ibkr', items: [] });
        }
        if (call.pathname === '/api/v1/market/subscriptions') {
          return Response.json({
            web: { limit: 8, active: 0, available: 8 },
            finance_lines: 'finance_contract_pending',
          });
        }
        if (call.pathname === '/api/v1/market/radar/budget') {
          return Response.json({}, { status: 503 });
        }
        if (call.pathname === '/api/v1/market/depth-focus') {
          return Response.json({ instrument_id: null });
        }
        if (call.pathname.startsWith('/api/v1/watchlists/')) {
          return Response.json({
            id: 'default',
            revision: 0,
            instrument_ids: [],
          });
        }
        if (call.pathname === '/api/v1/execution/stop-new-orders') {
          const body = call.body as { scope: string };
          stopScopes.push(`trading:${body.scope}`);
          return Response.json({
            fence: {
              scope: body.scope,
              account_id: 'paper-core',
              sub_account_id: 'alpha-intraday',
              active: true,
              allow_close_only: true,
              operator: 'web_admin',
              reason: 'trading_stop',
              triggered_at_ns: 1_798_286_403_000_000_000,
            },
            in_flight_open_orders:
              syntheticSubaccountDetails['paper-core'].active_reservations,
            remaining_positions: {
              'alpha-intraday': { 'ALPHA.XNYS': '100' },
            },
          });
        }
        return Response.json({}, { status: 404 });
      },
    });

    const tradingBar = within(
      await screen.findByRole('region', {
        name: '交易页只读执行状态与三级一键停发新单',
      }),
    );
    expect(tradingBar.getByText(/停止新增委托 ≠ 撤单或平仓/)).toBeVisible();
    expect(
      await tradingBar.findByText(/不计入已实现（仅假设信号）/),
    ).toBeVisible();
    const subStopBtn = tradingBar.getByRole('button', {
      name: '按虚拟子账户停止新增委托',
    });
    expect(subStopBtn).not.toBeDisabled();
    fireEvent.click(subStopBtn);
    expect(await tradingBar.findByText(/仍在途未结订单：1 笔/)).toBeVisible();
    expect(stopScopes).toContain('trading:sub_account');
  });
});

it.each([
  ['account=missing', '实体'],
  ['account=paper-core&subaccount=missing', '虚拟'],
])('does not apply %s to a different account', async (query, kind) => {
  const { calls } = mountRoute(
    '/portfolio?portfolio=subaccounts&tab=mode&' + query,
  );
  expect(
    await screen.findByTestId('active-execution-target'),
  ).toHaveTextContent('原目标不可用');
  expect(screen.queryByText('开启委托（需核对预检摘要）')).toBeNull();
  const account = screen.getByLabelText(
    kind === '虚拟' ? '管理目标虚拟子账户' : '管理目标实体账户',
  );
  fireEvent.change(account, {
    target: { value: kind === '实体' ? 'paper-core' : 'alpha-intraday' },
  });
  expect(screen.getByTestId('active-execution-target')).toHaveTextContent(
    'paper-core / alpha-intraday',
  );
  expect(calls.every((c) => c.method === 'GET')).toBe(true);
});

it.each([
  ['/portfolio?portfolio=subaccounts', '停单目标实体账户'],
  ['/portfolio/risk?view=preorder', '风险页停单实体账户'],
  ['/trading?execution=1', '交易页停单实体账户'],
])(
  'reconciles the original target and payload after a lost stop response on %s',
  async (route, selection) => {
    const sent: CapturedCall[] = [];
    mountRoute(route, {
      products: ['portfolio'],
      handler(call) {
        if (call.pathname === '/api/v1/accounts/subaccounts')
          return Response.json(syntheticSubaccountOverview);
        if (call.pathname.startsWith('/api/v1/accounts/subaccounts/'))
          return Response.json(
            syntheticSubaccountDetails[call.pathname.split('/')[5]],
          );
        if (call.pathname === '/api/v1/execution/stop-new-orders') {
          sent.push(call);
          return Response.json({}, { status: 504 });
        }
        return Response.json({}, { status: 404 });
      },
    });
    const target = await screen.findByLabelText(selection);
    if (selection === '风险页停单实体账户') {
      fireEvent.change(target, { target: { value: 'paper-core' } });
      fireEvent.change(screen.getByLabelText('风险页停单虚拟子账户'), {
        target: { value: 'alpha-intraday' },
      });
    }
    fireEvent.click(
      screen.getByRole('button', { name: '按虚拟子账户停止新增委托' }),
    );
    const retry = await screen.findByRole('button', {
      name: '2. 确认未生效后重试',
    });
    expect(retry).toBeDisabled();
    fireEvent.change(target, { target: { value: 'live-main' } });
    fireEvent.click(
      screen.getByRole('button', { name: '1. 先回读核实当前状态' }),
    );
    await waitFor(() => expect(retry).toBeEnabled());
    fireEvent.click(retry);
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[0].body).toMatchObject({
      account_id: 'paper-core',
      sub_account_id: 'alpha-intraday',
    });
    expect(sent[1].body).toEqual(sent[0].body);
    expect(sent[1].headers.get('Idempotency-Key')).toBe(
      sent[0].headers.get('Idempotency-Key'),
    );
  },
);

it.each([
  ['/portfolio?portfolio=subaccounts', 'portfolio', '停单目标'],
  ['/trading?execution=1', 'trading', '交易页停单'],
])(
  'pins both stop IDs and clears removed targets on %s',
  async (path, group, prefix) => {
    const { calls } = mountRoute(path, { products: ['portfolio'] });
    const [paper, live] = syntheticSubaccountOverview.entities;
    const account = await screen.findByLabelText(
      prefix + '实体账户',
      {},
      { timeout: 5000 },
    );
    const label = prefix + '虚拟子账户';
    fireEvent.change(account, { target: { value: paper.account_id } });
    const sub = screen.getByLabelText(label);
    const replace = (entities: typeof syntheticSubaccountOverview.entities) =>
      queryClient.setQueryData([group, 'web', 'subaccounts-overview'], {
        ...syntheticSubaccountOverview,
        entities,
      });
    replace([
      live,
      { ...paper, sub_accounts: [...paper.sub_accounts].reverse() },
    ]);
    await waitFor(() =>
      expect(account.querySelector('option')).toHaveValue(live.account_id),
    );
    expect(account).toHaveValue(paper.account_id);
    expect(sub).toHaveValue('alpha-intraday');
    replace([live, { ...paper, sub_accounts: paper.sub_accounts.slice(1) }]);
    await waitFor(() => expect(sub).toHaveValue(''));
    expect(
      screen.getByRole('button', { name: '按虚拟子账户停止新增委托' }),
    ).toBeDisabled();
    replace([live]);
    await waitFor(() => expect(account).toHaveValue(''));
    const entityButton = screen.getByRole('button', {
      name: '按实体账户停止新增委托',
    });
    expect(entityButton).toBeDisabled();
    expect(
      screen.getByRole('button', { name: '全局停止新增委托' }),
    ).toBeEnabled();
    fireEvent.click(entityButton);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
    fireEvent.change(account, { target: { value: live.account_id } });
    fireEvent.click(entityButton);
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
        account_id: 'live-main',
      }),
    );
  },
);

it('does not fall back to the risk URL after clearing the stop input', async () => {
  mountRoute('/portfolio/risk?view=preorder&account=paper-core', {
    products: ['portfolio'],
  });
  const input = await screen.findByLabelText('风险页停单实体账户');
  expect(input).toHaveValue('paper-core');
  fireEvent.change(input, { target: { value: '' } });
  expect(
    screen.getByRole('button', { name: '按实体账户停止新增委托' }),
  ).toBeDisabled();
});

it.each([
  '/portfolio?portfolio=subaccounts',
  '/portfolio/risk?view=preorder',
  '/trading?execution=1',
])(
  'blocks duplicate stops after timeout, requires successful read and retires the old error on %s',
  async (path) => {
    const sent: CapturedCall[] = [];
    let broken = false;
    mountRoute(path, {
      products: ['portfolio'],
      handler(call) {
        if (call.pathname === '/api/v1/accounts/subaccounts')
          return broken
            ? Response.json({}, { status: 502 })
            : Response.json({
                ...syntheticSubaccountOverview,
                global_fence: { active: true },
              });
        if (call.pathname.startsWith('/api/v1/accounts/subaccounts/'))
          return Response.json(
            syntheticSubaccountDetails[call.pathname.split('/')[5]],
          );
        if (call.pathname === '/api/v1/execution/stop-new-orders') {
          sent.push(call);
          return sent.length === 1
            ? Response.json({}, { status: 504 })
            : Response.json(
                { error: { code: 'fence_state_observed_read_first' } },
                { status: 409 },
              );
        }
        return Response.json({}, { status: 404 });
      },
    });
    const button = await screen.findByRole('button', {
      name: '全局停止新增委托',
    });
    fireEvent.click(button);
    const retry = await screen.findByRole('button', {
      name: '2. 确认未生效后重试',
    });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(sent).toHaveLength(1);
    broken = true;
    fireEvent.click(screen.getByText('1. 先回读核实当前状态'));
    expect(await screen.findByText(/回读失败，请重新核对/)).toBeInTheDocument();
    expect(retry).toBeDisabled();
    broken = false;
    fireEvent.click(screen.getByText('1. 先回读核实当前状态'));
    await waitFor(() => expect(retry).toBeEnabled());
    fireEvent.click(retry);
    expect(
      await screen.findByText(/已观察到目标停单围栏状态变化/),
    ).toBeVisible();
    expect(screen.queryByText(/请求响应超时，结果待核实/)).toBeNull();
    expect(screen.queryByText('2. 确认未生效后重试')).toBeNull();
    expect(sent).toHaveLength(2);
    expect(sent[0].headers.get('Idempotency-Key')).toEqual(
      sent[1].headers.get('Idempotency-Key'),
    );
  },
);

it('retains separate unresolved stops across targets and scopes', async () => {
  mountRoute('/portfolio?portfolio=subaccounts', {
    products: ['portfolio'],
    handler(call) {
      if (call.pathname === '/api/v1/accounts/subaccounts')
        return Response.json(syntheticSubaccountOverview);
      if (call.pathname.startsWith('/api/v1/accounts/subaccounts/'))
        return Response.json(
          syntheticSubaccountDetails[call.pathname.split('/')[5]],
        );
      return Response.json({}, { status: 504 });
    },
  });
  const entity = await screen.findByRole('button', {
    name: '按实体账户停止新增委托',
  });
  fireEvent.click(entity);
  await screen.findByText('1. 先回读核实当前状态');
  fireEvent.change(screen.getByLabelText('停单目标实体账户'), {
    target: { value: 'live-main' },
  });
  expect(entity).toBeEnabled();
  fireEvent.click(entity);
  fireEvent.click(screen.getByRole('button', { name: '全局停止新增委托' }));
  await waitFor(() =>
    expect(screen.getAllByText('1. 先回读核实当前状态')).toHaveLength(3),
  );
  expect(screen.getByText(/停单 · paper-core · 待核实/)).toBeVisible();
  expect(screen.getByText(/停单 · live-main · 待核实/)).toBeVisible();
});

it('quantizes each ratio before adding retained allocations and replacing the same alias', async () => {
  const rows = [{ subAccountId: 'alpha', value: '0.12345678' }];
  expect(
    previewAllocationDraft('100000', 'ratios', rows, '75000', '10'),
  ).toMatchObject({ totalRequested: '87340', remainingUnallocated: '12660' });
  expect(previewAllocationDraft('100000', 'ratios', rows)).toMatchObject({
    totalRequested: '12345.67',
  });
  expect(previewAllocationDraft('100000', 'ratios', rows, '0', '0').valid).toBe(
    false,
  );
  mountRoute('/portfolio?portfolio=subaccounts');
  fireEvent.change(
    await screen.findByLabelText('分配方式', {}, { timeout: 5000 }),
    { target: { value: 'ratios' } },
  );
  fireEvent.change(screen.getByLabelText('分配数值'), {
    target: { value: '0.30' },
  });
  expect(screen.getByText(/超额分配 5000/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('分配数值'), {
    target: { value: '0.12345678' },
  });
  fireEvent.change(screen.getByLabelText('最小舍入步进'), {
    target: { value: '10' },
  });
  expect(screen.getByText(/精确分配预检通过/)).toHaveTextContent('87340 USD');
  fireEvent.change(
    within(screen.getByLabelText('虚拟子账户资金分配表单')).getByLabelText(
      '虚拟子账户别名',
    ),
    {
      target: { value: 'beta-swing' },
    },
  );
  expect(screen.getByText(/精确分配预检通过/)).toHaveTextContent('57340 USD');
  fireEvent.click(screen.getByLabelText(/合并保留其余子账户既有分配/));
  expect(screen.getByText(/精确分配预检通过/)).toHaveTextContent('12340 USD');
});

it('balances the principal pool independently of the external cash and cost ledger', () => {
  const paper = structuredClone(syntheticSubaccountOverview.entities[0]);
  expect(summarizeEntityCapitalTree(paper)).toMatchObject({
    capitalPartitionBalanced: true,
    bookBalancesMatch: true,
  });
  paper.unallocated_cash = '20000';
  expect(summarizeEntityCapitalTree(paper).capitalPartitionBalanced).toBe(
    false,
  );
  paper.unallocated_cash = '25000';
  paper.reconciliation.external_unassigned_cash = '-1500';
  expect(summarizeEntityCapitalTree(paper)).toMatchObject({
    capitalPartitionBalanced: true,
    bookBalancesMatch: false,
  });
});

it('checks parent weights, effective symbol limits, each allocation ceiling and emergency stop independently', () => {
  const paper = syntheticSubaccountOverview.entities[0];
  const p = { ...paper.risk_profile!, max_symbol_weight: '0.05' };
  const c = {
    ...paper.sub_accounts[0].risk_profile!,
    max_symbol_weight: null,
    max_order_notional: '5000',
    max_gross_exposure: '20000',
    max_symbol_notional: '5000',
    max_daily_buy_notional: '20000',
  };
  const check = (fields: Partial<typeof p>, parent = p) =>
    evaluateParentChildDominance(
      parent,
      { ...c, ...fields },
      '20000',
      '100000',
    );
  expect(check({})).toEqual([]);
  expect(check({ max_symbol_notional: '5000.01' }).join()).toContain(
    '有效单标的上限',
  );
  expect(check({ max_symbol_weight: '0.06' }).join()).toContain('单标的权重');
  expect(check({ max_daily_buy_notional: '20001' }).join()).toContain(
    '日内买入额度超出',
  );
  expect(check({ max_symbol_notional: '25000' }).join()).toContain(
    '单标的限额超出',
  );
  expect(check({}, { ...p, emergency_disabled: true }).join()).toContain(
    '紧急停用',
  );
  expect(evaluateParentChildDominance(p, c, '20000').join()).toContain(
    '无法完成核验',
  );
});

it.each(['', 'alpha-intraday'])(
  'preserves unknown equity and drawdown without replacing genuine zero for %s',
  (subAccountId) => {
    const detail = structuredClone(syntheticSubaccountDetails['paper-core']);
    const entity = detail.entity;
    const current = subAccountId ? entity.sub_accounts[0] : entity;
    current.equity = null;
    current.unrealized_pnl = null;
    current.risk_utilization.current_drawdown_bps = null;
    const target = {
      entityId: 'paper-core',
      subAccountId,
      strategyVersion: '',
      symbol: '',
      fromDate: '',
      toDate: '',
    };
    const meter = () =>
      computeRiskMeters(
        current.risk_profile,
        current.risk_utilization,
        'USD',
      ).find((m) => m.key === 'drawdown_bps');
    const projected = projectDetailForViewingTarget(detail, target);
    expect(projected.navText).toContain('未知');
    expect(projected.drawdownBpsText).toBe('未知');
    expect(meter()).toMatchObject({
      usedText: '未知',
      remainingText: '未知',
      utilizationPct: null,
    });
    current.equity = '0';
    current.risk_utilization.current_drawdown_bps = '0';
    expect(projectDetailForViewingTarget(detail, target)).toMatchObject({
      navText: '0 USD',
      drawdownBpsText: '0 bps',
    });
    expect(meter()?.usedText).toBe('0 bps');
  },
);

it('keeps configured daily loss limits separate from unknown usage and remaining funds', async () => {
  const overview = structuredClone(syntheticSubaccountOverview);
  const paper = overview.entities[0];
  paper.equity = null;
  paper.unrealized_pnl = null;
  paper.risk_utilization.current_drawdown_bps = null;
  mountRoute('/portfolio/risk?view=preorder', {
    handler: ({ pathname }) =>
      pathname === '/api/v1/accounts/subaccounts'
        ? Response.json(overview)
        : Response.json({}, { status: 404 }),
  });
  const cards = await screen.findAllByText(
    '日亏损熔断线',
    {},
    { timeout: 5000 },
  );
  const accounts = [paper, ...paper.sub_accounts];
  expect(cards).toHaveLength(accounts.length);
  accounts.forEach((account, i) => {
    const card = cards[i].closest('.risk-meter-card');
    expect(card).toHaveTextContent(
      `已用 未知 / 限额 ${account.risk_profile!.max_daily_loss} USD`,
    );
    expect(card).toHaveTextContent('剩余额度：未知');
    expect(card).not.toHaveTextContent('占用');
  });
});

it('submits zero daily orders and subsecond ages exactly, never reviving superseded checks', async () => {
  const posted: CapturedCall[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  mountRoute('/portfolio?portfolio=subaccounts', {
    products: ['portfolio'],
    async handler(call) {
      if (call.pathname === '/api/v1/accounts/subaccounts')
        return Response.json(syntheticSubaccountOverview);
      if (
        call.pathname.startsWith('/api/v1/accounts/subaccounts/') &&
        call.method === 'GET'
      )
        return Response.json(
          syntheticSubaccountDetails[call.pathname.split('/')[5]],
        );
      if (call.method === 'POST') {
        posted.push(call);
        if (posted.length === 1) await gate;
        return Response.json({
          applied: posted.length === 4,
          valid: true,
          target: 'sub_account',
          account_id: 'paper-core',
          sub_account_id: 'alpha-intraday',
          risk_profile_digest:
            syntheticSubaccountOverview.entities[0].sub_accounts[0]
              .risk_profile!.digest,
          strategy_version_ref: null,
          dominance_violations: [],
          state_breaches: [],
        });
      }
      return Response.json({}, { status: 404 });
    },
  });
  fireEvent.click(
    await screen.findByRole('button', { name: '2. 策略与父子风控绑定' }),
  );
  const change = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByLabelText(/仅更新子账户风控/));
  const preview = screen.getByText('预检校验');
  const save = screen.getByText('确认保存绑定');
  for (const invalid of ['', 'abc', '-1', '1.1']) {
    change('日内最大委托笔数', invalid);
    expect(preview).toBeDisabled();
    expect(save).toBeDisabled();
  }
  change('日内最大委托笔数', '0');
  change('行情最大时效', '0.0000000001');
  expect(preview).toBeDisabled();
  change('行情最大时效', '0.5');
  change('信号最大时效', '0.5');
  fireEvent.click(preview);
  await waitFor(() => expect(posted).toHaveLength(1));
  change('单笔上限', '30000');
  release();
  await waitFor(() => expect(preview).toBeEnabled());
  expect(screen.queryByText(/绑定预检通过/)).toBeNull();
  change('单笔上限', '12000.00');
  expect(screen.queryByText(/绑定预检通过/)).toBeNull();
  fireEvent.click(preview);
  await screen.findByText(/绑定预检通过/);
  await waitFor(() => expect(preview).toBeEnabled());
  change('单笔上限', '10000');
  expect(screen.queryByText(/绑定预检通过/)).toBeNull();
  expect(save).toBeDisabled();
  fireEvent.click(save);
  expect(posted).toHaveLength(2);
  fireEvent.click(preview);
  await waitFor(() => expect(posted).toHaveLength(3));
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await waitFor(() => expect(posted).toHaveLength(4));
  expect(await screen.findByText(/绑定已回读核验/)).toBeVisible();
  for (const [i, call] of posted.entries())
    expect(call.body).toMatchObject({
      dry_run: i < 3,
      strategy: null,
      risk_profile: {
        max_daily_orders: 0,
        max_quote_age_ns: 500000000,
        max_signal_age_ns: 500000000,
      },
    });
});

describe('current account reconciliation', () => {
  const target = {
    entityId: 'paper-core',
    subAccountId: '',
    strategyVersion: '',
    symbol: '',
    fromDate: '',
    toDate: '',
  };
  it('keeps all raw nanosecond fields on the right UTC day', async () => {
    const wire = JSON.stringify(syntheticSubaccountDetails['paper-core']);
    for (const [ns, day] of [
      ['1798243199999999999', '2026-12-25'],
      ['1798243200000000000', '2026-12-26'],
    ]) {
      vi.stubGlobal(
        'fetch',
        async () =>
          new Response(
            wire.replace(
              /("(?:signal_ts_ns|updated_ns|created_ns|at_ns)":)\d+/g,
              (_, k) => k + ns,
            ),
            { headers: { 'Content-Type': 'application/json' } },
          ),
      );
      const detail = await readSubaccountEntityDetail('paper-core');
      expect(detail.entity.sub_accounts[0].latest_signal?.signal_ts_ns).toBe(
        ns,
      );
      const events = projectDetailForViewingTarget(detail, {
        ...target,
        fromDate: day,
        toDate: day,
      }).annotations;
      for (const kind of ['risk_block', 'open_order', 'signal_open']) {
        expect(
          events.some((e) => e.kind === kind && e.isoTime.startsWith(day)),
        ).toBe(true);
      }
    }
  });
  it('distinguishes known zero, paid and missing fees', () => {
    for (const amount of ['0.00', '1.50', null]) {
      const detail = structuredClone(syntheticSubaccountDetails['paper-core']);
      const fill = detail.recent_fills[0];
      fill.fee_status = amount === null ? 'unknown' : 'known';
      fill.broker_fee = amount;
      fill.allocations[0].apportioned_fee = amount ?? '0';
      const event = projectDetailForViewingTarget(
        detail,
        target,
      ).annotations.find((e) => e.kind === 'fill' && e.symbol === fill.symbol)!;
      if (amount === null) {
        expect(event.feeText).toContain('未知');
        expect(event.pnlText).toContain('手续费未完备');
      } else
        expect(event.feeText).toContain(
          amount === '0.00' ? '0 USD' : '1.5 USD',
        );
    }
  });
  it.each([
    '/portfolio?portfolio=subaccounts',
    '/portfolio/risk?view=preorder',
  ])(
    'stops loading on failure and retries a single account on %s',
    async (route) => {
      let fail = true;
      mountRoute(route, {
        handler: ({ pathname }) => {
          if (pathname === '/api/v1/accounts/subaccounts')
            return Response.json({
              ...syntheticSubaccountOverview,
              entities: syntheticSubaccountOverview.entities.slice(0, 1),
            });
          if (pathname.endsWith('/paper-core') && !fail)
            return Response.json(syntheticSubaccountDetails['paper-core']);
          return Response.json({}, { status: 502 });
        },
      });
      const retry = await screen.findByRole('button', {
        name: '重试读取 paper-core 明细',
      });
      expect(
        screen.queryByText(
          /正在读取该实体账户对账明细|正在读取拦截审计明细|正在加载所选观察对象/,
        ),
      ).toBeNull();
      fail = false;
      fireEvent.click(retry);
      await waitFor(() =>
        expect(screen.queryByText(/paper-core 明细读取失败/)).toBeNull(),
      );
      if (route.includes('subaccounts')) {
        expect(await screen.findByText('fill-paper-501')).toBeInTheDocument();
        fail = true;
        fireEvent.click(
          screen.getByRole('button', { name: '刷新子账户与风控状态' }),
        );
        expect(
          await screen.findByText(/paper-core 明细读取失败/),
        ).toBeInTheDocument();
        expect(screen.queryByText('fill-paper-501')).toBeNull();
        expect(
          screen.getByRole('button', { name: '全局停止新增委托' }),
        ).toBeEnabled();
      }
    },
  );
});

describe('historical allocation evidence and account scope', () => {
  const all = {
    entityId: 'paper-core',
    subAccountId: '',
    strategyVersion: '',
    symbol: '',
    fromDate: '',
    toDate: '',
  };
  it('attributes each tracked leg independently of array order and current bindings', () => {
    const detail = structuredClone(syntheticSubaccountDetails['paper-core']);
    const fill = detail.recent_fills[0];
    const order = detail.open_orders[0];
    order.parent_tracking_id = fill.parent_tracking_id!;
    fill.allocations[0].filled_shares = 60;
    fill.allocations[0].apportioned_fee = '0.90';
    fill.allocations.push({
      ...fill.allocations[0],
      sub_account_id: 'beta-swing',
      child_tracking_id: 'other',
      filled_shares: 40,
      apportioned_fee: '0.60',
    });
    order.children = fill.allocations.map((a, i) => ({
      ...order.children[0],
      ...a,
      strategy_version_ref: detail.entity.sub_accounts[i].strategy_version_ref,
    }));
    detail.entity.sub_accounts[0].strategy_version_ref = 'other@v3';
    for (const [strategyVersion, qty, fee] of [
      ['momentum_orb@v2', '60', '0.9 USD'],
      ['mean_revert@v1', '40', '0.6 USD'],
    ]) {
      for (let i = 0; i < 2; i++) {
        fill.allocations.reverse();
        const events = projectDetailForViewingTarget(detail, {
          ...all,
          strategyVersion,
        }).annotations.filter((e) => e.kind === 'fill');
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({
          quantityText: qty,
          feeText: fee,
          strategyVersion,
        });
        expect(events[0].slippageText).toContain('未知');
      }
    }
    order.children.length = 0;
    expect(
      projectDetailForViewingTarget(detail, all).annotations.find(
        (e) => e.kind === 'fill',
      )?.strategyVersion,
    ).toBeNull();
  });
  it.each([
    {
      stale: { strategyVersion: 'retired@v1' },
      valid: { symbol: 'ALPHA.XNYS' },
    },
    {
      stale: { symbol: 'REMOVED.XNYS' },
      valid: { strategyVersion: 'momentum_orb@v2' },
    },
  ])(
    'removes only a missing preset filter $stale and retains valid scope',
    ({ stale, valid }) => {
      const detail = syntheticSubaccountDetails['paper-core'];
      const target = {
        ...all,
        subAccountId: 'alpha-intraday',
        fromDate: '2026-01-01',
        ...valid,
      };
      const restored = projectDetailForViewingTarget(detail, {
        ...target,
        ...stale,
      });
      expect(restored.target).toEqual(target);
      expect(restored.annotations.length).toBeGreaterThan(0);
      expect(restored.annotations).toEqual(
        projectDetailForViewingTarget(detail, target).annotations,
      );
      expect(restored.scopeLabel).toContain('已清空失效筛选');
    },
  );
  it.each([
    ['/portfolio?portfolio=subaccounts', '', '视角预设名称', '保存视角预设'],
    ['/portfolio/risk?view=preorder', '风险页', '风险页预设名称', '保存预设'],
  ])(
    'resaves only visible selections after restoring an obsolete preset on %s',
    async (path, prefix, label, save) => {
      window.localStorage.setItem(
        VIEWING_PRESETS_STORAGE_KEY,
        JSON.stringify([
          {
            id: 'prior',
            name: '旧条件',
            target: {
              ...all,
              strategyVersion: 'retired@v1',
              symbol: 'REMOVED.XNYS',
            },
          },
        ]),
      );
      mountRoute(path);
      fireEvent.click(
        await screen.findByText('套用预设：旧条件', {}, { timeout: 5000 }),
      );
      expect(await screen.findByText(/已清空失效筛选/)).toBeVisible();
      expect(screen.getByLabelText(prefix + '观察策略版本')).toHaveValue('');
      expect(screen.getByLabelText(prefix + '观察标的')).toHaveValue('');
      fireEvent.change(screen.getByLabelText(label), {
        target: { value: '新条件' },
      });
      fireEvent.click(screen.getByText(save));
      const saved = JSON.parse(
        window.localStorage.getItem(VIEWING_PRESETS_STORAGE_KEY)!,
      );
      expect(saved[0]).toMatchObject({ name: '新条件', target: all });
      fireEvent.change(screen.getByLabelText(prefix + '观察策略版本'), {
        target: { value: 'momentum_orb@v2' },
      });
      expect(screen.queryByText(/已清空失效筛选/)).not.toBeInTheDocument();
      expect(screen.getByLabelText(prefix + '观察策略版本')).toHaveValue(
        'momentum_orb@v2',
      );
    },
  );
  it('shows holds, withholds entity buckets and clears removed target presets', () => {
    const detail = structuredClone(syntheticSubaccountDetails['paper-core']);
    const sub = detail.entity.sub_accounts[0];
    const target = { ...all, subAccountId: sub.sub_account_id };
    sub.latest_signal!.delta_shares = 0;
    sub.latest_signal!.target_shares = sub.latest_signal!.active_held_shares;
    const a = projectDetailForViewingTarget(detail, target);
    expect(a.annotations.find((e) => e.kind === 'signal_hold')?.side).toBe(
      'HOLD',
    );
    for (const subAccountId of [
      'alpha-intraday',
      'beta-swing',
      EXTERNAL_UNASSIGNED_KEY,
    ]) {
      const summary = projectDetailForViewingTarget(detail, {
        ...all,
        subAccountId,
      });
      expect(summary.buckets).toHaveLength(0);
      expect(summary.bucketNote).toContain('整户');
    }
    detail.entity.sub_accounts.shift();
    const restored = projectDetailForViewingTarget(detail, target);
    expect(restored.target.subAccountId).toBe('');
    expect(restored.annotations).toEqual(
      projectDetailForViewingTarget(detail, all).annotations,
    );
  });
});

describe('account strategy execution receipts', () => {
  const path = '/api/v1/strategy-lab/account-strategies';
  const receipt = {
    channel: 'live',
    account_id: 'live-main',
    sub_account_id: 'live-quant-a',
    strategy_id: 'momentum_orb',
    strategy_version: '2',
    strategy_digest: 'a'.repeat(64),
    binding_revision: 1,
    instrument: 'SYN.XNYS',
    inputs: ['SYN.XNYS', 'ALT.XNAS'],
    status: 'holding',
    reason: null,
    held: 7,
    target: 20,
    stop_price: '90.000000000000000001',
    at_ns: '1764340201123456789',
    signal_ns: '1764340200000000000',
    last_order: {
      side: 'buy',
      status: 'partially_filled_cancelled',
      requested: 20,
      filled: 7,
      at_ns: '1764340201000000000',
    },
  };

  function workspace(response: () => Response) {
    return mountRoute('/portfolio?portfolio=subaccounts&tab=bind', {
      handler: (call) => {
        if (call.pathname === '/api/v1/accounts/subaccounts') {
          return Response.json(syntheticSubaccountOverview);
        }
        if (call.pathname === path) return response();
        return Response.json({}, { status: 404 });
      },
    });
  }

  it('keeps the latest IOC allocation separate from the signal and hides the old snapshot after a failed refresh', async () => {
    let failed = false;
    const { calls } = workspace(() =>
      failed
        ? Response.json({}, { status: 503 })
        : Response.json({
            schema: 'account-strategies.v1',
            strategies: [],
            receipts: [
              receipt,
              {
                ...receipt,
                channel: 'paper',
                account_id: 'paper-core',
                sub_account_id: 'alpha-intraday',
                binding_revision: 3,
                held: 0,
                stop_price: null,
                status: 'cancelled',
                last_order: {
                  ...receipt.last_order,
                  status: 'cancelled',
                  filled: 0,
                },
              },
            ],
          }),
    );
    const panel = within(
      await screen.findByRole(
        'region',
        { name: '账户策略回执' },
        { timeout: 5000 },
      ),
    );
    const live = within(
      await panel.findByRole('row', { name: /Live · live-main/ }),
    );
    expect(live.getByText('持仓中')).toBeVisible();
    expect(live.getByText('部分成交，余单已撤')).toBeVisible();
    expect(live.getByText('买入 · 成交 7 / 20 股')).toBeVisible();
    expect(live.getByText('止损 90.000000000000000001')).toBeVisible();
    expect(live.getByText(/依赖 SYN.XNYS、ALT.XNAS/)).toBeVisible();
    expect(live.getByText('回执时间异常或已过期')).toBeVisible();
    const paper = within(
      panel.getByRole('row', { name: /Paper · paper-core \/ alpha-intraday/ }),
    );
    expect(paper.getByText('买入 · 成交 0 / 20 股')).toBeVisible();
    expect(paper.getAllByText('零成交，已撤单')).toHaveLength(2);
    expect(paper.queryByText('部分成交，余单已撤')).toBeNull();
    expect(calls.filter((c) => c.pathname === path)).toMatchObject([
      { method: 'GET', search: '' },
    ]);
    failed = true;
    fireEvent.click(panel.getByRole('button', { name: '刷新回执' }));
    expect(await panel.findByText(/账户策略回执暂不可用/)).toBeVisible();
    expect(panel.queryByText('部分成交，余单已撤')).toBeNull();
  });

  it('does not associate a receipt from a different channel, account, revision or strategy with an active binding', async () => {
    workspace(() =>
      Response.json({
        schema: 'account-strategies.v1',
        strategies: [],
        receipts: [
          { ...receipt, channel: 'paper' },
          { ...receipt, account_id: 'another' },
          { ...receipt, sub_account_id: 'other' },
          { ...receipt, binding_revision: 2 },
          { ...receipt, strategy_version: 'v2' },
          { ...receipt, strategy_digest: 'b'.repeat(64) },
          { ...receipt, strategy_id: 'another' },
        ],
      }),
    );
    const panel = within(
      await screen.findByRole(
        'region',
        { name: '账户策略回执' },
        { timeout: 5000 },
      ),
    );
    expect(await panel.findAllByText('当前绑定暂无匹配回执')).toHaveLength(3);
    expect(panel.queryByText('部分成交，余单已撤')).toBeNull();
    expect(panel.queryByText(/ALT.XNAS/)).toBeNull();
  });

  it('fills the exact approved digest into a draft without making a write or reading the research library', async () => {
    const { calls } = workspace(() =>
      Response.json({
        schema: 'account-strategies.v1',
        receipts: [],
        strategies: ['a', 'b'].map((key) => ({
          title: '多输入测试',
          kind: 'minute',
          frequency: '1m',
          holding_bars: null,
          instrument: 'SYN.XNYS',
          inputs: ['SYN.XNYS', 'ALT.XNAS'],
          strategy_id: 'approved.minute',
          strategy_version: '1.0.0',
          strategy_digest: key.repeat(64),
        })),
      }),
    );
    const select = await screen.findByLabelText('从已登记策略选择');
    const option = within(select).getByRole('option', {
      name: /多输入测试.*ALT.XNAS.*bbbbbbbbbbbb/,
    });
    fireEvent.change(select, {
      target: { value: option.getAttribute('value') },
    });
    expect(screen.getByLabelText('策略标识')).toHaveValue('approved.minute');
    expect(screen.getByLabelText('策略版本')).toHaveValue('1.0.0');
    expect(screen.getByLabelText('策略内容摘要')).toHaveValue('b'.repeat(64));
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
    expect(calls.some((c) => c.pathname === '/api/v1/strategies')).toBe(false);
  });

  it('never reads private worker snapshots for guests or replay', async () => {
    const { calls } = mountRoute('/portfolio?portfolio=subaccounts', {
      subject: 'anonymous',
    });
    await screen.findByText('此页面需要 web 管理员会话。');
    expect(calls.some((c) => c.pathname === path)).toBe(false);
    cleanup();
    const replay = mountRoute('/portfolio?portfolio=replay&view=subaccounts');
    await screen.findByRole('region', {
      name: 'Paper 与 Live 实体账户并排总览',
    });
    expect(replay.calls.some((c) => c.pathname === path)).toBe(false);
  });
});

it('invalidates a strategy retry during each 504 read and after a changed binding, even if the earlier view returns', async () => {
  const overview = structuredClone(syntheticSubaccountOverview);
  const paper = overview.entities[0];
  const child = paper.sub_accounts[0];
  const next = {
    strategy_id: 'breakout_v3',
    strategy_version: 'v3',
    strategy_digest: 'd'.repeat(64),
    title: '合成交接',
    kind: 'lab',
    frequency: '1d',
    holding_bars: 3,
    instrument: 'ALPHA.XNYS',
    inputs: ['ALPHA.XNYS'],
  };
  let failRead = false;
  const { calls } = mountRoute('/portfolio?portfolio=subaccounts&tab=switch', {
    handler(call) {
      if (call.pathname === '/api/v1/strategy-lab/account-strategies')
        return Response.json({
          schema: 'account-strategies.v1',
          strategies: [next],
          receipts: [],
        });
      if (call.pathname === '/api/v1/accounts/subaccounts')
        return Response.json(overview);
      if (call.pathname === '/api/v1/accounts/subaccounts/paper-core')
        return failRead
          ? Response.json({}, { status: 503 })
          : Response.json({
              ...syntheticSubaccountDetails['paper-core'],
              entity: paper,
            });
      if (
        call.pathname ===
        '/api/v1/execution/subaccounts/paper-core/strategy-switch'
      )
        return Response.json({}, { status: 504 });
      return Response.json({}, { status: 404 });
    },
  });
  fireEvent.change(await screen.findByLabelText('选择换绑策略'), {
    target: { value: 'breakout_v3@vv3#' + next.strategy_digest },
  });
  fireEvent.click(screen.getByText(/暂停旧绑定新单并检查仓位/));
  const read = await screen.findByText('1. 先回读核实当前状态');
  const retry = screen.getByText('2. 确认未生效后重试');
  const clear = screen.getByText('清除挂起提示');
  const writes = () => calls.filter((c) => c.method === 'POST');
  expect(writes()).toHaveLength(1);
  expect(retry).toBeDisabled();
  expect(screen.getByLabelText('管理目标实体账户')).toBeDisabled();
  fireEvent.click(read);
  await waitFor(() => expect(retry).toBeEnabled());

  failRead = true;
  fireEvent.click(read);
  expect(retry).toBeDisabled();
  expect(clear).toBeDisabled();
  await waitFor(() => expect(read).toBeEnabled());
  expect(retry).toBeDisabled();
  expect(screen.getByText(/回读核实失败/)).toBeVisible();
  fireEvent.click(retry);
  expect(writes()).toHaveLength(1);

  failRead = false;
  child.binding_revision++;
  fireEvent.click(read);
  await waitFor(() => expect(read).toBeEnabled());
  expect(retry).toBeDisabled();
  expect(screen.getByText(/原确认已失效/)).toBeVisible();
  child.binding_revision--;
  fireEvent.click(read);
  await waitFor(() => expect(read).toBeEnabled());
  expect(retry).toBeDisabled();
  fireEvent.click(retry);
  expect(writes()).toHaveLength(1);
  fireEvent.click(clear);
  expect(screen.getByLabelText('管理目标实体账户')).toBeEnabled();
});

it.each([
  'applied without response',
  'unavailable readback',
  'never delivered',
  'binding changed before retry',
] as const)(
  'recovers an execution confirmation without an unintended second activation (%s)',
  async (scenario) => {
    const overview = structuredClone(syntheticSubaccountOverview);
    const paper = overview.entities[0];
    paper.reconciliation.external_quarantined = false;
    const child = paper.sub_accounts[0];
    child.execution_enabled = false;
    child.execution_mode = 'signal_only';
    let failRead = false;
    let sent = 0;
    const { calls } = mountRoute('/portfolio?portfolio=subaccounts&tab=mode', {
      handler(call) {
        if (call.pathname === '/api/v1/strategy-lab/account-strategies')
          return Response.json({
            schema: 'account-strategies.v1',
            receipts: [],
            strategies: [
              {
                strategy_id: 'momentum_orb',
                strategy_version: '2',
                strategy_digest: 'a'.repeat(64),
                title: '合成信号',
                kind: 'lab',
                frequency: '1d',
                holding_bars: 3,
                instrument: 'ALPHA.XNYS',
                inputs: ['ALPHA.XNYS'],
              },
            ],
          });
        if (call.pathname === '/api/v1/accounts/subaccounts')
          return Response.json(overview);
        if (call.pathname === '/api/v1/accounts/subaccounts/paper-core')
          return failRead
            ? Response.json({}, { status: 503 })
            : Response.json({
                ...syntheticSubaccountDetails['paper-core'],
                entity: paper,
              });
        if (call.pathname === '/api/v1/execution/subaccounts/paper-core/mode') {
          const body = call.body as { mode: string };
          if (body.mode === 'execution_enabled') {
            sent++;
            if (
              sent === 1 &&
              (scenario === 'never delivered' ||
                scenario === 'binding changed before retry')
            )
              return Response.json({}, { status: 504 });
            child.execution_enabled = true;
            child.execution_mode = 'execution_enabled';
            if (sent === 1 && scenario === 'applied without response')
              return Response.json({}, { status: 504 });
            if (sent === 1 && scenario === 'unavailable readback')
              failRead = true;
          } else {
            child.execution_enabled = false;
            child.execution_mode = 'disabled';
          }
          return Response.json(paper);
        }
        return Response.json({}, { status: 404 });
      },
    });
    const posts = () => calls.filter((c) => c.method === 'POST');
    await screen.findAllByText(/当前绑定暂无匹配回执/);
    fireEvent.click(await screen.findByText('开启委托（需核对预检摘要）'));
    const confirm = screen.getByText('核对预检摘要并确认开启委托');
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    const read = await screen.findByText('1. 先回读核实当前状态');
    const retry = screen.getByText('2. 确认未生效后重试');
    const clear = screen.getByText('清除挂起提示');
    expect(screen.queryByText(/已核对预检摘要并开启/)).toBeNull();
    expect(posts()).toHaveLength(1);
    expect(posts()[0].body).toMatchObject({
      mode: 'execution_enabled',
      sub_account_id: 'alpha-intraday',
      confirmation: {
        binding_revision: 3,
        strategy_digest: 'a'.repeat(64),
        strategy_version_ref: 'momentum_orb@v2',
      },
    });
    expect(retry).toBeDisabled();
    expect(clear).toBeDisabled();
    expect(
      screen.getByRole('button', { name: '全局停止新增委托' }),
    ).toBeEnabled();
    const target = screen.getByLabelText('管理目标实体账户');
    expect(target).toBeDisabled();
    fireEvent.change(target, { target: { value: 'live-main' } });
    expect(target).toHaveValue('paper-core');
    failRead = false;
    fireEvent.click(read);
    await waitFor(() => expect(clear).toBeEnabled());
    expect(posts()).toHaveLength(1);
    if (
      scenario === 'never delivered' ||
      scenario === 'binding changed before retry'
    ) {
      expect(retry).toBeEnabled();
      if (scenario === 'binding changed before retry') child.binding_revision++;
      fireEvent.click(retry);
      if (scenario === 'binding changed before retry') {
        expect(await screen.findByText(/原确认已失效/)).toBeVisible();
        expect(posts()).toHaveLength(1);
        expect(retry).toBeDisabled();
        expect(child.execution_enabled).toBe(false);
        return;
      }
      expect(await screen.findByText(/已核对预检摘要并开启/)).toBeVisible();
      expect(posts()).toHaveLength(2);
      const [first, second] = posts();
      expect(first.headers.get('Idempotency-Key')).toBeTruthy();
      expect(second.headers.get('Idempotency-Key')).toBe(
        first.headers.get('Idempotency-Key'),
      );
      expect(second.body).toEqual(first.body);
      return;
    }
    expect(retry).toBeDisabled();
    fireEvent.click(retry);
    expect(posts()).toHaveLength(1);
    expect(await screen.findByText(/原确认已失效/)).toBeVisible();
    fireEvent.click(clear);
    expect(screen.queryByText('核对预检摘要并确认开启委托')).toBeNull();
    fireEvent.click(screen.getByText(/确认切换为/));
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()[1].body).toMatchObject({
      mode: 'disabled',
      sub_account_id: 'alpha-intraday',
      confirmation: null,
    });
    expect(child.execution_enabled).toBe(false);
    expect(sent).toBe(1);
  },
);

it('keeps an applied begin with a lost receipt paused until an explicit exact abort, including after an account change', async () => {
  const overview = structuredClone(syntheticSubaccountOverview);
  const paper = overview.entities[0];
  const child = paper.sub_accounts[0];
  const next = {
    strategy_id: 'replacement',
    strategy_version: 'v2',
    strategy_digest: 'c'.repeat(64),
  };
  let withdrawn = false;
  const { calls } = mountRoute('/portfolio?portfolio=subaccounts&tab=switch', {
    handler(call) {
      if (call.pathname === '/api/v1/strategy-lab/account-strategies')
        return Response.json({
          schema: 'account-strategies.v1',
          receipts: [],
          strategies: withdrawn
            ? []
            : [
                {
                  ...next,
                  title: '合成交接',
                  kind: 'lab',
                  frequency: '1d',
                  holding_bars: 2,
                  instrument: 'ALPHA.XNYS',
                  inputs: ['ALPHA.XNYS'],
                },
              ],
        });
      if (call.pathname === '/api/v1/accounts/subaccounts')
        return Response.json(overview);
      if (call.pathname === '/api/v1/accounts/subaccounts/paper-core')
        return Response.json({
          ...syntheticSubaccountDetails['paper-core'],
          entity: paper,
        });
      if (
        call.pathname ===
        '/api/v1/execution/subaccounts/paper-core/strategy-switch'
      ) {
        const body = call.body as { action: string };
        if (body.action === 'begin') {
          Object.assign(child, {
            execution_mode: 'pausing_old_binding',
            execution_enabled: false,
            switch_state: 'awaiting_handoff',
            pending_strategy_ref: 'replacement@vv2',
            pending_strategy_digest: next.strategy_digest,
          });
          withdrawn = true;
          return Response.json({}, { status: 504 });
        }
        expect(body.action).toBe('abort');
        Object.assign(child, {
          binding_revision: 4,
          switch_state: 'steady',
          execution_mode: 'signal_only',
          execution_enabled: false,
          pending_strategy_ref: null,
          pending_strategy_digest: null,
        });
        return Response.json({
          account_id: paper.account_id,
          sub_account_id: child.sub_account_id,
          active_strategy_ref: child.strategy_version_ref,
          binding_revision: 4,
          switch_state: 'steady',
          execution_mode: 'signal_only',
          execution_enabled: false,
          pending_strategy_ref: null,
          pending_strategy_digest: null,
        });
      }
      return Response.json({}, { status: 404 });
    },
  });
  const writes = () => calls.filter((c) => c.method === 'POST');
  fireEvent.change(await screen.findByLabelText('选择换绑策略'), {
    target: { value: 'replacement@vv2#' + next.strategy_digest },
  });
  fireEvent.click(screen.getByText(/暂停旧绑定新单并检查仓位/));
  fireEvent.click(await screen.findByText('1. 先回读核实当前状态'));
  const clear = screen.getByText('清除挂起提示');
  await waitFor(() => expect(clear).toBeEnabled());
  expect(screen.getByText('2. 确认未生效后重试')).toBeDisabled();
  expect(screen.getByText(/原确认已失效/)).toBeVisible();
  fireEvent.click(clear);
  const change = (value: string) =>
    fireEvent.change(screen.getByLabelText('管理目标实体账户'), {
      target: { value },
    });
  change('live-main');
  expect(screen.queryByText('replacement@vv2')).toBeNull();
  expect(screen.getByText('中止切换')).toBeDisabled();
  change('paper-core');
  expect(screen.getByText(/确认交接并切入/)).toBeDisabled();
  expect(screen.getByText(/暂停旧绑定新单并检查仓位/)).toBeDisabled();
  expect(screen.getByText(/待交接版本/)).toHaveTextContent(
    next.strategy_digest,
  );
  expect(writes()).toHaveLength(1);
  fireEvent.click(screen.getByText('中止切换'));
  expect(
    await screen.findByText(/已中止 alpha-intraday 策略切换/),
  ).toBeVisible();
  expect(writes().map((c) => c.body)).toEqual(
    ['begin', 'abort'].map((action) => ({
      action,
      new_strategy: next,
      operator: 'web_admin',
      sub_account_id: 'alpha-intraday',
      binding_revision: 3,
      handoff_mode: null,
    })),
  );
  expect(child.binding_revision).toBe(4);
  expect(child.strategy_digest).toBe('a'.repeat(64));
  expect(child.execution_enabled).toBe(false);
});
