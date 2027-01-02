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
import { currentPermit, targetPermit } from '../api/channelPermit';
import { WebRequestError } from '../api/index';
import {
  createSubaccountIdempotencyKey,
  normalizeSubaccountError,
  type EntityAccountDetailWithValuation,
  type EntityAccountViewWithValuation,
  type GatewaySetExecutionModeRequestWithPersistent,
  type SubAccountOverviewWithValuation,
} from '../api/subaccountsWeb';
import { AppRoutes } from '../app/routes/AppRoutes';
import type { AccountStrategies } from '../domain/accountStrategies';
import {
  formatBlockReason,
  isLiveGrantPersistent,
  summarizeTradeAuthorization,
} from '../domain/subaccountAttribution';
import { ExecutionModeControl } from '../features/portfolio/ExecutionModeControl';
import { SubaccountControlCenter } from '../features/portfolio/SubaccountControlCenter';
import {
  confirmationFor,
  executionBlock,
  type GuardedWrite,
} from '../features/portfolio/accountControl';
import {
  syntheticSubaccountDetails,
  syntheticSubaccountOverview,
} from '../features/portfolio/subaccountSyntheticData';

let queryClient: QueryClient;

const LIVE_REF = 'grant-live-' + 'b'.repeat(32);
const STRAT_ALPHA_DIGEST = 'a'.repeat(64);
const NOW_MS = 1_799_000_000_000;
const LEGACY_EXPIRY_NS = 1_799_003_600_000_000_000;
const LEGACY_EXPIRY_ISO = new Date(
  Number(BigInt(LEGACY_EXPIRY_NS) / 1_000_000n),
).toISOString();
// Issued 24 hours (> 8 hours) before the earlier of Date.now() and NOW_MS
const ISSUED_24H_AGO_NS = String(
  BigInt(Math.min(Date.now(), NOW_MS) - 24 * 60 * 60 * 1000) * 1_000_000n,
);

const TEST_CATALOG: AccountStrategies = {
  schema: 'account-strategies.v1',
  receipts: [],
  strategies: [
    {
      strategy_id: 'momentum_orb',
      strategy_version: '2',
      strategy_digest: STRAT_ALPHA_DIGEST,
      title: '开盘区间动量日线',
      kind: 'declaration',
      instrument: 'ALPHA.XNYS',
      inputs: ['ALPHA.XNYS'],
      frequency: '1d',
      holding_bars: 7,
    },
  ],
};

function makePersistentLiveEntity(
  overrides: Partial<EntityAccountViewWithValuation> = {},
): EntityAccountViewWithValuation {
  const base = structuredClone(syntheticSubaccountOverview.entities[1]);
  return {
    ...base,
    account_id: 'live-persistent',
    environment: 'live',
    live_authorized: true,
    live_grant_persistent: true,
    live_grant_mode: 'persistent',
    live_grant_expires_ns: null,
    execution_mode: 'disabled',
    execution_enabled: false,
    block_reasons: [],
    ...overrides,
  };
}

function makeTemporaryLiveEntity(
  overrides: Partial<EntityAccountViewWithValuation> = {},
): EntityAccountViewWithValuation {
  const base = structuredClone(syntheticSubaccountOverview.entities[1]);
  return {
    ...base,
    account_id: 'live-temp-legacy',
    environment: 'live',
    live_authorized: true,
    live_grant_persistent: false,
    live_grant_mode: 'temporary',
    live_grant_expires_ns: 1_799_003_600_000_000_000,
    execution_mode: 'signal_only',
    execution_enabled: false,
    block_reasons: [],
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
  };
}

afterEach(() => {
  cleanup();
  queryClient?.clear();
  vi.unstubAllGlobals();
});

