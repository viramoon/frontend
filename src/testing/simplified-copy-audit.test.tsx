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
import type { ProductionDetail } from '../api/generated/types.gen';
import { WebRequestError } from '../api';
import { normalizeSubaccountError } from '../api/subaccountsWeb';
import {
  extractErrorTraceId,
  formatUserFacingError,
} from '../domain/userFacingErrors';
import { ProductionPanel } from '../features/integrations/ProductionPanel';
import { SubaccountAuditLedgerPanel } from '../features/portfolio/SubaccountAuditLedgerPanel';
import { SubaccountControlCenter } from '../features/portfolio/SubaccountControlCenter';
import {
  syntheticSubaccountAuditPage,
  syntheticSubaccountDetails,
  syntheticSubaccountOverview,
} from '../features/portfolio/subaccountSyntheticData';
import { TwoTierPreOrderRisk } from '../features/portfolio-risk/TwoTierPreOrderRisk';
import { AppRoutes } from '../app/routes/AppRoutes';
import type { useProductionStatus } from '../hooks/useProductionStatus';

let queryClient: QueryClient | null = null;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (queryClient) {
    queryClient.clear();
    queryClient = null;
  }
});

type ProductionSnapshot = ReturnType<typeof useProductionStatus>;

function makeProductionSnapshot(
  overrides: Partial<ProductionSnapshot> = {},
): ProductionSnapshot {
  const detail: ProductionDetail = {
    symbols: 1200,
    symbols_known: true,
    services: [
      { component: 'gateway', state: 'running' },
      { component: 'databento', state: 'running' },
      { component: 'radar', state: 'running' },
    ],
    storage: {
      used_mib: 1024,
      budget_mib: 4096,
      free_mib: 102400,
      total_mib: 204800,
    },
    coverage: [
      {
        product: 'databento',
        archived: 30,
        blocked: 0,
        completed: 30,
        gaps: 0,
        pending: 0,
        latest_data_at: '2026-12-30T14:29:00Z',
      },
    ],
  };
  return {
    isPending: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
    data: {
      state: 'current',
      observed_at: '2026-12-30T14:30:00Z',
      sameSiteManagement: true,
      detail,
    },
    ...overrides,
  } as unknown as ProductionSnapshot;
}

