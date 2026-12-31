import '@testing-library/jest-dom/vitest';
import { createHash } from 'node:crypto';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';
import { GuestBoard } from '../app/routes/GuestBoard';
import {
  decimalBarPercent,
  decimalSign,
  maxDecimalMagnitude,
  signedDecimalDelta,
} from '../domain/decimal';
import { canonicalJson } from '../domain/research/studies';
import { labMetricDelta } from '../domain/research/strategyLab';
import { RunComparison } from '../features/research/LabComparison';

beforeAll(async () => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.setAttribute('open', '');
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.removeAttribute('open');
        this.dispatchEvent(new Event('close'));
      },
    },
  });
  await Promise.all([
    import('../app/routes/OperationsRoutes'),
    import('../app/routes/ResearchRoutes'),
  ]);
});

function LocationProbe() {
  const location = useLocation();
  return (
    <output aria-label="当前测试路由">
      {location.pathname + location.search + location.hash}
    </output>
  );
}

function mountApp(
  initialEntry: string,
  responder: (req: Request, url: URL) => Response | Promise<Response>,
) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const req =
        input instanceof Request ? input : new Request(String(input), init);
      const url = new URL(req.url, window.location.origin);
      calls.push(`${req.method} ${url.pathname}${url.search}`);
      return responder(req, url);
    }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <LocationProbe />
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { calls, client, ...view };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

describe('Issue #226 · 精确 BigInt 十进制辅助运算与策略实验室 Δ 对照', () => {
  it('computes exact sub-ULP decimal deltas, signs, magnitudes, and bar percentages without floats', () => {
    expect(decimalSign('0.00000000000000000000')).toBe(0);
    expect(decimalSign('-0.00000000000000000001')).toBe(-1);
    expect(decimalSign('+12.50%')).toBe(1);

    const delta = signedDecimalDelta(
      '0.05120000000000000019',
      '0.05120000000000000001',
    );
    expect(delta).toEqual({
      text: '+0.00000000000000000018',
      sign: 1,
    });

    const maxMag = maxDecimalMagnitude([
      '-0.250000000000000001',
      '0.125',
      null,
    ]);
    expect(maxMag).toBe('0.250000000000000001');
    expect(decimalBarPercent('0.125', '0.250')).toBe(50);
  });

  it('renders RunComparison 4th column 变化 (Δ) with inverted drawdown polarity', () => {
    const baseConfig = {
      mode: 'linear' as const,
      weights: ['1'],
      gates: ['0'],
      threshold: '0.1',
      sizing: 'fixed_percent' as const,
      amount: '1000',
      percent: '0.2',
      initial_cash: '100000',
      stop_loss: '0',
      cost_bps: '2',
      neural: {
        activation: 'tanh' as const,
        weights: [['0']],
        bias: ['0'],
        output: ['0'],
        output_bias: '0',
      },
    };
    const prior = {
      run_id: 'a'.repeat(64),
      strategy_id: 'strat-alpha',
      version: '1',
      config: baseConfig,
      validation_sharpe: '0.60',
      validation_metrics: {
        sharpe: '0.60',
        annual_return: '0.0800',
        total_return: '0.1000',
        max_drawdown: '0.1800',
        p95_drawdown: '0.0900',
        trades: 12,
      },
      metrics: {
        sharpe: '0.70',
        annual_return: '0.0900',
        total_return: '0.1400',
        max_drawdown: '0.2000',
        p95_drawdown: '0.1000',
        trades: 24,
      },
      factors: [],
    };
    const current = {
      ...prior,
      run_id: 'b'.repeat(64),
      validation_sharpe: '0.95',
      validation_metrics: {
        sharpe: '0.95',
        annual_return: '0.1150',
        total_return: '0.1400',
        max_drawdown: '0.1200',
        p95_drawdown: '0.0700',
        trades: 15,
      },
      metrics: {
        sharpe: '1.15',
        annual_return: '0.1320',
        total_return: '0.1950',
        max_drawdown: '0.1500',
        p95_drawdown: '0.0800',
        trades: 30,
      },
    };

    expect(labMetricDelta('0.1800', '0.1200', 'percent', true)).toEqual({
      text: '−6.00 pp',
      tone: 'good',
    });

    render(<RunComparison prior={prior} current={current} />);
    expect(
      screen.getByRole('columnheader', { name: '变化 (Δ)' }),
    ).toBeVisible();
    const ddCell = screen.getByText('−6.00 pp');
    expect(ddCell).toHaveAttribute('data-delta-tone', 'good');
    expect(screen.getByText('+0.35')).toHaveAttribute(
      'data-delta-tone',
      'good',
    );
    expect(screen.getByText('+0.45')).toHaveAttribute(
      'data-delta-tone',
      'good',
    );
    expect(screen.getByText('+6 笔')).toHaveAttribute(
      'data-delta-tone',
      'good',
    );
  });
});