describe('persistent trade authorization domain & channelPermit rules', () => {
  it('accepts persistent Live host grants beyond 8 hours and rejects contradictory or expired temporary grants', () => {
    const persistentSlot = {
      configured: true,
      armed: true,
      simulated: false,
      targetAccountId: 'live-persistent',
      liveGrant: {
        accountId: 'live-persistent',
        reference: LIVE_REF,
        issuedNs: ISSUED_24H_AGO_NS,
        expiresNs: null,
        persistent: true,
        mode: 'persistent' as const,
      },
      entities: [{ id: 'live-persistent', children: [] }],
    };

    // Valid even 24 hours (> 8 hours) after issuance
    const permit = targetPermit(
      persistentSlot,
      'live',
      'live-persistent',
      null,
      NOW_MS,
    );
    expect(permit).toEqual({
      reference: LIVE_REF,
      issuedNs: ISSUED_24H_AGO_NS,
      expiresNs: null,
      expiry: null,
      persistent: true,
      mode: 'persistent',
    });

    // Reject contradictory persistent grant states
    expect(
      currentPermit(
        {
          ...persistentSlot,
          liveGrant: {
            ...persistentSlot.liveGrant,
            persistent: false,
            mode: 'persistent',
          },
        },
        'live',
        'live-persistent',
        NOW_MS,
      ),
    ).toBeNull();
    expect(
      currentPermit(
        {
          ...persistentSlot,
          liveGrant: {
            ...persistentSlot.liveGrant,
            expiresNs: '1799003600000000000',
          },
        },
        'live',
        'live-persistent',
        NOW_MS,
      ),
    ).toBeNull();
    expect(
      currentPermit(
        {
          ...persistentSlot,
          liveGrant: {
            ...persistentSlot.liveGrant,
            mode: 'temporary',
            persistent: true,
          },
        },
        'live',
        'live-persistent',
        NOW_MS,
      ),
    ).toBeNull();
    expect(
      currentPermit(
        {
          ...persistentSlot,
          liveGrant: {
            ...persistentSlot.liveGrant,
            mode: 'none',
          },
        },
        'live',
        'live-persistent',
        NOW_MS,
      ),
    ).toBeNull();

    // Legacy temporary grant never upgrades to persistent and still respects 8-hour ceiling + expiry
    const tempGrant = {
      accountId: 'live-temp-legacy',
      reference: LIVE_REF,
      issuedNs: String(BigInt(NOW_MS - 60_000) * 1_000_000n),
      expiresNs: String(BigInt(NOW_MS + 60_000) * 1_000_000n),
      persistent: false,
      mode: 'temporary' as const,
    };
    const tempPermit = currentPermit(
      {
        configured: true,
        armed: true,
        simulated: false,
        targetAccountId: 'live-temp-legacy',
        liveGrant: tempGrant,
      },
      'live',
      'live-temp-legacy',
      NOW_MS,
    );
    expect(tempPermit?.persistent).toBe(false);
    expect(tempPermit?.mode).toBe('temporary');
    expect(tempPermit?.expiry).toBeTruthy();
    // Expired legacy temporary grant is rejected
    expect(
      currentPermit(
        {
          configured: true,
          armed: true,
          simulated: false,
          targetAccountId: 'live-temp-legacy',
          liveGrant: tempGrant,
        },
        'live',
        'live-temp-legacy',
        NOW_MS + 120_000,
      ),
    ).toBeNull();
  });

  it('distinguishes persistent, legacy temporary, off, and Paper independent channels without upgrading legacy grants', () => {
    const persistent = makePersistentLiveEntity();
    expect(isLiveGrantPersistent(persistent)).toBe(true);
    const pSummary = summarizeTradeAuthorization(persistent);
    expect(pSummary.authState).toBe('persistent');
    expect(pSummary.authLabel).toBe('已开启（持久，无固定到期）');
    expect(pSummary.expiryIso).toBeNull();
    expect(pSummary.sessionIndependenceNote).toContain('登录会话过期不影响');

    const temporary = makeTemporaryLiveEntity();
    expect(isLiveGrantPersistent(temporary)).toBe(false);
    const tSummary = summarizeTradeAuthorization(temporary);
    expect(tSummary.authState).toBe('temporary');
    expect(tSummary.authLabel).toBe('已开启（旧短期许可，含到期时间）');
    expect(tSummary.expiryIso).toBe(LEGACY_EXPIRY_ISO);
    expect(tSummary.authDetail).toContain('不会静默升级为持久交易授权');

    // Contradictory entity (mode=persistent with non-null expires_ns) is NOT treated as persistent
    expect(
      isLiveGrantPersistent({
        ...persistent,
        live_grant_expires_ns: LEGACY_EXPIRY_NS,
      }),
    ).toBe(false);

    // Off Live entity
    const offLive = makePersistentLiveEntity({
      live_authorized: false,
      live_grant_persistent: false,
      live_grant_mode: 'none',
    });
    expect(summarizeTradeAuthorization(offLive).authLabel).toBe('未开启');

    // Paper entity stays independent
    const paper = syntheticSubaccountOverview.entities[0];
    const paperSummary = summarizeTradeAuthorization(paper);
    expect(paperSummary.authState).toBe('paper_independent');
    expect(paperSummary.authLabel).toContain('Paper 独立通道');
    expect(paperSummary.authLabel).toContain('与 Live 隔离');
  });

  it('maps new block reasons and error codes clearly and blocks execution on account/profile change or open orders', () => {
    for (const [code, fragment] of [
      ['live_authorization_expired', '旧短期实盘许可已过期'],
      ['live_authorization_account_changed', '绑定账号已变更'],
      ['live_authorization_profile_changed', '账户风控已变更'],
      ['reconcile_open_orders_required', '存在未决订单'],
    ] as const) {
      expect(formatBlockReason(code).label).toContain(fragment);
      const err = normalizeSubaccountError(
        new WebRequestError(409, 'blocked', code),
      );
      expect(err.message).toContain(fragment);
      const blockedEntity = makePersistentLiveEntity({
        block_reasons: [code],
      });
      expect(executionBlock(blockedEntity, undefined, TEST_CATALOG)).toContain(
        fragment,
      );
      expect(() =>
        confirmationFor(blockedEntity, undefined, TEST_CATALOG, LIVE_REF),
      ).toThrow();
    }
  });
});