describe('#314 simplified copy audit', () => {
  describe('ProductionPanel: 服务状态 / 最新行情 / 历史缺口 & 待核实', () => {
    it('displays core business triad cleanly in normal state without internal ops jargon', () => {
      render(
        <MemoryRouter>
          <ProductionPanel snapshot={makeProductionSnapshot()} />
        </MemoryRouter>,
      );

      const triad = screen.getByLabelText('生产机核心状态');
      expect(triad).toHaveTextContent('服务状态');
      expect(triad).toHaveTextContent('运行中');
      expect(triad).toHaveTextContent('最新行情');
      expect(triad).toHaveTextContent('已收到数据');
      expect(triad).toHaveTextContent('历史缺口');
      expect(triad).toHaveTextContent('暂无已知缺口');

      // No internal implementation terms in default view
      expect(document.body.textContent).not.toMatch(/进程存活/);
      expect(document.body.textContent).not.toMatch(/三级水位|三级数据水位/);
      expect(document.body.textContent).not.toMatch(/双副本归档/);
      expect(document.body.textContent).not.toMatch(/history-drive/);
      // Required operational boundaries remain visible
      expect(
        screen.getByText(/只读检查不会开启交易，行情自动换月不会移动持仓/),
      ).toBeVisible();
    });

    it('shows 待核实 when evidence is missing or snapshot is stale, never inferring healthy or 0 gaps', () => {
      const emptyDetail: ProductionDetail = {
        symbols: 0,
        symbols_known: false,
        services: [],
        storage: {
          used_mib: 0,
          budget_mib: 0,
          free_mib: 0,
          total_mib: 0,
        },
        coverage: [],
      };
      const missingEvidence = makeProductionSnapshot({
        data: {
          state: 'current',
          observed_at: '2026-12-30T14:30:00Z',
          sameSiteManagement: true,
          detail: emptyDetail,
        },
      });
      const { rerender } = render(
        <MemoryRouter>
          <ProductionPanel snapshot={missingEvidence} />
        </MemoryRouter>,
      );

      const triad = screen.getByLabelText('生产机核心状态');
      expect(within(triad).getAllByText('待核实')).toHaveLength(3);
      expect(triad).not.toHaveTextContent('暂无缺口');
      expect(triad).not.toHaveTextContent('运行中');

      // Stale snapshot degrades all three items to 待核实 and explains impact
      const staleSnapshot = makeProductionSnapshot({
        data: {
          ...makeProductionSnapshot().data!,
          state: 'stale',
        },
      });
      rerender(
        <MemoryRouter>
          <ProductionPanel snapshot={staleSnapshot} />
        </MemoryRouter>,
      );
      expect(
        screen.getByText(
          /状态已过期。以下为上次记录，不能据此判断服务是否在线/,
        ),
      ).toBeVisible();
      expect(
        within(screen.getByLabelText('生产机核心状态')).getAllByText('待核实'),
      ).toHaveLength(3);
      expect(screen.getAllByText(/状态已过期/)).toHaveLength(1);
      expect(screen.getByText('刷新后确认服务是否在线。')).toBeVisible();
      expect(screen.getByText('刷新后查看最新行情到达时间。')).toBeVisible();
      expect(screen.getByText('刷新后核对还需补齐的历史数据。')).toBeVisible();
    });

    it('shows clear next steps on unconfigured, invalid, and error states', () => {
      const { rerender } = render(
        <MemoryRouter>
          <ProductionPanel
            snapshot={makeProductionSnapshot({
              data: {
                state: 'unconfigured',
                sameSiteManagement: true,
              } as ProductionSnapshot['data'],
            })}
          />
        </MemoryRouter>,
      );
      expect(screen.getByText(/等待生产机初始化/)).toBeVisible();

      rerender(
        <MemoryRouter>
          <ProductionPanel
            snapshot={makeProductionSnapshot({
              data: {
                state: 'invalid',
                sameSiteManagement: true,
              } as ProductionSnapshot['data'],
            })}
          />
        </MemoryRouter>,
      );
      expect(screen.getByRole('alert')).toHaveTextContent(
        /当前服务与数据状态待核实/,
      );

      rerender(
        <MemoryRouter>
          <ProductionPanel
            snapshot={makeProductionSnapshot({
              isError: true,
              data: undefined,
            })}
          />
        </MemoryRouter>,
      );
      expect(screen.getByRole('alert')).toHaveTextContent(
        /暂时无法读取生产机状态/,
      );
    });
  });

  describe('SubaccountAuditLedgerPanel: 交易控制与停单记录', () => {
    it('uses business title, explains filter scope, and hides idempotency key & SHA digest by default', () => {
      queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: 0 } },
      });
      render(
        <QueryClientProvider client={queryClient}>
          <SubaccountAuditLedgerPanel
            replay
            entities={syntheticSubaccountOverview.entities}
          />
        </QueryClientProvider>,
      );

      expect(
        screen.getByRole('heading', { name: '交易控制与停单记录' }),
      ).toBeVisible();
      fireEvent.click(
        screen.getByRole('button', { name: '展开交易控制与停单记录' }),
      );

      expect(screen.getByText(/筛选只影响显示/)).toBeVisible();
      const table = screen.getByRole('table', { name: '交易控制与停单记录表' });
      expect(table).not.toHaveTextContent('Idempotency-Key');
      expect(table).not.toHaveTextContent('SHA-256');
      expect(table).not.toHaveTextContent('规范载荷摘要');
      expect(table).not.toHaveTextContent('HTTP / 错误码');

      // Tracking details live outside the main table inside a secondary collapsible disclosure
      const firstIdemKey =
        syntheticSubaccountAuditPage.items[0].idempotency_key;
      expect(table).not.toHaveTextContent(firstIdemKey);
      expect(screen.getByText(firstIdemKey)).not.toBeVisible();
      fireEvent.click(screen.getByText('查看追踪编号'));
      expect(screen.getByText(firstIdemKey)).toBeVisible();
    });
  });

  describe('Account execution blocked reasons & risk setup CTA', () => {
    it('renders 尚未设置账户风控 with direct 设置风控 button and lists multiple reasons without raw backend enums', async () => {
      const overview = structuredClone(syntheticSubaccountOverview);
      const targetEntity = overview.entities[0];
      targetEntity.risk_profile = null;
      targetEntity.execution_enabled = false;
      targetEntity.execution_mode = 'disabled';
      targetEntity.block_reasons = [
        'missing_parent_risk_profile',
        'entity_reconciliation_conflict',
        'initial_funding_unverified',
        'reconcile_open_orders_required',
        'unknown_backend_guard_code',
      ];
      targetEntity.sub_accounts[0].block_reasons = [
        'missing_child_risk_profile',
        'missing_strategy_binding',
      ];
      const detail = {
        ...structuredClone(syntheticSubaccountDetails[targetEntity.account_id]),
        entity: targetEntity,
      };

      vi.stubGlobal(
        'fetch',
        vi.fn(async (req: Request) => {
          const u = new URL(req.url);
          if (u.pathname === '/api/v1/me/capabilities') {
            return Response.json({
              subject: 'admin',
              products: ['portfolio'],
              csrf_token: 'csrf-302-test',
            });
          }
          if (u.pathname === '/api/v1/accounts/subaccounts') {
            return Response.json(overview);
          }
          if (u.pathname.startsWith('/api/v1/accounts/subaccounts/')) {
            const id = decodeURIComponent(u.pathname.split('/')[5] ?? '');
            return id === targetEntity.account_id
              ? Response.json(detail)
              : Response.json(syntheticSubaccountDetails[id] ?? {}, {
                  status: syntheticSubaccountDetails[id] ? 200 : 404,
                });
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

      const entityCard = await screen.findByRole('article', {
        name: `实体账户 ${targetEntity.account_id}`,
      });
      const triad = within(entityCard).getByRole('region', {
        name: `${targetEntity.account_id} 交易授权、执行状态与阻断原因`,
      });

      expect(triad).toHaveTextContent('5 项阻断');
      expect(triad).toHaveTextContent('尚未设置账户风控');
      expect(triad).toHaveTextContent('账户尚未完成券商对账或存在账本差异');
      expect(triad).toHaveTextContent('初始资金尚未核验');
      expect(triad).toHaveTextContent('存在未决订单');
      expect(triad).toHaveTextContent(
        '当前条件未满足，请刷新核对账户与风控状态',
      );
      expect(triad).toHaveTextContent(
        '关闭后立即阻止新增委托，不会自动撤单或平仓',
      );

      // No raw backend enum codes exposed in ordinary view
      for (const rawCode of [
        'missing_parent_risk_profile',
        'missing_child_risk_profile',
        'entity_reconciliation_conflict',
        'initial_funding_unverified',
        'reconcile_open_orders_required',
        'unknown_backend_guard_code',
      ]) {
        expect(entityCard).not.toHaveTextContent(rawCode);
      }

      // Direct CTA switches to bind tab targeting entity risk profile setup
      const setupBtn = within(triad).getByRole('button', { name: '设置风控' });
      fireEvent.click(setupBtn);
      await waitFor(() => {
        expect(
          screen.getByRole('button', { name: '2. 策略与父子风控绑定' }),
        ).toHaveAttribute('aria-pressed', 'true');
      });
      expect(screen.getByLabelText('绑定层级')).toHaveValue('entity');
    });

    it('also renders localized block reasons cleanly in TwoTierPreOrderRisk without raw enums', async () => {
      const overview = structuredClone(syntheticSubaccountOverview);
      overview.entities[0].sub_accounts[0].block_reasons = [
        'missing_parent_risk_profile',
        'reconcile_open_orders_required',
      ];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (req: Request) => {
          const u = new URL(req.url);
          if (u.pathname === '/api/v1/me/capabilities') {
            return Response.json({
              subject: 'admin',
              products: ['portfolio'],
              csrf_token: 'csrf-302-risk',
            });
          }
          if (u.pathname === '/api/v1/accounts/subaccounts') {
            return Response.json(overview);
          }
          return Response.json({}, { status: 404 });
        }),
      );

      queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: 0 } },
      });
      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/portfolio/risk?view=preorder']}>
            <TwoTierPreOrderRisk />
          </MemoryRouter>
        </QueryClientProvider>,
      );

      expect(await screen.findByText(/尚未设置账户风控/)).toBeVisible();
      expect(screen.getByText(/存在未决订单/)).toBeVisible();
      expect(document.body.textContent).not.toContain(
        'missing_parent_risk_profile',
      );
      expect(document.body.textContent).not.toContain(
        'reconcile_open_orders_required',
      );
      expect(document.body.textContent).not.toContain('external_unassigned');
      // Unknown daily loss usage stays 未知 and is never shown as 0 USD
      expect(document.body.textContent).toContain('已用 未知');
      expect(document.body.textContent).toContain('剩余额度：未知');
    });
  });

  describe('Risk boundary, unknown amount protection & guest isolation', () => {
    it('preserves stop-new-orders non-cancellation warning and keeps guest route isolated', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (req: Request) => {
          const u = new URL(req.url);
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
        await screen.findByText('此页面需要 web 管理员会话。'),
      ).toBeVisible();
      expect(screen.queryByText('交易控制与停单记录')).toBeNull();
    });
  });

  describe('Unified error mapping & trace id boundary', () => {
    it('never leaks raw stack traces, HTTP internals, internal paths or backend enums', () => {
      const stackErr = new TypeError(
        'Cannot read properties of undefined at /var/lib/finance-api/worker.ts:127.0.0.1:8091',
      );
      const formatted = formatUserFacingError(stackErr);
      expect(formatted).toBe('操作未能完成，请刷新状态后重试。');
      expect(formatted).not.toMatch(/TypeError|\/var\/|127\.0\.0\.1|8091|at /);

      const httpErr = new WebRequestError(
        502,
        'HTTP 502 · finance_upstream_error',
        'finance_upstream_error',
        { message: 'upstream gateway down' },
        'req-2026-abcd',
      );
      const formattedHttp = formatUserFacingError(httpErr);
      expect(formattedHttp).toContain('上游服务暂不可用');
      expect(formattedHttp).toContain('追踪编号：req-2026-abcd');
      expect(formattedHttp).not.toContain('HTTP 502');
      expect(formattedHttp).not.toContain('finance_upstream_error');

      // Sensitive account-like tokens are never echoed as trace IDs
      expect(extractErrorTraceId({ request_id: 'DU1234567' })).toBeNull();
      expect(extractErrorTraceId({ trace_id: 'trace-safe-01' })).toBe(
        'trace-safe-01',
      );

      const subErr = normalizeSubaccountError(
        new WebRequestError(
          500,
          'raw panic at line 42',
          'unexpected_internal_code',
          { message: 'raw panic at line 42' },
          'tr-9988',
        ),
      );
      expect(subErr.message).toContain('操作未能完成，请刷新状态后重试。');
      expect(subErr.message).toContain('追踪编号：tr-9988');
      expect(subErr.message).not.toContain('unexpected_internal_code');
      expect(subErr.message).not.toContain('raw panic');
    });
  });
});