describe('Issue #226 · 导航抽屉速筛、全局页面速达、态势提醒提取与系统订阅额度探针', () => {
  it('filters mobile navigation drawer by domain pills & search and jumps via InstrumentSearch workspace routes', async () => {
    const user = userEvent.setup();
    mountApp('/strategies/example?research=replay', (_req, url) => {
      if (url.pathname === '/api/v1/system/status') {
        return Response.json({}, { status: 503 });
      }
      return Response.json({}, { status: 404 });
    });

    // Strategy detail route keeps L3 ContextSubBar mounted
    expect(
      await screen.findByRole('navigation', { name: '页内子工作台' }),
    ).toBeVisible();

    // Open mobile navigation drawer
    await user.click(screen.getByRole('button', { name: '打开导航菜单' }));
    const drawer = await screen.findByRole('dialog', { name: '导航菜单' });
    await user.click(within(drawer).getByRole('button', { name: '运维' }));
    expect(within(drawer).getByRole('link', { name: '系统' })).toBeVisible();
    expect(within(drawer).queryByRole('link', { name: /期权流水/ })).toBeNull();

    await user.type(
      within(drawer).getByRole('searchbox', { name: '筛选导航页面' }),
      '通知',
    );
    expect(
      within(drawer).getByRole('link', { name: /通知设置/ }),
    ).toBeVisible();
    await user.click(within(drawer).getByRole('button', { name: '关闭' }));

    // Open global InstrumentSearch and use workspace quick-jump
    await user.click(screen.getByRole('button', { name: '搜索标的' }));
    const searchDialog = await screen.findByRole('dialog', {
      name: '搜索行情标的',
    });
    const quickNav = within(searchDialog).getByRole('navigation', {
      name: '工作台页面速达',
    });
    const searchInput = searchDialog.querySelector(
      'input[type="search"]',
    ) as HTMLInputElement;
    expect(searchInput).not.toBeNull();
    await user.type(searchInput, '复盘');
    await user.click(within(quickNav).getByRole('link', { name: /复盘日志/ }));
    expect(screen.getByLabelText('当前测试路由')).toHaveTextContent(
      '/review-journal',
    );
  });

  it('surfaces /system on-demand subscription budget probe without firing on initial mount', async () => {
    const user = userEvent.setup();
    const { calls } = mountApp('/system', (_req, url) => {
      if (url.pathname === '/api/v1/me/capabilities') {
        return Response.json({
          subject: 'admin',
          products: ['notifications', 'integrations', 'restricted_market_data'],
          csrf_token: 'csrf-226',
        });
      }
      if (url.pathname === '/api/v1/system/status') {
        return Response.json({
          status: 'ok',
          web: { status: 'ok', version: '0.1.0' },
          database: { status: 'ok' },
          finance: {
            status: 'ok',
            reachable: true,
            circuit_open: false,
          },
          market: {
            freshness: 'fresh',
            stale_symbols: 0,
            tracked_symbols: 4,
          },
          checked_at: '2026-12-28T10:00:00Z',
        });
      }
      if (url.pathname === '/api/v1/system/dependencies') {
        return Response.json({
          checked_at: '2026-12-28T10:00:00Z',
          dependencies: [],
        });
      }
      if (url.pathname === '/api/v1/system/backup') {
        return Response.json({
          state: 'disabled',
          alert: false,
        });
      }
      if (url.pathname === '/api/v1/quality/gaps') {
        return Response.json({
          state: 'ok',
          as_of: '2026-12-28T10:00:00Z',
          coverage: [],
          items: [],
          next_offset: null,
        });
      }
      if (url.pathname === '/api/v1/alerts') {
        return Response.json({ items: [], total: 0 });
      }
      if (url.pathname === '/api/v1/notification-channels') {
        return Response.json({ items: [] });
      }
      if (url.pathname === '/api/v1/market/subscriptions') {
        return Response.json({
          web: { active: 3, limit: 12, available: 9 },
        });
      }
      if (url.pathname === '/api/v1/market/subscriptions/budget') {
        return Response.json({
          phase: 'steady',
          discovery_complete: true,
          account_lines: 100,
          reserve_lines: 10,
          stock_lines: 40,
          hot_lines: 20,
          rotation_lines: 30,
          confirmed_options: 16,
          observed_options: 20,
          as_of: '2026-12-28T10:00:00Z',
          access: {
            source: 'ibkr',
            product: 'us_equity_and_options',
            license: 'subscriber_only',
          },
        });
      }
      return Response.json({}, { status: 404 });
    });

    const expandBudget = await screen.findByRole('button', {
      name: '展开订阅与线路预算',
    });
    expect(calls.some((c) => c.includes('/api/v1/market/subscriptions'))).toBe(
      false,
    );

    await user.click(expandBudget);
    expect(await screen.findByText('已用 3 / 12（余 9）')).toBeVisible();
    expect(screen.getByText('账户上限 100 条 · 发现已完成')).toBeVisible();
    expect(
      screen.getByText('股票 40 · 热点期权 20 · 轮动 30 · 预留 10'),
    ).toBeVisible();
    expect(
      calls.filter((c) => c.includes('/api/v1/market/subscriptions')).length,
    ).toBe(2);
  });
});