describe('persistent trade authorization UI in SubaccountControlCenter & ExecutionModeControl', () => {
  it('renders three-column authorization/execution/block panel for persistent Live, legacy temporary Live, blocked Live, and isolated Paper', async () => {
    const paper = structuredClone(syntheticSubaccountOverview.entities[0]);
    const persistentLive = makePersistentLiveEntity();
    const temporaryLive = makeTemporaryLiveEntity();
    const blockedLive = makePersistentLiveEntity({
      account_id: 'live-recheck-blocked',
      live_authorized: false,
      live_grant_persistent: false,
      live_grant_mode: 'none',
      block_reasons: [
        'live_authorization_account_changed',
        'live_authorization_profile_changed',
        'reconcile_open_orders_required',
      ],
    });

    const overview: SubAccountOverviewWithValuation = {
      state: 'ready',
      generated_ms: NOW_MS,
      global_fence: null,
      entities: [paper, persistentLive, temporaryLive, blockedLive],
    };
    const details: Record<string, EntityAccountDetailWithValuation> = {
      'paper-core': makeDetail(paper),
      'live-persistent': makeDetail(persistentLive),
      'live-temp-legacy': makeDetail(temporaryLive),
      'live-recheck-blocked': makeDetail(blockedLive),
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (req: Request) => {
        const u = new URL(req.url);
        if (u.pathname === '/api/v1/me/capabilities') {
          return Response.json({
            subject: 'admin',
            products: ['portfolio'],
            csrf_token: 'csrf-auth-ui',
          });
        }
        if (u.pathname === '/api/v1/accounts/subaccounts') {
          return Response.json(overview);
        }
        if (u.pathname.startsWith('/api/v1/accounts/subaccounts/')) {
          const id = decodeURIComponent(u.pathname.split('/')[5] ?? '');
          return details[id]
            ? Response.json(details[id])
            : Response.json({}, { status: 404 });
        }
        return Response.json({}, { status: 404 });
      }),
    );

    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/portfolio?portfolio=subaccounts']}>
          <SubaccountControlCenter />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    // 1. Persistent Live card
    const persistentCard = await screen.findByRole('article', {
      name: '实体账户 live-persistent',
    });
    const persistentTriad = within(persistentCard).getByRole('region', {
      name: 'live-persistent 交易授权、执行状态与阻断原因',
    });
    expect(persistentTriad).toHaveTextContent('交易授权状态');
    expect(persistentTriad).toHaveTextContent('已开启（持久，无固定到期）');
    expect(persistentTriad).toHaveTextContent('登录会话过期不影响');
    expect(persistentTriad).toHaveTextContent('实际执行状态');
    expect(persistentTriad).toHaveTextContent('已关闭（阻止新增委托）');
    expect(persistentTriad).toHaveTextContent(
      '关闭后立即阻止新增委托，不会自动撤单或平仓',
    );
    expect(persistentTriad).toHaveTextContent('无阻断');

    // 2. Legacy temporary Live card — keeps expiry and NEVER mislabels as persistent
    const tempCard = screen.getByRole('article', {
      name: '实体账户 live-temp-legacy',
    });
    const tempTriad = within(tempCard).getByRole('region', {
      name: 'live-temp-legacy 交易授权、执行状态与阻断原因',
    });
    expect(tempTriad).toHaveTextContent('已开启（旧短期许可，含到期时间）');
    expect(tempTriad).toHaveTextContent(LEGACY_EXPIRY_ISO);
    expect(tempTriad).toHaveTextContent('不会静默升级为持久交易授权');
    expect(tempTriad).not.toHaveTextContent('已开启（持久，无固定到期）');

    // 3. Blocked Live card — displays clear Chinese explanations for account/profile change & open orders
    const blockedCard = screen.getByRole('article', {
      name: '实体账户 live-recheck-blocked',
    });
    const blockedTriad = within(blockedCard).getByRole('region', {
      name: 'live-recheck-blocked 交易授权、执行状态与阻断原因',
    });
    expect(blockedTriad).toHaveTextContent('未开启');
    expect(blockedTriad).toHaveTextContent('3 项阻断');
    expect(blockedTriad).toHaveTextContent('绑定账号已变更');
    expect(blockedTriad).not.toHaveTextContent(
      'live_authorization_account_changed',
    );
    expect(blockedTriad).toHaveTextContent('账户风控已变更');
    expect(blockedTriad).not.toHaveTextContent(
      'live_authorization_profile_changed',
    );
    expect(blockedTriad).toHaveTextContent('存在未决订单');
    expect(blockedTriad).not.toHaveTextContent(
      'reconcile_open_orders_required',
    );

    // 4. Paper card remains strictly isolated
    const paperCard = screen.getByRole('article', {
      name: '实体账户 paper-core',
    });
    const paperTriad = within(paperCard).getByRole('region', {
      name: 'paper-core 交易授权、执行状态与阻断原因',
    });
    expect(paperTriad).toHaveTextContent('Paper 独立通道');
    expect(paperTriad).toHaveTextContent('与 Live 隔离');
  });

  it('submits persistent Live enable confirmation without 8-hour TTL/expires_ns in both managed and standalone modes, and shows close boundary notice when disabling', async () => {
    const entity = makePersistentLiveEntity();
    const detail = makeDetail(entity);
    const postedBodies: GatewaySetExecutionModeRequestWithPersistent[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (req: Request) => {
        const u = new URL(req.url);
        if (u.pathname === '/api/v1/me/capabilities') {
          return Response.json({
            subject: 'admin',
            products: ['portfolio'],
            csrf_token: 'csrf-mode-test',
          });
        }
        if (u.pathname === '/manage/production/action') {
          return Response.json({
            status: {
              channels: {
                live: {
                  configured: true,
                  armed: true,
                  simulated: false,
                  targetAccountId: entity.account_id,
                  liveGrant: {
                    accountId: entity.account_id,
                    reference: LIVE_REF,
                    issuedNs: ISSUED_24H_AGO_NS,
                    expiresNs: null,
                    persistent: true,
                    mode: 'persistent',
                  },
                  entities: [{ id: entity.account_id, children: [] }],
                },
              },
            },
          });
        }
        if (
          u.pathname === `/api/v1/accounts/subaccounts/${entity.account_id}` &&
          req.method === 'GET'
        ) {
          return Response.json(detail);
        }
        if (
          u.pathname ===
            `/api/v1/execution/subaccounts/${entity.account_id}/mode` &&
          req.method === 'POST'
        ) {
          const body =
            (await req.json()) as GatewaySetExecutionModeRequestWithPersistent;
          postedBodies.push(body);
          detail.entity = {
            ...detail.entity,
            execution_mode: body.mode,
            execution_enabled: body.mode === 'execution_enabled',
          };
          return Response.json(detail.entity);
        }
        return Response.json({}, { status: 404 });
      }),
    );

    const notify = vi.fn();
    const write: GuardedWrite = async (_label, _id, prefix, execute) => {
      await execute(
        createSubaccountIdempotencyKey(prefix),
        new AbortController().signal,
      );
    };

    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });

    // 1. Managed mode with persistent host grant (> 8 hours old, no expiresNs)
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <ExecutionModeControl
          entity={entity}
          catalog={TEST_CATALOG}
          readCatalog={async () => TEST_CATALOG}
          busy={false}
          standalone={false}
          write={write}
          notify={notify}
        />
      </QueryClientProvider>,
    );

    // Default selected mode is 'disabled' -> close boundary notice is clearly visible
    expect(
      screen.getByText(
        /关闭后立即阻止新增委托，不会自动撤单或平仓，请单独核对已有挂单与持仓/,
      ),
    ).toBeVisible();

    // Switch to enabling -> shows persistent host grant without expiry countdown
    fireEvent.click(
      screen.getByRole('button', { name: '开启委托（需核对预检摘要）' }),
    );
    expect(
      await screen.findByText(
        /主机持久交易授权已核验 .* 已开启（持久，无固定到期）/,
      ),
    ).toBeVisible();
    expect(screen.queryByLabelText('授权有效时长')).toBeNull();
    expect(screen.queryByLabelText('上游签发到期纳秒')).toBeNull();

    const confirmBtn = screen.getByRole('button', {
      name: '核对预检摘要并确认开启委托',
    });
    await waitFor(() => expect(confirmBtn).toBeEnabled());
    fireEvent.click(confirmBtn);
    await waitFor(() => expect(postedBodies).toHaveLength(1));
    expect(postedBodies[0].mode).toBe('execution_enabled');
    expect(postedBodies[0].confirmation?.expires_ns).toBeNull();
    expect(postedBodies[0].confirmation?.live_grant_ref).toBe(LIVE_REF);
    expect(postedBodies[0].live_grant).toBeUndefined();

    // 2. Standalone mode with persistent Live entity -> no 8-hour TTL input required
    detail.entity = makePersistentLiveEntity();
    rerender(
      <QueryClientProvider client={queryClient}>
        <ExecutionModeControl
          entity={detail.entity}
          catalog={TEST_CATALOG}
          readCatalog={async () => TEST_CATALOG}
          busy={false}
          standalone={true}
          write={write}
          notify={notify}
        />
      </QueryClientProvider>,
    );
    fireEvent.click(
      screen.getByRole('button', { name: '开启委托（需核对预检摘要）' }),
    );
    expect(screen.getByText(/无需填写 8 小时有效时长或到期纳秒/)).toBeVisible();
    expect(screen.queryByLabelText('授权有效时长')).toBeNull();
    expect(screen.queryByLabelText('上游签发到期纳秒')).toBeNull();
    const standaloneConfirm = screen.getByRole('button', {
      name: '核对预检摘要并确认开启委托',
    });
    expect(standaloneConfirm).toBeEnabled();
    fireEvent.click(standaloneConfirm);
    await waitFor(() => expect(postedBodies).toHaveLength(2));
    expect(postedBodies[1].confirmation?.expires_ns).toBeNull();
    expect(postedBodies[1].live_grant).toBeUndefined();

    // 3. Disabling notifies clear close boundary without cancelling or liquidating
    fireEvent.click(screen.getByRole('button', { name: '已关闭' }));
    fireEvent.click(screen.getByRole('button', { name: '确认切换为已关闭' }));
    await waitFor(() => expect(postedBodies).toHaveLength(3));
    expect(postedBodies[2].mode).toBe('disabled');
    expect(notify).toHaveBeenLastCalledWith(
      expect.stringContaining('不会自动撤单或平仓'),
    );
  });

  it('keeps persistent trade authorization invisible to anonymous visitors', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (req: Request) => {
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
      }),
    );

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
    expect(
      calls.some(
        (p) =>
          p.includes('/subaccounts') || p.includes('/manage/production/action'),
      ),
    ).toBe(false);
    expect(screen.queryByText(/交易授权状态/)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/已开启（持久，无固定到期）/),
    ).not.toBeInTheDocument();
  });
});
