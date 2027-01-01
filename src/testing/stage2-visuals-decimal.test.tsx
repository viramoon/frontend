import { readFileSync } from 'node:fs';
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
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { reviewFill } from '../api/backtestReviewModel';
import { ContextSubBar } from '../app/routes/ContextSubBar';
import { GuestBoard, PublicationPage } from '../app/routes/GuestBoard';
import { renderAnalysisChart } from '../components/analysisChartRenderer';
import { RoundTripTable } from '../components/BacktestTradeReview';
import { EntityCapsule } from '../components/EntityPopover';
import { GapSpans } from '../components/GapSpans';
import {
  canDisplayLineageMetrics,
  verifiedCombinationWeight,
} from '../components/LineageMetrics';
import { MarketChart } from '../components/MarketChart';
import { ResearchLineageView } from '../components/ResearchLineageView';
import { ReadingTable } from '../components/ReadingTable';
import { Blog, BlogPost } from '../features/blog/Blog';
import { SystemOverview } from '../features/dashboard/Dashboard';
import {
  HistogramReadings,
  LossReadings,
} from '../components/ResearchReadings';
import { StopOrderNotices } from '../components/StopOrderNotices';
import { pairReviewFills } from '../domain/backtestReview';
import {
  formatAxisDecimal,
  formatBps,
  formatCurrency,
  formatHumanDecimal,
  formatPercent,
  formatRatio,
  formatStat,
} from '../domain/decimal';
import type { AttributionDay } from '../domain/dailyAttribution';
import type { StudyItem } from '../domain/research/studies';
import type { DomainAttributionBucket } from '../domain/subaccountAttribution';
import { ProductionPanel } from '../features/integrations/ProductionPanel';
import { Alerts } from '../features/notifications/Alerts';
import { DailyAttribution } from '../features/portfolio/DailyAttribution';
import { SubaccountHoldings } from '../features/portfolio/HoldingUnits';
import { PortfolioEquity } from '../features/portfolio/PortfolioEquity';
import { SubaccountAuditLedgerPanel } from '../features/portfolio/SubaccountAuditLedgerPanel';
import {
  syntheticSubaccountDetails,
  syntheticSubaccountOverview,
} from '../features/portfolio/subaccountSyntheticData';
import { TwoTierPreOrderRisk } from '../features/portfolio-risk/TwoTierPreOrderRisk';
import { ActivePlanBindings } from '../features/research/ActivePlanBindings';
import { FactorCorrelations } from '../features/research/FactorCorrelations';
import { FactorSeries } from '../features/research/FactorSeries';
import { EquityCurveReadings } from '../features/research/LabCurves';
import { LabDiagnostics } from '../features/research/LabDiagnostics';
import { StudyReader } from '../features/research/LabStudies';
import { SourceCoverage } from '../features/research/SourceCoverage';
import { StudyRuntimeReadings } from '../features/research/StudyRuntimeReadings';
import { TrialReadings } from '../features/research/TrialReadings';
import { ReviewJournal } from '../features/review/ReviewJournal';
import { DecisionCalendar } from '../features/calendar/DecisionCalendar';
import { BenchmarkStrip } from '../features/market/BenchmarkStrip';
import { DepthTable, MarketBudget } from '../features/market/MarketDepth';
import { TradePrints } from '../features/market/MarketQuotes';
import { MarketWatchlist } from '../features/market/MarketWatchlist';
import { OrderBookLadder } from '../features/market/OrderBookLadder';
import {
  Grid as CoverageGrid,
  Summary as CoverageSummary,
} from '../features/minute-coverage/Grid';
import { sample as sampleCoverage } from '../features/minute-coverage/fixture';
import { FlowTable } from '../features/options/FlowTable';
import { GammaStrikePlot } from '../features/options/GammaDistribution';
import { Heatmap } from '../features/options/heatmap/Heatmap';
import { Summary as InterestSummary } from '../features/options/interest/Summary';
import { replayInterest } from '../features/options/interest/fixture';
import { Candidates } from '../features/radar/Candidates';
import { Prints } from '../features/radar/Prints';
import { replayAlerts, replayRadar } from '../features/radar/fixture';
import { DecisionSignalsDrawer } from '../components/DecisionSignalsDrawer';
import { LibrarySummaryPanel } from '../features/library/LibrarySummaryPanel';
import { RateHistory } from '../features/library/RateHistory';
import { DriveTaskDetails } from '../features/research/DriveTaskDetails';
import { EventReport } from '../features/research/EventReport';
import { FactorCatalog } from '../features/research/FactorCatalog';
import { FactorScreener } from '../features/research/FactorScreener';
import { fixtureResearch } from '../features/research/fixtureAdapter';
import {
  bundles,
  factors as catalogFactors,
} from '../features/research/fixtures/catalog';
import { ModelSummary } from '../features/research/LabEvidence';
import { LabFeedback } from '../features/research/LabFeedback';
import { LabResults } from '../features/research/LabResults';
import { PaperStrategies } from '../features/research/PaperStrategies';
import { RunWorkbench } from '../features/research/RunWorkbench';
import { StrategyCandidates } from '../features/research/StrategyCandidates';
import { StrategyWorkbench } from '../features/research/StrategyWorkbench';
import { StudyPlans } from '../features/research/StudyPlans';
import { Notifications } from '../features/notifications/Notifications';
import AccountWorkspace from '../features/portfolio/AccountWorkspace';
import { PortfolioPage } from '../features/portfolio/PortfolioPage';
import {
  accountsReplay,
  portfolioFixture,
} from '../features/portfolio/portfolioFixture';
import { underwaterDrawdownSeries } from '../features/portfolio-risk/riskMath';
import {
  DriveWatermark,
  WebSystemDetails,
} from '../features/system/SystemDetails';
import { WebRecovery } from '../features/system/WebRecovery';
import {
  driveEntry,
  driveSpec,
  eventStudy,
  freshV4Example,
  literalTable,
  observation,
  pairedRate,
} from './studyFixture';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function makeBucket(
  venue_bucket: DomainAttributionBucket['venue_bucket'],
  overrides: Partial<DomainAttributionBucket> = {},
): DomainAttributionBucket {
  const isSignal = venue_bucket === 'signal_hypothetical';
  const count = overrides.event_count ?? 0;
  return {
    venue_bucket,
    counts_toward_realized_pnl: !isSignal,
    event_count: count,
    filled_event_count: 0,
    total_filled_shares_abs: 0,
    known_fees: null,
    net_realized_pnl: null,
    completeness_status: isSignal
      ? 'hypothetical'
      : count > 0
        ? 'complete'
        : 'empty',
    unknown_reasons: [],
    ...overrides,
  };
}

describe('Stage 2 pure BigInt financial display formatters', () => {
  it('formats currency with thousands grouping, round-half-up, and non-zero polarity', () => {
    expect(formatCurrency('199999.995', 'USD')).toBe('200,000.00 USD');
    expect(formatCurrency('1248.5', 'USD', { signed: true })).toBe(
      '+1,248.50 USD',
    );
    expect(formatCurrency('-42.1', 'USD', { signed: true })).toBe('-42.10 USD');
    expect(formatCurrency('0.000000000000000001', 'USD')).toBe('< 0.01 USD');
    expect(formatCurrency('-0.0049', 'USD')).toBe('> -0.01 USD');
    expect(formatCurrency('0.000000', 'USD')).toBe('0.00 USD');
    // Beyond Number.MAX_SAFE_INTEGER (9007199254740991) — exact BigInt precision
    expect(formatCurrency('9007199254740993.456', 'USD')).toBe(
      '9,007,199,254,740,993.46 USD',
    );
  });

  it('formats percent, ratio, bps, stat, and axis ticks without floating-point rounding', () => {
    expect(formatPercent('12.345000000', { signed: true })).toBe('+12.35%');
    expect(formatPercent('0.0001')).toBe('< 0.01%');
    expect(formatPercent('-0.0001')).toBe('> -0.01%');
    expect(formatRatio('1.83500001')).toBe('1.84');
    expect(formatBps('12.5000')).toBe('12.5 bp');
    expect(formatBps('100.00')).toBe('100 bp');
    expect(formatBps('0.001')).toBe('< 0.01 bp');
    expect(formatStat('0.812349', 4)).toBe('0.8123');
    expect(formatStat('0.816', 2)).toBe('0.82');
    expect(formatStat('0.00001', 4)).toBe('<0.0001');
    expect(formatStat('-0.00001', 4)).toBe('>−0.0001');
    expect(formatStat('1200.1234', 4)).toBe('1200.1234');
    expect(
      formatHumanDecimal('1200.1234', { kind: 'currency', thousands: false }),
    ).toBe('1200.12');
    expect(formatHumanDecimal('1.25e-5', { kind: 'stat', places: 4 })).toBe(
      '<0.0001',
    );
    // Axis ticks strip IEEE-754 zero/step noise and never emit inequalities
    expect(formatAxisDecimal(2.7755575615628914e-17, '')).toBe('0');
    expect(formatAxisDecimal(-5.551115123125783e-17, '%')).toBe('0%');
    expect(formatAxisDecimal(0, 'bp')).toBe('0 bp');
    expect(formatAxisDecimal(0.1 + 0.2, '')).toBe('0.3');
    expect(formatAxisDecimal(1.5e-7, '')).toBe('0.00000015');
    expect(formatAxisDecimal('1.5e-5', '')).toBe('0.000015');
    expect(formatAxisDecimal(-2.5e-5, '%')).toBe('0%');
    expect(formatAxisDecimal(125000.45, '')).toBe('125,000');
  });
});