describe('Issue #226 · 游客看板曲线/热力图交互点选与零行情泄露', () => {
  it('supports curve point & 90-day heatmap cell inspection and compact view without leaking forbidden words', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    const days = Array.from({ length: 16 }, (_, idx) => {
      const dayNum = String(idx + 12).padStart(2, '0');
      if (idx === 0) {
        return { day: `2026-12-${dayNum}`, percent: null, pnl: null };
      }
      if (idx === 1) {
        return { day: `2026-12-${dayNum}`, percent: '0', pnl: '0' };
      }
      return {
        day: `2026-12-${dayNum}`,
        percent: idx === 15 ? '1.42' : '0.35',
        pnl: idx === 15 ? '640.25' : '120.00',
      };
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(
          input instanceof Request ? input.url : String(input),
          window.location.origin,
        );
        calls.push(url.pathname);
        if (url.pathname === '/public/board') {
          return Response.json({
            accounts: [
              {
                currency: 'USD',
                valued_at: '2026-12-28T09:55:00Z',
                equity: '125430.55',
                days,
              },
            ],
            strategies: [],
            kol: [],
            events: [],
          });
        }
        return Response.json({}, { status: 404 });
      }),
    );

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { container } = render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/']}>
          <GuestBoard />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('125430.55')).toBeVisible();
    expect(screen.getByText('0%')).toBeVisible();

    await user.click(screen.getByTitle('2026-12-27 · 1.42%'));
    expect(
      screen.getByText('检视日期：2026-12-27（日收益 1.42%）'),
    ).toBeVisible();

    const compactToggle = screen.getByRole('button', { name: '紧凑热力视图' });
    await user.click(compactToggle);
    expect(
      screen.getByRole('button', { name: '展开日期数值' }),
    ).toHaveAttribute('aria-pressed', 'true');

    expect(container.textContent).not.toMatch(/行情|自选|回放|选股/);
    expect(calls).toEqual(['/public/board']);
  });
});

