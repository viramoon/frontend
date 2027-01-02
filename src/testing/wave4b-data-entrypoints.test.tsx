import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readProjectedMarketChart } from '../api/marketChartWeb';
import type { Track } from '../api/marketWebModel';
import { webAlerts, webNotifications } from '../api/notificationsWeb';
import { webResearch } from '../api/researchWeb';
import { AppRoutes } from '../app/routes/AppRoutes';
import { DecisionSignalsDrawer } from '../components/DecisionSignalsDrawer';
import { mergeMarketHistories } from '../features/market/marketChartOptions';
import { Alerts } from '../features/notifications/Alerts';
import { Notifications } from '../features/notifications/Notifications';
import {
  OptionsFlowSummaryPanel,
  OptionsHistoryBatchPanel,
} from '../features/options/web/OptionsExtraPanels';
import { summarizeGreeks } from '../features/portfolio-risk/riskMath';
import { portfolioFixture } from '../features/portfolio/portfolioFixture';
import {
  syntheticSubaccountDetails,
  syntheticSubaccountOverview,
} from '../features/portfolio/subaccountSyntheticData';
import { FactorCatalog } from '../features/research/FactorCatalog';
import { useDecisionSignals } from '../hooks/useDecisionSignals';

let queryClient: QueryClient | undefined;

const csrf = 'csrf-wave4b-token';
const adminAll = {
  subject: 'admin',
  csrf_token: csrf,
  products: [
    'restricted_market_data',
    'portfolio',
    'strategy_research',
    'backtest_submission',
    'integrations',
    'notifications',
  ],
};

function mountApp(initialUrl: string) {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialUrl]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function mountElement(ui: React.ReactElement, initialUrl = '/') {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialUrl]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

function ConnectedSignalsHarness() {
  const state = useDecisionSignals({ replay: false });
  return <DecisionSignalsDrawer {...state} />;
}

beforeAll(async () => {
  await Promise.all([
    import('../features/backtest/Backtests'),
    import('../features/portfolio/PortfolioPage'),
    import('../features/portfolio/SubaccountControlCenter'),
    import('../features/system/SystemDetails'),
    import('../features/research/StrategyWorkbench'),
  ]);
});

