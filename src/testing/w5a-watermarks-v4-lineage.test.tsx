// Synthetic unit and integration tests for W5a watermarks, PartitionReceiptDrilldown,
// live factor screener, research.v4 matrix/GPU plans + capacity, and cross-page ObjectRef lineage.
import '@testing-library/jest-dom/vitest';
import { createHash, webcrypto } from 'node:crypto';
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
import { sample as sampleCoverage } from '../features/minute-coverage/fixture';
import { replayDay, type Query } from '../features/minute-coverage/model';
import {
  canonicalJson,
  fieldText,
  type MatrixStudy,
} from '../domain/research/studies';

import { webResearch } from '../api/researchWeb';
import { studiesWeb } from '../api/studiesWeb';
import { freshV4Example } from './studyFixture';

const clients: QueryClient[] = [];

function Address() {
  const location = useLocation();
  return (
    <output aria-label="当前地址">{location.pathname + location.search}</output>
  );
}

function mountApp(
  initialEntry: string,
  handler: (request: Request, url: URL) => Response | Promise<Response>,
) {
  vi.stubGlobal('crypto', webcrypto);
  const calls: string[] = [];
  const fetchMock = vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    expect(url.origin).toBe(window.location.origin);
    calls.push(`${request.method} ${url.pathname}${url.search}`);
    return handler(request, url);
  });
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AppRoutes />
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { calls, client };
}

function pinnedRef(kind: string, id: string, version: string, hex: string) {
  return {
    kind,
    id,
    version,
    digest: `sha256:${hex.repeat(64)}`,
  };
}

beforeAll(async () => {
  await Promise.all([
    import('../app/routes/OperationsRoutes'),
    import('../app/routes/CoverageRoute'),
    import('../app/routes/ResearchRoutes'),
    import('../app/routes/BacktestRoute'),
    import('../features/research/FactorCatalog'),
    import('../features/library/ResearchLibraryPage'),
  ]);
});

afterEach(() => {
  cleanup();
  for (const c of clients.splice(0)) c.clear();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});