describe('Issue #226 · 因子治理/参数/分位费蚀、有向血缘拓扑、策略内部 DAG 与只读研究步进器', () => {
  it('wires factor governance timeline, locked params, cross-phase IC overlay, quantile spread, leaderboard sorting, and directed lineage topology', async () => {
    const user = userEvent.setup();
    const digestA = `sha256:${'a'.repeat(64)}`;
    const digestB = `sha256:${'b'.repeat(64)}`;
    const studyReport = 'c'.repeat(64);
    const catalogQueries: string[] = [];

    mountApp(
      `/factors?ref_kind=factor_definition&ref_id=alpha%2Fmom_20d&ref_version=1.0.0&ref_digest=${encodeURIComponent(digestA)}`,
      (_req, url) => {
        if (url.pathname === '/api/v1/me/capabilities') {
          return Response.json({
            subject: 'admin',
            products: ['strategy_research'],
            csrf_token: 'csrf-factor',
          });
        }
        if (url.pathname === '/api/v1/system/status') {
          return Response.json({}, { status: 503 });
        }
        if (url.pathname === '/api/v1/research/catalog') {
          catalogQueries.push(url.search);
          return Response.json({
            schema_version: '1.0',
            total: 1,
            items: [
              {
                envelope: {
                  object_ref: {
                    kind: 'factor_definition',
                    id: 'alpha/mom_20d',
                    version: '1.0.0',
                    digest: digestA,
                  },
                  category: 'factors',
                  canonical_uri: `fertile://factor_definition/alpha/mom_20d@1.0.0#${digestA}`,
                  source: 'finance',
                  created_at_ns: 1700000000000000000,
                  as_of_ns: 1700000000000000000,
                  quality_status: 'verified',
                  review_state: 'backtest_selectable',
                  visibility_partition: 'dev',
                  instruments: ['SPY.ARCA'],
                  topics: ['momentum'],
                  license: {
                    license_id: 'internal-research',
                    derive_allowed: true,
                    display_allowed: true,
                    cross_device: false,
                    hosted_colab: false,
                  },
                },
                dependencies: [],
                outputs: [],
                consumers: [],
                legacy_aliases: [],
                metadata: null,
              },
            ],
          });
        }
        if (url.pathname === '/api/v1/research/lineage') {
          return Response.json({
            schema_version: '1.0',
            total_edges: 1,
            integrity: {
              dangling_refs_count: 0,
              has_cycles: false,
              holdout_leak_detected: false,
              license_tainted: false,
            },
            root: {
              envelope: {
                object_ref: {
                  kind: 'factor_definition',
                  id: 'alpha/mom_20d',
                  version: '1.0.0',
                  digest: digestA,
                },
                category: 'factors',
                canonical_uri: `fertile://factor_definition/alpha/mom_20d@1.0.0#${digestA}`,
                source: 'finance',
                created_at_ns: 1700000000000000000,
                as_of_ns: 1700000000000000000,
                quality_status: 'verified',
                review_state: 'backtest_selectable',
                visibility_partition: 'dev',
                instruments: ['SPY.ARCA'],
                topics: ['momentum'],
                license: {
                  license_id: 'internal-research',
                  derive_allowed: true,
                  display_allowed: true,
                  cross_device: false,
                  hosted_colab: false,
                },
              },
              dependencies: [],
              outputs: [],
              consumers: [],
              legacy_aliases: [],
              metadata: null,
            },
            forward_dependencies: [
              {
                object_ref: {
                  kind: 'library_card',
                  id: 'card-mom',
                  version: '1',
                  digest: digestB,
                },
                relation: 'derived_from',
                distance: 1,
                tainted_license: false,
              },
            ],
            reverse_consumers: [],
            edges: [
              {
                edge_type: 'derived_from',
                from: {
                  kind: 'library_card',
                  id: 'card-mom',
                  version: '1',
                  digest: digestB,
                },
                to: {
                  kind: 'factor_definition',
                  id: 'alpha/mom_20d',
                  version: '1.0.0',
                  digest: digestA,
                },
              },
            ],
          });
        }
        if (url.pathname === '/api/v1/factors') {
          return Response.json({
            schema_version: 1,
            items: [
              {
                // Intentionally dot-separated in factor list while URL ObjectRef uses slash!
                factor_id: 'alpha.mom_20d',
                version: '1.0.0',
                state: 'backtest_selectable',
                selectable_for_backtest: true,
                tradable: false,
                access: {
                  license: 'internal-research',
                  record_local: true,
                  derive_non_display: true,
                  redistribute: false,
                },
                details: {
                  kind: 'factor',
                  definition: '20 日横截面收盘动量秩得分',
                  data_version: 'us-daily@2026',
                  availability_rule: 'session_close',
                  warmup_sessions: '20',
                  asset_scope: ['US_EQUITY'],
                  unit: 'rank_zscore',
                  missing_policy: 'drop_cross_section',
                  parameters: {
                    lookback: { kind: 'integer', value: '20' },
                  },
                  history: [
                    {
                      previous: 'research',
                      current: 'out_of_sample_validation',
                      reason: '训练期单调性核验通过',
                      evidence_ref: `study:${studyReport}`,
                    },
                    {
                      previous: 'out_of_sample_validation',
                      current: 'observe_only',
                      reason: '样本外 IC 保持正向',
                      evidence_ref: `study:${studyReport}`,
                    },
                    {
                      previous: 'observe_only',
                      current: 'backtest_selectable',
                      reason: '观察期费后价差达标',
                      evidence_ref: `study:${studyReport}`,
                    },
                  ],
                },
              },
            ],
          });
        }
        if (url.pathname === '/api/v1/factors/alpha.mom_20d/evaluations') {
          const item = {
            evaluation_id: 'eval-2026-01',
            factor_id: 'alpha.mom_20d',
            version: '1.0.0',
            data_version: 'us-daily@2026',
            cost_bps: '2.00000000',
            quantile_count: 2,
            access: {
              license: 'internal-research',
              record_local: true,
              derive_non_display: true,
              redistribute: false,
            },
            peer_factors: [
              {
                factor_id: 'alpha.rev_5d',
                version: '1.0.0',
                data_version: 'us-daily@2026',
                access: {
                  license: 'internal-research',
                  record_local: true,
                  derive_non_display: true,
                  redistribute: false,
                },
              },
            ],
            windows: [
              {
                window: {
                  name: 'train',
                  phase: 'train',
                  start: '2025-01-02',
                  end: '2025-06-30',
                },
                scored_coverage: '0.98',
                gross_information: { count: 120, mean: '0.09', ratio: '0.62' },
                net_information: { count: 120, mean: '0.08', ratio: '0.55' },
                ic: {
                  '1': { count: 120, mean: '0.085', ratio: '0.60' },
                  '5': { count: 116, mean: '0.052', ratio: '0.41' },
                },
                quantiles: [
                  {
                    periods: 120,
                    gross_observations: 120,
                    net_observations: 120,
                    turnover_observations: 120,
                    cumulative_gross_return: '-0.0120',
                    cumulative_net_return: '-0.0150',
                    total_turnover: '2.10',
                  },
                  {
                    periods: 120,
                    gross_observations: 120,
                    net_observations: 120,
                    turnover_observations: 120,
                    cumulative_gross_return: '0.0480',
                    cumulative_net_return: '0.0430',
                    total_turnover: '2.40',
                  },
                ],
                benchmark: {
                  periods: 120,
                  gross_observations: 120,
                  net_observations: 120,
                  turnover_observations: 0,
                  cumulative_net_return: '0.0140',
                },
              },
              {
                window: {
                  name: 'oos',
                  phase: 'out_of_sample',
                  start: '2025-07-01',
                  end: '2025-12-31',
                },
                scored_coverage: '0.97',
                gross_information: { count: 125, mean: '0.07', ratio: '0.48' },
                net_information: { count: 125, mean: '0.06', ratio: '0.42' },
                ic: {
                  '1': { count: 125, mean: '0.064', ratio: '0.45' },
                  '5': { count: 121, mean: '0.039', ratio: '0.30' },
                },
                quantiles: [
                  {
                    periods: 125,
                    gross_observations: 125,
                    net_observations: 125,
                    turnover_observations: 125,
                    cumulative_gross_return: '-0.0080',
                    cumulative_net_return: '-0.0105',
                    total_turnover: '1.90',
                  },
                  {
                    periods: 125,
                    gross_observations: 125,
                    net_observations: 125,
                    turnover_observations: 125,
                    cumulative_gross_return: '0.0360',
                    cumulative_net_return: '0.0325',
                    total_turnover: '2.05',
                  },
                ],
                benchmark: {
                  periods: 125,
                  gross_observations: 125,
                  net_observations: 125,
                  turnover_observations: 0,
                  cumulative_net_return: '0.0110',
                },
              },
            ],
          };
          return Response.json({ schema_version: 1, items: [item] });
        }
        if (
          url.pathname ===
          '/api/v1/factors/alpha.mom_20d/evaluations/eval-2026-01'
        ) {
          return Response.json({
            schema_version: 1,
            as_of: '2026-12-28T00:00:00Z',
            item: {
              evaluation_id: 'eval-2026-01',
              factor_id: 'alpha.mom_20d',
              version: '1.0.0',
              data_version: 'us-daily@2026',
              cost_bps: '2.00000000',
              quantile_count: 2,
              access: {
                license: 'internal-research',
                record_local: true,
                derive_non_display: true,
                redistribute: false,
              },
              peer_factors: [
                {
                  factor_id: 'alpha.rev_5d',
                  version: '1.0.0',
                  data_version: 'us-daily@2026',
                  access: {
                    license: 'internal-research',
                    record_local: true,
                    derive_non_display: true,
                    redistribute: false,
                  },
                },
              ],
              windows: [
                {
                  window: {
                    name: 'train',
                    phase: 'train',
                    start: '2025-01-02',
                    end: '2025-06-30',
                  },
                  scored_coverage: '0.98',
                  gross_information: {
                    count: 120,
                    mean: '0.09',
                    ratio: '0.62',
                  },
                  net_information: { count: 120, mean: '0.08', ratio: '0.55' },
                  ic: {
                    '1': { count: 120, mean: '0.085', ratio: '0.60' },
                    '5': { count: 116, mean: '0.052', ratio: '0.41' },
                  },
                  quantiles: [
                    {
                      periods: 120,
                      gross_observations: 120,
                      net_observations: 120,
                      turnover_observations: 120,
                      cumulative_gross_return: '-0.0120',
                      cumulative_net_return: '-0.0150',
                      total_turnover: '2.10',
                    },
                    {
                      periods: 120,
                      gross_observations: 120,
                      net_observations: 120,
                      turnover_observations: 120,
                      cumulative_gross_return: '0.0480',
                      cumulative_net_return: '0.0430',
                      total_turnover: '2.40',
                    },
                  ],
                  benchmark: {
                    periods: 120,
                    gross_observations: 120,
                    net_observations: 120,
                    turnover_observations: 0,
                    cumulative_net_return: '0.0140',
                  },
                },
                {
                  window: {
                    name: 'oos',
                    phase: 'out_of_sample',
                    start: '2025-07-01',
                    end: '2025-12-31',
                  },
                  scored_coverage: '0.97',
                  gross_information: {
                    count: 125,
                    mean: '0.07',
                    ratio: '0.48',
                  },
                  net_information: { count: 125, mean: '0.06', ratio: '0.42' },
                  ic: {
                    '1': { count: 125, mean: '0.064', ratio: '0.45' },
                    '5': { count: 121, mean: '0.039', ratio: '0.30' },
                  },
                  quantiles: [
                    {
                      periods: 125,
                      gross_observations: 125,
                      net_observations: 125,
                      turnover_observations: 125,
                      cumulative_gross_return: '-0.0080',
                      cumulative_net_return: '-0.0105',
                      total_turnover: '1.90',
                    },
                    {
                      periods: 125,
                      gross_observations: 125,
                      net_observations: 125,
                      turnover_observations: 125,
                      cumulative_gross_return: '0.0360',
                      cumulative_net_return: '0.0325',
                      total_turnover: '2.05',
                    },
                  ],
                  benchmark: {
                    periods: 125,
                    gross_observations: 125,
                    net_observations: 125,
                    turnover_observations: 0,
                    cumulative_net_return: '0.0110',
                  },
                },
              ],
            },
          });
        }
        if (url.pathname === '/api/v1/factors/screener') {
          return Response.json({
            schema_version: 1,
            as_of: '2026-12-28T00:00:00Z',
            freshness: 'fresh',
            items: [
              {
                rank: 1,
                title: '动量一号',
                object_ref: {
                  kind: 'factor_definition',
                  id: 'alpha/mom_20d',
                  version: '1.0.0',
                  digest: digestA,
                },
                review_state: 'backtest_selectable',
                tradable: false,
                study_digest: studyReport,
                rank_ic: '0.0420',
                icir: '0.6100',
                net_return: '0.1120',
                gross_return: '0.1280',
                turnover: '0.3500',
                max_pairwise_corr: '0.2800',
                coverage_ratio: '0.9850',
                access: {
                  license_id: 'internal-research',
                  derive_allowed: true,
                  display_allowed: true,
                  cross_device: false,
                  hosted_colab: false,
                },
                dataset_window: {
                  as_of: '2026-12-28T00:00:00Z',
                  bar_frequency: '1d',
                  start: '2025-01-02',
                  end: '2025-12-31',
                },
                applicability_bounds: {
                  asset_scope: ['US_EQUITY'],
                  horizon_bars: 5,
                  universe_id: 'us-liquid-500',
                  min_liquidity_notional: '5000000',
                  max_capacity_notional: '25000000',
                  regime_notes: ['高波动震荡期换手上升'],
                },
                universes: [],
              },
              {
                rank: 2,
                title: '反转二号',
                object_ref: {
                  kind: 'factor_definition',
                  id: 'alpha/rev_5d',
                  version: '1.0.0',
                  digest: digestB,
                },
                review_state: 'candidate',
                tradable: false,
                study_digest: studyReport,
                rank_ic: '0.0790',
                icir: '0.5200',
                net_return: '0.0940',
                gross_return: '0.1150',
                turnover: '0.6200',
                max_pairwise_corr: '0.1900',
                coverage_ratio: '0.9600',
                access: {
                  license_id: 'internal-research',
                  derive_allowed: true,
                  display_allowed: true,
                  cross_device: false,
                  hosted_colab: false,
                },
                dataset_window: {
                  as_of: '2026-12-28T00:00:00Z',
                  bar_frequency: '1d',
                  start: '2025-01-02',
                  end: '2025-12-31',
                },
                applicability_bounds: {
                  asset_scope: ['US_EQUITY'],
                  horizon_bars: 1,
                  universe_id: 'us-liquid-500',
                  regime_notes: [],
                },
                universes: [],
              },
            ],
          });
        }
        return Response.json({}, { status: 404 });
      },
    );

    // Normalized alpha/mom_20d -> alpha.mom_20d resolution succeeded!
    expect(await screen.findByText('20 日横截面收盘动量秩得分')).toBeVisible();
    expect(screen.getByLabelText('因子锁定参数')).toHaveTextContent('lookback');
    expect(screen.getByLabelText('因子治理演进时间线')).toHaveTextContent(
      '观察期费后价差达标',
    );
    expect(await screen.findByText('跨阶段 Rank IC 衰减叠加')).toBeVisible();
    expect(screen.getByText('+0.0580')).toBeVisible(); // Q2 (0.0430) - Q1 (-0.0150) = +0.0580
    expect(screen.getByLabelText('对标冗余因子')).toHaveTextContent(
      'alpha.rev_5d@1.0.0',
    );

    // Directed topology graph in ResearchLineageView
    const topo = await screen.findByRole('region', {
      name: '有向证据流拓扑图',
    });
    expect(
      within(topo).getByRole('button', { name: /card-mom/ }),
    ).toBeVisible();

    // Test server catalog topic + visibility_partition filter forwarding
    const lineagePanel = screen.getByRole('region', {
      name: '研究对象全血缘与期权叠加',
    });
    await user.click(within(lineagePanel).getByText(/服务端目录筛选/));
    await user.type(
      within(lineagePanel).getByLabelText('目录筛选主题'),
      'momentum',
    );
    await user.selectOptions(
      within(lineagePanel).getByLabelText('目录筛选可见分区'),
      'holdout',
    );
    await user.click(
      within(lineagePanel).getByRole('button', { name: '应用目录筛选' }),
    );
    await waitFor(() =>
      expect(
        catalogQueries.some(
          (q) =>
            q.includes('topic=momentum') &&
            q.includes('visibility_partition=holdout'),
        ),
      ).toBe(true),
    );

    // Switch to FactorScreener and sort leaderboard by Rank IC descending
    await user.click(screen.getByRole('link', { name: '筛选与排行' }));
    const lb = await screen.findByRole('table', {
      name: '已发布因子综合评价排行',
    });
    expect(within(lb).getByText(/高波动震荡期换手上升/)).toBeVisible();
    expect(within(lb).getByText(/费蚀 -0\.0160/)).toBeVisible();
    await user.click(within(lb).getByRole('button', { name: 'Rank IC' }));
    const bodyRows = within(lb).getAllByRole('row').slice(1);
    expect(bodyRows[0]).toHaveTextContent('反转二号');
  });

  it('renders intra-strategy depends_on pipeline DAG on /strategies and read-only lifecycle stepper on /strategies?library=studies', async () => {
    const user = userEvent.setup();
    const contentSha = 'd'.repeat(64);
    const modelDigest = `sha256:${'e'.repeat(64)}`;
    const v4Spec = {
      as_of_ns: '1704067200000000000',
      budget: {
        expires_at: 1999999999,
        max_attempts: 4,
        max_compute_units: '12',
        max_wall_seconds: 600,
        priority: 3,
      },
      compute: 'prefer_gpu',
      constraints: {
        long_only: true,
        max_pairwise_corr: '0.7',
        max_single_weight: '0.1',
        max_turnover: '0.5',
        min_coverage_ratio: '0.8',
        min_single_weight: '0',
      },
      corr_matrix_refs: [],
      cost_model: {
        borrow_bps_annual: '0',
        commission_bps: '2',
        min_trade_notional: '100',
        slippage_bps: '3',
      },
      cpu_fallback: true,
      dataset_refs: [
        {
          digest: `sha256:${'1'.repeat(64)}`,
          id: 'synthetic/bars',
          kind: 'dataset_bars',
          version: '1.0.0',
        },
      ],
      execution_venue: 'research_node',
      factor_refs: [],
      gpu_policy: {
        allow_chunk_downsize: true,
        estimated_vram_mb: 4096,
        min_block_shape: [64, 64],
        preferred_tiers: ['L4'],
      },
      matrix_mode: {
        block_shape: [128, 128],
        compute_dtype: 'float64',
        layout: 'panel_chunked',
        max_parallel_shards: 4,
        tensor_shape: [256, 64, 8],
        verification_policy: {
          abs_tol: '0.000001',
          deterministic_seed: 42,
          mode: 'seeded_cpu_spotcheck',
          rel_tol: '0.0001',
          spotcheck_fraction: '0.1',
        },
      },
      model_refs: [
        {
          digest: modelDigest,
          id: 'synthetic/ridge_w',
          kind: 'model_artifact',
          version: '1.0.0',
        },
      ],
      objective: {
        direction: 'maximize',
        min_accept_threshold: '0.03',
        primary_metric: 'rank_ic',
        weights: { rank_ic: '1' },
      },
      request_id: 'req_v4_226',
      research_id: 'synthetic-v4-demo',
      schema: 'research.v4',
      search_space: {
        architecture_id: null,
        batch_size: 2,
        method: 'bayes',
        param_grid: { alpha: ['0.1', '1.0'] },
        seed: 7,
        trials: 4,
        weights_format: null,
      },
      task_type: 'factor_combination_search',
      universe_ref: {
        digest: `sha256:${'2'.repeat(64)}`,
        id: 'synthetic/univ',
        kind: 'dataset_bars',
        version: '1.0.0',
      },
      version: 1,
      windows: {
        bar_interval_ns: '86400000000000',
        embargo_bars: 2,
        label_horizon_bars: 5,
        purge_bars: 5,
        train: {
          bars: 120,
          end_ns: '1700000000000000000',
          start_ns: '1690000000000000000',
        },
        validation: {
          bars: 40,
          end_ns: '1704000000000000000',
          start_ns: '1700000000000000000',
        },
      },
    };
    const v4Canonical = canonicalJson(v4Spec);
    const v4Digest = createHash('sha256').update(v4Canonical).digest('hex');

    mountApp('/strategies', (_req, url) => {
      if (url.pathname === '/api/v1/me/capabilities') {
        return Response.json({
          subject: 'admin',
          products: ['strategy_research'],
          csrf_token: 'csrf-strat',
        });
      }
      if (url.pathname === '/api/v1/system/status') {
        return Response.json({}, { status: 503 });
      }
      if (url.pathname === '/api/v1/research/catalog') {
        return Response.json({ schema_version: '1.0', total: 0, items: [] });
      }
      if (url.pathname === '/api/v1/strategies') {
        return Response.json({
          items: [
            {
              id: 'alpha.combo',
              version: '1.0.0',
              content_sha256: contentSha,
            },
          ],
        });
      }
      if (url.pathname === '/api/v1/strategies/alpha.combo/versions/1.0.0') {
        return Response.json({
          strategy: {
            id: 'alpha.combo',
            version: '1.0.0',
            content_sha256: contentSha,
          },
          plan: {
            content_sha256: contentSha,
            source_sha256: contentSha,
            plan_version: 'fertile.finance/strategy-plan/v1',
            execution: 'execution.next_close@1.0.0',
            bundle: {
              spec: {
                engine: 'nautilus_cash_equity',
                clock: {
                  warmup_sessions: 20,
                  decide_on: 'session_close',
                  earliest_fill: 'next_session_close',
                },
                portfolio: {
                  initial_cash: { amount: '100000', currency: 'USD' },
                },
                execution: { commission_bps: '2', slippage_bps: '5' },
              },
            },
            conflict_rules: {
              decision_snapshot: 'session_close',
              duplicate_intents: 'reject',
              equal_priority: 'pro_rata',
              missing_input: 'skip',
              on_entry_exit_collision: 'exit_wins',
              on_missing_execution_price: 'defer',
              phase_order: ['exit', 'entry'],
              position_change_order: ['reduce', 'increase'],
              priority: 'descending',
              same_session_reentry: false,
              sleeve_accounting: 'isolated',
              target_constraints_order: ['cap'],
              whole_lot_remainder_order: ['cash'],
            },
            inputs: {
              bars: {
                id: 'us.daily@1.0.0',
                asset: 'US_EQUITY',
                timeframe: '1D',
                price_basis: 'split_adjusted',
                available_at: 'session_close',
                calendar: 'XNYS',
                currency: 'USD',
              },
              universe: {
                id: 'us.pit500@1.0.0',
                asset: 'US_EQUITY',
                point_in_time: true,
                available_at: 'session_close',
                calendar: 'XNYS',
                currency: 'USD',
              },
            },
            factors: [
              {
                local_id: 'mom20',
                component: 'factor.close_return@1.0.0',
                kind: 'factor',
                depends_on: [],
                warmup_sessions: 20,
                available_at: 'session_close',
              },
            ],
            modules: [
              {
                local_id: 'top5_alloc',
                component: 'allocator.top_n@1.0.0',
                kind: 'allocator',
                depends_on: ['mom20'],
                warmup_sessions: 0,
                available_at: 'session_close',
              },
              {
                local_id: 'risk_guard',
                component: 'risk.vol_cap@1.0.0',
                kind: 'risk',
                depends_on: ['top5_alloc'],
                warmup_sessions: 0,
                available_at: 'session_close',
              },
            ],
            sleeves: [{ recipe: 'core_mom', budget_weight: '1', priority: 10 }],
          },
        });
      }
      if (url.pathname === '/api/v1/research/plans') {
        return Response.json({
          items: [
            {
              actions: [],
              attempt_limit: 4,
              lifecycle_stage: 'claimed',
              priority: 3,
              revision: 0,
              state: 'active',
              plan: {
                canonical: v4Canonical,
                digest: v4Digest,
                lifecycle_stage: 'claimed',
                max_attempts: 4,
                request_id: 'req_v4_226',
                research_id: 'synthetic-v4-demo',
                rounds: 2,
                schema_version: 'research.v4',
                task_type: 'factor_combination_search',
                version: 1,
              },
            },
          ],
        });
      }
      return Response.json({}, { status: 404 });
    });

    await user.click(
      await screen.findByRole('button', { name: '预览登记版本' }),
    );
    const dag = await screen.findByRole('region', {
      name: '策略内部组件依赖流水线',
    });
    expect(within(dag).getByText('PIT 防幸存者偏差池')).toBeVisible();
    expect(within(dag).getByText('← mom20')).toBeVisible();
    const riskNode = within(dag)
      .getByText('risk_guard')
      .closest('.strategy-dag-card') as HTMLElement;
    fireEvent.click(riskNode);
    expect(riskNode).toHaveAttribute('data-dag-pinned', 'true');
    expect(within(dag).getByText(/已锁定 risk_guard/)).toBeVisible();
    const momNode = within(dag)
      .getByText('mom20')
      .closest('.strategy-dag-card') as HTMLElement;
    const inputNode = within(dag)
      .getByText('PIT 防幸存者偏差池')
      .closest('.strategy-dag-card') as HTMLElement;
    const sleeveNode = within(dag)
      .getByText(/Sleeve · core_mom/)
      .closest('.strategy-dag-card') as HTMLElement;
    expect(momNode).toHaveAttribute('data-dag-active', 'true');
    expect(inputNode).toHaveAttribute('data-dag-active', 'true');
    expect(sleeveNode).toHaveAttribute('data-dag-active', 'true');
    fireEvent.keyDown(dag, { key: 'Escape' });
    expect(riskNode).not.toHaveAttribute('data-dag-pinned');

    // Navigate to StudyPlans via sub-workbench tab
    await user.click(screen.getByRole('link', { name: '研究任务' }));
    const panel = await screen.findByRole('region', { name: '只读研究任务' });
    expect(
      panel.querySelector('form, textarea, input:not([type="search"]), select'),
    ).toBeNull();
    const lifecycle = await screen.findByRole('list', {
      name: '矩阵研究生命周期',
    });
    const claimedItem = within(lifecycle)
      .getByText('4. 节点认领')
      .closest('li');
    expect(claimedItem).toHaveAttribute('data-step-state', 'active');
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });
});