afterEach(() => {
  cleanup();
  queryClient?.clear();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe('Wave 4B · 新生成契约端点与未展示数据入口', () => {
  it('progressively queries backtest worker-status (highlighting orphan unleased running jobs) and executes two-step job cancel with 504 read-back guidance', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    let cancelled = false;
    let cancelAttempts = 0;

    const jobRecord = () => ({
      id: 401,
      status: cancelled ? 'failed' : 'running',
      attempt: 1,
      created_at: '2026-11-19T14:00:00Z',
      started_at: '2026-11-19T14:00:02Z',
      finished_at: cancelled ? '2026-11-19T14:01:00Z' : null,
      error: cancelled ? 'job_cancelled' : null,
      request: {
        strategy: 'SmaCrossover',
        instrument_id: 'SPY.ARCA',
        start: '2025-01-01T00:00:00Z',
        end: '2025-06-01T00:00:00Z',
      },
      summary: null,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = input instanceof Request ? input : new Request(input, init);
        const url = new URL(req.url);
        calls.push(`${req.method} ${url.pathname}`);

        if (url.pathname === '/api/v1/me/capabilities') {
          return Response.json(adminAll);
        }
        if (url.pathname === '/api/v1/backtests/catalog') {
          return Response.json({
            strategies: ['SmaCrossover'],
            instruments: [
              {
                instrument_id: 'SPY.ARCA',
                earliest: '2020-01-02',
                latest: '2026-11-18',
              },
            ],
          });
        }
        if (url.pathname === '/api/v1/backtests' && req.method === 'GET') {
          return Response.json({ items: [jobRecord()], next_cursor: null });
        }
        if (url.pathname === '/api/v1/backtests/401' && req.method === 'GET') {
          return Response.json(jobRecord());
        }
        if (url.pathname === '/api/v1/backtests/worker-status') {
          return Response.json({
            as_of: '2026-11-19T14:00:30Z',
            queue_present: true,
            queued: 2,
            running: 3,
            leased_running: 2,
            unleased_running: 1,
          });
        }
        if (
          url.pathname === '/api/v1/backtests/401/cancel' &&
          req.method === 'POST'
        ) {
          expect(req.headers.get('X-CSRF-Token')).toBe(csrf);
          expect(req.headers.get('Origin')).toBe(window.location.origin);
          cancelAttempts += 1;
          if (cancelAttempts === 1) {
            return Response.json(
              { error: { code: 'upstream_timeout', message: 'Timed out' } },
              { status: 504 },
            );
          }
          cancelled = true;
          return Response.json(jobRecord());
        }
        throw new Error(`Unexpected request: ${req.method} ${url.pathname}`);
      }),
    );

    mountApp('/backtests?job=401');
    expect(await screen.findByText(/作业 #401/)).toBeVisible();
    expect(calls).not.toContain('GET /api/v1/backtests/worker-status');

    await user.click(screen.getByRole('button', { name: '展开队列态势' }));
    expect(await screen.findByText(/队列状态：已初始化/)).toBeVisible();
    expect(
      screen.getByText(/孤儿无租约作业告警：当前有 1 个运行中作业/),
    ).toBeVisible();
    expect(calls).toContain('GET /api/v1/backtests/worker-status');

    await user.click(screen.getByRole('button', { name: '取消作业' }));
    await user.click(screen.getByRole('button', { name: '确认取消作业 #401' }));

    expect(
      await screen.findByRole('button', { name: '回读核实作业状态' }),
    ).toBeVisible();

    await user.click(screen.getByRole('button', { name: '确认取消作业 #401' }));
    await waitFor(() =>
      expect(screen.getAllByText(/作业已取消/).length).toBeGreaterThan(0),
    );
  });

  it('keeps GET /api/v1/decisions/signals lazy until opened, preserves exact 18-decimal target_shares & nanosecond timestamps, paginates cursors, and renders 404 empty state', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    let mode: 'published' | 'unpublished' = 'published';

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = input instanceof Request ? input : new Request(input, init);
        const url = new URL(req.url);
        calls.push(`${req.method} ${url.pathname}${url.search}`);
        if (url.pathname === '/api/v1/me/capabilities') {
          return Response.json(adminAll);
        }
        if (url.pathname === '/api/v1/decisions/signals') {
          if (mode === 'unpublished') {
            return Response.json(
              {
                error: {
                  code: 'decision_not_published',
                  message: 'No published decision plan',
                },
              },
              { status: 404 },
            );
          }
          const after = url.searchParams.get('after');
          if (after === 'cur-page-1') {
            return Response.json({
              plan_sha256: 'a'.repeat(64),
              schema_version: 1,
              access: {
                license: 'internal_research',
                record_local: true,
                derive_non_display: true,
                redistribute: false,
              },
              next_cursor: null,
              items: [
                {
                  kind: 'strategy_bundle',
                  signal: {
                    instrument_id: 'QQQ.XNAS',
                    target_shares: '-15.000000000000000009',
                    signal_ts: '1763568060123456789',
                    replay_offset: '256',
                    session: '2026-11-19',
                    recipe: 'alpha.bundle',
                    reason: 'rebalance_short',
                  },
                },
              ],
            });
          }
          return Response.json({
            plan_sha256: 'a'.repeat(64),
            schema_version: 1,
            access: {
              license: 'internal_research',
              record_local: true,
              derive_non_display: true,
              redistribute: false,
            },
            next_cursor: 'cur-page-1',
            items: [
              {
                kind: 'sma_crossover',
                signal: {
                  cursor: 'cur-page-1',
                  instrument_id: 'SPY.ARCA',
                  target_shares: '42.123456789012345678',
                  decision_ts: '1763568000123456789',
                  exchange_ts: '1763568000000000001',
                  first_available_ts: '1763568000500000000',
                  source: 'ibkr',
                  product: 'us_equities_l1',
                  channel: 'bars_1d',
                  license: 'internal_research',
                  epoch: '7',
                  seq: '9007199254740993',
                  replay_offset: '128',
                },
              },
            ],
          });
        }
        throw new Error(`Unexpected request: ${url.pathname}`);
      }),
    );

    mountElement(<ConnectedSignalsHarness />);
    expect(calls).toEqual([]);

    await user.click(screen.getByRole('button', { name: '展开决策信号流水' }));
    expect(await screen.findByText('42.123456789012345678')).toBeVisible();
    expect(screen.getByText(/1763568000123456789 ns/)).toBeVisible();
    expect(screen.getByText('sma_crossover')).toBeVisible();

    await user.click(screen.getByRole('button', { name: '下一页信号' }));
    expect(await screen.findByText('-15.000000000000000009')).toBeVisible();
    expect(screen.getByText('strategy_bundle')).toBeVisible();

    cleanup();
    queryClient?.clear();
    mode = 'unpublished';
    mountElement(<ConnectedSignalsHarness />);
    await user.click(screen.getByRole('button', { name: '展开决策信号流水' }));
    expect(await screen.findByText(/当前尚未发布审批决策信号包/)).toBeVisible();
  });

  it('renders 4-way independent FinanceCircuits, progressive readiness & staleness probes, finance-gaps explorer, and Wave 4A BackupStatus DR fields on /system', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = input instanceof Request ? input : new Request(input, init);
        const url = new URL(req.url);
        calls.push(`${req.method} ${url.pathname}${url.search}`);

        switch (url.pathname) {
          case '/api/v1/me/capabilities':
            return Response.json(adminAll);
          case '/api/v1/system/status':
            return Response.json({
              web: {
                version: '0.1.0',
                commit: '87d27d9ce18e8ccfd00e5432533b85207d3350b2',
                started_at: '2026-11-19T12:00:00Z',
              },
              database: { ok: true, latency_ms: 2 },
              finance: {
                ok: false,
                latency_ms: 48,
                circuit: 'open',
                circuits: {
                  research: {
                    phase: 'closed',
                    consecutive_failures: 0,
                    independent: true,
                  },
                  market: {
                    phase: 'closed',
                    consecutive_failures: 0,
                    independent: true,
                  },
                  accounts: {
                    phase: 'closed',
                    consecutive_failures: 0,
                    independent: true,
                  },
                  radar: {
                    phase: 'open',
                    consecutive_failures: 3,
                    independent: true,
                  },
                },
              },
              market: {
                state: 'degraded',
                source: 'ibkr',
                fresh: false,
                instrument_count: 2,
                stale_count: 1,
                updated_at: '2026-11-19T14:25:00Z',
              },
              notifications: {
                state: 'degraded',
                pending: 2,
                failed: 1,
                failure_since: '2026-11-19T13:55:00Z',
              },
            });
          case '/api/v1/backtests/sample':
            return Response.json(
              { error: { code: 'not_found', message: 'none' } },
              { status: 404 },
            );
          case '/api/v1/system/dependencies':
            return Response.json({
              checked_at: '2026-11-19T14:30:00Z',
              checks: [],
            });
          case '/api/v1/backup/status':
            return Response.json({
              state: 'ok',
              alert: false,
              degraded: false,
              no_verified_point: false,
              observed_at: '2026-11-19T14:30:00Z',
              age_seconds: 600,
              last_recoverable_at: '2026-11-19T14:20:00Z',
              last_recoverable_point: 'rp-20261119-1420',
              last_full_at: '2026-11-19T00:00:00Z',
              last_hourly_at: '2026-11-19T14:20:00Z',
              last_isolated_restore: {
                point: 'rp-20261119-0000',
                recoverable_at: '2026-11-19T00:00:00Z',
                verified_at: '2026-11-19T01:00:00Z',
              },
              coverage: {
                status: 'observed',
                alert: false,
                age_seconds: 600,
                hourly_chain_length: 14,
                current_full_at: '2026-11-19T00:00:00Z',
                current_hourly_at: '2026-11-19T14:20:00Z',
                current_recoverable_at: '2026-11-19T14:20:00Z',
                current_recoverable_point: 'rp-20261119-1420',
              },
              disaster_recovery: {
                point: 'dr-20261119-1200',
                recoverable_at: '2026-11-19T12:00:00Z',
                verified_at: '2026-11-19T12:15:00Z',
                age_seconds: 9000,
                chain_records: 12,
                alert: false,
              },
            });
          case '/api/v1/quality/gaps':
            return Response.json({
              snapshot_at: '2026-11-19T14:30:00Z',
              coverage: [],
              items: [],
              next_cursor: null,
            });
          case '/healthz/ready':
            return Response.json(
              {
                status: 'degraded',
                checks: [
                  { name: 'database', ok: true, required: true },
                  { name: 'finance_radar_socket', ok: false, required: false },
                ],
              },
              { status: 503 },
            );
          case '/api/v1/market/status':
            return Response.json({
              state: 'stale',
              source: 'ibkr',
              max_age_seconds: 60,
              updated_at: '2026-11-19T14:30:00Z',
              instruments: [
                {
                  instrument: 'SPY.ARCA',
                  stale: true,
                  age_seconds: 185,
                  last_bar_at: '2026-11-19T14:26:55Z',
                },
              ],
            });
          case '/api/v1/quality/finance-gaps':
            return Response.json({
              as_of: '2026-11-19T14:30:00Z',
              access: {
                license: 'ibkr_l1',
                display_allowed: true,
                delay_tier: 'realtime',
              },
              total: 1,
              has_more: false,
              items: [
                {
                  instrument_id: 'SPY.ARCA',
                  channel: 'trades',
                  from_ts: '1763562000000000000',
                  to_ts: '1763562060000000000',
                  cause: 'disconnect',
                  outcome: 'backfilled',
                  count: '5',
                },
              ],
            });
          default:
            throw new Error(`Unexpected request: ${url.pathname}`);
        }
      }),
    );

    mountApp('/system');

    expect(
      await screen.findByText(/四路独立熔断明细（3\/4 正常）/),
    ).toBeVisible();
    expect(screen.getAllByText(/独立通道/).length).toBe(1);
    expect(
      (await screen.findAllByText(/rp-20261119-1420/)).length,
    ).toBeGreaterThan(0);
    expect(screen.getByText(/dr-20261119-1200/)).toBeVisible();

    expect(calls.some((c) => c.includes('/healthz/ready'))).toBe(false);
    expect(calls.some((c) => c.includes('/api/v1/market/status'))).toBe(false);
    expect(calls.some((c) => c.includes('/api/v1/quality/finance-gaps'))).toBe(
      false,
    );

    await user.click(screen.getByRole('button', { name: '展开就绪探针拆解' }));
    expect(await screen.findByText('finance_radar_socket')).toBeVisible();

    await user.click(
      screen.getByRole('button', { name: '展开逐标的时效明细' }),
    );
    expect(await screen.findByText('185 秒')).toBeVisible();

    await user.click(
      screen.getByRole('button', { name: '展开实时采集缺口检索' }),
    );
    await user.click(screen.getByRole('button', { name: '检索实时缺口' }));
    expect(await screen.findByText(/1763562000000000000 ns/)).toBeVisible();
  });

  it('loads subaccount control & kill-switch audit ledger only when opened and supports before pagination', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = input instanceof Request ? input : new Request(input, init);
        const url = new URL(req.url);
        calls.push(`${req.method} ${url.pathname}${url.search}`);

        if (url.pathname === '/api/v1/me/capabilities') {
          return Response.json({
            subject: 'admin',
            csrf_token: csrf,
            products: ['portfolio'],
          });
        }
        if (url.pathname === '/api/v1/accounts/subaccounts') {
          return Response.json(syntheticSubaccountOverview);
        }
        if (url.pathname.startsWith('/api/v1/accounts/subaccounts/')) {
          if (url.pathname === '/api/v1/accounts/subaccounts/audit') {
            const before = url.searchParams.get('before');
            return Response.json({
              next_before: before ? null : 88,
              items: [
                {
                  audit_id: before ? 87 : 88,
                  action: 'stop_new_orders',
                  actor_subject: 'admin',
                  target_account_id: 'DU-PAPER-01',
                  target_sub_account_id: 'sub-alpha',
                  idempotency_key: before ? 'idem-older-87' : 'idem-latest-88',
                  request_sha256: 'c'.repeat(64),
                  outcome_status: 'succeeded',
                  http_status: 200,
                  error_code: null,
                  created_at: '2026-11-19T14:10:00Z',
                  completed_at: '2026-11-19T14:10:01Z',
                },
              ],
            });
          }
          const subId = decodeURIComponent(url.pathname.split('/').pop() ?? '');
          return Response.json(
            syntheticSubaccountDetails[subId] ??
              Object.values(syntheticSubaccountDetails)[0],
          );
        }
        throw new Error(`Unexpected request: ${url.pathname}`);
      }),
    );

    mountApp('/portfolio?portfolio=subaccounts');
    expect(
      await screen.findByRole('heading', { name: '交易控制与停单记录' }),
    ).toBeVisible();
    expect(
      calls.some((c) => c.includes('/api/v1/accounts/subaccounts/audit')),
    ).toBe(false);

    await user.click(
      screen.getByRole('button', { name: '展开交易控制与停单记录' }),
    );
    expect(await screen.findByText('#88')).toBeVisible();
    expect(screen.getByText('筛选只影响显示')).toBeVisible();
    await user.click(screen.getByText('查看追踪编号'));
    expect(screen.getByText('idem-latest-88')).toBeVisible();

    await user.click(screen.getByRole('button', { name: '查看更早记录' }));
    expect(await screen.findByText('#87')).toBeVisible();
    expect(screen.getByText('idem-older-87')).not.toBeVisible();
    await user.click(screen.getByText('查看追踪编号'));
    expect(screen.getByText('idem-older-87')).toBeVisible();
  });

  it('supports 1w projected charts with adjustment & leftward next_start merge, options flow summary/history panels, and per-position + net Rho Greeks', async () => {
    const user = userEvent.setup();

    // 1. Portfolio Greeks: exact signed net Rho & progressive per-position Greeks on replay
    const netGreeks = summarizeGreeks(portfolioFixture.positions);
    const rhoMetric = netGreeks.metrics.find((m) => m.key === 'rho');
    expect(rhoMetric).toEqual({
      key: 'rho',
      value: '-0.52',
      covered: 1,
    });

    mountApp('/portfolio?portfolio=replay');
    expect(await screen.findByText('合成回放 · 示例数据')).toBeVisible();
    expect(
      screen.queryByRole('columnheader', { name: 'Rho' }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '展开持仓 Greeks' }));
    expect(screen.getByRole('columnheader', { name: 'Rho' })).toBeVisible();
    expect(screen.getByText('0.05200')).toBeVisible();
    cleanup();

    // 2. Market chart 1w + adjustment + beforeTime leftward merge
    const chartUrls: URL[] = [];
    let flowReads = 0;
    let historyReads = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = input instanceof Request ? input : new Request(input, init);
        const url = new URL(req.url);
        if (url.pathname === '/api/v1/market/chart') {
          chartUrls.push(url);
          const older = url.searchParams.get('end') === '2026-11-02T00:00:00Z';
          const adjustment = url.searchParams.get('adjustment') ?? 'raw';
          return Response.json({
            series: {
              instrument_id: 'SPY.ARCA',
              source: 'ibkr',
              product: 'us_equities_l1',
              timeframe: '1w',
              adjustment,
            },
            as_of: '2026-11-19T21:00:00Z',
            next_start: older ? null : '2026-10-26T00:00:00Z',
            provenance: {
              license: 'ibkr_l1',
              display: 'authorized_display',
              delay_tier: 'delayed',
              calendar_id: 'XNYS',
              market_timezone: 'America/New_York',
            },
            coverage: {
              closed_bars: 1,
              returned_closed_bars: 1,
              history_complete: older,
              returned_provisional: false,
              first_closed_open_ts: older
                ? '2026-10-26T00:00:00Z'
                : '2026-11-02T00:00:00Z',
              last_closed_end_ts: older
                ? '2026-11-02T00:00:00Z'
                : '2026-11-09T00:00:00Z',
            },
            indicators: [],
            rows: [
              {
                provisional: false,
                indicator_values: [],
                bar: older
                  ? {
                      open_ts: '2026-10-26T00:00:00Z',
                      end_ts: '2026-11-02T00:00:00Z',
                      open: '570.00',
                      high: '575.00',
                      low: '568.00',
                      close: '572.50',
                      volume: '1200000',
                    }
                  : {
                      open_ts: '2026-11-02T00:00:00Z',
                      end_ts: '2026-11-09T00:00:00Z',
                      open: '572.50',
                      high: '581.00',
                      low: '571.00',
                      close: '580.25',
                      volume: '1400000',
                    },
              },
            ],
          });
        }
        if (url.pathname === '/api/v1/options/flow') {
          flowReads++;
          return Response.json({
            as_of: '2026-11-02T15:30:00Z',
            next_offset: null,
            access: {
              source: 'ibkr',
              product: 'opra',
              license: 'synthetic',
              display_live: true,
              record_local: false,
              derive_non_display: true,
              backup_personal_drive: false,
            },
            items: [
              {
                clue: {
                  generation: 1,
                  observed_at: '2026-11-02T14:35:00Z',
                  con_id: 7001,
                  cohort: { expiry: '2026-11-20' },
                  rule_version: 'v1',
                  multiplier: '100',
                  observation: {
                    kind: 'volume_increase',
                    evidence: {
                      delta_contracts: '120',
                      estimated_premium: '36000.50',
                      earlier_cumulative_volume: {
                        value: '330',
                        received_at: '2026-11-02T14:34:00Z',
                      },
                      later_cumulative_volume: {
                        value: '450',
                        received_at: '2026-11-02T14:35:00Z',
                      },
                      comparison: {
                        elapsed_millis: 60000,
                        baseline_samples: 12,
                        elevated: true,
                      },
                    },
                  },
                },
                budget: { phase: 'steady' },
                coverage: {
                  covered: [],
                  uncovered: [],
                  unknown: [],
                },
              },
            ],
          });
        }
        if (url.pathname === '/api/v1/options/history') {
          historyReads++;
          return Response.json({
            underlying_con_id: 756733,
            start: '1793629800000000000',
            end: '1793633400000000000',
            as_of: '2026-11-02T15:30:00Z',
            next_offset: null,
            access: {
              source: 'ibkr',
              product: 'opra',
              license: 'synthetic',
              display_live: true,
              record_local: false,
              derive_non_display: true,
              backup_personal_drive: false,
            },
            items: [
              {
                instrument_id: 'SPY 261120C00580000',
                result: {
                  status: 'available',
                  bars: [
                    {
                      minute: '2026-11-02T14:35:00Z',
                      data: {
                        open: '2.95',
                        high: '3.10',
                        low: '2.90',
                        close: '3.05',
                        volume: '120',
                      },
                    },
                  ],
                },
              },
            ],
          });
        }
        throw new Error(`Unexpected request: ${url.pathname}`);
      }),
    );

    const syntheticTrack = {
      partition: {
        instrument_id: 'SPY.ARCA',
        source: 'ibkr',
        product: 'us_equities_l1',
        channel: 'bars_1d',
        venue: 'ARCA',
      },
      window: {
        policy: { license: 'ibkr_l1' },
        records: [],
        observedAt: '2026-11-19T21:00:00Z',
      },
      indexed: {
        lastAvailable: '2026-11-19T21:00:00Z',
      },
    } as unknown as Track;

    const latestWeek = await readProjectedMarketChart(
      syntheticTrack,
      '1w',
      false,
      new AbortController().signal,
      { adjustment: 'split' },
    );
    expect(latestWeek?.adjustment).toBe('拆股复权');
    expect(latestWeek?.delayTier).toBe('delayed');
    expect(latestWeek?.nextStart).toBe('2026-10-26T00:00:00Z');
    const olderWeek = await readProjectedMarketChart(
      syntheticTrack,
      '1w',
      false,
      new AbortController().signal,
      {
        adjustment: 'split',
        nextStart: latestWeek?.nextStart ?? undefined,
        beforeTime: latestWeek?.bars[0]?.time,
      },
    );
    const merged = mergeMarketHistories(olderWeek!, latestWeek!);
    expect(merged.bars.map((b) => b.close)).toEqual(['572.50', '580.25']);
    expect(chartUrls[0].searchParams.get('timeframe')).toBe('1w');
    expect(chartUrls[0].searchParams.get('adjustment')).toBe('split');

    // 3. Progressive Options Flow Summary & Historical Batch Panels
    mountElement(
      <>
        <OptionsFlowSummaryPanel defaultConId="7001" />
        <OptionsHistoryBatchPanel />
      </>,
    );
    await user.click(screen.getByRole('button', { name: '展开统一流水汇总' }));
    await user.click(screen.getByRole('button', { name: '查询流水汇总' }));
    expect(await screen.findByText(/36,000\.50|36000\.50/)).toBeVisible();

    await user.click(
      screen.getByRole('button', { name: '展开期权历史批次台账' }),
    );
    await user.click(screen.getByRole('button', { name: '查询历史批次台账' }));
    expect(await screen.findByText('3.05 → 3.05')).toBeVisible();
    await user.click(screen.getByRole('button', { name: '查询流水汇总' }));
    await user.click(screen.getByRole('button', { name: '查询历史批次台账' }));
    expect(flowReads).toBe(2);
    expect(historyReads).toBe(2);
  });

  it('exposes multi-round factor evaluation history, historical SharpeComparison, and alert/notification duplicate, reminder_seconds, DND/digest delivery, unacknowledged=true & silence audit', async () => {
    const user = userEvent.setup();
    const alertQueries: string[] = [];
    let savedRuleBody: Record<string, unknown> | null = null;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = input instanceof Request ? input : new Request(input, init);
        const url = new URL(req.url);

        if (url.pathname === '/api/v1/me/capabilities') {
          return Response.json(adminAll);
        }
        if (url.pathname === '/api/v1/factors') {
          return Response.json({
            items: [
              {
                factor_id: 'mom.rev',
                version: '1.0.0',
                state: 'observe_only',
                tradable: false,
                selectable_for_backtest: false,
                details: {
                  kind: 'historical',
                  source_commit: '87d27d9c',
                  decision: {
                    passed: true,
                    cost_bps: '5.0',
                    rule: 'oos_sharpe_positive',
                    verdict: '历史样本外 Sharpe 优于静态基准',
                    comparisons: {
                      '5y': {
                        main_sharpe: '1.4200',
                        static_sharpe: '0.8800',
                        difference: '0.5400',
                        outperformance: true,
                        flip: false,
                      },
                    },
                  },
                },
              },
            ],
            next_cursor: null,
          });
        }
        if (url.pathname === '/api/v1/factors/mom.rev/evaluations') {
          const limit = Number(url.searchParams.get('limit') ?? '1');
          const makeEval = (evalId: string, dataVer: string, ic: string) => ({
            evaluation_id: evalId,
            factor_id: 'mom.rev',
            version: '1.0.0',
            data_version: dataVer,
            cost_bps: '5.0',
            quantile_count: 5,
            access: {
              license: 'internal',
              record_local: true,
              derive_non_display: true,
              redistribute: false,
            },
            peer_factors: [],
            windows: [
              {
                window: {
                  phase: 'out_of_sample',
                  start: '2025-01-02',
                  end: '2026-01-02',
                },
                scored_coverage: '0.98',
                factor_coverage: '0.99',
                gross_information: { count: 250, mean: '0.045', ratio: '1.35' },
                net_information: { count: 250, mean: '0.038', ratio: '1.12' },
                redundancy: {},
                ic: { '1': { count: 250, mean: ic, ratio: '1.10' } },
                quantiles: [
                  {
                    cumulative_gross_return: '0.1800',
                    cumulative_net_return: '0.1520',
                    total_turnover: '1.20',
                  },
                ],
                benchmark: { cumulative_net_return: '0.0800' },
              },
            ],
          });
          const all = [
            makeEval('eval-round-2', 'snap-2026Q3', '0.0620'),
            makeEval('eval-round-1', 'snap-2026Q1', '0.0480'),
          ];
          return Response.json({
            schema_version: 1,
            as_of: '2026-11-19T12:00:00Z',
            items: all.slice(0, limit),
            next_cursor: null,
          });
        }
        if (
          url.pathname === '/api/v1/factors/mom.rev/evaluations/eval-round-2'
        ) {
          return Response.json({
            item: {
              evaluation_id: 'eval-round-2',
              factor_id: 'mom.rev',
              version: '1.0.0',
              data_version: 'snap-2026Q3',
              cost_bps: '5.0',
              quantile_count: 5,
              access: {
                license: 'internal',
                record_local: true,
                derive_non_display: true,
                redistribute: false,
              },
              peer_factors: [],
              windows: [
                {
                  window: {
                    phase: 'out_of_sample',
                    start: '2025-01-02',
                    end: '2026-01-02',
                  },
                  scored_coverage: '0.98',
                  factor_coverage: '0.99',
                  gross_information: {
                    count: 250,
                    mean: '0.045',
                    ratio: '1.35',
                  },
                  net_information: { count: 250, mean: '0.038', ratio: '1.12' },
                  redundancy: {},
                  ic: { '1': { count: 250, mean: '0.0620', ratio: '1.10' } },
                  quantiles: [
                    {
                      cumulative_gross_return: '0.1800',
                      cumulative_net_return: '0.1520',
                      total_turnover: '1.20',
                    },
                  ],
                  benchmark: { cumulative_net_return: '0.0800' },
                },
              ],
            },
          });
        }
        if (url.pathname === '/api/v1/alerts') {
          alertQueries.push(url.search);
          return Response.json({
            next_cursor: null,
            items: [
              {
                id: 'alert-dup-1',
                sequence: '101',
                condition: 'source_unavailable',
                severity: 'urgent',
                phase: 'ongoing',
                disposition: 'pending',
                incident_active: true,
                duplicate_count: 4,
                last_duplicate_at: '2026-11-19T14:28:00Z',
                observed_at: '2026-11-19T14:00:00Z',
                created_at: '2026-11-19T14:00:00Z',
                acknowledged_at: null,
                silenced_until: '2026-11-19T16:00:00Z',
                deliveries: [
                  {
                    id: 'deliv-1',
                    kind: 'outage_digest',
                    status: 'pending',
                    created_at: '2026-11-19T14:00:00Z',
                    updated_at: '2026-11-19T14:05:00Z',
                    available_at: '2026-11-19T23:00:00Z',
                    defer_reason: 'quiet_hours',
                    deferrals: [
                      {
                        deferred_at: '2026-11-19T14:05:00Z',
                        available_at: '2026-11-19T23:00:00Z',
                        reason: 'quiet_hours',
                      },
                    ],
                    suppression_reason: null,
                    summary_id: 'sum-digest-9',
                    summary_status: 'pending',
                    summary_attempts: [],
                    summary_deferrals: [],
                    attempts: [],
                  },
                ],
              },
            ],
          });
        }
        if (url.pathname === '/api/v1/alerts/alert-dup-1/silence') {
          return Response.json({
            active: true,
            silence: {
              until: '2026-11-19T16:00:00Z',
              reason: '网关例行维护窗口',
              started_by: 'ops_lead',
              started_at: '2026-11-19T14:02:00Z',
            },
          });
        }
        if (url.pathname === '/api/v1/notification-rules') {
          return Response.json({
            next_cursor: null,
            items: [
              {
                id: 'rule-1',
                condition: 'source_unavailable',
                severity: 'urgent',
                revision: 2,
                enabled: true,
                email_enabled: true,
                min_occurrences: 1,
                cooldown_seconds: 300,
                reminder_seconds: 1800,
                silenced_until: null,
              },
            ],
          });
        }
        if (
          url.pathname === '/api/v1/notification-rules/rule-1' &&
          req.method === 'GET'
        ) {
          return Response.json({
            id: 'rule-1',
            condition: 'source_unavailable',
            severity: 'urgent',
            revision: 2,
            enabled: true,
            email_enabled: true,
            min_occurrences: 1,
            cooldown_seconds: 300,
            reminder_seconds: 1800,
            silenced_until: null,
          });
        }
        if (
          url.pathname === '/api/v1/notification-rules/rule-1' &&
          req.method === 'PUT'
        ) {
          savedRuleBody = (await req.json()) as Record<string, unknown>;
          return Response.json({
            ...savedRuleBody,
            id: 'rule-1',
            revision: 3,
            silenced_until: null,
          });
        }
        throw new Error(`Unexpected request: ${req.method} ${url.pathname}`);
      }),
    );

    // Factor multi-round evaluations + historical SharpeComparison
    mountElement(<FactorCatalog adapter={webResearch} />, '/factors');
    const sharpeSummary = await screen.findByText(/历史窗口 Sharpe 对比检验/);
    await user.click(sharpeSummary);
    expect(screen.getByText('1.4200')).toBeVisible();
    await user.click(screen.getByRole('button', { name: '对比历史多轮评估' }));
    expect(await screen.findByText('eval-round-1')).toBeVisible();
    expect(screen.getByText('snap-2026Q1')).toBeVisible();
    cleanup();

    // Alerts: duplicate_count, DND deferral, outage_digest, unacknowledged=true, on-demand silence audit
    mountElement(<Alerts adapter={webAlerts} />, '/alerts');
    expect(await screen.findByText('重复归并 ×4')).toBeVisible();
    expect(screen.getByText('故障汇总摘要')).toBeVisible();
    expect(screen.getAllByText(/静默时段（DND）延后/).length).toBeGreaterThan(
      0,
    );

    await user.click(screen.getByRole('button', { name: '查看静默审计' }));
    expect(await screen.findByText(/网关例行维护窗口/)).toBeVisible();
    expect(screen.getByText(/ops_lead/)).toBeVisible();

    await user.click(
      screen.getByRole('button', { name: '服务端仅拉取未确认' }),
    );
    await waitFor(() =>
      expect(alertQueries.some((q) => q.includes('unacknowledged=true'))).toBe(
        true,
      ),
    );
    cleanup();

    // Notifications: reminder_seconds editing
    mountElement(
      <Notifications
        adapter={webNotifications}
        testKey={null}
        setTestKey={() => {}}
      />,
      '/settings/notifications',
    );
    const reminderInput = await screen.findByLabelText('重复提醒间隔（秒）');
    expect(reminderInput).toHaveValue(1800);
    await user.clear(reminderInput);
    await user.type(reminderInput, '3600');
    await user.click(screen.getByRole('button', { name: '保存规则' }));
    await waitFor(() => expect(savedRuleBody?.reminder_seconds).toBe(3600));
  });

  it('supports ResearchLineageView server-side catalog filters, cursor load-more pagination, and license expires_at_ns display', async () => {
    const user = userEvent.setup();
    const catalogUrls: URL[] = [];

    const makeItem = (id: string) => ({
      envelope: {
        object_ref: {
          kind: 'factor_definition',
          id,
          version: '1.0.0',
          digest: 'f'.repeat(64),
        },
        category: 'factors',
        canonical_uri: `fertile://factors/${id}@1.0.0`,
        source: 'finance',
        created_at_ns: 1763568000000000000,
        as_of_ns: 1763568000000000000,
        quality_status: 'verified',
        review_state: 'approved',
        visibility_partition: 'research_private',
        instruments: ['SPY.ARCA'],
        topics: ['momentum'],
        license: {
          license_id: 'lic-internal-2027',
          derive_allowed: true,
          display_allowed: true,
          cross_device: false,
          hosted_colab: false,
          expires_at_ns:
            (Math.floor(Date.now() / 1000) + 86_400) * 1_000_000_000,
          revoked: false,
          revoked_reason: null,
        },
      },
      dependencies: [],
      outputs: [],
      consumers: [],
      legacy_aliases: [],
      metadata: {
        title: `因子 ${id}`,
        parameters: {},
        data_gaps: [],
        combination_weights: {},
        applicability_limits: [],
      },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = input instanceof Request ? input : new Request(input, init);
        const url = new URL(req.url);

        if (url.pathname === '/api/v1/me/capabilities') {
          return Response.json(adminAll);
        }
        if (url.pathname === '/api/v1/factors') {
          return Response.json({ items: [], next_cursor: null });
        }
        if (url.pathname === '/api/v1/research/catalog') {
          catalogUrls.push(url);
          const cursor = url.searchParams.get('cursor');
          return Response.json({
            schema_version: '1.0',
            active_release_id: 'rel-2026-11',
            total: 2,
            next_cursor: cursor ? null : 'cat-cursor-2',
            items: [makeItem(cursor ? 'mom.page2' : 'mom.page1')],
          });
        }
        if (url.pathname === '/api/v1/research/lineage') {
          const id = url.searchParams.get('id') ?? 'mom.page1';
          return Response.json({
            schema_version: '1.0',
            root: makeItem(id),
            forward_dependencies: [],
            reverse_consumers: [],
            edges: [],
            total_edges: 0,
            integrity: {
              dangling_refs_count: 0,
              has_cycles: false,
              holdout_leak_detected: false,
              license_tainted: false,
            },
          });
        }
        throw new Error(`Unexpected request: ${url.pathname}`);
      }),
    );

    mountElement(<FactorCatalog adapter={webResearch} />, '/factors');
    expect(catalogUrls).toHaveLength(0);

    await user.click(
      screen.getByRole('button', { name: '展开血缘与期权叠加' }),
    );
    expect(await screen.findByText(/许可到期/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: '加载更多目录项' }));
    await waitFor(() =>
      expect(
        catalogUrls.some(
          (u) => u.searchParams.get('cursor') === 'cat-cursor-2',
        ),
      ).toBe(true),
    );
    expect(
      screen.getByRole('option', { name: /因子 mom\.page2/ }),
    ).toBeInTheDocument();

    await user.click(screen.getByText(/服务端目录筛选/));
    await user.selectOptions(screen.getByLabelText('目录筛选质量'), 'verified');
    await user.selectOptions(
      screen.getByLabelText('目录筛选审核状态'),
      'approved',
    );
    await user.type(screen.getByLabelText('目录筛选标的'), 'SPY.ARCA');
    await user.click(screen.getByRole('button', { name: '应用目录筛选' }));

    await waitFor(() =>
      expect(
        catalogUrls.some(
          (u) =>
            u.searchParams.get('quality_status') === 'verified' &&
            u.searchParams.get('review_state') === 'approved' &&
            u.searchParams.get('instrument') === 'SPY.ARCA',
        ),
      ).toBe(true),
    );
  });
});