describe('W5a 水位、分区回执、实时因子排行、research.v4 与跨页全血缘', () => {
  it('renders 3-tier source watermarks, research_dispatcher, gap drilldown links, and stale degradation on /settings/integrations', async () => {
    let state: 'current' | 'stale' = 'current';
    mountApp('/settings/integrations', (_req, url) => {
      if (url.pathname === '/api/v1/me/capabilities') {
        return Response.json({
          subject: 'admin',
          products: ['integrations', 'restricted_market_data'],
          csrf_token: 'synthetic-csrf',
        });
      }
      if (url.pathname === '/api/v1/integrations/catalog') {
        return Response.json([]);
      }
      if (url.pathname === '/api/v1/integrations') {
        return Response.json([]);
      }
      if (url.pathname === '/api/v1/system/production') {
        return Response.json({
          state,
          observed_at: '2026-11-19T18:00:00Z',
          detail: {
            symbols: 8420,
            storage: {
              used_mib: 2048,
              budget_mib: 16384,
              free_mib: 32768,
              total_mib: 65536,
            },
            services: [
              { component: 'gateway', state: 'running' },
              { component: 'terminal', state: 'running' },
            ],
            research_dispatcher: {
              status: 'running',
              active_colab_sessions: 2,
              max_colab_sessions: 4,
              last_orphan_reap_at: '2026-11-19T17:45:00Z',
              reaped_orphans: 3,
              online_research_nodes: 2,
            },
            coverage: [
              {
                product: 'ibkr',
                first_day: '2024-01-02',
                last_day: '2026-11-19',
                completed: 710,
                pending: 4,
                gaps: 3,
                blocked: 0,
                archived: 705,
                latest_data_at: '2026-11-19T17:59:00Z',
                verified_archive_at: '2026-11-19T17:30:00Z',
                research_snapshot_at: '2026-11-19T17:00:00Z',
                next_retry_at: '2026-11-19T18:05:00Z',
                backlog_by_cause: { pacing: 2, missing_minutes: 1 },
                sample_gap_symbols: ['NVDA', 'MSFT'],
              },
              {
                product: 'theta',
                first_day: '2024-01-02',
                last_day: '2026-11-19',
                completed: 700,
                pending: 2,
                gaps: 0,
                blocked: 1,
                archived: 698,
              },
              {
                product: 'flow',
                first_day: '2025-01-02',
                last_day: '2026-11-19',
                completed: 420,
                pending: 1,
                gaps: 0,
                blocked: 0,
                archived: 418,
              },
              {
                product: 'macro',
                first_day: '2024-01-02',
                last_day: '2026-11-19',
                completed: 300,
                pending: 0,
                gaps: 0,
                blocked: 0,
                archived: 300,
              },
            ],
          },
        });
      }
      return Response.json({}, { status: 404 });
    });

    const panel = within(await screen.findByRole('region', { name: '生产机' }));
    const coreTriad = within(panel.getByLabelText('生产机核心状态'));
    expect(coreTriad.getByText('服务状态')).toBeVisible();
    expect(coreTriad.getByText('最新行情')).toBeVisible();
    expect(coreTriad.getByText('历史缺口')).toBeVisible();
    const dispatcher = within(panel.getByRole('region', { name: '研究调度' }));
    expect(dispatcher.getByText('2 / 4')).toBeVisible();
    expect(dispatcher.getByText('2 台')).toBeVisible();
    expect(dispatcher.getByText(/累计 3 个/)).toBeVisible();

    const ibCard = within(
      panel.getByRole('article', { name: 'IBKR 行情数据状态' }),
    );
    expect(ibCard.getByText(/供应商限速 2 · 分钟缺报 1/)).toBeVisible();
    const nvdaLinks = panel.getAllByRole('link', { name: 'NVDA' });
    expect(nvdaLinks[0]).toHaveAttribute(
      'href',
      '/market/coverage?symbol=NVDA',
    );
    expect(panel.getByRole('link', { name: '打开本机配置' })).toHaveAttribute(
      'href',
      'http://127.0.0.1:8091/',
    );

    state = 'stale';
    await userEvent.click(panel.getByRole('button', { name: '刷新状态' }));
    expect(await panel.findByRole('alert')).toHaveTextContent('状态已过期');
    expect(
      panel
        .getByRole('region', { name: '研究调度' })
        .querySelector('[data-state="running"]'),
    ).toBeNull();
  });

  it('distinguishes settled_sparse days from unresolved gaps and drills down into PartitionReceiptDrilldown on /market/coverage', async () => {
    const q: Query = {
      symbol: 'SPY',
      start: '2026-11-17',
      end: replayDay,
      detail: '2026-11-18',
    };
    const basePage = sampleCoverage(q);
    const sparseDay = basePage.days.find(
      (d) => d.session_date === '2026-11-18',
    )!;
    sparseDay.state = 'settled_sparse';
    sparseDay.reason = null;
    sparseDay.receipt = {
      settled_sparse: true,
      settled_sparse_detail: {
        expected_minutes: 390,
        observed_minutes: 14,
        confirmations: 3,
      },
      archive_replicas_verified: true,
      research_snapshot_published: true,
      attempt_count: 3,
      due_ms: null,
      partition_key: 'ib/bars_1m/SPY/2026-11-18',
      receipt_sha256: 'a'.repeat(64),
      failure_cause: null,
    };

    mountApp(
      `/market/coverage?${new URLSearchParams(q).toString()}`,
      (_req, url) => {
        if (url.pathname === '/api/v1/me/capabilities') {
          return Response.json({
            subject: 'admin',
            products: ['restricted_market_data'],
          });
        }
        if (url.pathname === '/api/v1/market/radar/coverage') {
          const nextSymbol = url.searchParams.get('symbol') ?? 'SPY';
          const nextDetail = url.searchParams.get('detail') ?? q.detail;
          if (nextSymbol !== 'SPY') {
            return Response.json(
              sampleCoverage({ ...q, symbol: nextSymbol, detail: nextDetail }),
            );
          }
          return Response.json({
            ...basePage,
            detail: nextDetail,
            watermarks: {
              source: 'ib',
              completed: 100,
              pending: 2,
              gaps: 1,
              blocked: 0,
              archived: 98,
              latest_data_at: '2026-11-19T18:45:00Z',
              verified_archive_at: '2026-11-19T18:30:00Z',
              research_snapshot_at: '2026-11-19T18:00:00Z',
              next_retry_due_ms: 1795114800000,
              backlog_by_cause: { pacing: 1 },
              sample_gap_symbols: ['NVDA'],
            },
          });
        }
        if (url.pathname === '/api/v1/market/radar/watermarks') {
          return Response.json({
            as_of: '2026-11-19T18:47:00Z',
            sources: [
              {
                source: 'ib',
                completed: 100,
                pending: 2,
                gaps: 1,
                blocked: 0,
                archived: 98,
                latest_data_at: '2026-11-19T18:45:00Z',
                verified_archive_at: '2026-11-19T18:30:00Z',
                research_snapshot_at: '2026-11-19T18:00:00Z',
                next_retry_due_ms: 1795114800000,
                backlog_by_cause: { pacing: 1 },
                sample_gap_symbols: ['NVDA', 'QQQ'],
              },
            ],
            partitions: [
              {
                source: 'ib',
                symbol: 'SPY',
                session_date: '2026-11-19',
                state: 'retry',
                gap_class: 'retryable_gap',
                settled_sparse: false,
                archive_replicas_verified: false,
                research_snapshot_published: false,
                attempt_count: 4,
                due_ms: 1795114800000,
                partition_key: 'ib/bars_1m/SPY/2026-11-19',
                receipt_sha256: 'b'.repeat(64),
                failure_cause: 'pacing',
              },
            ],
          });
        }
        return Response.json({}, { status: 404 });
      },
    );

    const grid = await screen.findByRole('region', {
      name: '交易日分钟空洞图',
    });
    expect(
      within(grid).getByRole('button', {
        name: /2026-11-18 已复核无成交稀疏日/,
      }),
    ).toBeVisible();

    const receiptPanel = within(
      screen.getByRole('region', { name: '分区回执明细' }),
    );
    expect(
      receiptPanel.getByText('已复核无成交稀疏日（非待重试缺口）'),
    ).toBeVisible();
    expect(
      receiptPanel.getByText('实测 14 / 应采 390 分钟 · 3 次确认'),
    ).toBeVisible();
    expect(receiptPanel.getByText('ib/bars_1m/SPY/2026-11-18')).toBeVisible();
    expect(receiptPanel.getByText('双副本已校验')).toBeVisible();
    expect(receiptPanel.getByText('研究快照已发布')).toBeVisible();

    fireEvent.click(screen.getByText('仅看有缺口日'));
    expect(
      within(grid).queryByRole('button', {
        name: /2026-11-18 已复核无成交稀疏日/,
      }),
    ).toBeNull();
    expect(
      within(grid).getByRole('button', { name: /2026-11-19 重试中/ }),
    ).toBeVisible();

    await userEvent.click(
      screen.getByRole('button', { name: '核对水位与分区回执' }),
    );
    const partitionsList = await screen.findByRole('region', {
      name: '分区回执列表',
    });
    await userEvent.click(
      within(partitionsList).getByRole('button', { name: /SPY · 2026-11-19/ }),
    );
    expect(await screen.findByText('ib/bars_1m/SPY/2026-11-19')).toBeVisible();
    expect(screen.getByText(/已尝试 4 次/)).toBeVisible();
    expect(screen.getByText('双副本未校验')).toBeVisible();

    const gapGroup = screen.getByRole('group', { name: '缺口标的快捷选择' });
    await userEvent.click(
      within(gapGroup).getByRole('button', { name: 'NVDA' }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText('当前地址')).toHaveTextContent(
        'symbol=NVDA',
      ),
    );
  });

  it('uses only an exact factor version across screener pages and otherwise withholds the universe', async () => {
    const requests: string[] = [];
    vi.stubGlobal('fetch', async (req: Request) => {
      const cursor = new URL(req.url).searchParams.get('after') ?? '';
      requests.push(cursor);
      return Response.json({
        freshness: 'fresh',
        next_cursor: cursor ? null : 'next',
        items: [
          {
            rank: cursor ? 2 : 1,
            object_ref: pinnedRef(
              'factor_definition',
              cursor ? 'beta.growth' : 'alpha/mom',
              '1.0.0',
              '5',
            ),
            dataset_window: { as_of: '2026-11-19T21:00:00Z' },
            applicability_bounds: {},
            universes: [
              {
                id: cursor ? 'second' : 'first',
                rows: [{ instrument: cursor ? 'RIGHT' : 'WRONG' }],
              },
            ],
          },
        ],
      });
    });
    const read = (id: string, version: string) =>
      webResearch.factorScreener!(
        { id, version },
        new AbortController().signal,
      );
    expect(await read('beta.growth', '2.0.0')).toBeNull();
    expect(await read('gamma.mom', '1.0.0')).toBeNull();
    expect((await read('alpha.mom', '1.0.0'))?.universes[0].id).toBe('first');
    const match = await read('beta.growth', '1.0.0');
    expect(match?.universes[0].rows[0].instrument).toBe('RIGHT');
    expect(requests).toEqual(['', 'next', '', 'next', '', 'next', '', 'next']);
  });

  it('connects /factors?view=screener to live GET /api/v1/factors/screener with exact decimals, ObjectRef digest, and review state', async () => {
    mountApp('/factors?view=screener', (_req, url) => {
      if (url.pathname === '/api/v1/me/capabilities') {
        return Response.json({
          subject: 'admin',
          products: ['strategy_research'],
        });
      }
      if (url.pathname === '/api/v1/factors') {
        return Response.json({
          items: [
            {
              factor_id: 'alpha/mom_20d',
              version: '1.0.0',
              state: 'out_of_sample_validation',
              tradable: false,
              selectable_for_backtest: false,
              details: {
                kind: 'factor',
                definition: '20 日动量截面因子',
                data_version: 'bars-v1',
                availability_rule: 'T+1 close',
                warmup_sessions: 20,
                history: [],
              },
            },
          ],
          next_cursor: null,
        });
      }
      if (url.pathname === '/api/v1/factors/screener') {
        return Response.json({
          schema_version: 1,
          as_of: '2026-11-19T21:00:00Z',
          freshness: 'fresh',
          next_cursor: null,
          items: [
            {
              rank: 1,
              object_ref: pinnedRef(
                'factor_definition',
                'alpha/mom_20d',
                '1.0.0',
                '5',
              ),
              title: '20 日横截面动量',
              review_state: 'candidate',
              tradable: false,
              study_digest: '6'.repeat(64),
              rank_ic: '0.05120000000000000019',
              icir: '0.84200000000000000037',
              net_return: '0.16450000000000000091',
              gross_return: '0.18900000000000000012',
              turnover: '0.31200000000000000044',
              max_pairwise_corr: '0.42000000000000000088',
              coverage_ratio: '0.98500000',
              dataset_window: {
                as_of: '2026-11-19T21:00:00Z',
                bar_frequency: '1d',
                start: '2024-01-02',
                end: '2026-11-19',
                dataset_ref: pinnedRef(
                  'dataset_bars',
                  'bars/us_daily',
                  '1.0.0',
                  '1',
                ),
              },
              applicability_bounds: {
                asset_scope: ['us_equity'],
                horizon_bars: 5,
                universe_id: 'us_liquid_core',
                min_liquidity_notional: '5000000.00',
                max_capacity_notional: '50000000.00',
              },
              access: {
                license_id: 'synthetic.research',
                derive_allowed: true,
                display_allowed: true,
                cross_device: true,
                hosted_colab: true,
                revoked: false,
              },
              universes: [
                {
                  id: 'us_liquid_core',
                  label: '美国高流动性核心池',
                  traded_value_currency: 'USD',
                  rows: [
                    {
                      rank: 1,
                      instrument: 'MSFT.XNAS',
                      value: '1.84200000000000000077',
                      percentile: '98.5000',
                      return_5d_percent: '2.1500',
                      return_20d_percent: '6.4000',
                      traded_value: '9850000000.00',
                      freshness: 'fresh',
                    },
                  ],
                },
              ],
            },
          ],
        });
      }
      return Response.json({}, { status: 404 });
    });

    const leaderboard = await screen.findByRole('table', {
      name: '已发布因子综合评价排行',
    });
    const lb = within(leaderboard);
    expect(lb.getByText('20 日横截面动量')).toBeVisible();
    expect(lb.getByText('候选待审')).toBeVisible();
    expect(lb.getByText('0.05120000000000000019')).toBeVisible();
    expect(lb.getByText('0.84200000000000000037')).toBeVisible();
    expect(lb.getByText('0.16450000000000000091')).toBeVisible();
    expect(lb.getByText('0.31200000000000000044')).toBeVisible();
    expect(lb.getByText('0.42000000000000000088')).toBeVisible();
    expect(lb.getByText('factor_definition:alpha/mom_20d@1.0.0')).toBeVisible();
    expect(lb.getByText(`sha256:${'5'.repeat(64)}`)).toBeVisible();

    const instrumentRanks = await screen.findByRole('table', {
      name: '已发布因子排行',
    });
    expect(
      within(instrumentRanks).getByText('1.84200000000000000077'),
    ).toBeVisible();
  });

  it('preserves model identifiers from archived plans without assuming editor presets', () => {
    const now = Date.UTC(2030, 0, 1);
    const plan = freshV4Example([], now, 'deep_learning_factor');
    plan.search_space.architecture_id = 'archived_model_v2';
    plan.search_space.weights_format = 'archived_weights_v1';
    const plain = fieldText(freshV4Example([], now), 'search_space');
    expect(plain).toBe('贝叶斯 · 4 次候选（批大小 2）');
    expect(fieldText(plan, 'search_space')).toBe(
      `${plain} · archived_model_v2 (archived_weights_v1)`,
    );
  });

  it('reads v4-only methods and generated progress independently of factor naming', async () => {
    const now = Date.UTC(2030, 0, 1);
    const specs = [
      freshV4Example([], now, 'factor_combination_search'),
      freshV4Example([], now, 'deep_learning_factor'),
      freshV4Example([], now, 'factor_correlation'),
    ];
    specs[0].search_space.method = 'coordinate_descent';
    specs[1].search_space.method = 'adamw_deterministic';
    specs[2].factor_refs[0].id = 'alpha/mom_20d';
    const list = () => studiesWeb.list(new AbortController().signal);
    vi.stubGlobal('fetch', async () =>
      Response.json({
        items: specs.map((spec) => {
          const canonical = canonicalJson(spec);
          return {
            plan: {
              research_id: spec.research_id,
              version: 1,
              digest: createHash('sha256').update(canonical).digest('hex'),
              canonical,
              max_attempts: spec.budget.max_attempts,
              rounds: Math.ceil(
                spec.search_space.trials / spec.search_space.batch_size,
              ),
              schema_version: 'research.v4',
              task_type: spec.task_type,
              request_id: spec.request_id,
            },
            state: 'active',
            revision: 0,
            actions: [],
            priority: spec.budget.priority,
            attempt_limit: spec.budget.max_attempts,
            progress: {
              revision: 0,
              synced_at: Math.floor(Date.now() / 1000),
              status: 'queued',
              reason: 'none',
              accepted: [],
              pending: [1],
              attempts: 0,
              failures: 0,
              duplicates: 0,
              conflicts: 0,
              permission: 'generated',
              coverage: 'ready',
              paper: 'matched',
              resource_trend: 'stable',
              verdict: 'unknown',
              report: '',
              sessions: [],
            },
          };
        }),
      }),
    );
    expect(await list()).toHaveLength(3);
    expect(fieldText(specs[0], 'search_space')).toContain('坐标下降');
    expect(fieldText(specs[1], 'search_space')).toContain('确定性 AdamW');
    specs[2].universe_ref.id = 'snapshot/input';
    await expect(list()).rejects.toThrow();
    specs[2].universe_ref.id = 'synthetic/input';
    Object.assign(specs[1].search_space, { method: 'unknown' });
    await expect(list()).rejects.toThrow();
  });

  it('reads historical research.v4 matrix/GPU plans without writes, displays MatrixFinding shard/VRAM/degradation receipts, and renders Colab + 24h node capacity', async () => {
    const entries: unknown[] = [];
    const buildPreview = (spec: MatrixStudy) => {
      const canonical = canonicalJson(spec);
      const digest = createHash('sha256').update(canonical).digest('hex');
      return {
        research_id: spec.research_id,
        version: spec.version,
        digest,
        canonical,
        max_attempts: spec.budget.max_attempts,
        rounds: Math.ceil(
          spec.search_space.trials / spec.search_space.batch_size,
        ),
        schema_version: 'research.v4',
        task_type: spec.task_type,
        request_id: spec.request_id,
      };
    };

    // The historical result is provisioned upstream. This browser never
    // sends a preview, registration or control request, even with admin access.
    const parsed: MatrixStudy = {
      ...freshV4Example([], Date.UTC(2030, 0, 1), 'deep_learning_factor'),
      research_id: 'v4-dl-seq',
    };
    expect(parsed.search_space.architecture_id).toBe('tcn_sequence_v1');
    expect(parsed.search_space.weights_format).toBe('safetensors');
    const plan = buildPreview(parsed);
    const entry = {
      plan,
      state: 'active',
      revision: 0,
      actions: [],
      priority: parsed.budget.priority,
      attempt_limit: plan.max_attempts,
      progress: {
        revision: 0,
        synced_at: Math.floor(Date.now() / 1000) - 5,
        status: 'complete',
        reason: 'none',
        accepted: Array.from(
          { length: parsed.search_space.trials },
          (_, i) => i + 1,
        ),
        pending: [],
        attempts: parsed.search_space.trials + 1,
        failures: 0,
        duplicates: 1,
        conflicts: 0,
        permission: 'generated',
        coverage: 'ready',
        paper: 'matched',
        resource_trend: 'stable',
        verdict: 'simulation',
        report: '9'.repeat(64),
        matrix_finding: {
          schema: 'research-v4-result.v1',
          task_type: parsed.task_type,
          request_digest: plan.digest,
          completed_shards: 4,
          total_shards: 4,
          verification_mode: parsed.matrix_mode.verification_policy.mode,
          verification_passed: true,
          max_abs_error: '0.000012',
          max_rel_error: '0.000250',
          allocated_tier: 'L4',
          estimated_vram_mb: parsed.gpu_policy.estimated_vram_mb,
          peak_vram_mb: 6144,
          compute_units_charged: '4.2500',
          wall_seconds: 310,
          degradation_reason: 'chunk_downsized',
          execution_verification: 'hardware_verified',
          primary_metric_name: 'rank_ic',
          primary_metric_value: '0.04825000000000000013',
          rank_ic: '0.04825000000000000013',
          net_return: '0.14200000000000000055',
          turnover: '0.38000000',
          emitted_refs: [
            pinnedRef('factor_panel', 'synthetic/out_panel', '1.0.0', 'e'),
          ],
        },
        sessions: [
          {
            session: 'a1b2c3d4e5f6',
            capability: 'gpu',
            availability: 'ready',
            attempts: 5,
            accepted: 4,
          },
        ],
      },
    };
    entries.push(entry);
    const { calls } = mountApp(
      '/strategies?library=studies',
      async (req, url) => {
        if (url.pathname === '/api/v1/me/capabilities') {
          return Response.json({
            subject: 'admin',
            products: ['strategy_research'],
            csrf_token: 'synthetic-csrf',
          });
        }
        if (url.pathname === '/api/v1/research/capacity') {
          return Response.json({
            state: 'current',
            observed_at: new Date().toISOString(),
            dispatcher: {
              status: 'running',
              active_colab_sessions: 1,
              max_colab_sessions: 4,
              remaining_daily_cu: '87.5000000000000001',
              low_cu_alert: false,
              available_tiers: ['T4', 'L4', 'A100'],
              last_orphan_reap_at: '2026-11-19T18:10:00Z',
              reaped_orphans: 2,
              online_research_nodes: 1,
            },
            nodes: [
              {
                node_id: 'research-node-01',
                state: 'ready_idle',
                gpu_tier: 'L4',
                gpu_model: 'NVIDIA L4',
                vram_mb: 24576,
                free_vram_mb: 20480,
                cuda_version: '12.4',
                verification_mode: 'hardware_verified',
                verified_at: new Date(Date.now() - 60000).toISOString(),
                expires_at: new Date(Date.now() + 1800000).toISOString(),
              },
            ],
          });
        }
        if (url.pathname === '/api/v1/research/plans' && req.method === 'GET') {
          return Response.json({ items: entries });
        }
        return Response.json({}, { status: 404 });
      },
    );

    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: '算力面板' }));
    const capPanel = within(
      await screen.findByRole('region', { name: 'Colab 与研究节点算力' }),
    );
    expect(await capPanel.findByText('87.5000000000000001')).toBeVisible();
    expect(capPanel.getByText('T4 / L4 / A100')).toBeVisible();
    expect(capPanel.getByText('research-node-01')).toBeVisible();
    expect(capPanel.getByText(/20480 \/ 24576 MiB 可用/)).toBeVisible();

    expect(
      await screen.findByRole('heading', { name: 'v4-dl-seq · v1' }),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', {
        name: /矩阵\/GPU 计划|校验并预览|确认登记此版本/,
      }),
    ).toBeNull();
    expect(screen.queryByLabelText('研究代号')).toBeNull();
    expect(
      calls.filter((call) => call.includes('/api/v1/research/plans')),
    ).toEqual(['GET /api/v1/research/plans']);
    await user.click(screen.getByText('版本证据与规范内容'));
    expect(
      screen.getByText(/tcn_sequence_v1 \(safetensors\)/, { selector: 'dd' }),
    ).toBeVisible();

    const matrixReceipt = within(
      await screen.findByRole('region', { name: '矩阵与 GPU 验收报告' }),
    );
    expect(matrixReceipt.getByText('4 / 4 分片已完成')).toBeVisible();
    expect(matrixReceipt.getByText('按可用显存自动缩小分块尺寸')).toBeVisible();
    expect(
      matrixReceipt.getAllByText('0.04825000000000000013').length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      matrixReceipt.getByRole('link', {
        name: /factor_panel:synthetic\/out_panel@1\.0\.0/,
      }),
    ).toHaveAttribute(
      'href',
      expect.stringContaining('/factors?ref_kind=factor_panel'),
    );

    // Ensure freshV4Example generates canonical JSON without floats for all 4 task types.
    for (const task of [
      'factor_mining',
      'factor_correlation',
      'deep_learning_factor',
      'factor_combination_search',
    ] as const) {
      const sample = freshV4Example([], Date.UTC(2030, 0, 1), task);
      expect(JSON.parse(canonicalJson(sample))).toEqual(sample);
    }
  });

  it('links pinned ObjectRef lineage across /research-library, /factors, /strategies, and /backtests while gating PIT option overlay by restricted_market_data', async () => {
    const overlayMinutes: (string | null)[] = [];
    let marketGranted = false;
    const factorRef = pinnedRef(
      'factor_definition',
      'alpha/mom_20d',
      '1.0.0',
      '5',
    );
    const datasetRef = pinnedRef('dataset_bars', 'bars/us_daily', '1.0.0', '1');
    const strategyRef = pinnedRef(
      'strategy_template',
      'strat/mom_core',
      '1.0.0',
      '7',
    );
    const catalogItem = {
      envelope: {
        schema_version: 'object-ref.v1',
        object_ref: factorRef,
        category: 'factors',
        canonical_uri: `fertile://factor_definition/alpha/mom_20d@1.0.0#${factorRef.digest}`,
        source: 'synthetic.catalog',
        created_at_ns: 1764374400000000000,
        as_of_ns: 1764370000000000000,
        window_start_ns: 1704067200000000000,
        window_end_ns: 1764370000000000000,
        quality_status: 'verified',
        review_state: 'out_of_sample_validation',
        visibility_partition: 'dev',
        instruments: ['SPY'],
        topics: ['momentum'],
        license: {
          license_id: 'synthetic.research',
          derive_allowed: true,
          display_allowed: true,
          cross_device: true,
          hosted_colab: true,
          revoked: false,
        },
      },
      dependencies: [datasetRef],
      outputs: [],
      consumers: [strategyRef],
      legacy_aliases: [],
      metadata: {
        title: '20 日动量研究因子',
        hypothesis: '高流动性美股在中期窗口延续截面相对强弱',
        formula_dag_summary: {
          expression: 'rank(close / delay(close, 20) - 1)',
          operators: ['delay', 'div', 'sub', 'rank'],
          lookback_bars: 20,
          node_count: 6,
        },
        parameters: { lookback: '20', neutralization: 'sector' },
        source_reference: {
          source_kind: 'library_card',
          source_ref: 'cards/mom-card@2',
          section: '第 2 节',
          tab: '回测核对页',
          cell_range: 'B5:I22',
          revision: 'rev-4',
        },
        sample_interval: {
          start_ns: 1704067200000000000,
          end_ns: 1764370000000000000,
          frequency: '1d',
          bar_count: 250,
          calendar: 'XNYS',
        },
        data_gaps: [
          {
            gap_class: 'settled_sparse',
            count: 2,
            affected_instruments: ['MSFT'],
          },
        ],
        applicability_limits: ['仅适用于日均成交额 ≥ 500 万美元的美股正股'],
        correlation_blocks: {
          factor_count: 4,
          method: 'spearman_rank',
          populated_tiles: 4,
          tile_size: 2,
          max_abs_corr: '0.42000000000000000088',
          mean_abs_corr: '0.18000000000000000011',
        },
        combination_weights: {
          'alpha/mom_20d@1.0.0': '0.65000000000000000012',
          'alpha/rev_5d@1.0.0': '0.35000000000000000088',
        },
        validation_and_holdout: {
          validation_passed: true,
          verification_mode: 'seeded_cpu_spotcheck',
          primary_metric: 'rank_ic',
          validation_score: '0.05120000000000000019',
          multiple_testing_deflated_score: '0.04100000000000000007',
          holdout_revealed: false,
          holdout_reveal_count: 0,
        },
      },
    };

    // Hold the same-page lineage response until the destination heading has
    // rendered. The subsequent strategy page uses the immediate response.
    let releaseFactor!: () => void;
    const delayedFactor = new Promise<void>((resolve) => {
      releaseFactor = resolve;
    });
    let lineageReads = 0;
    const responder = async (_req: Request, url: URL) => {
      if (url.pathname === '/api/v1/me/capabilities') {
        return Response.json({
          subject: 'admin',
          products: marketGranted
            ? ['strategy_research', 'restricted_market_data']
            : ['strategy_research'],
          csrf_token: 'synthetic-csrf',
        });
      }
      if (url.pathname === '/api/v1/research/library') {
        return Response.json({
          version: 1,
          as_of: '2025-11-28',
          published_at: '2025-11-28T22:00:00Z',
          documents: [
            {
              id: 'doc-1',
              kind: 'strategy',
              title: '动量研究笔记',
              source_url: 'https://docs.google.com/document/d/example/edit',
              sections: [{ heading: '摘要', body: '合成研究正文', table: [] }],
            },
          ],
          tables: [],
        });
      }
      if (url.pathname === '/api/v1/research/library/summary') {
        return Response.json({
          version: 2,
          as_of: '2025-11-28',
          published_at: '2025-11-28T22:00:00Z',
          document_count: 1,
          table_count: 0,
          card_count: 1,
          source_count: 1,
          documents: [
            {
              id: 'doc-1',
              kind: 'strategy',
              title: '动量研究笔记',
              section_count: 1,
              source_url: 'https://docs.google.com/document/d/example/edit',
            },
          ],
          tables: [],
          cards: [
            {
              research_id: 'mom-card',
              version: 2,
              template: 'prediction-audit-v1',
              hypothesis: '合成卡片假设摘要',
              card_digest: 'c'.repeat(64),
              study_ready: true,
              documents: ['doc-1'],
              tables: [],
              as_of_ns: '1764370000000000000',
              cost_bps: '5',
              baseline: 'matched-direction-v1',
            },
          ],
          sources: [],
        });
      }
      if (url.pathname === '/api/v1/research/catalog') {
        return Response.json({
          schema_version: 'object-catalog.v1',
          active_release_id: 'rel-20261119-01',
          manifest_digest: `sha256:${'a'.repeat(64)}`,
          lineage_digest: `sha256:${'8'.repeat(64)}`,
          total: 1,
          next_cursor: null,
          items: [catalogItem],
        });
      }
      if (url.pathname === '/api/v1/research/lineage') {
        if (++lineageReads === 2) await delayedFactor;
        return Response.json({
          schema_version: 'lineage-index.v1',
          lineage_digest: `sha256:${'8'.repeat(64)}`,
          root: catalogItem,
          forward_dependencies: [
            {
              object_ref: datasetRef,
              relation: 'depends_on',
              distance: 1,
              tainted_license: false,
              envelope: { ...catalogItem.envelope, object_ref: datasetRef },
              metadata: { title: '美股日线基础数据集' },
            },
          ],
          reverse_consumers: [
            {
              object_ref: strategyRef,
              relation: 'consumed_by',
              distance: 1,
              tainted_license: false,
              envelope: { ...catalogItem.envelope, object_ref: strategyRef },
              metadata: { title: '核心动量多空策略' },
            },
          ],
          edges: [
            { edge_type: 'depends_on', from: factorRef, to: datasetRef },
            { edge_type: 'depends_on', from: strategyRef, to: factorRef },
          ],
          total_edges: 2,
          integrity: {
            dangling_refs_count: 0,
            has_cycles: false,
            holdout_leak_detected: false,
            license_tainted: false,
          },
        });
      }
      if (url.pathname === '/api/v1/factors') {
        return Response.json({ items: [], next_cursor: null });
      }
      if (url.pathname === '/api/v1/strategies') {
        return Response.json({ items: [], next_cursor: null });
      }
      if (url.pathname === '/api/v1/backtests') {
        return Response.json({ items: [], next_cursor: null });
      }
      if (url.pathname === '/api/v1/market/radar/option-overlay') {
        overlayMinutes.push(url.searchParams.get('minute'));
        return Response.json({
          symbol: 'SPY',
          session_date: '2025-11-28',
          bar_minute: Number(url.searchParams.get('minute') ?? '779'),
          bar_open_ns: 1764363540000000000,
          bar_close_ns: 1764363600000000000,
          underlying_access: {
            source: 'ibkr',
            product: 'underlying',
            license: 'synthetic',
          },
          options_access: {
            source: 'thetadata',
            product: 'options',
            license: 'synthetic',
          },
          underlying_bar: {
            minute: Number(url.searchParams.get('minute') ?? '779'),
            open: '601.1250',
            high: '602.5000',
            low: '600.8750',
            close: '602.2500',
            volume: '185420',
            gap_class: 'none',
          },
          activity_summary: {
            total_volume: '48210',
            call_volume: '28100',
            put_volume: '20110',
            call_premium: '9420500.25',
            put_premium: '7110200.50',
            net_signed_volume: '7990',
            put_call_volume_ratio: '0.71565836',
            total_visible_oi: '325400',
            visible_call_oi: '175000',
            visible_put_oi: '150400',
            put_call_oi_ratio: '0.85942857',
            visible_contracts: 1,
            excluded_future_quotes: 3,
            excluded_future_oi: 1,
          },
          skew_summary: {
            reference_spot: '602.2500',
            atm_iv: '0.14250000',
            put_25d_proxy_iv: '0.16800000',
            call_25d_proxy_iv: '0.13100000',
            put_call_iv_skew: '0.03700000',
          },
          chain: [
            {
              expiry: '2025-12-19',
              strike: '600.000',
              right: 'C',
              bid: '8.1500',
              ask: '8.2500',
              mid: '8.2000',
              last_trade_price: '8.2100',
              cumulative_volume: '5420',
              trade_count: 142,
              visible_oi: '19800',
              iv: '0.14320000',
              gamma: '0.01845000',
            },
          ],
        });
      }
      return Response.json({}, { status: 404 });
    };

    const user = userEvent.setup();
    const { calls } = mountApp('/research-library?summary=1', responder);

    expect(await screen.findByText('合成卡片假设摘要')).toBeVisible();
    await user.click(
      screen.getByRole('button', { name: '展开血缘与期权叠加' }),
    );
    const lineagePanel = within(
      await screen.findByRole('region', { name: '研究对象全血缘与期权叠加' }),
    );
    expect(
      await lineagePanel.findByText('高流动性美股在中期窗口延续截面相对强弱'),
    ).toBeVisible();
    expect(
      lineagePanel.getByText('rank(close / delay(close, 20) - 1)'),
    ).toBeVisible();
    expect(lineagePanel.getByText('B5:I22')).toBeVisible();
    expect(lineagePanel.getByText('已复核无成交稀疏日')).toBeVisible();
    expect(lineagePanel.getByText('0.65000000000000000012')).toBeVisible();
    expect(lineagePanel.getByText(/未揭示（留出隔离保护中）/)).toBeVisible();

    // Without restricted_market_data, option-overlay must be hidden and never called.
    expect(
      lineagePanel.getByText(/未获受限行情展示授权（restricted_market_data）/),
    ).toBeVisible();
    expect(
      calls.some((c) => c.includes('/api/v1/market/radar/option-overlay')),
    ).toBe(false);

    // Navigate via exact-version ObjectRef link across /factors -> /strategies -> /backtests.
    await user.click(lineagePanel.getByRole('link', { name: '跳至因子 ↗' }));
    expect(await screen.findByRole('heading', { name: '因子' })).toBeVisible();
    expect(screen.getByLabelText('当前地址')).toHaveTextContent(
      `ref_digest=sha256%3A${'5'.repeat(64)}`,
    );

    await waitFor(() => expect(lineageReads).toBe(2));
    expect(
      screen.queryByRole('link', { name: '跳至策略与计划 ↗' }),
    ).toBeNull();
    releaseFactor();
    await user.click(
      await screen.findByRole('link', { name: '跳至策略与计划 ↗' }),
    );
    expect(await screen.findByRole('heading', { name: '策略' })).toBeVisible();

    await user.click(await screen.findByRole('link', { name: '跳至回测 ↗' }));
    expect(
      await screen.findByRole('heading', { name: '配置回测' }),
    ).toBeVisible();

    // Now mount with restricted_market_data granted and verify PIT option overlay loads cleanly.
    cleanup();
    marketGranted = true;
    mountApp(
      `/factors?ref_kind=factor_definition&ref_id=alpha%2Fmom_20d&ref_version=1.0.0&ref_digest=${encodeURIComponent(factorRef.digest)}`,
      responder,
    );
    const loadOverlay = await screen.findByRole('button', {
      name: '加载 K 线与点时期权叠加',
    });
    await user.click(loadOverlay);
    expect((await screen.findAllByText('602.2500'))[0]).toBeVisible();
    expect(
      screen.getByText(/剔除截止后报价 3 条 · 剔除截止后 OI 1 条/),
    ).toBeVisible();
    const chainTable = within(
      screen.getByRole('region', { name: '点时期权合约叠加表' }),
    );
    expect(chainTable.getByText('600.000')).toBeVisible();
    expect(chainTable.getByText('19800')).toBeVisible();
    expect(overlayMinutes).toEqual([null]);
    await user.click(screen.getByLabelText(/最后已收分钟/));
    const minute = screen.getByLabelText('纽约分钟起点');
    for (const value of ['', '569', '960', '600.5']) {
      fireEvent.change(minute, { target: { value } });
      expect(loadOverlay).toBeDisabled();
    }
    for (const value of ['570', '779']) {
      fireEvent.change(minute, { target: { value } });
      await waitFor(() => expect(loadOverlay).toBeEnabled());
      await user.click(loadOverlay);
      await waitFor(() => expect(overlayMinutes.at(-1)).toBe(value));
    }
    expect(overlayMinutes).toEqual([null, '570', '779']);
  });

  it('gates lineage expansion for anonymous viewers on /backtests and fails closed on tampered research.v4 receipts or floating-point declarations', async () => {
    const user = userEvent.setup();
    const { calls } = mountApp('/backtests', (_req, url) => {
      if (url.pathname === '/api/v1/me/capabilities') {
        return Response.json({ subject: 'anonymous', products: [] });
      }
      if (url.pathname === '/api/v1/backtests/datasets') {
        return Response.json({ items: [] });
      }
      if (url.pathname === '/api/v1/backtests') {
        return Response.json({ items: [], next_cursor: null });
      }
      return Response.json({}, { status: 404 });
    });

    await user.click(
      await screen.findByRole('button', { name: '展开血缘与期权叠加' }),
    );
    expect(
      await screen.findByText(/需要 web 管理员研究会话（strategy_research）/),
    ).toBeVisible();
    expect(calls.some((c) => c.includes('/api/v1/research/'))).toBe(false);

    cleanup();
    const tamperedSample = freshV4Example([], Date.UTC(2030, 0, 1));
    const canonical = canonicalJson(tamperedSample);
    const digest = createHash('sha256').update(canonical).digest('hex');

    mountApp('/strategies?library=studies&capacity=1', (_req, url) => {
      if (url.pathname === '/api/v1/me/capabilities') {
        return Response.json({
          subject: 'admin',
          products: ['strategy_research'],
          csrf_token: 'synthetic-csrf-2',
        });
      }
      if (url.pathname === '/api/v1/research/capacity') {
        return Response.json({
          state: 'unconfigured',
          dispatcher: {
            status: 'unconfigured',
            active_colab_sessions: 0,
            max_colab_sessions: 0,
            low_cu_alert: false,
            available_tiers: [],
            reaped_orphans: 0,
            online_research_nodes: 0,
          },
          nodes: [],
        });
      }
      if (url.pathname === '/api/v1/research/plans') {
        return Response.json({
          items: [
            {
              plan: {
                research_id: tamperedSample.research_id,
                version: tamperedSample.version,
                digest,
                canonical,
                max_attempts: tamperedSample.budget.max_attempts,
                rounds: 2,
              },
              state: 'active',
              revision: 0,
              actions: [],
              priority: tamperedSample.budget.priority,
              attempt_limit: tamperedSample.budget.max_attempts,
              progress: {
                revision: 0,
                synced_at: Math.floor(Date.now() / 1000),
                status: 'complete',
                reason: 'none',
                accepted: [1, 2, 3, 4],
                pending: [],
                attempts: 4,
                failures: 0,
                duplicates: 0,
                conflicts: 0,
                permission: 'generated',
                coverage: 'ready',
                paper: 'matched',
                resource_trend: 'stable',
                verdict: 'simulation',
                report: 'a'.repeat(64),
                matrix_finding: {
                  schema: 'research-v4-result.v1',
                  task_type: tamperedSample.task_type,
                  request_digest: digest,
                  // Tampered shard count (completed_shards !== total_shards) must fail closed!
                  completed_shards: 2,
                  total_shards: 4,
                  verification_mode: 'seeded_cpu_spotcheck',
                  verification_passed: true,
                  max_abs_error: '0.00001',
                  max_rel_error: '0.0001',
                  allocated_tier: 'L4',
                  estimated_vram_mb: 8192,
                  peak_vram_mb: 4096,
                  compute_units_charged: '2.0',
                  wall_seconds: 100,
                  degradation_reason: 'none',
                  execution_verification: 'hardware_verified',
                  primary_metric_name: 'rank_ic',
                  primary_metric_value: '0.04',
                  emitted_refs: [
                    pinnedRef('factor_panel', 'synthetic/out', '1.0.0', 'f'),
                  ],
                },
                sessions: [],
              },
            },
          ],
        });
      }
      return Response.json({}, { status: 404 });
    });

    expect(
      await screen.findByText(
        /研究端暂无算力快照，无法判断主机是否已配置调度器或研究节点/,
      ),
    ).toBeVisible();
    expect(screen.getByText('无算力快照')).toBeVisible();
    expect(screen.queryByText(/登记算力池|尚未配置 Colab 调度器/)).toBeNull();
    expect(
      await screen.findByText(/任务摘要、审计记录或进度不一致，已停止展示/),
    ).toBeVisible();
  });
});