describe('Stage 2 quantitative visualization layers preserve lossless audit ledgers', () => {
  it('renders factor cross-section histogram visual only for factor source while keeping single table', () => {
    const bins = [
      { lower: '-2.0', upper: '-1.0', count: 12 },
      { lower: '-1.0', upper: '0.0', count: 48 },
      { lower: '0.0', upper: '1.0', count: 30 },
    ];
    const { container, rerender } = render(
      <HistogramReadings source="factor" label="全截面分布" bins={bins} />,
    );
    expect(screen.getAllByRole('table')).toHaveLength(1);
    const visual = container.querySelector('.factor-histogram-visual');
    expect(visual).not.toBeNull();
    expect(visual?.getAttribute('aria-hidden')).toBe('true');
    expect(visual?.querySelectorAll('.factor-histogram-bar')).toHaveLength(3);
    expect(visual?.querySelector('[data-peak="true"]')).not.toBeNull();

    rerender(
      <HistogramReadings source="trial" label="试验得分分布" bins={bins} />,
    );
    expect(container.querySelector('.factor-histogram-visual')).toBeNull();
  });

  it('renders upper-triangle correlation heatmap with collinearity alerts while keeping exact audit table', async () => {
    const digest = 'sha256:' + 'a'.repeat(64);
    const reference = {
      kind: 'factor_corr_matrix',
      id: 'corr_main',
      version: 'v1',
      digest,
    };
    const f1 = {
      kind: 'factor_definition',
      id: 'mom_20',
      version: 'v1',
      digest,
    };
    const f2 = {
      kind: 'factor_definition',
      id: 'rev_5',
      version: 'v1',
      digest,
    };
    const f3 = {
      kind: 'factor_definition',
      id: 'vol_10',
      version: 'v1',
      digest,
    };
    const read = vi.fn().mockResolvedValue({
      reference,
      factorCount: 3,
      rowStart: 0,
      columnStart: 0,
      rows: [f1, f2, f3],
      columns: [f1, f2, f3],
      cells: [
        { row: 0, column: 0, correlation: '1.000000000000' },
        { row: 0, column: 1, correlation: '0.842319876543' },
        { row: 0, column: 2, correlation: '-0.312500000001' },
        { row: 1, column: 1, correlation: '1.000000000000' },
        { row: 2, column: 2, correlation: '1.000000000000' },
      ],
    });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { container } = render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <FactorCorrelations reference={reference} read={read} source="web" />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(read).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '读取相关系数' }));
    expect(await screen.findByText('0.842319876543')).toBeVisible();
    const hm = container.querySelector('.corr-heatmap-panel');
    expect(hm).not.toBeNull();
    expect(hm?.querySelectorAll('[data-collinear="true"]').length).toBe(1);
    expect(hm?.querySelectorAll('[data-triangle="lower"]').length).toBe(3);
    const highCell = hm?.querySelector(
      '[data-collinear="true"]',
    ) as HTMLElement;
    fireEvent.mouseEnter(highCell);
    expect(hm?.textContent).toContain('r = 0.8423');
  });

  it('renders feature attribution bars, 45° calibration SVG, and best validation loss anchor', () => {
    const { container } = render(
      <LabDiagnostics
        model={{
          inputs: ['f_alpha', 'f_noise'],
          validation_loss: '0.285000',
          outputs: [{ name: 'ret_5d', unit: 'bps' }],
          loss_curve: [
            { epoch: 1, train_loss: '0.420000', validation_loss: '0.390000' },
            { epoch: 2, train_loss: '0.310000', validation_loss: '0.285000' },
            { epoch: 3, train_loss: '0.250000', validation_loss: '0.295000' },
          ],
          feature_importance: [
            { feature: 'f_alpha', importance: '0.042100001' },
            { feature: 'f_noise', importance: '-0.011500002' },
          ],
          calibration_bins: [
            {
              output: 'ret_5d',
              count: 120,
              predicted: '0.0100',
              observed: '0.0110',
            },
            {
              output: 'ret_5d',
              count: 240,
              predicted: '0.0300',
              observed: '0.0290',
            },
          ],
        }}
      />,
    );
    expect(screen.getAllByRole('figure')).toHaveLength(1);
    expect(container.querySelector('.loss-best-anchor')?.textContent).toContain(
      'Epoch #2',
    );
    expect(container.querySelectorAll('.diag-importance-row')).toHaveLength(2);
    const calSvg = container.querySelector('.diag-cal-svg');
    expect(calSvg).not.toBeNull();
    expect(calSvg?.querySelectorAll('circle')).toHaveLength(2);
    expect(screen.getByText('0.042100001')).toBeVisible();
  });

  it('renders LossReadings standalone with single figure and early-stopping pill', () => {
    const { container } = render(
      <LossReadings
        points={[
          { epoch: 1, train_loss: '0.5', validation_loss: '0.45' },
          { epoch: 2, train_loss: '0.4', validation_loss: '0.41' },
        ]}
      />,
    );
    expect(screen.getAllByRole('figure')).toHaveLength(1);
    expect(container.querySelector('.loss-best-anchor')?.textContent).toContain(
      '0.4100',
    );
  });

  it('renders study runtime Gantt, luminous shard bar, lease badge, held pills, and review funnel', () => {
    const now = Date.UTC(2026, 0, 1, 1, 0, 0);
    const digest = 'b'.repeat(64);
    const row = {
      kind: 'history',
      state: 'active',
      revision: 1,
      plan: {
        digest,
        spec: {
          schema: 'research.v4',
          research_id: 'r1',
          version: 1,
          expires_at: Math.floor(now / 1000) + 3600,
          method: 'matrix',
          search_space: { trials: 10 },
          objective: {
            metric: 'ic',
            direction: 'maximize',
            min_accept_threshold: '0.02',
          },
        },
      },
      progress: {
        status: 'running',
        synced_at: Math.floor(now / 1000) - 10,
        accepted: [],
        total_shards: 10,
        completed_shards: 6,
        failed_shards: 1,
        active_venue_tier: 'L4',
        lease_expires_at: Math.floor(now / 1000) + 600,
      },
      runtime: {
        stages: [
          { stage: 'queued', at: Math.floor(now / 1000) - 300 },
          { stage: 'leased', at: Math.floor(now / 1000) - 240 },
          { stage: 'running', at: Math.floor(now / 1000) - 120 },
        ],
        held: ['gpu_quota_exhausted'],
        reviews: [
          {
            object_ref: {
              kind: 'study_run',
              id: 'run1',
              version: 'v1',
              digest,
            },
            status: 'pending_review',
            reviewed_at: Math.floor(now / 1000) - 30,
          },
          {
            object_ref: {
              kind: 'study_run',
              id: 'run2',
              version: 'v1',
              digest,
            },
            status: 'adopted_to_validation',
            reviewed_at: Math.floor(now / 1000) - 15,
          },
        ],
      },
    } as unknown as StudyItem;

    const { container } = render(
      <MemoryRouter>
        <StudyRuntimeReadings row={row} now={now} />
      </MemoryRouter>,
    );
    expect(container.querySelectorAll('.runtime-gantt-seg')).toHaveLength(2);
    expect(container.querySelectorAll('.runtime-held-pill')).toHaveLength(1);
    expect(container.querySelector('.runtime-shard-done')).not.toBeNull();
    expect(container.querySelector('.runtime-shard-failed')).not.toBeNull();
    expect(container.querySelector('.runtime-lease-badge')).not.toBeNull();
    expect(container.querySelectorAll('.runtime-review-seg')).toHaveLength(2);
    expect(
      screen.getByRole('progressbar', { name: '已完成分片' }),
    ).toBeVisible();
  });

  it('renders capacity slot cards and multi-source readiness matrix with blocked alert', () => {
    const digest = 'c'.repeat(64);
    const future = Math.floor(Date.now() / 1000) + 3600;
    const { container } = render(
      <MemoryRouter>
        <ActivePlanBindings
          label="运行中计划绑定"
          validUntil={Date.now() + 3600_000}
          rows={[{ digest, tier: 'A100', shards: 8, expires: future }]}
        />
        <SourceCoverage
          rows={[
            {
              source: 'databento',
              verified: 10,
              required: 10,
              state: 'ready',
            },
            {
              source: 'thetadata',
              verified: 2,
              required: 10,
              state: 'blocked',
              code: 'missing',
            },
          ]}
        />
      </MemoryRouter>,
    );
    expect(container.querySelectorAll('.capacity-slot-card')).toHaveLength(1);
    expect(
      container.querySelector('.capacity-slot-card')?.getAttribute('data-tier'),
    ).toBe('A100');
    expect(container.querySelectorAll('.source-coverage-card')).toHaveLength(2);
    expect(
      container.querySelector(
        '.source-coverage-card[data-source-state="blocked"]',
      ),
    ).not.toBeNull();
  });

  it('isolates signal_hypothetical from realized stacked bars in DailyAttribution and renders cashflow strip + gap ribbon', () => {
    const days: AttributionDay[] = [
      {
        date: '2026-01-02',
        sub_account_id: 'sub-a',
        attribution: {
          signal_hypothetical: makeBucket('signal_hypothetical', {
            counts_toward_realized_pnl: false,
            event_count: 5,
            filled_event_count: 0,
            total_filled_shares_abs: 0,
            completeness_status: 'hypothetical',
          }),
          backtest: makeBucket('backtest', {
            event_count: 1,
            filled_event_count: 1,
            total_filled_shares_abs: 4,
            known_fees: '0.10',
            net_realized_pnl: '-40.00',
          }),
          simulation: makeBucket('simulation'),
          paper: makeBucket('paper', {
            event_count: 2,
            filled_event_count: 2,
            total_filled_shares_abs: 10,
            known_fees: '1.25',
            net_realized_pnl: '125.500001',
          }),
          live: makeBucket('live', {
            event_count: 1,
            filled_event_count: 1,
            total_filled_shares_abs: 5,
            known_fees: null,
            net_realized_pnl: null,
            completeness_status: 'unknown',
            unknown_reasons: ['missing_mark_snapshot'],
          }),
        },
      },
    ];
    const { container } = render(
      <>
        <DailyAttribution
          detail={{
            entity: { account_id: 'acct-1', currency: 'USD' },
            daily_attribution_series: days,
          }}
          target={{
            entityId: 'acct-1',
            subAccountId: 'sub-a',
            strategyVersion: '',
            symbol: '',
            fromDate: '',
            toDate: '',
          }}
        />
        <PortfolioEquity
          currency="USD"
          history={[
            {
              at: '2026-01-01T00:00:00Z',
              equity: '100000.00000001',
              net_cash_flow: '5000.00',
              twr_return_pct: '0.00',
            },
            {
              at: '2026-01-02T00:00:00Z',
              equity: '101250.50000002',
              net_cash_flow: '0.00',
              twr_return_pct: '1.25',
            },
          ]}
        />
        <GapSpans
          spans={[
            {
              start: '2026-01-02T14:30:00Z',
              end: '2026-01-02T15:00:00Z',
              reason: 'pending_backfill',
            },
            {
              start: '2026-01-02T15:00:00Z',
              end: '2026-01-02T16:00:00Z',
              reason: 'not_subscribed',
            },
          ]}
        />
      </>,
    );
    const chart = container.querySelector('.daily-attr-chart');
    expect(chart).not.toBeNull();
    // Only paper + backtest realized segments exist; signal_hypothetical NEVER enters .daily-attr-seg
    expect(chart?.querySelectorAll('.daily-attr-seg')).toHaveLength(2);
    expect(
      chart?.querySelector(
        '.daily-attr-seg[data-bucket="signal_hypothetical"]',
      ),
    ).toBeNull();
    expect(chart?.querySelector('.daily-attr-signal-dot')?.textContent).toBe(
      '5',
    );
    expect(
      chart?.querySelector('.daily-attr-col[data-unknown="true"]'),
    ).not.toBeNull();
    // Exact audit value preserved in ReadingTable
    const attrRegion = screen.getByRole('region', { name: '逐日归因明细' });
    expect(within(attrRegion).getByText(/125\.500001/)).toBeVisible();
    // PortfolioEquity cashflow strip + metric toggle
    const cashStrip = container.querySelector('.equity-cashflow-strip');
    expect(cashStrip).not.toBeNull();
    expect(cashStrip?.textContent).toContain('+5,000.00 USD');
    expect(container.querySelector('.portfolio-metric-switch')).not.toBeNull();
    // GapSpans ribbon
    expect(container.querySelectorAll('.gap-spans-seg')).toHaveLength(2);
  });

  it('enforces dev/license/review guards on verifiedCombinationWeight and exposes accessible calibration target pills', () => {
    const baseNeighbor = {
      objectRef: {
        kind: 'factor_definition',
        id: 'mom_20',
        version: 'v1',
        digest: 'sha256:' + 'd'.repeat(64),
      },
      relation: 'depends_on',
      distance: 1,
      visibilityPartition: 'dev',
      displayAllowed: true,
      taintedLicense: false,
      reviewState: 'approved',
      qualityStatus: 'verified',
      combinationWeight: '0.3500',
    } as Parameters<typeof verifiedCombinationWeight>[0];

    expect(canDisplayLineageMetrics(baseNeighbor)).toBe(true);
    expect(verifiedCombinationWeight(baseNeighbor)).toBe('0.3500');
    expect(
      verifiedCombinationWeight({
        ...baseNeighbor,
        visibilityPartition: 'holdout',
      }),
    ).toBeNull();
    expect(
      verifiedCombinationWeight({ ...baseNeighbor, displayAllowed: false }),
    ).toBeNull();
    expect(
      verifiedCombinationWeight({ ...baseNeighbor, taintedLicense: true }),
    ).toBeNull();
    expect(
      verifiedCombinationWeight({ ...baseNeighbor, reviewState: 'revoked' }),
    ).toBeNull();
    expect(
      verifiedCombinationWeight({ ...baseNeighbor, relation: 'supersedes' }),
    ).toBeNull();

    // Multi-output calibration curve exposes accessible button group outside aria-hidden
    render(
      <LabDiagnostics
        model={{
          inputs: ['f_a'],
          validation_loss: '0.20',
          outputs: [
            { name: 'ret_1d', unit: 'bps' },
            { name: 'ret_5d', unit: 'bps' },
          ],
          calibration_bins: [
            {
              output: 'ret_1d',
              count: 100,
              predicted: '0.01',
              observed: '0.012',
            },
            {
              output: 'ret_5d',
              count: 150,
              predicted: '0.02',
              observed: '0.019',
            },
          ],
        }}
      />,
    );
    const group = screen.getByRole('group', { name: '校准曲线预测目标' });
    const btn1d = within(group).getByRole('button', { name: 'ret_1d' });
    expect(btn1d).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(btn1d);
    expect(btn1d).toHaveAttribute('aria-pressed', 'true');
  });

  it('bounds 4-bucket DailyAttribution stacks to <= 100%, preserves tiny failed shards, and renders StopOrderNotices step pills', () => {
    const days: AttributionDay[] = [
      {
        date: '2026-01-03',
        sub_account_id: 'sub-a',
        attribution: {
          signal_hypothetical: makeBucket('signal_hypothetical'),
          backtest: makeBucket('backtest', {
            event_count: 1,
            filled_event_count: 1,
            total_filled_shares_abs: 1,
            known_fees: '0.01',
            net_realized_pnl: '0.25',
          }),
          simulation: makeBucket('simulation', {
            event_count: 1,
            filled_event_count: 1,
            total_filled_shares_abs: 1,
            known_fees: '0.01',
            net_realized_pnl: '0.25',
          }),
          paper: makeBucket('paper', {
            event_count: 1,
            filled_event_count: 1,
            total_filled_shares_abs: 1,
            known_fees: '0.01',
            net_realized_pnl: '0.50',
          }),
          live: makeBucket('live', {
            event_count: 1,
            filled_event_count: 1,
            total_filled_shares_abs: 10,
            known_fees: '1.00',
            net_realized_pnl: '999.00',
          }),
        },
      },
    ];
    const now = Date.UTC(2026, 0, 1, 1, 0, 0);
    const runtimeRow = {
      kind: 'history',
      state: 'active',
      revision: 1,
      plan: {
        digest: 'e'.repeat(64),
        spec: {
          schema: 'research.v4',
          research_id: 'r2',
          version: 1,
          expires_at: Math.floor(now / 1000) + 3600,
          method: 'matrix',
          search_space: { trials: 500 },
          objective: {
            metric: 'ic',
            direction: 'maximize',
            min_accept_threshold: '0.02',
          },
        },
      },
      progress: {
        status: 'running',
        synced_at: Math.floor(now / 1000) - 5,
        accepted: [],
        total_shards: 500,
        completed_shards: 499,
        failed_shards: 1,
      },
    } as unknown as StudyItem;

    const { container } = render(
      <MemoryRouter>
        <DailyAttribution
          detail={{
            entity: { account_id: 'acct-1', currency: 'USD' },
            daily_attribution_series: days,
          }}
          target={{
            entityId: 'acct-1',
            subAccountId: 'sub-a',
            strategyVersion: '',
            symbol: '',
            fromDate: '',
            toDate: '',
          }}
        />
        <StudyRuntimeReadings row={runtimeRow} now={now} />
        <StopOrderNotices
          className="tr-exec-alert"
          control={{
            receipt: null,
            error: '',
            blocked: () => false,
            fire: vi.fn(),
            verify: vi.fn(),
            retry: vi.fn(),
            entries: [
              {
                key: 'idem-key-001',
                state: 'unknown',
                message: '请求超时，请先回读核实状态',
                body: {
                  action: 'trigger',
                  scope: 'entity',
                  operator: 'admin',
                  account_id: 'DU123456',
                  allow_close_only: true,
                  reason: '风控演练',
                },
              },
            ],
          }}
        />
      </MemoryRouter>,
    );

    const posStack = container.querySelector(
      '.daily-attr-pos-half .daily-attr-stack',
    ) as HTMLElement | null;
    expect(posStack).not.toBeNull();
    expect(Number.parseFloat(posStack!.style.height)).toBeLessThanOrEqual(100);
    expect(posStack?.querySelectorAll('.daily-attr-seg')).toHaveLength(4);

    const failedSeg = container.querySelector(
      '.runtime-shard-failed',
    ) as HTMLElement | null;
    expect(failedSeg).not.toBeNull();
    expect(failedSeg?.style.flexGrow).toBe('1');

    expect(
      container.querySelector('.stop-notice-step-pill')?.textContent,
    ).toContain('步骤 1/2');
    expect(container.querySelector('.stop-notice-key')?.textContent).toContain(
      'idem-key-001',
    );
  });

  it('computes pure-BigInt order-book depth imbalance & spread bps, benchmark arrow navigation, GapSpans overflow & pinning, calendar UTC date groups, and GEX polarity balance', () => {
    const onSelectBenchmark = vi.fn();
    const manySpans = Array.from({ length: 125 }, (_, i) => {
      const startMs = Date.UTC(2026, 10, 18, 0, i * 2);
      const endMs = startMs + 60_000;
      return {
        start: new Date(startMs).toISOString(),
        end: new Date(endMs).toISOString(),
        reason: (i % 2 === 0 ? 'pending_backfill' : 'settled_sparse') as
          | 'pending_backfill'
          | 'settled_sparse',
      };
    });

    const { container } = render(
      <>
        <OrderBookLadder
          bids={[{ price: '99.99', quantity: '300' }]}
          asks={[{ price: '100.01', quantity: '100' }]}
          latestPrice="100.00"
          currency="USD"
          unit="股"
          measure="quantity"
          setMeasure={vi.fn()}
        />
        <BenchmarkStrip
          activeInstrument="BTC-USD"
          onSelectInstrument={onSelectBenchmark}
          read={(symbol) =>
            symbol === 'BTC' || symbol === 'ETH'
              ? {
                  status: 'ready',
                  sample: {
                    instrument: `${symbol}-USD`,
                    price: '1000.00',
                    currency: 'USD',
                    change: '+1.00%',
                    source: 'Synth',
                    asOf: '2026-11-18T12:00:00Z',
                  },
                }
              : { status: 'unconnected' }
          }
        />
        <GapSpans spans={manySpans} />
        <DecisionCalendar
          fixedNow={Date.parse('2026-11-18T10:00:00Z')}
          data={{
            watching: [],
            events: [
              {
                id: 'ev-1',
                title: '首日利率决议',
                starts_at: '2026-11-18T14:00:00Z',
                kind: 'external',
                scope: 'issuer',
                timezone: 'UTC',
                status: 'unverified',
                impact: 'high',
                symbols: [],
                source: { name: 'SynthRule' },
              },
              {
                id: 'ev-2',
                title: '首日常规数据',
                starts_at: '2026-11-18T16:00:00Z',
                kind: 'external',
                scope: 'issuer',
                timezone: 'UTC',
                status: 'unverified',
                impact: 'low',
                symbols: [],
                source: { name: 'SynthRule' },
              },
              {
                id: 'ev-3',
                title: '次日高冲击事件',
                starts_at: '2026-11-19T13:30:00Z',
                kind: 'external',
                scope: 'issuer',
                timezone: 'UTC',
                status: 'unverified',
                impact: 'high',
                symbols: [],
                source: { name: 'SynthRule' },
              },
            ],
          }}
        />
        <GammaStrikePlot
          title="测试行权价敞口"
          concentration={false}
          references={{
            spot: '500',
            flips: [{ lower: '498', upper: '501' }],
            walls: {},
          }}
          buckets={[
            { label: '495', exposure: '-300', plotValue: '-300' },
            { label: '505', exposure: '100', plotValue: '100' },
          ]}
        />
      </>,
    );

    // OrderBookLadder: 300 / 400 = 75.00% bid, 25.00% ask; spread 0.02 over mid 100.00 = 2.00 bps; exact '0.02 USD' node intact
    expect(screen.getByText('0.02 USD')).toBeVisible();
    expect(container.querySelector('.market-book-bps')?.textContent).toBe(
      '2.00 bps',
    );
    expect(
      container.querySelector('.market-book-imbalance')?.textContent,
    ).toContain('买盘占比 75.00%');

    // BenchmarkStrip: outer <ul> omits redundant tabIndex when tiles are interactive, ArrowRight moves BTC -> ETH
    const benchList = container.querySelector('.benchmark-strip-list');
    expect(benchList).not.toHaveAttribute('tabindex');
    const interactiveTiles = container.querySelectorAll<HTMLLIElement>(
      '.benchmark-tile[data-interactive="true"]',
    );
    expect(interactiveTiles).toHaveLength(2);
    interactiveTiles[0].focus();
    fireEvent.keyDown(interactiveTiles[0], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(interactiveTiles[1]);

    // GapSpans: exact 120 .gap-spans-seg + '+5 段见下表' overflow + click-to-pin readout
    const segs = container.querySelectorAll('.gap-spans-seg');
    expect(segs).toHaveLength(120);
    expect(
      container.querySelector('.gap-spans-overflow')?.textContent,
    ).toContain('+5 段见下表');
    fireEvent.click(segs[0]);
    expect(
      container
        .querySelector('.gap-spans-readout')
        ?.getAttribute('data-pinned'),
    ).toBe('true');

    // DecisionCalendar: 3 listitems preserved 1:1, 2 UTC date headers, summary pill
    const calRegion = screen.getByRole('region', { name: '事件日历' });
    expect(within(calRegion).getAllByRole('listitem')).toHaveLength(3);
    expect(calRegion.querySelectorAll('.calendar-date-divider')).toHaveLength(
      2,
    );
    expect(
      calRegion.querySelector('.calendar-summary-pill')?.textContent,
    ).toContain('共 3 项 · 高冲击 2');

    // GammaStrikePlot: pure-BigInt 75.00% negative / 25.00% positive balance bar
    expect(container.querySelector('.gamma-balance')?.textContent).toContain(
      '负值敞口占比 75.00%',
    );
    expect(container.querySelector('.gamma-balance')?.textContent).toContain(
      '正值敞口占比 25.00%',
    );
  });

  it('scales AnalysisChart with 4K 18px root rem, keeps continuous bipolar correlation colors with pin/arrow/Esc stepping, and wires histogram/Gantt/trial bar clicks', async () => {
    document.documentElement.style.fontSize = '18px';
    try {
      const digest = 'sha256:' + 'a'.repeat(64);
      const ref = {
        kind: 'factor_corr_matrix',
        id: 'corr_w3',
        version: 'v1',
        digest,
      };
      const mkFactor = (id: string) => ({
        kind: 'factor_definition',
        id,
        version: 'v1',
        digest,
      });
      const read = vi.fn().mockResolvedValue({
        reference: ref,
        factorCount: 3,
        rowStart: 0,
        columnStart: 0,
        rows: [mkFactor('f1'), mkFactor('f2'), mkFactor('f3')],
        columns: [mkFactor('f1'), mkFactor('f2'), mkFactor('f3')],
        cells: [
          { row: 0, column: 0, correlation: '1.000000000000' },
          { row: 0, column: 1, correlation: '0.842319876543' },
          { row: 0, column: 2, correlation: '-0.312500000001' },
          { row: 1, column: 1, correlation: '1.000000000000' },
          { row: 2, column: 2, correlation: '1.000000000000' },
        ],
      });
      const now = Date.UTC(2026, 0, 1, 1, 0, 0);
      const runtimeRow = {
        kind: 'history',
        state: 'active',
        revision: 1,
        plan: {
          digest: 'b'.repeat(64),
          spec: {
            schema: 'research.v4',
            research_id: 'r_w3',
            version: 1,
            expires_at: Math.floor(now / 1000) + 3600,
            method: 'matrix',
            search_space: { trials: 10 },
            objective: {
              metric: 'ic',
              direction: 'maximize',
              min_accept_threshold: '0.02',
            },
          },
        },
        progress: { status: 'running', synced_at: Math.floor(now / 1000) - 5 },
        runtime: {
          stages: [
            { stage: 'queued', at: Math.floor(now / 1000) - 180 },
            { stage: 'leased', at: Math.floor(now / 1000) - 120 },
            { stage: 'running', at: Math.floor(now / 1000) },
          ],
        },
      } as unknown as StudyItem;

      const trialSpec = freshV4Example(
        [],
        1700000000,
        'factor_combination_search',
      );
      trialSpec.search_space.trials = 4;
      trialSpec.objective.direction = 'maximize';
      trialSpec.objective.min_accept_threshold = '0.02';

      const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      const { container } = render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <FactorCorrelations reference={ref} read={read} source="web" />
            <HistogramReadings
              source="factor"
              label="零轴跨界测试"
              bins={[
                { lower: '-1.5', upper: '-0.5', count: 10 },
                { lower: '-0.5', upper: '0.5', count: 40 },
                { lower: '0.5', upper: '1.5', count: 20 },
              ]}
            />
            <FactorSeries
              label="验证期"
              window={{
                phase: 'validation',
                start: '2026-01-01',
                end: '2026-01-05',
                coverage: null,
                benchmarkNetReturn: null,
                decay: [
                  {
                    sessions: 2,
                    observations: 2,
                    rankIc: null,
                    icir: null,
                  },
                ],
                quantiles: [
                  {
                    name: 'Q1',
                    grossReturn: null,
                    netReturn: null,
                    turnover: null,
                  },
                ],
                rollingIcSeries: [
                  { date: '2026-01-02', horizon: 2, ic: '0.0310' },
                  { date: '2026-01-03', horizon: 2, ic: '0.0440' },
                ],
                quantileEquitySeries: [
                  { date: '2026-01-02', quantile: 1, equity: '1.0000' },
                  { date: '2026-01-03', quantile: 1, equity: '1.0120' },
                ],
              }}
            />
            <StudyRuntimeReadings row={runtimeRow} now={now} />
            <TrialReadings
              spec={trialSpec}
              progress={{
                accepted: [1, 2, 3],
                observed_trials: 3,
                attempts: 3,
              }}
              finding={{
                trial_score_histogram: Array.from({ length: 24 }, (_, i) => ({
                  lower: '0.' + String(i).padStart(2, '0'),
                  upper: '0.' + String(i + 1).padStart(2, '0'),
                  count: i < 3 ? 1 : 0,
                })),
                top_trials: [
                  {
                    trial_index: 3,
                    score: '0.025',
                    parameters: { weight_0: '0.5' },
                  },
                  {
                    trial_index: 2,
                    score: '0.015',
                    parameters: { weight_0: '0.3' },
                  },
                  {
                    trial_index: 1,
                    score: '0.005',
                    parameters: { weight_0: '0.1' },
                  },
                ],
              }}
            />
          </MemoryRouter>
        </QueryClientProvider>,
      );

      // 1. renderAnalysisChart 18px -> 1.125 remScale while keeping SVGRenderer <svg>
      if (!globalThis.ResizeObserver) {
        vi.stubGlobal(
          'ResizeObserver',
          class {
            observe() {}
            disconnect() {}
          },
        );
      }
      const plotHost = document.createElement('div');
      Object.defineProperty(plotHost, 'clientWidth', { value: 640 });
      Object.defineProperty(plotHost, 'clientHeight', { value: 280 });
      document.body.appendChild(plotHost);
      const disposePlot = renderAnalysisChart(plotHost, {
        points: [
          { label: '2026-01-01', value: '0.1200' },
          { label: '2026-01-02', value: '0.1850' },
        ],
        tone: 'accent',
        area: false,
      });
      expect(plotHost.getAttribute('data-rem-scale')).toBe('1.125');
      expect(plotHost.querySelector('svg')).not.toBeNull();
      disposePlot();
      plotHost.remove();

      // 2. FactorCorrelations continuous gold ramp (no rose jump), neutral diagonal, click-to-pin + ArrowRight + Escape
      fireEvent.click(screen.getByRole('button', { name: '读取相关系数' }));
      expect(await screen.findByText('0.842319876543')).toBeVisible();
      const hm = container.querySelector('.corr-heatmap-panel')!;
      const diagCell = hm.querySelector(
        '.corr-hm-cell[data-diagonal="true"]',
      ) as HTMLElement;
      expect(diagCell).not.toBeNull();
      const collinearCell = hm.querySelector(
        '.corr-hm-cell[data-collinear="true"]',
      ) as HTMLElement;
      expect(collinearCell.style.backgroundColor).toContain('214');
      expect(collinearCell.style.backgroundColor).not.toContain('232');
      fireEvent.click(collinearCell);
      fireEvent.mouseLeave(hm.querySelector('.corr-heatmap-scroll')!);
      expect(hm.textContent).toContain('已锁定');
      expect(hm.textContent).toContain('r = 0.8423');
      const shell = container.querySelector(
        '.corr-matrix-shell',
      ) as HTMLElement;
      fireEvent.keyDown(shell, { key: 'ArrowRight' });
      expect(hm.textContent).toContain('r = -0.3125');
      fireEvent.keyDown(shell, { key: 'Escape' });
      expect(hm.textContent).not.toContain('已锁定');

      // 3. HistogramReadings zero-crossing & click-to-pin with zero buttons inside aria-hidden
      const histVisual = container.querySelector('.factor-histogram-visual')!;
      expect(histVisual.querySelectorAll('button')).toHaveLength(0);
      expect(
        histVisual.querySelectorAll('[data-zero-cross="true"]'),
      ).toHaveLength(1);
      expect(histVisual.textContent).toContain('0 零轴');
      const histCols = histVisual.querySelectorAll('.factor-histogram-col');
      fireEvent.click(histCols[0]);
      expect(histVisual.textContent).toContain('锁定分箱 #1');

      // 4. FactorSeries dual-chart crosshair linkage badge
      expect(
        container.querySelector('.factor-series-link-hint')?.textContent,
      ).toContain('双图十字准星已联动');

      // 5. StudyRuntimeReadings Gantt click-to-pin & pure-BigInt percentage readout (60s / 180s = 33.33%)
      const ganttSegs = container.querySelectorAll('.runtime-gantt-seg');
      fireEvent.click(ganttSegs[0]);
      expect(
        container.querySelector('.runtime-gantt-readout')?.textContent,
      ).toContain('33.33%');

      // 6. TrialReadings direct bar click updates slider & bin reading
      const trialBars = container.querySelectorAll('.trial-bar-col');
      fireEvent.click(trialBars[2]);
      const slider = screen.getByRole('slider', {
        name: '选择试验得分区间',
      }) as HTMLInputElement;
      expect(slider.value).toBe('3');
      expect(
        container.querySelector('.trial-bin-reading')?.textContent,
      ).toContain('第 3 箱');
    } finally {
      document.documentElement.style.fontSize = '';
    }
  });

  it('validates Wave 4 lineage micro-metrics gating, backtest MAE/MFE bars, memory-only review journal filters, lab calibration unit-default/pinning/bias, causal round Sharpe deltas, and standalone source coverage', () => {
    try {
      localStorage.clear();
      const rootRef = {
        kind: 'strategy_template',
        id: 'alpha/combo',
        version: '1.0.0',
        digest: `sha256:${'a'.repeat(64)}`,
      };
      const devDepRef = {
        kind: 'factor_definition',
        id: 'alpha/mom_20d',
        version: '1.0.0',
        digest: `sha256:${'b'.repeat(64)}`,
      };
      const holdoutDepRef = {
        kind: 'factor_definition',
        id: 'alpha/holdout_guard',
        version: '1.0.0',
        digest: `sha256:${'c'.repeat(64)}`,
      };

      const trades = pairReviewFills([
        reviewFill({
          sequence: 1,
          instrument_id: 'AAA.TEST',
          execution_session: '2026-01-02',
          side: 'buy',
          price: '100.00',
          quantity: '2',
          commission: '0.50',
          decision: { signal_session: '2026-01-01' },
        }),
        reviewFill({
          sequence: 2,
          instrument_id: 'AAA.TEST',
          execution_session: '2026-01-05',
          side: 'sell',
          price: '106.00',
          quantity: '2',
          commission: '0.50',
          decision: { signal_session: '2026-01-04' },
        }),
        reviewFill({
          sequence: 3,
          instrument_id: 'BBB.TEST',
          execution_session: '2026-01-06',
          side: 'buy',
          price: '50.00',
          quantity: '1',
          commission: '0.20',
          decision: { signal_session: '2026-01-05' },
        }),
        reviewFill({
          sequence: 4,
          instrument_id: 'BBB.TEST',
          execution_session: '2026-01-08',
          side: 'sell',
          price: '48.00',
          quantity: '1',
          commission: '0.20',
          decision: { signal_session: '2026-01-07' },
        }),
      ]);
      const excursions = new Map([
        [trades[0].id, { mae: '-2.50000000', mfe: '7.50000000' }],
        [trades[1].id, { mae: '-5.00000000', mfe: '1.00000000' }],
      ]);

      const labConfig = {
        mode: 'linear' as const,
        weights: ['0.5'],
        threshold: '0.1',
        gates: ['0'],
        neural: {
          weights: [['1']],
          bias: ['0'],
          output: ['1'],
          output_bias: '0',
          activation: 'tanh' as const,
        },
        sizing: 'fixed_percent' as const,
        amount: '1000',
        percent: '0.1',
        stop_loss: '0.05',
        initial_cash: '100000',
        cost_bps: '5',
      };
      const horizonGroups: [
        { bucket: number; count: number; mean_return: string | null },
        { bucket: number; count: number; mean_return: string | null },
        { bucket: number; count: number; mean_return: string | null },
        { bucket: number; count: number; mean_return: string | null },
        { bucket: number; count: number; mean_return: string | null },
      ] = [
        { bucket: 1, count: 10, mean_return: '-0.002' },
        { bucket: 2, count: 10, mean_return: '-0.001' },
        { bucket: 3, count: 10, mean_return: '0' },
        { bucket: 4, count: 10, mean_return: '0.001' },
        { bucket: 5, count: 10, mean_return: '0.004' },
      ];
      const baseTrial = {
        label: '基准方案',
        primary_factor: { id: 'vol', version: '2' },
        replayable: false,
        factors: [{ id: 'vol', version: '2' }],
        horizon_days: 5,
        horizon_groups: horizonGroups,
        stops: 0,
        path_digest: '1'.repeat(64),
        curve: [
          { date: '2025-10-01', total_return: '0.01', drawdown: '0' },
          { date: '2025-10-02', total_return: '0.03', drawdown: '0.005' },
        ],
        funnel: { periods: 20, passed_gates: 18, passed_score: 6, funded: 4 },
        segments: [
          {
            start: '2025-10-01',
            end: '2025-12-31',
            trades: 4,
            total_return: '0.03',
          },
        ],
        result: {
          strategy_id: 'trend',
          version: '3',
          run_id: '9'.repeat(64),
          config: labConfig,
          training_periods: 120,
          validation_periods: 40,
          validation_sharpe: '1.10',
          metrics: {
            sharpe: '1.15',
            annual_return: '0.09',
            max_drawdown: '0.08',
            p95_drawdown: '0.04',
            total_return: '0.06',
            trades: 12,
          },
          validation_metrics: {
            sharpe: '1.10',
            annual_return: '0.08',
            max_drawdown: '0.06',
            p95_drawdown: '0.03',
            total_return: '0.03',
            trades: 4,
          },
          factors: [],
        },
      };
      const round1 = {
        feedback: {
          framework: {
            status: 'clear' as const,
            observation: '正常',
            impact: '',
            follow_up: '',
          },
          data: {
            status: 'clear' as const,
            observation: '正常',
            impact: '',
            follow_up: '',
          },
        },
        failure_count: 0,
        number: 1,
        digest: '1'.repeat(64),
        scope: 'dev-scope',
        parent: null,
        registered_at: '2026-01-01T00:00:00Z',
        venue: 'local_worker' as const,
        hypothesis: '初始假设',
        expected: '夏普为正',
        method: '固定窗口',
        change: '',
        counterexample: '极端波动',
        verdict: 'revise' as const,
        finding: '可继续优化',
        next_step: '缩紧阈值',
        data: {
          clock: 'recorded' as const,
          domain: '股票',
          instrument: 'SYNTH',
          version: '1',
          frequency: '1d',
          digest: '2'.repeat(64),
          fields: ['close'],
          as_of: '2026-01-01T00:00:00Z',
          annual_periods: 252,
          start: '2025-01-01',
          end: '2025-12-31',
          validation_start: '2025-10-01',
        },
        trials: [baseTrial],
        models: [],
        exhibits: [],
      };
      const round2 = {
        ...round1,
        number: 2,
        parent: round1.digest,
        digest: '3'.repeat(64),
        change: '缩紧止损与入场门槛',
        verdict: 'retain' as const,
        trials: [
          {
            ...baseTrial,
            result: {
              ...baseTrial.result,
              validation_sharpe: '1.45',
              validation_metrics: {
                ...baseTrial.result.validation_metrics,
                sharpe: '1.45',
              },
            },
          },
        ],
      };

      const { container } = render(
        <MemoryRouter>
          <ResearchLineageView
            open
            onToggle={() => {}}
            currentPage="strategies"
            selectedRef={rootRef}
            onSelectRef={() => {}}
            catalog={{
              isPending: false,
              isError: false,
              denied: false,
              retry: () => {},
            }}
            lineage={{
              isPending: false,
              isError: false,
              denied: false,
              notFound: false,
              retry: () => {},
              data: {
                schemaVersion: '1.0',
                lineageDigest: `sha256:${'f'.repeat(64)}`,
                root: {
                  objectRef: rootRef,
                  category: 'strategy',
                  canonicalUri: 'fertile://strategy/alpha/combo@1.0.0',
                  source: 'finance',
                  createdAtNs: 1704067200000000000,
                  asOfNs: 1704067200000000000,
                  windowStartNs: null,
                  windowEndNs: null,
                  qualityStatus: 'verified',
                  reviewState: 'approved',
                  visibilityPartition: 'dev',
                  instruments: ['AAPL.XNAS'],
                  topics: ['momentum'],
                  license: {
                    licenseId: 'internal-research',
                    deriveAllowed: true,
                    displayAllowed: true,
                    crossDevice: false,
                    hostedColab: false,
                    revoked: false,
                    revokedReason: null,
                  },
                  dependencies: [devDepRef, holdoutDepRef],
                  outputs: [],
                  consumers: [],
                  legacyAliases: [],
                  metadata: null,
                },
                forwardDependencies: [
                  {
                    objectRef: devDepRef,
                    relation: 'depends_on',
                    distance: 1,
                    taintedLicense: false,
                    visibilityPartition: 'dev',
                    displayAllowed: true,
                    primaryMetric: 'rank_ic',
                    validationScore: '0.412509',
                    deflatedScore: '0.351004',
                    gapCount: 0,
                    combinationWeight: '0.65',
                    category: 'factor',
                    reviewState: 'approved',
                    qualityStatus: 'verified',
                    title: '20 日动量',
                  },
                  {
                    objectRef: holdoutDepRef,
                    relation: 'depends_on',
                    distance: 1,
                    taintedLicense: false,
                    visibilityPartition: 'holdout',
                    displayAllowed: true,
                    primaryMetric: 'rank_ic',
                    validationScore: '0.999900',
                    deflatedScore: '0.988800',
                    gapCount: 2,
                    combinationWeight: '0.35',
                    category: 'factor',
                    reviewState: 'approved',
                    qualityStatus: 'verified',
                    title: '留出因子',
                  },
                ],
                reverseConsumers: [],
                edges: [
                  { edgeType: 'depends_on', from: rootRef, to: devDepRef },
                  { edgeType: 'depends_on', from: rootRef, to: holdoutDepRef },
                ],
                totalEdges: 2,
                integrity: {
                  danglingRefsCount: 0,
                  hasCycles: false,
                  holdoutLeakDetected: false,
                  licenseTainted: false,
                },
              },
            }}
            marketEntitled={false}
            overlayRequest={null}
            onRequestOverlay={() => {}}
            overlay={{
              isPending: false,
              isError: false,
              denied: false,
              retry: () => {},
            }}
          />
          <RoundTripTable
            trades={trades}
            onSelect={() => {}}
            excursions={excursions}
          />
          <ReviewJournal />
          <LabDiagnostics
            model={{
              inputs: ['f_mom'],
              validation_loss: '0.1800',
              outputs: [
                { name: 'ret_5d', unit: 'bps' },
                { name: 'vol_20d', unit: '%' },
              ],
              feature_importance: [
                { feature: 'f_mom', importance: '0.031200' },
              ],
              calibration_bins: [
                {
                  output: 'ret_5d',
                  count: 120,
                  predicted: '12.5000',
                  observed: '14.7500',
                },
                {
                  output: 'vol_20d',
                  count: 120,
                  predicted: '0.1800',
                  observed: '0.1750',
                },
              ],
            }}
          />
          <EquityCurveReadings
            points={[
              {
                date: '2025-09-30',
                total_return: '0.02',
                drawdown: '0',
                benchmark_return: '0.015',
              },
              {
                date: '2025-10-01',
                total_return: '0.045',
                drawdown: '0.005',
                benchmark_return: '0.022',
              },
            ]}
            validationStart="2025-10-01"
            original={120}
          />
          <SourceCoverage
            rows={[
              {
                source: 'databento',
                required: 4,
                verified: 4,
                state: 'ready',
                code: 'verified',
              },
              {
                source: 'thetadata',
                required: 4,
                verified: 1,
                state: 'blocked',
                code: 'permission',
              },
            ]}
          />
          <StudyReader
            ledger={{
              schema: 'strategy-studies.v1',
              next_cursor: null,
              scope: 'dev-scope',
              models: [],
              studies: [
                {
                  id: 'study-alpha',
                  title: '多轮动量假设演进',
                  question: '缩紧阈值能否提升样本外夏普？',
                  documents: [],
                  rounds: [round1, round2],
                },
              ],
            }}
            page={{
              onAccessChange: () => {},
              hasNext: false,
              busy: false,
              more: () => {},
            }}
          />
        </MemoryRouter>,
      );

      // 1. ResearchLineageView TopologyNodeMicroMetrics gates holdout vs dev & highlights weighted rail paths
      const topo = screen.getByRole('region', { name: '有向证据流拓扑图' });
      expect(topo.textContent).toContain('得分 0.4125');
      expect(topo.textContent).toContain('折减 0.3510');
      expect(topo.textContent).toContain('缺口 0');
      expect(topo.textContent).not.toContain('0.9999');
      expect(
        topo.querySelectorAll('.lineage-rail-path[data-weighted="true"]'),
      ).toHaveLength(1);

      // 2. RoundTripTable PnL polarity & pure-BigInt MAE/MFE micro-bars preserving raw exact decimals
      const rtTable = screen.getByRole('table', { name: '配对交易' });
      expect(rtTable.querySelectorAll('[data-pnl-tone="up"]').length).toBe(2);
      expect(rtTable.querySelectorAll('[data-pnl-tone="down"]').length).toBe(2);
      expect(
        rtTable.querySelectorAll('.backtest-excursion-bar > [data-kind="mae"]'),
      ).toHaveLength(2);
      expect(
        rtTable.querySelectorAll('.backtest-excursion-bar > [data-kind="mfe"]'),
      ).toHaveLength(2);
      expect(within(rtTable).getByText('-2.50000000%')).toBeVisible();
      expect(within(rtTable).getByText('7.50000000%')).toBeVisible();

      // 3. ReviewJournal memory-only search & kind filter pills write zero extra localStorage keys
      const reviewForm = within(screen.getByRole('form', { name: '新增复盘' }));
      fireEvent.change(reviewForm.getByLabelText('标题'), {
        target: { value: '行情异动复盘' },
      });
      fireEvent.change(reviewForm.getByLabelText('复盘内容'), {
        target: { value: '记录盘口流动性收缩' },
      });
      fireEvent.change(reviewForm.getByLabelText('关联类型'), {
        target: { value: 'market' },
      });
      fireEvent.change(reviewForm.getByLabelText('标的 ID'), {
        target: { value: 'SYNTH.TEST' },
      });
      fireEvent.click(reviewForm.getByRole('button', { name: '保存复盘' }));

      fireEvent.change(reviewForm.getByLabelText('标题'), {
        target: { value: '回测参数复盘' },
      });
      fireEvent.change(reviewForm.getByLabelText('复盘内容'), {
        target: { value: '核对费后回撤' },
      });
      fireEvent.change(reviewForm.getByLabelText('关联类型'), {
        target: { value: 'run' },
      });
      fireEvent.change(reviewForm.getByLabelText('回测 Run ID'), {
        target: { value: '9007199254740993' },
      });
      fireEvent.click(reviewForm.getByRole('button', { name: '保存复盘' }));

      const storageSnapshot = JSON.stringify(Object.entries(localStorage));
      const kindGroup = screen.getByRole('group', {
        name: '按引用类型筛选复盘',
      });
      fireEvent.click(
        within(kindGroup).getByRole('button', { name: '回测 Run' }),
      );
      expect(screen.queryByText('行情异动复盘')).toBeNull();
      expect(screen.getByText('回测参数复盘')).toBeVisible();
      fireEvent.change(screen.getByLabelText('检索已保存复盘'), {
        target: { value: '不存在的关键字' },
      });
      expect(
        screen.getByText('没有符合当前筛选条件的复盘记录。'),
      ).toBeVisible();
      expect(JSON.stringify(Object.entries(localStorage))).toBe(
        storageSnapshot,
      );

      // 4. LabDiagnostics permutation ablation subtitle + incompatible-unit auto-default + click-to-pin/bias/Escape
      expect(container.textContent).toContain('置换均值消融误差变化');
      const calGroup = screen.getByRole('group', {
        name: '校准曲线预测目标',
      });
      const ret5dBtn = within(calGroup).getByRole('button', { name: 'ret_5d' });
      const allBtn = within(calGroup).getByRole('button', { name: '全部目标' });
      expect(ret5dBtn).toHaveAttribute('aria-pressed', 'true');
      expect(allBtn).toHaveAttribute('aria-pressed', 'false');
      const calCard = container.querySelector('.diag-cal-card') as HTMLElement;
      const calCircles = calCard.querySelectorAll('.diag-cal-svg circle');
      expect(calCircles).toHaveLength(1);
      fireEvent.click(calCircles[0]);
      fireEvent.mouseLeave(calCard.querySelector('.diag-cal-svg')!);
      expect(calCard).toHaveAttribute('data-pinned', 'true');
      expect(calCard.querySelector('.diag-cal-readout')?.textContent).toContain(
        '偏差 +2.2500',
      );
      fireEvent.keyDown(calCard, { key: 'Escape' });
      expect(calCard).not.toHaveAttribute('data-pinned');

      // 5. EquityCurveReadings corridor legend & SourceCoverage standalone state pills
      const curveLegend = container.querySelector('.lab-curve-legend')!;
      expect(curveLegend.textContent).toContain(
        '样本外验证走廊（自 2025-10-01 起）',
      );
      expect(curveLegend.textContent).toContain('叠加买入持有基准');
      expect(
        container.querySelector(
          '.source-coverage-state-pill[data-source-state="blocked"]',
        ),
      ).not.toBeNull();

      // 6. RoundProgressionTrack causal ancestor/descendant linkage & pure-BigInt Sharpe Δ (+0.35)
      const prog = screen.getByRole('region', { name: '多轮假设演进轨迹' });
      expect(
        prog.querySelector('.ledger-progression-delta[data-sign="1"]')
          ?.textContent,
      ).toContain('Δ +0.35');
      const progCards = prog.querySelectorAll('.ledger-progression-card');
      expect(progCards).toHaveLength(2);
      fireEvent.mouseEnter(progCards[1]);
      expect(progCards[0]).toHaveAttribute('data-lineage-linked', 'true');
      expect(container.querySelector('.review-category-bar')).not.toBeNull();
      expect(
        container.querySelectorAll('.review-pill-count').length,
      ).toBeGreaterThan(0);
      expect(container.querySelectorAll('.ledger-funnel-bar')).toHaveLength(4);
      expect(
        container.querySelectorAll('.ledger-segments .ledger-zero').length,
      ).toBeGreaterThan(0);
    } finally {
      localStorage.clear();
    }
  });

  it('aggregates same-UTC-date subaccounts in DailyAttributionChart without mutating ReadingTable, and renders Wave 5 portfolio, risk, and operations telemetry', async () => {
    const days: AttributionDay[] = [
      {
        date: '2026-01-03',
        sub_account_id: 'sub-a',
        attribution: {
          signal_hypothetical: makeBucket('signal_hypothetical', {
            counts_toward_realized_pnl: false,
            event_count: 2,
            completeness_status: 'hypothetical',
          }),
          backtest: makeBucket('backtest'),
          simulation: makeBucket('simulation'),
          paper: makeBucket('paper', {
            event_count: 2,
            filled_event_count: 2,
            total_filled_shares_abs: 10,
            known_fees: '1.00',
            net_realized_pnl: '120.25',
          }),
          live: makeBucket('live'),
        },
      },
      {
        date: '2026-01-03',
        sub_account_id: 'sub-b',
        attribution: {
          signal_hypothetical: makeBucket('signal_hypothetical', {
            counts_toward_realized_pnl: false,
            event_count: 1,
            completeness_status: 'hypothetical',
          }),
          backtest: makeBucket('backtest'),
          simulation: makeBucket('simulation'),
          paper: makeBucket('paper', {
            event_count: 1,
            filled_event_count: 1,
            total_filled_shares_abs: 5,
            known_fees: '0.50',
            net_realized_pnl: '80.50',
          }),
          live: makeBucket('live', {
            event_count: 1,
            filled_event_count: 1,
            total_filled_shares_abs: 2,
            known_fees: '0.25',
            net_realized_pnl: '-30.00',
          }),
        },
      },
      {
        date: '2026-01-06',
        sub_account_id: 'sub-a',
        attribution: {
          signal_hypothetical: makeBucket('signal_hypothetical'),
          backtest: makeBucket('backtest'),
          simulation: makeBucket('simulation'),
          paper: makeBucket('paper'),
          live: makeBucket('live', {
            event_count: 1,
            filled_event_count: 1,
            total_filled_shares_abs: 4,
            known_fees: '0.40',
            net_realized_pnl: '50.00',
          }),
        },
      },
    ];

    const history = Array.from({ length: 8 }, (_, idx) => ({
      at: `2026-01-0${idx + 1}T00:00:00Z`,
      equity: idx === 7 ? '250000.5' : `${200000 + idx * 1000}.00`,
      net_cash_flow: idx < 7 ? '1000.00' : '0.00',
      twr_return_pct: `${idx}.25`,
    }));

    const fetchedUrls: string[] = [];
    const customOverview = structuredClone(syntheticSubaccountOverview);
    // Set paper-core gross_exposure to 63750 / 75000 = 85.00% (warn)
    customOverview.entities[0].risk_utilization.gross_exposure = '63750.00';
    // Set live-main gross_exposure to 105000 / 100000 = 105.00% (breach)
    customOverview.entities[1].risk_utilization.gross_exposure = '105000.00';

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const rawUrl =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        const { pathname } = new URL(rawUrl, 'http://localhost');
        fetchedUrls.push(pathname);
        if (pathname === '/api/v1/me/capabilities') {
          return Response.json({
            subject: 'admin',
            products: ['portfolio'],
            csrf_token: 'synthetic',
          });
        }
        if (pathname === '/api/v1/accounts/subaccounts') {
          return Response.json(customOverview);
        }
        if (pathname === '/api/v1/accounts/subaccounts/paper-core') {
          return Response.json(syntheticSubaccountDetails['paper-core']);
        }
        if (pathname === '/api/v1/accounts/subaccounts/live-main') {
          return Response.json(syntheticSubaccountDetails['live-main']);
        }
        if (pathname === '/api/v1/market/subscriptions') {
          return Response.json({
            items: [],
            web: { active: 3, available: 5, limit: 8 },
          });
        }
        if (pathname === '/api/v1/market/subscriptions/budget') {
          return Response.json({
            phase: 'online',
            discovery_complete: true,
            account_lines: 100,
            stock_lines: 40,
            hot_lines: 25,
            rotation_lines: 20,
            reserve_lines: 15,
            confirmed_options: 18,
            observed_options: 24,
            as_of: '2026-01-06T12:00:00Z',
            access: {
              source: 'ibkr',
              product: 'US Securities Snapshot',
              license: 'subscriber',
              display_live: true,
              record_local: true,
              backup_personal_drive: true,
              derive_non_display: true,
            },
          });
        }
        return new Response('not found', { status: 404 });
      }),
    );

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });

    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DailyAttribution
            detail={{
              entity: { account_id: 'paper-core', currency: 'USD' },
              daily_attribution_series: days,
            }}
            target={{
              entityId: 'paper-core',
              subAccountId: '',
              strategyVersion: '',
              symbol: '',
              fromDate: '',
              toDate: '',
            }}
          />
          <PortfolioEquity currency="USD" history={history} />
          <SubaccountHoldings
            accounts={[
              {
                sub_account_id: 'fut-alpha',
                positions: [
                  {
                    symbol: 'ES-202603.CME',
                    asset: 'future',
                    currency: 'USD',
                    quantity: '2',
                    quantity_unit: 'contract',
                    multiplier: '50',
                    cost_basis: '498750.00',
                    mark_price: '5000.00',
                    mark_amount: '500000.00',
                    market_value: '500000.00',
                    unrealized_pnl: '1250.00',
                  },
                  {
                    symbol: 'ALPHA.XNYS',
                    asset: 'stock',
                    currency: 'USD',
                    quantity: '10',
                    quantity_unit: 'share',
                    multiplier: '1',
                    cost_basis: '1755.00',
                    mark_price: '180.00',
                    mark_amount: '1800.00',
                    market_value: '1800.00',
                    unrealized_pnl: '45.00',
                  },
                ],
              },
            ]}
          />
          <SubaccountAuditLedgerPanel replay={false} entities={[]} />
          <SubaccountAuditLedgerPanel replay={true} entities={[]} />
          <TwoTierPreOrderRisk />
          <StopOrderNotices
            className="risk-alert"
            control={{
              receipt: null,
              error: '',
              blocked: () => false,
              fire: vi.fn(),
              verify: vi.fn(),
              retry: vi.fn(),
              entries: [
                {
                  key: 'idem-step-verified',
                  state: 'verified',
                  message: '已回读确认未生效，可安全对账重试',
                  body: {
                    action: 'trigger',
                    scope: 'entity',
                    operator: 'admin',
                    account_id: 'paper-core',
                    allow_close_only: true,
                    reason: '演练对账',
                  },
                },
              ],
            }}
          />
          <Alerts
            adapter={{
              list: async () => [
                {
                  id: 'al-1',
                  condition: 'backup_stale',
                  severity: 'important',
                  active: true,
                  observedAt: '2026-01-06T11:00:00Z',
                  acknowledgedAt: null,
                  silencedUntil: null,
                  duplicateCount: 2,
                  deliveries: [
                    {
                      status: 'accepted',
                      deferReason: 'quiet_hours',
                      updatedAt: '2026-01-06T11:01:00Z',
                      attempts: [],
                    },
                  ],
                },
              ],
              acknowledge: async () => {},
            }}
          />
          <WebSystemDetails />
          <ProductionPanel
            snapshot={
              {
                isPending: false,
                isError: false,
                isFetching: false,
                refetch: vi.fn(),
                data: {
                  state: 'ok',
                  sameSiteManagement: true,
                  observed_at: '2026-01-06T12:00:00Z',
                  detail: {
                    symbols: 1200,
                    symbols_known: true,
                    storage: {
                      used_mib: 512,
                      budget_mib: 1024,
                      free_mib: 2048,
                      total_mib: 4096,
                    },
                    services: [{ component: 'gateway', state: 'running' }],
                    coverage: [],
                    research_dispatcher: {
                      status: 'running',
                      active_colab_sessions: 2,
                      max_colab_sessions: 4,
                      available_tiers: ['L4'],
                      low_cu_alert: false,
                      reaped_orphans: 0,
                      online_research_nodes: 1,
                    },
                  },
                },
              } as unknown as Parameters<typeof ProductionPanel>[0]['snapshot']
            }
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    // 1. DailyAttribution: 2 merged UTC-date columns in chart, 3 untouched rows in ReadingTable, date-gap divider, click-to-pin + Escape
    const attrSection = container.querySelector(
      '.daily-attr-section',
    ) as HTMLElement;
    const cols = attrSection.querySelectorAll<HTMLElement>('.daily-attr-col');
    expect(cols).toHaveLength(2);
    expect(cols[0]).not.toHaveAttribute('data-date-gap');
    expect(cols[1]).toHaveAttribute('data-date-gap', 'true');
    expect(cols[0].querySelector('.daily-attr-signal-dot')?.textContent).toBe(
      '3',
    );
    fireEvent.click(cols[0]);
    fireEvent.mouseLeave(attrSection.querySelector('.daily-attr-plot')!);
    expect(cols[0]).toHaveAttribute('data-pinned', 'true');
    expect(attrSection).toHaveAttribute('data-pinned', 'true');
    const readoutText =
      attrSection.querySelector('.daily-attr-readout')?.textContent ?? '';
    expect(readoutText).toContain('2 子账户合并');
    expect(readoutText).toContain('+200.75 USD');
    expect(readoutText).toContain('-30.00 USD');
    expect(readoutText).toContain('已锁定 · Esc 解锁');
    fireEvent.keyDown(attrSection, { key: 'Escape' });
    expect(attrSection).not.toHaveAttribute('data-pinned');
    const attrTable = within(
      screen.getByRole('region', { name: '逐日归因明细' }),
    ).getByRole('table');
    expect(attrTable.querySelectorAll('tbody tr')).toHaveLength(3);

    // 2. PortfolioEquity: exact primary number + companion thousands badge + >6 cashflow overflow pill
    expect(container.querySelector('.portfolio-number')?.textContent).toBe(
      '250000.5 USD',
    );
    expect(container.querySelector('.portfolio-human-badge')?.textContent).toBe(
      '≈ 250,000.50 USD',
    );
    expect(container.querySelectorAll('.equity-cashflow-pill')).toHaveLength(6);
    expect(container.querySelector('.equity-cashflow-more')?.textContent).toBe(
      '+1 笔更早出入金见下表',
    );

    // 3. SubaccountHoldings: basis pills & future emptyTitle tooltip on suppressed market_value
    expect(
      container.querySelector('.ac-basis-pill[data-asset="future"]')
        ?.textContent,
    ).toBe('报价金额');
    expect(
      container.querySelector(
        '[title="期货与期货期权报价金额不计入现金权益市值"]',
      ),
    ).not.toBeNull();

    // 4. SubaccountAuditLedgerPanel: lazy fetch stays idle when collapsed; replay panel renders semantic outcome pills
    expect(fetchedUrls.some((u) => u.includes('/subaccounts/audit'))).toBe(
      false,
    );
    const expandAuditBtns = screen.getAllByRole('button', {
      name: '展开控制与停单审计台账',
    });
    fireEvent.click(expandAuditBtns[1]);
    expect(
      container.querySelectorAll('.ac-audit-outcome-pill[data-outcome]').length,
    ).toBeGreaterThan(0);

    // 5. TwoTierPreOrderRisk: pure-BigInt warn (85%) on paper-core & breach (105%) on live-main + data-env channel borders
    await waitFor(() => {
      expect(
        container.querySelector('.risk-tier-box[data-env="paper"]'),
      ).not.toBeNull();
    });
    expect(
      container.querySelector('.risk-progress > span[data-tier="warn"]'),
    ).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'live-main (LIVE)' }));
    await waitFor(() => {
      expect(
        container.querySelector('.risk-tier-box[data-env="live"]'),
      ).not.toBeNull();
    });
    expect(
      container.querySelector('.risk-progress > span[data-tier="breach"]'),
    ).not.toBeNull();

    // 6. StopOrderNotices: Step 2 button active when state === 'verified'
    const step2Btn = screen.getByRole('button', {
      name: '2. 以原幂等键对账重试',
    });
    expect(step2Btn).toHaveAttribute('data-active-step', 'true');
    expect(
      screen.getByRole('button', { name: '1. 先回读核实当前状态' }),
    ).not.toHaveAttribute('data-active-step');

    // 7. Alerts compact table delivery summary pill, WebSystemDetails lazy 4-part broker budget bar, ProductionPanel micro-meters
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: '紧凑表格' }),
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: '紧凑表格' }));
    expect(
      container.querySelector('.operations-delivery-mini[data-tone="ok"]')
        ?.textContent,
    ).toBe('投递：中继已收 · DND 延后');

    expect(fetchedUrls.includes('/api/v1/market/subscriptions')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '展开订阅与线路预算' }));
    await waitFor(() => {
      expect(container.querySelectorAll('.operations-broker-seg')).toHaveLength(
        4,
      );
    });
    expect(
      container.querySelector('.operations-option-confirm-track'),
    ).not.toBeNull();
    expect(container.querySelectorAll('.production-micro-meter')).toHaveLength(
      3,
    );
  });

  it('supports ReadingTable memory-only compact/expanded audit density toggle, page progress capsule, and keyboard ArrowLeft/ArrowRight/Home/End page stepping', () => {
    const rows = Array.from({ length: 140 }, (_, i) => ({
      idx: i + 1,
      raw: `9007199254740993.${String(i).padStart(4, '0')}000000000001`,
    }));
    const { container, rerender } = render(
      <ReadingTable
        label="审计读数表"
        rows={rows}
        columns={[
          { title: '序号', read: (r) => r.idx },
          { title: '精确值', read: (r) => r.raw },
        ]}
      />,
    );

    const root = container.querySelector('.reading-table') as HTMLElement;
    expect(root).not.toHaveAttribute('data-expanded');
    expect(root).toHaveAttribute('data-page', '1');
    expect(
      container.querySelector('.reading-page-capsule')?.textContent,
    ).toContain('页 1/3');

    const toggleBtn = screen.getByRole('button', { name: '展开台账' });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggleBtn);
    expect(root).toHaveAttribute('data-expanded', 'true');
    expect(screen.getByRole('button', { name: '收起台账' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(localStorage.length + sessionStorage.length).toBe(0);

    const pager = screen.getByRole('group', { name: '审计读数表分页' });
    fireEvent.keyDown(pager, { key: 'ArrowRight' });
    expect(root).toHaveAttribute('data-page', '2');
    expect(
      container.querySelector('.reading-page-capsule')?.textContent,
    ).toContain('页 2/3');
    fireEvent.keyDown(pager, { key: 'End' });
    expect(root).toHaveAttribute('data-page', '3');
    expect(screen.getByText(rows[139].raw)).toBeVisible();
    fireEvent.keyDown(pager, { key: 'ArrowLeft' });
    expect(root).toHaveAttribute('data-page', '2');
    fireEvent.keyDown(pager, { key: 'Home' });
    expect(root).toHaveAttribute('data-page', '1');
    expect(screen.getByText(rows[0].raw)).toBeVisible();

    rerender(
      <ReadingTable
        label="短审计表"
        rows={rows.slice(0, 5)}
        columns={[
          { title: '序号', read: (r) => r.idx },
          { title: '精确值', read: (r) => r.raw },
        ]}
      />,
    );
    expect(container.querySelector('.reading-density-btn')).toBeNull();
  });

  it('covers Phase II Wave A GuestBoard curve pointer hover & magnitude bars, PublicationPage budget meters, Blog reading progress, EntityPopover/ContextSubBar keyboard navigation, and Dashboard polarity/freshness bars', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const req = new Request(input);
        const { pathname } = new URL(req.url);
        if (pathname === '/public/board') {
          return Response.json({
            accounts: [
              {
                currency: 'USD',
                equity: '125400.00',
                valued_at: '2026-12-10T00:00:00Z',
                days: [
                  { day: '2026-12-08', pnl: '-5000.00', percent: '-1.20' },
                  { day: '2026-12-09', pnl: '25000.50', percent: '2.40' },
                ],
              },
            ],
            kol: ['月夜纪要'],
            events: [],
            strategies: [
              [
                {
                  opened: '2026-12-01',
                  closed: '2026-12-05',
                  percent: '-1.50',
                },
                {
                  opened: '2026-12-06',
                  closed: '2026-12-09',
                  percent: '3.00',
                },
              ],
            ],
          });
        }
        if (pathname === '/manage/publication') {
          return Response.json(
            {
              choices: {
                'acct-alpha': ['strat-a', 'strat-b'],
                'acct-beta': ['strat-c'],
              },
              current: {
                accounts: { 'acct-alpha': ['strat-a'] },
                kol: ['公开观点一', '公开观点二'],
              },
            },
            { status: 200, headers: { ETag: '"v1"' } },
          );
        }
        if (pathname === '/api/v1/blog/posts') {
          return Response.json({
            items: [
              {
                slug: 'lunar-post',
                title: '月夜量化研究随笔',
                summary: '讨论纯定点十进制与高分屏阅读节律。',
                author: 'Fertile Desk',
                published_at: '2026-12-10T08:00:00Z',
              },
            ],
            next_offset: null,
          });
        }
        if (pathname === '/api/v1/blog/posts/lunar-post') {
          return Response.json({
            slug: 'lunar-post',
            title: '月夜量化研究随笔',
            summary: '讨论纯定点十进制与高分屏阅读节律。',
            body: '第一段正文保持纯文本渲染。\n\n第二段正文验证阅读进度轨道。',
            author: 'Fertile Desk',
            published_at: '2026-12-10T08:00:00Z',
          });
        }
        if (pathname === '/api/v1/system/status') {
          return Response.json({
            web: {
              version: '1.0.0',
              commit: 'abcdef123456',
              started_at: '2026-12-10T00:00:00Z',
            },
            database: { ok: true, latency_ms: 8 },
            finance: { ok: true, latency_ms: 12, circuit: 'closed' },
            market: {
              state: 'streaming',
              source: 'ibkr',
              fresh: false,
              instrument_count: 4,
              stale_count: 1,
              updated_at: '2026-12-10T01:00:00Z',
            },
            notifications: { state: 'idle' },
          });
        }
        if (pathname === '/api/v1/backtests/sample') {
          return Response.json({
            run_id: 'run-wave-a',
            strategy: 'LunarAlpha',
            instrument: 'SPY.ARCA',
            start: '2026-12-01T00:00:00Z',
            end: '2026-12-09T00:00:00Z',
            total_orders: 12,
            total_positions: 2,
            pnl: '-125000.4567',
            currency: 'USD',
            generated_at: '2026-12-10T01:00:00Z',
          });
        }
        throw new Error(`Unexpected path: ${pathname}`);
      }) as typeof fetch,
    );

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    // 1. GuestBoard curve pointer hover + 7-day PnL & closed-trade --bar-pct micro-bars
    const guestView = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/']}>
          <GuestBoard />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('125400.00')).toBeVisible();
    const cards = guestView.container.querySelectorAll('.guest-card');
    expect(cards).toHaveLength(2);
    const pnlRows = cards[0].querySelectorAll(
      ':scope > dl > .guest-ledger-row',
    );
    expect(pnlRows).toHaveLength(2);
    expect(pnlRows[0].getAttribute('style')).toContain('--bar-pct: 100%');
    expect(pnlRows[1].getAttribute('style')).toContain('--bar-pct: 19.9%');
    expect(
      guestView.container.querySelector('.guest-pnl-human')?.textContent,
    ).toContain('+25,000.50');
    const tradeRows = cards[1].querySelectorAll('details .guest-ledger-row');
    expect(tradeRows).toHaveLength(2);
    expect(tradeRows[0].getAttribute('style')).toContain('--bar-pct: 50%');
    expect(tradeRows[1].getAttribute('style')).toContain('--bar-pct: 100%');

    const svg = cards[0].querySelector('.guest-curve') as SVGSVGElement;
    expect(svg.querySelector('linearGradient')).not.toBeNull();
    const hitDots = svg.querySelectorAll('.guest-curve-hit');
    expect(hitDots).toHaveLength(2);
    fireEvent.mouseEnter(hitDots[1]);
    expect(
      cards[0].querySelector('.guest-point-readout')?.textContent,
    ).toContain('2026-12-09');
    guestView.unmount();

    // 2. PublicationPage live budget meters
    const pubView = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/settings/publication']}>
          <PublicationPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/已勾选账户 1 \/ 24/)).toBeInTheDocument();
    expect(
      pubView.container.querySelector('.guest-pub-budget-pill')?.textContent,
    ).toContain('KOL 条目 2 / 16 · 最长行 5 / 240 字');
    pubView.unmount();

    // 3. Blog reading metadata outside <Link> and progress bar outside .blog-body
    const blogView = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/blog']}>
          <Routes>
            <Route path="/blog" element={<Blog />} />
            <Route path="/blog/:slug" element={<BlogPost />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const postLink = await screen.findByRole('link', {
      name: '月夜量化研究随笔',
    });
    expect(postLink.textContent).toBe('月夜量化研究随笔');
    expect(
      blogView.container.querySelector('.blog-read-meta')?.textContent,
    ).toContain('约 1 分钟');
    fireEvent.click(postLink);
    expect(
      await screen.findByRole('heading', {
        name: '月夜量化研究随笔',
        level: 1,
      }),
    ).toBeVisible();
    expect(
      blogView.container.querySelector('.blog-progress-track'),
    ).not.toBeNull();
    expect(
      blogView.container.querySelector('.blog-body .blog-progress-track'),
    ).toBeNull();
    blogView.unmount();

    // 4. EntityCapsule ArrowUp/ArrowDown keyboard opening + identity header, ContextSubBar ArrowRight/Home/End, and SystemOverview polarity + freshness bar
    const shellView = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/factors']}>
          <ContextSubBar researchReplay={false} />
          <EntityCapsule
            kindTag="因子"
            label="factor:alpha@3"
            ariaLabel="因子快捷菜单"
            actions={[
              {
                kind: 'link',
                key: 'def',
                label: '查看因子定义',
                to: '/factors',
              },
              {
                kind: 'link',
                key: 'screener',
                label: '打开横截面选股',
                to: '/factors?view=screener',
              },
            ]}
          />
          <SystemOverview standalone />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const subLinks = Array.from(
      shellView.container.querySelectorAll<HTMLAnchorElement>(
        '.context-items a.context-item',
      ),
    );
    expect(subLinks.length).toBeGreaterThanOrEqual(2);
    subLinks[0].focus();
    fireEvent.keyDown(subLinks[0], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(subLinks[1]);
    fireEvent.keyDown(subLinks[1], { key: 'Home' });
    expect(document.activeElement).toBe(subLinks[0]);
    fireEvent.keyDown(subLinks[0], { key: 'End' });
    expect(document.activeElement).toBe(subLinks[subLinks.length - 1]);

    const capsuleTrigger = screen.getByRole('button', {
      name: '因子快捷菜单',
    });
    vi.spyOn(capsuleTrigger, 'getBoundingClientRect').mockReturnValue({
      x: 20,
      y: 20,
      left: 20,
      top: 20,
      right: 60,
      bottom: 48,
      width: 40,
      height: 28,
      toJSON: () => ({}),
    });
    fireEvent.keyDown(capsuleTrigger, { key: 'ArrowUp' });
    const popoverEl = await waitFor(() => {
      const el = document.querySelector('.entity-popover-menu') as HTMLElement;
      expect(el).not.toBeNull();
      return el;
    });
    const menuItems = within(popoverEl).getAllByRole('link');
    expect(menuItems).toHaveLength(2);
    expect(document.activeElement).toBe(menuItems[1]);
    expect(
      popoverEl.querySelector('.entity-popover-head')?.textContent,
    ).toContain('factor:alpha@3');

    expect(await screen.findByText('-125000.4567')).toHaveAttribute(
      'data-tone',
      'down',
    );
    expect(
      shellView.container.querySelector('.pnl-human-badge')?.textContent,
    ).toContain('-125,000.46');
    const freshFill = shellView.container.querySelector(
      '.status-fresh-fill',
    ) as HTMLElement;
    expect(freshFill).not.toBeNull();
    expect(freshFill.style.width).toBe('75%');
  });

  it('covers Phase II Wave B TradePrints polarity/quantity bars, DepthTable L1 spread bps, MarketBudget 4-part bar, Watchlist keyboard rows, DecisionSignalsDrawer polarity, Radar RSI/20d-range/prints bars, MinuteCoverage summary & ArrowDown, Calendar skeleton, and Options Flow/Interest/Heatmap interactivity', async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    // 1. Cluster 3: TradePrints, DepthTable, MarketBudget, MarketWatchlist, DecisionSignalsDrawer
    const instrument = {
      id: 'AAPL.XNAS',
      symbol: 'AAPL',
      name: 'Apple Synthetic',
      venue: 'XNAS',
      product: 'Equity',
      currency: 'USD',
      quantityUnit: '股',
      timeZone: 'America/New_York' as const,
      kind: 'nasdaq' as const,
    };
    const instrument2 = {
      ...instrument,
      id: 'MSFT.XNAS',
      symbol: 'MSFT',
      name: 'Microsoft Synthetic',
    };
    const readyReading = {
      availability: 'ready' as const,
      instrument: 'AAPL.XNAS',
      venue: 'XNAS',
      product: 'Equity',
      currency: 'USD',
      source: 'Synth',
      asOf: '2026-11-18T12:15:00Z',
      tradesAvailableFrom: '2026-11-18',
      quote: {
        price: '185.25',
        bid: { price: '185.20', quantity: '100' },
        ask: { price: '185.30', quantity: '120' },
      },
      trades: [
        {
          id: 't-new',
          time: '2026-11-18T12:14:58Z',
          price: '185.30',
          quantity: '200',
        },
        {
          id: 't-mid',
          time: '2026-11-18T12:14:51Z',
          price: '185.10',
          quantity: '50',
        },
        {
          id: 't-old',
          time: '2026-11-18T12:14:40Z',
          price: '185.20',
          quantity: '100',
        },
      ],
    };

    const cluster3 = render(
      <MemoryRouter>
        <TradePrints
          reading={readyReading}
          instrument={instrument}
          timeZone="UTC"
          detailRange={{ start: '', end: '' }}
        />
        <DepthTable
          bids={[{ price: '200.00', quantity: '10' }]}
          asks={[{ price: '200.10', quantity: '15' }]}
          currency="USD"
          unit="股"
          label="L1 最优报价"
          flash={false}
        />
        <MarketBudget
          budget={{
            total: 100,
            stocks: 9,
            hotOptions: 16,
            rotating: 45,
            reserve: 30,
          }}
        />
        <MarketWatchlist
          instruments={[instrument, instrument2]}
          prefs={{
            selected: 'AAPL.XNAS',
            saved: ['AAPL.XNAS', 'MSFT.XNAS'],
            replayGroups: {},
            onlySaved: false,
            period: '1h',
            timeZone: 'UTC',
            cryptoMarket: 'hyperliquid-perp',
            pinned: [],
          }}
          query=""
          saveDisabled={false}
          readQuote={(inst) => ({ ...readyReading, instrument: inst.id })}
          readRadar={() => undefined}
          onQueryChange={vi.fn()}
          onSelect={vi.fn()}
          onPreferencesChange={vi.fn()}
        />
        <DecisionSignalsDrawer
          available
          replay={false}
          open
          granted
          checkingAccess={false}
          loading={false}
          errorMessage={null}
          cursorDepth={0}
          limit={20}
          onToggle={vi.fn()}
          onSetLimit={vi.fn()}
          onNextPage={vi.fn()}
          onResetFirstPage={vi.fn()}
          onRefresh={vi.fn()}
          reading={{
            state: 'published',
            page: {
              planSha256: 'a'.repeat(64),
              schemaVersion: 1,
              nextCursor: null,
              access: {
                license: 'internal',
                recordLocal: true,
                deriveNonDisplay: true,
                redistribute: false,
              },
              items: [
                {
                  kind: 'strategy_bundle',
                  instrumentId: 'AAPL.XNAS',
                  targetShares: '400',
                  signalTs: '1763467200000000000',
                  replayOffset: '1',
                  session: '2026-11-18',
                  recipe: 'alpha@1',
                  reason: 'momentum_up',
                },
                {
                  kind: 'strategy_bundle',
                  instrumentId: 'MSFT.XNAS',
                  targetShares: '-100',
                  signalTs: '1763467200000000000',
                  replayOffset: '2',
                  session: '2026-11-18',
                  recipe: 'alpha@1',
                  reason: 'hedge_short',
                },
                {
                  kind: 'strategy_bundle',
                  instrumentId: 'SPY.ARCA',
                  targetShares: '0',
                  signalTs: '1763467200000000000',
                  replayOffset: '3',
                  session: '2026-11-18',
                  recipe: 'alpha@1',
                  reason: 'flatten',
                },
              ],
            },
          }}
        />
      </MemoryRouter>,
    );

    // TradePrints newest-first: t-new (185.30 vs 185.10 -> up, 200/200 -> 100%), t-mid (185.10 vs 185.20 -> down, 50/200 -> 25%), t-old (flat, 100/200 -> 50%)
    expect(
      cluster3.container.querySelector('.market-trades-digest')?.textContent,
    ).toContain('共 3 笔');
    expect(
      cluster3.container.querySelector('.market-trades-digest')?.textContent,
    ).toContain('上跳 1');
    expect(
      cluster3.container.querySelector('.market-trades-digest')?.textContent,
    ).toContain('下跳 1');
    const printRows = cluster3.container.querySelectorAll(
      'table[aria-label="逐笔成交"] tbody tr',
    );
    expect(printRows).toHaveLength(3);
    expect(printRows[0].children[1]).toHaveAttribute('data-tick-tone', 'up');
    expect(printRows[1].children[1]).toHaveAttribute('data-tick-tone', 'down');
    expect(printRows[2].children[1]).toHaveAttribute('data-tick-tone', 'flat');
    expect(printRows[0].children[2].getAttribute('style')).toContain(
      '--bar-pct: 100%',
    );
    expect(printRows[1].children[2].getAttribute('style')).toContain(
      '--bar-pct: 25%',
    );

    // DepthTable L1 spread: 200.10 - 200.00 = 0.10 USD -> 5 bp
    const l1Spread = cluster3.container.querySelector('.market-l1-spread');
    expect(l1Spread?.textContent).toContain('价差 0.10 USD');
    expect(l1Spread?.textContent).toContain('5 bp');

    // MarketBudget 4-part bar
    expect(
      cluster3.container.querySelectorAll('.market-budget-bar > span'),
    ).toHaveLength(4);

    // MarketWatchlist ArrowDown / ArrowUp row focus
    const watchBtns = Array.from(
      cluster3.container.querySelectorAll<HTMLButtonElement>(
        '.market-instruments button',
      ),
    );
    expect(watchBtns).toHaveLength(2);
    watchBtns[0].focus();
    fireEvent.keyDown(watchBtns[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(watchBtns[1]);
    fireEvent.keyDown(watchBtns[1], { key: 'ArrowUp' });
    expect(document.activeElement).toBe(watchBtns[0]);

    // DecisionSignalsDrawer polarity digest + target_shares bar keeping <code> exact text
    const sigDigest =
      cluster3.container.querySelector('.decision-signals-digest')
        ?.textContent ?? '';
    expect(sigDigest).toContain('多头目标 1');
    expect(sigDigest).toContain('空头目标 1');
    expect(sigDigest).toContain('平仓归零 1');
    expect(
      cluster3.container.querySelectorAll('.decision-share-bar').length,
    ).toBe(2);
    cluster3.unmount();

    // 2. Cluster 4: Radar Candidates (RSI gauge + 20d range track), Radar Prints, MinuteCoverage Summary & Grid ArrowDown, Calendar skeleton
    const radarPage = replayRadar({ scope: 'premarket', offset: 0, limit: 5 });
    const alertsPage = replayAlerts({ session_date: '2026-11-19' });
    const covSample = sampleCoverage({
      symbol: 'SPY',
      start: '2026-11-16',
      end: '2026-11-19',
      detail: '2026-11-19',
    });
    const pickDay = vi.fn();

    const cluster4 = render(
      <MemoryRouter>
        <Candidates
          page={radarPage}
          selection={{ view: 'pool', scope: 'premarket', offset: 0 }}
          link={() => '/market/radar?market=replay'}
        />
        <Prints
          rows={alertsPage.rows.slice(0, 4)}
          link={() => '/market/radar?market=replay&view=tape'}
        />
        <CoverageSummary data={covSample} />
        <CoverageGrid
          future={false}
          days={covSample.days}
          selected={covSample.days[0]}
          minute={570}
          pick={pickDay}
        />
        <DecisionCalendar
          data={{ loading: true, watching: [], events: [] }}
          fixedNow={Date.parse('2026-11-18T10:00:00Z')}
        />
      </MemoryRouter>,
    );

    expect(
      cluster4.container.querySelectorAll('.rd-rsi-gauge > i').length,
    ).toBeGreaterThan(0);
    const firstExpand = cluster4.container.querySelector(
      'section[aria-label="候选标的"] tbody button.rd-expand',
    ) as HTMLButtonElement;
    fireEvent.click(firstExpand);
    expect(cluster4.container.querySelector('.rd-range-track')).not.toBeNull();

    // Prints digest stays outside ScrollTable while keeping exact 4 rows and 8 headers
    expect(
      cluster4.container.querySelector('.rd-prints-digest')?.textContent,
    ).toContain('本页 4 笔');
    const printsTable = screen.getByRole('table', { name: '大单成交明细' });
    expect(printsTable.querySelectorAll('thead th')).toHaveLength(8);
    expect(printsTable.querySelectorAll('tbody tr')).toHaveLength(4);
    expect(
      printsTable.querySelectorAll('td.rd-bright[data-prem-bar="true"]').length,
    ).toBeGreaterThan(0);

    // MinuteCoverage 4-part summary bar & ArrowDown day navigation
    expect(cluster4.container.querySelector('.mc-summary-bar')).not.toBeNull();
    const dayBtns = Array.from(
      cluster4.container.querySelectorAll<HTMLButtonElement>('.mc-day'),
    );
    expect(dayBtns.length).toBeGreaterThanOrEqual(2);
    dayBtns[0].focus();
    fireEvent.keyDown(dayBtns[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(dayBtns[1]);
    expect(pickDay).toHaveBeenCalledWith(covSample.days[1]);

    // Calendar loading skeleton
    expect(
      cluster4.container.querySelectorAll('.calendar-skeleton > span'),
    ).toHaveLength(3);
    cluster4.unmount();

    // 3. Cluster 5: FlowTable balance strip & direction pills, InterestSummary inline Call/Put split bar, Heatmap tabs/readout/62-day OI bar keyboard stepping
    const interestReading = await replayInterest(
      {
        symbol: 'SPY',
        expiry: '2026-11-19',
        session_date: '2026-11-19',
        compare_date: '2026-11-18',
      },
      new AbortController().signal,
    );

    const cluster5 = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <FlowTable
            label="期权流水测试"
            entries={[
              {
                id: 'fl-1',
                time: '2026-11-19T14:35:00Z',
                contract: 'SPY 610 C',
                kind: 'Sweep',
                direction: '主动买入 (Buy)',
                premium: '240000.00',
                status: '已核验',
                evidence: <p>证据 1</p>,
              },
              {
                id: 'fl-2',
                time: '2026-11-19T14:36:00Z',
                contract: 'SPY 605 P',
                kind: 'Block',
                direction: '主动卖出 (Sell)',
                premium: '60000.00',
                status: '已核验',
                evidence: <p>证据 2</p>,
              },
            ]}
          />
          <InterestSummary window={interestReading.window} />
          <Heatmap
            replay
            selected={{ root: 'SPXW', day: '2026-11-19', view: 'chain' }}
            select={vi.fn()}
            radarHref="/market/radar?market=replay"
            interest={() => '/options/interest?market=replay'}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      cluster5.container.querySelector('.flow-balance-strip')?.textContent,
    ).toContain('买方/偏多 1');
    expect(
      cluster5.container.querySelectorAll('.flow-dir-pill[data-dir]'),
    ).toHaveLength(2);
    const premCells = cluster5.container.querySelectorAll(
      'td.flow-cell-premium[data-prem-bar="true"]',
    );
    expect(premCells).toHaveLength(2);
    expect(premCells[0].getAttribute('style')).toContain('--bar-pct: 100%');
    expect(premCells[1].getAttribute('style')).toContain('--bar-pct: 25%');

    // InterestSummary inline split bar inside .oi-pc-head
    expect(
      cluster5.container.querySelectorAll('.oi-pc-head .oi-split-bar > i'),
    ).toHaveLength(2);

    // Heatmap view tabs ArrowRight focus, exact 21*8 = 168 matrix buttons, hover readout, bilateral leg bars, and 62-day OI history bar ArrowLeft stepping
    const hmNav = screen.getByRole('navigation', { name: '期权研究视图' });
    const hmTabBtns = within(hmNav).getAllByRole('button');
    hmTabBtns[0].focus();
    fireEvent.keyDown(hmTabBtns[0], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(hmTabBtns[1]);

    const hmGrid = await screen.findByRole('table', {
      name: '未平仓量热力图',
    });
    const matrixBtns =
      hmGrid.querySelectorAll<HTMLButtonElement>('tbody button');
    expect(matrixBtns).toHaveLength(21 * 8);
    expect(
      cluster5.container.querySelector('.hm-hover-readout'),
    ).not.toBeNull();
    fireEvent.mouseEnter(matrixBtns[2]);
    expect(
      cluster5.container
        .querySelector('.hm-hover-readout')
        ?.getAttribute('data-hovered'),
    ).toBe('true');
    expect(
      cluster5.container.querySelectorAll('.hm-compare td[data-leg]').length,
    ).toBeGreaterThan(0);

    const oiBars = await waitFor(() => {
      const bars =
        cluster5.container.querySelectorAll<HTMLButtonElement>(
          '.hm-bars button',
        );
      expect(bars.length).toBeGreaterThan(2);
      return bars;
    });
    const activeBarIdx = Array.from(oiBars).findIndex(
      (btn) => btn.tabIndex === 0,
    );
    expect(activeBarIdx).toBeGreaterThan(0);
    oiBars[activeBarIdx].focus();
    fireEvent.keyDown(oiBars[activeBarIdx], { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(oiBars[activeBarIdx - 1]);
  });

  it('covers Phase II Wave C FactorCatalog/Screener, EventReport/DriveTask/Capacity/StudyPlans/Library/RateHistory, Strategy/Candidates/Run/Paper/Review, and LabFeedback/ModelSummary/Generalization visuals', async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const rawUrl =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        const { pathname } = new URL(rawUrl, 'http://localhost');
        if (pathname === '/api/v1/me/capabilities') {
          return Response.json({
            subject: 'admin',
            products: ['strategy_research', 'backtest_submission'],
            csrf_token: 'synthetic',
          });
        }
        if (pathname === '/api/v1/research/library/summary') {
          return Response.json({
            version: 2,
            as_of: '2026-11-19T00:00:00Z',
            published_at: '2026-11-19T01:00:00Z',
            document_count: 1,
            table_count: 1,
            card_count: 2,
            source_count: 1,
            documents: [],
            tables: [],
            sources: [],
            cards: [
              {
                research_id: 'card-ready',
                version: 1,
                template: 'prediction-audit-v1',
                hypothesis: '可发起研究假设',
                card_digest: 'sha256:' + 'a'.repeat(64),
                study_ready: true,
                documents: [],
                tables: [],
              },
              {
                research_id: 'card-draft',
                version: 1,
                template: 'prediction-audit-v1',
                hypothesis: '历史仅阅读假设',
                card_digest: 'sha256:' + 'b'.repeat(64),
                study_ready: false,
                documents: [],
                tables: [],
              },
            ],
          });
        }
        if (pathname === '/api/v1/backtests/worker-status') {
          return Response.json({
            queued_count: 1,
            running_count: 3,
            running_leased_count: 2,
            running_unleased_count: 1,
            observed_at: '2026-11-19T12:00:00Z',
          });
        }
        if (pathname === '/api/v1/strategy-lab/feedback') {
          return Response.json({
            schema: 'lab-feedback.v1',
            rounds: 1,
            records: 2,
            failures: 1,
            blocked: 0,
            clear: 2,
            resumed: 1,
            issue: 1,
            pending: 0,
            group_count: 2,
            transfer_count: 1,
            groups: [
              {
                id: 'b'.repeat(64),
                category: 'data',
                status: 'issue',
                priority: 3,
                occurrences: 1,
                studies: 1,
                refs: [
                  {
                    kind: 'sdk',
                    study: 'trend-study',
                    round: 1,
                    linked: true,
                  },
                ],
                observation: '观察期偏短',
                impact: '对长周期解释受限',
                follow_up: '补充时期后复查',
                code: 'short.window',
                reproduce: '查看观察期',
                workaround: '缩短窗口',
              },
              {
                id: 'c'.repeat(64),
                category: 'framework',
                status: 'resumed',
                priority: 4,
                occurrences: 1,
                studies: 1,
                refs: [
                  {
                    kind: 'interruption',
                    study: 'trend-study',
                    round: 1,
                    linked: false,
                  },
                ],
                observation: '研究已暂停过',
                impact: '无法计算',
                follow_up: '检查进度',
                code: 'io.pause',
                reproduce: '',
                workaround: '',
              },
            ],
            transfers: [
              {
                request: 'd'.repeat(64),
                state: 'pending',
                code: 'missing',
                required: 4,
                verified: 2,
                expires_at: 4_000_000_000,
              },
            ],
          });
        }
        return Response.json({ items: [] });
      }) as typeof fetch,
    );

    // 1. Cluster 6: FactorCatalog (5-stage stepper, 4-card OOS strip, zero-axis diverging quantile bar + gold benchmark tick) & FactorScreener digest
    const cluster6 = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/factors?research=replay']}>
          <FactorCatalog adapter={fixtureResearch} />
          <FactorScreener
            adapter={fixtureResearch}
            factors={catalogFactors}
            selected={catalogFactors[0]}
            choose={vi.fn()}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(
        cluster6.container.querySelectorAll('.factor-stage-stepper > li'),
      ).toHaveLength(5);
      expect(
        cluster6.container.querySelectorAll('.factor-oos-card'),
      ).toHaveLength(4);
    });
    expect(
      cluster6.container.querySelectorAll('.factor-q-diverging').length,
    ).toBeGreaterThan(0);
    expect(
      cluster6.container.querySelectorAll('.factor-q-bench').length,
    ).toBeGreaterThan(0);
    await waitFor(() => {
      expect(
        cluster6.container.querySelector('.factor-screener-digest'),
      ).not.toBeNull();
      expect(
        cluster6.container.querySelector('.factor-screener-balance'),
      ).not.toBeNull();
    });
    cluster6.unmount();

    // 2. Cluster 7: EventReport (paired bars without raw text duplication + 2-part funnel outside dl.study-metrics), DriveTaskDetails, ActivePlanBindings, StudyPlans, LibrarySummaryPanel, RateHistory
    const evSpec = eventStudy();
    const evFinding = {
      ...observation(),
      brier: '0.1800',
      baseline_brier: '0.2400',
    };
    const nowSec = Math.floor(Date.now() / 1000);
    const rateData = literalTable();
    const driveRaw = driveEntry('RUNNING_COLAB', 'none', '4/4/0', {
      ...driveSpec,
      hardware: 'A100',
      symbol_count: 4,
      option_count: 2,
    });

    const cluster7 = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/research-library?summary=1']}>
          <EventReport
            spec={evSpec as Parameters<typeof EventReport>[0]['spec']}
            p={{
              status: 'complete',
              revision: 1,
              synced_at: nowSec,
              reason: 'none',
              accepted: [5],
              pending: [],
              sessions: [],
              attempts: 2,
              failures: 0,
              duplicates: 0,
              conflicts: 0,
              permission: 'generated',
              paper: 'unknown',
              coverage: 'unknown',
              verdict: 'simulation',
              resource_trend: 'unknown',
              report: 'a'.repeat(64),
              event_finding: evFinding,
            }}
          />
          <DriveTaskDetails
            task={{
              kind: 'drive',
              plan: {
                digest: driveRaw.plan.digest,
                spec: {
                  ...driveSpec,
                  hardware: 'A100',
                  symbol_count: 4,
                  option_count: 2,
                },
              },
              priority: 1000,
              progress: {
                status: 'RUNNING_COLAB',
                reason: 'none',
                synced_at: nowSec,
                verified: 4,
                required: 4,
                excluded: 1,
                report: 'e'.repeat(64),
              },
            }}
          />
          <ActivePlanBindings
            label="节点绑定测试"
            rows={[
              {
                digest: 'f'.repeat(64),
                tier: 'A100',
                shards: 2,
                expires: nowSec + 5 * 60,
              },
            ]}
            validUntil={(nowSec + 600) * 1000}
          />
          <StudyPlans
            factors={fixtureResearch.listFactors}
            library={{
              list: async () => ({
                keys: [driveRaw.plan.digest],
                entries: [
                  {
                    kind: 'drive',
                    plan: {
                      digest: driveRaw.plan.digest,
                      spec: driveSpec,
                    },
                    priority: 1000,
                    progress: {
                      status: 'DISCOVERED',
                      reason: 'none',
                      synced_at: nowSec,
                      verified: 0,
                      required: 0,
                      excluded: 0,
                      report: '',
                    },
                  },
                ],
              }),
            }}
          />
          <LibrarySummaryPanel onOpenEntry={vi.fn()} />
          <RateHistory
            table={
              rateData.tables[0] as Parameters<typeof RateHistory>[0]['table']
            }
            columns={
              rateData.sources[1].columns as Parameters<
                typeof RateHistory
              >[0]['columns']
            }
            rows={rateData.tables[0].rows.slice(4, 8)}
            days={
              new Map(
                rateData.tables[0].rows.slice(4, 8).map((r) => [r[0], r[0]]),
              )
            }
            date={0}
            group={1}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      cluster7.container.querySelectorAll('.study-paired-bars'),
    ).toHaveLength(2);
    expect(screen.getAllByText(pairedRate)).toHaveLength(1);
    expect(
      cluster7.container.querySelector('.study-funnel-track'),
    ).not.toBeNull();
    expect(
      cluster7.container.querySelector('dl.study-metrics .study-funnel-track'),
    ).toBeNull();
    expect(
      cluster7.container.querySelector('.drive-inclusion-meter'),
    ).not.toBeNull();
    expect(
      cluster7.container.querySelector('.drive-gpu-pill[data-tier="A100"]')
        ?.textContent,
    ).toContain('A100 · 超时');
    expect(
      cluster7.container.querySelector(
        '.capacity-lease-meter [data-tone="warn"]',
      ),
    ).not.toBeNull();

    await waitFor(() => {
      expect(
        cluster7.container.querySelector('.study-posture-bar'),
      ).not.toBeNull();
      expect(
        cluster7.container.querySelector('.library-readiness-strip')
          ?.textContent,
      ).toContain('可发起研究 1 / 2');
    });

    const hitDots = cluster7.container.querySelectorAll('.lib-hit-dot');
    expect(hitDots).toHaveLength(4);
    fireEvent.mouseEnter(hitDots[3]);
    expect(
      cluster7.container
        .querySelector('.lib-focus')
        ?.getAttribute('data-hovered'),
    ).toBe('true');
    expect(cluster7.container.querySelector('.lib-focus-delta')).not.toBeNull();
    cluster7.unmount();

    // 3. Cluster 8: StrategyWorkbench (.sleeve-budget-bar), StrategyCandidates (.candidate-posture-strip), RunWorkbench (.worker-queue-bar, .run-kpi-strip, .run-human-badge, .run-excess-pill, .run-comp-delta), PaperStrategies (.paper-leg-meter)
    const targetPlan = bundles[1].plan;
    const baseReq = {
      revision: targetPlan.revision,
      datasetId: 'ds-1',
      start: '2025-01-01',
      end: '2025-12-31',
    };
    const mkRunDetail = (
      id: string,
      finalEquity: string,
      sharpe: string,
      maxDrawdown: string,
    ) => ({
      id,
      request: baseReq,
      status: 'succeeded' as const,
      result: {
        reviewAvailable: false,
        currency: 'USD',
        finalEquity,
        benchmark: { title: '等权基准', finalEquity: '100000.00' },
        performance: {
          start: '2025-01-02',
          end: '2025-12-30',
          riskFree: '0%',
          returnPct: '12.50',
          cagr: '12.50',
          volatility: '10.00',
          sharpe,
          maxDrawdown,
          turnover: '45.00',
        },
        equity: [],
        ledger: [],
        manifest: {
          planVersion: 'v1',
          engine: 'nautilus',
          snapshotSha256: 'a'.repeat(64),
          universe: 'SP500',
          calendar: 'XNYS',
          timezone: 'America/New_York',
          warmupSessions: 20,
          priceBasis: 'adj_close',
          accountKind: 'cash' as const,
          commissionBps: '2.5',
          slippageBps: '2.5',
        },
      },
    });
    const runAdapter = {
      ...fixtureResearch,
      source: 'web' as const,
      workerStatus: async () => ({
        queuePresent: true,
        queued: 1,
        running: 3,
        leasedRunning: 2,
        unleasedRunning: 1,
        asOf: '2026-11-19T12:00:00Z',
      }),
      listRuns: async () => [
        { id: 'run-a', request: baseReq, status: 'succeeded' as const },
        { id: 'run-b', request: baseReq, status: 'succeeded' as const },
      ],
      run: async (id: string) =>
        id === 'run-a'
          ? mkRunDetail('run-a', '112500.00', '1.20', '8.00')
          : mkRunDetail('run-b', '118000.00', '1.55', '5.50'),
    };
    const mockSubmission = {
      pending: undefined,
      submitting: false,
      checking: false,
      error: undefined,
      submit: vi.fn(),
      checkPending: vi.fn(),
      retryPending: vi.fn(),
      clearPending: vi.fn(),
    } as unknown as Parameters<typeof RunWorkbench>[0]['submission'];

    const paperRev = {
      id: 'paper.alpha',
      version: '1.0.0',
      contentSha256: 'c'.repeat(64),
      title: '分钟双腿策略',
      instrument: 'SPY.ARCA',
      asset: 'etf' as const,
      factors: 1,
      sleeves: 2,
      warmup: 10,
      maxShares: 4,
      maxPositionUsd: '50000.00',
      verifiedAt: Date.now(),
    };
    const paperPreview = {
      revision: paperRev,
      canonical: '{}',
      sessionEntries: 4,
      flattenMinutes: 5,
      drawdownBps: 40,
      openDelay: 0,
      minVolume: '100',
      rangeBps: 25,
      gapBps: 50,
      legs: [
        {
          id: 'leg-fast',
          shares: 1,
          entry: { atLeast: 1, rules: [] },
          exit: { atLeast: 1, rules: [] },
          stopBps: 15,
          trailBps: 20,
          takeBps: 60,
          hold: 30,
          cooldown: 5,
        },
        {
          id: 'leg-core',
          shares: 4,
          entry: { atLeast: 1, rules: [] },
          exit: { atLeast: 1, rules: [] },
          stopBps: 20,
          trailBps: 30,
          takeBps: 90,
          hold: 60,
          cooldown: 5,
        },
      ],
    };

    const cluster8 = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter
          initialEntries={[
            `/strategies/${encodeURIComponent(targetPlan.revision.id)}?version=${encodeURIComponent(targetPlan.revision.version)}&run=run-a`,
          ]}
        >
          <StrategyWorkbench
            adapter={fixtureResearch}
            routeId={targetPlan.revision.id}
            submission={mockSubmission}
          />
          <StrategyCandidates
            adapter={fixtureResearch}
            strategy={{
              kind: 'backtest',
              ...bundles[0].plan.revision,
              title: bundles[0].plan.title,
            }}
          />
          <RunWorkbench adapter={runAdapter} submission={mockSubmission} />
          <PaperStrategies
            library={{
              list: async () => [paperRev],
              read: async () => paperPreview,
              validate: async () => paperPreview,
              register: async () => paperRev,
            }}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const previewBtn = await screen.findByRole('button', {
      name: '预览登记版本',
    });
    await waitFor(() => {
      expect(previewBtn).not.toBeDisabled();
    });
    fireEvent.click(previewBtn);

    await waitFor(() => {
      expect(
        cluster8.container.querySelectorAll('.sleeve-budget-bar > span').length,
      ).toBeGreaterThan(0);
      expect(
        cluster8.container.querySelector('.candidate-posture-strip'),
      ).not.toBeNull();
      expect(
        cluster8.container.querySelectorAll('.run-kpi-strip > div'),
      ).toHaveLength(4);
    });
    expect(
      cluster8.container.querySelector('.run-human-badge')?.textContent,
    ).toContain('112,500.00 USD');
    expect(
      cluster8.container.querySelector('.run-excess-pill[data-tone="up"]')
        ?.textContent,
    ).toContain('较基准');

    fireEvent.click(screen.getByRole('button', { name: '展开队列态势' }));
    await waitFor(() => {
      expect(
        cluster8.container.querySelectorAll('.worker-queue-bar > span'),
      ).toHaveLength(3);
    });

    const compareBoxes = cluster8.container.querySelectorAll<HTMLInputElement>(
      'input[type="checkbox"][aria-label*="加入比较"]',
    );
    expect(compareBoxes).toHaveLength(2);
    fireEvent.click(compareBoxes[0]);
    fireEvent.click(compareBoxes[1]);
    await waitFor(() => {
      const deltas = cluster8.container.querySelectorAll('.run-comp-delta');
      expect(deltas.length).toBeGreaterThan(0);
    });
    expect(
      cluster8.container.querySelectorAll('.run-comp-delta[data-tone="up"]')
        .length,
    ).toBeGreaterThanOrEqual(2);

    const viewPaperBtn = await screen.findByRole('button', {
      name: '查看 paper.alpha@1.0.0',
    });
    fireEvent.click(viewPaperBtn);
    await waitFor(() => {
      expect(
        cluster8.container.querySelectorAll('.paper-leg-meter > i'),
      ).toHaveLength(2);
    });
    cluster8.unmount();

    // 4. Cluster 9: LabFeedback (.feedback-health-bar + 4-stage .transfer-stepper), ModelSummary (.model-loss-gauge), LabResults (.lab-generalization-strip)
    const cluster9 = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter
          initialEntries={['/strategies?library=lab&view=feedback']}
        >
          <LabFeedback revoke={vi.fn()} />
          <ModelSummary
            models={[
              {
                id: 'mlp_alpha',
                version: '1',
                digest: 'a'.repeat(64),
                trained_through: '2025-09-30',
                architecture: 'MLP-2x32',
                venue: 'hosted_colab',
                meets_threshold: true,
                validation_loss: '0.1120',
                loss_limit: '0.1500',
                strategy_id: 'trend',
                strategy_version: '3',
                inputs: ['f_mom'],
                outputs: [
                  {
                    name: 'ret_5d',
                    role: 'score',
                    limit: '0.5',
                    horizon: 5,
                    unit: 'bps',
                  },
                ],
              },
            ]}
          />
          <LabResults
            showCurve={false}
            names={new Map()}
            run={{
              strategy_id: 'trend',
              version: '3',
              run_id: '9'.repeat(64),
              config: {
                mode: 'linear',
                weights: ['0.5'],
                threshold: '0.1',
                gates: ['0'],
                neural: {
                  weights: [['1']],
                  bias: ['0'],
                  output: ['1'],
                  output_bias: '0',
                  activation: 'tanh',
                },
                sizing: 'fixed_percent',
                amount: '1000',
                percent: '0.1',
                stop_loss: '0.05',
                initial_cash: '100000',
                cost_bps: '5',
              },
              training_periods: 120,
              validation_periods: 40,
              validation_sharpe: '1.35',
              metrics: {
                sharpe: '1.15',
                annual_return: '0.09',
                max_drawdown: '0.08',
                p95_drawdown: '0.04',
                total_return: '0.06',
                trades: 12,
              },
              validation_metrics: {
                sharpe: '1.35',
                annual_return: '0.11',
                max_drawdown: '0.06',
                p95_drawdown: '0.03',
                total_return: '0.04',
                trades: 4,
              },
              factors: [],
            }}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(
        cluster9.container.querySelector('.feedback-health-bar'),
      ).not.toBeNull();
      expect(
        cluster9.container.querySelectorAll('.transfer-stepper > li'),
      ).toHaveLength(4);
    });
    expect(
      cluster9.container.querySelector(
        '.model-loss-gauge .model-loss-fill[data-pass="true"]',
      ),
    ).not.toBeNull();
    expect(
      cluster9.container.querySelector('.model-loss-gauge .model-loss-limit'),
    ).not.toBeNull();
    const genStrip = cluster9.container.querySelector(
      '.lab-generalization-strip',
    );
    expect(genStrip?.textContent).toContain('样本外泛化差');
    expect(genStrip?.textContent).toContain('Sharpe Δ');
    expect(
      cluster9.container.querySelector(
        'div[aria-label="全期与验证段回测指标"] table .lab-generalization-strip',
      ),
    ).toBeNull();
    cluster9.unmount();
  });

  it('covers Phase II Wave D PortfolioPage, underwaterDrawdownSeries, AccountWorkspace/Subaccounts, and Operations visuals', async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    // 1. Pure-BigInt underwaterDrawdownSeries verification
    const uw = underwaterDrawdownSeries([
      { at: '2026-11-16T21:00:00Z', equity: '200.000000000000000001' },
      { at: '2026-11-17T21:00:00Z', equity: '150.000000000000000000' },
      { at: '2026-11-18T21:00:00Z', equity: '180.000000000000000000' },
      { at: '2026-11-19T21:00:00Z', equity: '210.000000000000000000' },
    ]);
    expect(uw.points).toHaveLength(4);
    expect(uw.points[0]?.lossPermille).toBe(0);
    expect(uw.points[1]?.lossPermille).toBe(250);
    expect(uw.points[2]?.lossPermille).toBe(100);
    expect(uw.points[3]?.lossPermille).toBe(0);
    expect(uw.maxPermille).toBe(250);
    expect(uw.latestPermille).toBe(0);

    // 2. PortfolioPage with null margins preserves exact 2 '不可用' + renders balance/positions/exposure bars
    const nullMarginsSnapshot = {
      ...portfolioFixture,
      balances: {
        ...portfolioFixture.balances,
        margin_used: null,
        margin_available: null,
      },
    };
    const portfolioView = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/portfolio']}>
          <PortfolioPage snapshot={nullMarginsSnapshot} replay="seed-wave-d" />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const balancesRegion = within(
      portfolioView.getByRole('region', { name: '账户余额' }),
    );
    expect(balancesRegion.getAllByText('不可用')).toHaveLength(2);
    expect(
      balancesRegion.getByText('200000.000000000000000001 USD'),
    ).toBeVisible();
    expect(
      portfolioView.container.querySelector('.portfolio-human-hint')
        ?.textContent,
    ).toContain('≈ 200,000.00 USD');
    expect(
      portfolioView.container.querySelector('.portfolio-balance-bar'),
    ).not.toBeNull();
    expect(
      portfolioView.container.querySelector('.portfolio-positions-digest'),
    ).not.toBeNull();
    expect(
      portfolioView.container.querySelectorAll('.portfolio-exposure-bar')
        .length,
    ).toBeGreaterThanOrEqual(2);
    portfolioView.unmount();

    // 3. AccountWorkspace (accounts & subaccounts replay)
    const accountsView = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter
          initialEntries={['/portfolio?portfolio=replay&view=accounts']}
        >
          <AccountWorkspace replay={accountsReplay} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(
        accountsView.container.querySelector('.ac-balance-bar'),
      ).not.toBeNull();
      expect(
        accountsView.container.querySelector('.ac-journal-digest'),
      ).not.toBeNull();
    });
    accountsView.unmount();

    const subaccountsView = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter
          initialEntries={['/portfolio?portfolio=replay&view=subaccounts']}
        >
          <AccountWorkspace replay={accountsReplay} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(
        subaccountsView.container.querySelector('.ac-capital-tree-bar'),
      ).not.toBeNull();
      expect(
        subaccountsView.container.querySelector('.ac-meter-fill-track'),
      ).not.toBeNull();
    });
    subaccountsView.unmount();

    // 4. Notifications overnight DND track, Alerts posture, DriveWatermark RPO & WebRecovery WAL pipeline
    const opsView = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/settings/notifications']}>
          <Notifications
            testKey={null}
            setTestKey={() => {}}
            adapter={{
              read: async () => ({
                recipientConfigured: true,
                timezone: 'America/New_York',
                quietStart: '22:00',
                quietEnd: '07:00',
                rules: [],
              }),
              saveRule: async () => {},
              startEmailTest: async () => {},
              readEmailTest: async () => null,
            }}
          />
          <Alerts
            adapter={{
              list: async () => [
                {
                  id: 'al-1',
                  condition: 'backup_stale',
                  severity: 'urgent',
                  active: true,
                  observedAt: '2026-11-19T21:00:00Z',
                  acknowledgedAt: null,
                  silencedUntil: null,
                  deliveries: [],
                },
              ],
              acknowledge: async () => {},
            }}
          />
          <DriveWatermark
            backup={{
              state: 'verified',
              alert: false,
              overdue: false,
              ageSeconds: 900,
              observedAt: '2026-11-19T21:00:00Z',
              lastRecoverableAt: '2026-11-19T20:45:00Z',
              lastRecoverablePoint: 'pt-20261119-2045',
              noVerifiedPoint: false,
              lastFullAt: '2026-11-19T00:00:00Z',
              lastHourlyAt: '2026-11-19T20:45:00Z',
              lastDrill: {
                passed: true,
                finishedAt: '2026-11-18T12:00:00Z',
              },
              coverage: undefined,
              disasterRecovery: undefined,
            }}
          />
          <WebRecovery
            adapter={{
              backup: async () => ({ state: 'disabled' }),
              gaps: async () => ({
                state: 'available',
                as_of: '2026-11-19T21:00:00Z',
                coverage: [
                  {
                    source: 'databento',
                    product: 'EQUS.MINI',
                    license: 'licensed',
                    watermarks: {
                      source_latest: {
                        epoch: '1',
                        seq: '42',
                        receive_ts: '1700000000000000000',
                        exchange_ts: '1700000000000000000',
                        channel: 'bars_1m',
                        instrument_id: 'AAPL.XNAS',
                      },
                      local_durable: '42',
                      projected: '42',
                      remote_verified: null,
                    },
                  },
                ],
                items: [],
                next_offset: null,
              }),
            }}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(
        opsView.container.querySelectorAll(
          '.operations-dnd-track .operations-dnd-band',
        ),
      ).toHaveLength(2);
      expect(
        opsView.container.querySelector('.operations-alert-posture'),
      ).not.toBeNull();
      expect(
        opsView.container.querySelectorAll(
          '.operations-wal-pipeline .operations-wal-stage[data-ready="true"]',
        ),
      ).toHaveLength(3);
    });
    expect(
      opsView.container.querySelector(
        '.operations-rpo-meter .operations-rpo-fill[data-tone="calm"]',
      ),
    ).not.toBeNull();
    expect(
      opsView.container.querySelectorAll(
        '.operations-backup-chain .operations-backup-node[data-node-state="ready"]',
      ),
    ).toHaveLength(4);
    opsView.unmount();
  });

  it('Wave E zero-flaw invariants: root --font-sans & reduced-motion tokens, MarketChart CLS=0 marker slot, and portfolio=replay subview links', () => {
    const tokensCss = readFileSync('src/app/tokens.css', 'utf8');
    expect(tokensCss).toContain('--font-sans:');
    expect(tokensCss).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*--progressive-transition:\s*0ms/,
    );
    expect(tokensCss).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*--bar-grow-transition:\s*0ms/,
    );

    const sampleBars = [
      {
        time: '2026-11-18',
        open: '100.00',
        high: '102.00',
        low: '99.50',
        close: '101.25',
        volume: '1200',
      },
      {
        time: '2026-11-19',
        open: '101.25',
        high: '103.50',
        low: '101.00',
        close: '103.00',
        volume: '1500',
      },
    ];

    const plainChart = render(
      <MarketChart bars={sampleBars} instrument="AAPL.XNAS" currency="USD" />,
    );
    expect(
      plainChart.container.querySelector('.market-chart-markers'),
    ).toBeNull();
    plainChart.unmount();

    const markedChart = render(
      <MarketChart
        bars={sampleBars}
        instrument="AAPL.XNAS"
        currency="USD"
        markers={[
          {
            id: 'fill-1',
            time: '2026-11-18T15:30:00Z',
            barTime: '2026-11-18',
            label: '买入开仓',
            side: 'buy',
            price: '100.50',
            quantity: '10',
          },
        ]}
      />,
    );
    // Default selected bar is the latest bar (2026-11-19), which has no marker; CLS=0 placeholder slot reserves height
    expect(
      markedChart.container.querySelector('.market-chart-markers-empty'),
    ).not.toBeNull();
    markedChart.unmount();

    const portfolioView = render(
      <MemoryRouter
        initialEntries={['/portfolio?portfolio=replay&research=replay']}
      >
        <PortfolioPage snapshot={portfolioFixture} replay="1" />
      </MemoryRouter>,
    );
    const subLink = portfolioView.container.querySelector(
      'a[href*="view=subaccounts"]',
    );
    expect(subLink).not.toBeNull();
    expect(subLink?.getAttribute('href')).toContain('portfolio=replay');
    expect(subLink?.getAttribute('href')).toContain('research=replay');
    portfolioView.unmount();
  });
});
