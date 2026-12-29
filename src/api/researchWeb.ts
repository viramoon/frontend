import {
  boundReference,
  matchesReference,
  pinnedObject,
  type ObjectRefView,
} from '../domain/research/lineage';
import { findFactorVersion } from '../domain/research/adapter';
import type {
  Compilation,
  CompiledPlan,
  Diagnostic,
  Factor,
  FactorEvaluationRound,
  FactorLeaderboardItem,
  FactorReport,
  FactorScreenerSnapshot,
  ResearchAdapter,
  Revision,
  RunDetail,
  RunPerformance,
  RunRequest,
  RunResult,
  RunSummary,
  RunWindowSummary,
  SharpeComparisonView,
} from '../domain/research/adapter';
import { OperationError } from '../domain/operations';
import { runWindow } from '../domain/research/runWindow';
import { adminMutationHeaders, privateOptions } from './adminWeb';
import { backtestReviewSchema } from './backtestReview';
import {
  cancelBacktestJob,
  isJobId,
  lookupBacktest,
  readBacktestJob,
  readBacktestPage,
  readBacktestWorkerStatus,
  submitBacktest,
  type WebJob,
} from './backtestsWeb';
import {
  factorEvaluation,
  factorEvaluations,
  factorList,
  factorScreener,
  register,
  strategyVersion,
  strategyVersions,
  validateStrategy,
} from './generated/sdk.gen';
import type {
  BacktestSummary,
  BundleRequestView,
  FactorEvaluationItem,
  FactorReadItem,
  FactorScreenerItem,
  RegisteredStrategy,
  StrategyBundlePreview,
} from './generated/types.gen';
import { WebRequestError } from './index';
import { paperStrategiesWeb } from './paperStrategiesWeb';
import { studiesWeb } from './studiesWeb';
import { sessionDate } from '../utils/sessionDate';

const product = 'strategy_research';
const http = () => ({ ...privateOptions, signal: AbortSignal.timeout(10_000) });

function revision({
  id,
  version,
  content_sha256,
}: RegisteredStrategy): Revision {
  return { id, version, contentSha256: content_sha256 };
}

function object(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown) {
  return typeof value === 'string' ? value : undefined;
}

function decimal(value: unknown) {
  return reportedDecimal(value) ?? '未提供';
}

function reportedDecimal(value: unknown) {
  return typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value)
    ? value
    : null;
}

function windowsView(value: unknown): RunWindowSummary[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((entry) => {
    const win = object(entry);
    const metrics = object(win.metrics);
    return {
      window: text(win.window) ?? text(win.label) ?? 'window',
      coverage: text(win.coverage) ?? 'unknown',
      start: text(win.actual_start),
      end: text(win.actual_end),
      riskFree: text(win.rf_source),
      returnPct: reportedDecimal(metrics.return_pct),
      cagr: reportedDecimal(metrics.cagr_pct),
      volatility: reportedDecimal(metrics.volatility_pct),
      sharpe: reportedDecimal(metrics.sharpe),
      maxDrawdown: reportedDecimal(metrics.max_drawdown_pct),
      turnover: reportedDecimal(metrics.turnover_pct),
    };
  });
}

function performanceView(value: unknown): RunPerformance | undefined {
  if (!Array.isArray(value)) return;
  const longest = value
    .map(object)
    .find(({ window }) => window === 'longest_sample');
  if (longest?.coverage !== 'full') return;
  const metrics = object(longest.metrics);
  return {
    start: text(longest.actual_start),
    end: text(longest.actual_end),
    riskFree: text(longest.rf_source),
    returnPct: reportedDecimal(metrics.return_pct),
    cagr: reportedDecimal(metrics.cagr_pct),
    volatility: reportedDecimal(metrics.volatility_pct),
    sharpe: reportedDecimal(metrics.sharpe),
    maxDrawdown: reportedDecimal(metrics.max_drawdown_pct),
    turnover: reportedDecimal(metrics.turnover_pct),
  };
}

function sessionCount(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : '未提供';
}

function compilePlan({ strategy, plan }: StrategyBundlePreview): CompiledPlan {
  if (strategy.content_sha256 !== plan.content_sha256)
    throw new Error('Web strategy preview has inconsistent content hashes');
  const spec = object(plan.bundle.spec);
  const clock = object(spec.clock);
  const execution = object(spec.execution);
  const cash = object(object(spec.portfolio).initial_cash);
  const cr = plan.conflict_rules;
  const inputBars = plan.inputs?.bars;
  const inputUniverse = plan.inputs?.universe;
  return {
    revision: revision(strategy),
    title: strategy.id,
    planVersion: plan.plan_version,
    engine: text(spec.engine) ?? plan.execution,
    executionModel: plan.execution,
    sourceSha256: plan.source_sha256,
    conflictRules: cr
      ? {
          decisionSnapshot: cr.decision_snapshot,
          duplicateIntents: cr.duplicate_intents,
          equalPriority: cr.equal_priority,
          missingInput: cr.missing_input,
          onEntryExitCollision: cr.on_entry_exit_collision,
          onMissingExecutionPrice: cr.on_missing_execution_price,
          phaseOrder: cr.phase_order ?? [],
          positionChangeOrder: cr.position_change_order ?? [],
          priority: cr.priority,
          sameSessionReentry: cr.same_session_reentry,
          sleeveAccounting: cr.sleeve_accounting,
          targetConstraintsOrder: cr.target_constraints_order ?? [],
          wholeLotRemainderOrder: cr.whole_lot_remainder_order ?? [],
        }
      : undefined,
    inputSpec:
      inputBars && inputUniverse
        ? {
            bars: {
              id: inputBars.id,
              asset: inputBars.asset ?? '未提供',
              timeframe: inputBars.timeframe ?? '未提供',
              priceBasis: inputBars.price_basis ?? '未提供',
              availableAt: inputBars.available_at ?? '未提供',
            },
            universe: {
              id: inputUniverse.id,
              asset: inputUniverse.asset ?? '未提供',
              pointInTime: Boolean(inputUniverse.point_in_time),
              availableAt: inputUniverse.available_at ?? '未提供',
            },
          }
        : undefined,
    pipelineNodes: [
      ...(plan.factors ?? []).map((item) => ({
        stage: 'factor' as const,
        localId: item.local_id,
        component: item.component,
        kind: item.kind ?? 'factor',
        dependsOn: item.depends_on ?? [],
        warmupSessions:
          typeof item.warmup_sessions === 'number' ? item.warmup_sessions : 0,
        availableAt: item.available_at ?? '未提供',
        output: item.output ?? null,
      })),
      ...(plan.modules ?? []).map((item) => ({
        stage: 'module' as const,
        localId: item.local_id,
        component: item.component,
        kind: item.kind ?? 'module',
        dependsOn: item.depends_on ?? [],
        warmupSessions:
          typeof item.warmup_sessions === 'number' ? item.warmup_sessions : 0,
        availableAt: item.available_at ?? '未提供',
        output: item.output ?? null,
      })),
    ],
    bars: plan.inputs.bars.id,
    universe: plan.inputs.universe.id,
    calendar: plan.inputs.bars.calendar,
    warmupSessions: sessionCount(clock.warmup_sessions),
    timing: [clock.decide_on, clock.earliest_fill]
      .filter((value) => typeof value === 'string')
      .join(' → '),
    dependencies: [
      ...[...plan.factors, ...plan.modules].map((item) => ({
        name: item.local_id,
        ref: item.component,
      })),
      { name: '执行模型', ref: plan.execution },
    ],
    sleeves: plan.sleeves.map(({ recipe, budget_weight, priority }) => ({
      recipe,
      budgetWeight: budget_weight,
      priority,
    })),
    cash: decimal(cash.amount),
    currency: text(cash.currency) ?? plan.inputs.bars.currency,
    commissionBps: decimal(execution.commission_bps),
    slippageBps: decimal(execution.slippage_bps),
  };
}

export function validationDiagnostic(error: unknown): Diagnostic | undefined {
  if (!(error instanceof WebRequestError) || error.status !== 422) return;
  const { detail } = error;
  const location = detail?.location;
  return {
    code: error.code ?? 'invalid_request',
    message: text(detail?.message) ?? '请检查策略配置。',
    path: text(detail?.path),
    location:
      location &&
      Number.isInteger(location.line) &&
      location.line > 0 &&
      Number.isInteger(location.column) &&
      location.column > 0
        ? location
        : undefined,
  };
}

async function readPages<T>(
  load: (
    after?: string,
  ) => Promise<{ items: T[]; next_cursor?: string | null }>,
) {
  const items: T[] = [];
  const cursors = new Set<string>();
  let after: string | undefined;
  do {
    const page = await load(after);
    items.push(...page.items);
    after = page.next_cursor ?? undefined;
    if (after !== undefined) {
      if (cursors.has(after)) throw new Error('Repeated web catalog cursor');
      cursors.add(after);
    }
  } while (after !== undefined);
  return items;
}

function approvedAccess({ access }: Pick<FactorReadItem, 'access'>) {
  return (
    access?.record_local === true &&
    access.derive_non_display === true &&
    access.redistribute === false &&
    !!access.license?.trim()
  );
}

function reviewedReports(item: FactorReadItem) {
  const { details, state } = item;
  if (
    details.kind !== 'factor' ||
    !approvedAccess(item) ||
    !details.data_version.trim() ||
    item.tradable !== false ||
    item.selectable_for_backtest !== (state === 'backtest_selectable')
  )
    return [];
  const steps = [
    'research',
    'out_of_sample_validation',
    'observe_only',
    'backtest_selectable',
  ];
  const reports = new Set<string>();
  let current = 0;
  for (const change of details.history) {
    const next = steps.indexOf(change.current);
    const ref = change.evidence_ref;
    if (
      change.previous !== steps[current] ||
      next < 0 ||
      Math.abs(next - current) !== 1 ||
      !change.reason.trim() ||
      (next > current && !ref) ||
      (ref != null &&
        (!ref.trim() ||
          (ref.startsWith('study:') && !/^study:[0-9a-f]{64}$/.test(ref))))
    )
      return [];
    if (next > current && ref?.startsWith('study:')) reports.add(ref.slice(6));
    current = next;
  }
  return steps[current] === state ? [...reports] : [];
}

function approvalHorizon(details: { kind: string; approval_horizon?: number }) {
  const value = details.approval_horizon;
  if (value === undefined) return 'default';
  if (!Number.isSafeInteger(value) || value < 1 || value > 4294967295)
    throw new Error('Invalid factor approval horizon');
  return value;
}

function factorView(item: FactorReadItem): Factor {
  const { factor_id, version, state, details, access } = item;
  const accessView = access?.license
    ? {
        license: access.license,
        recordLocal: Boolean(access.record_local),
        deriveNonDisplay: Boolean(access.derive_non_display),
        redistribute: Boolean(access.redistribute),
      }
    : undefined;
  const base = {
    id: factor_id,
    version,
    title: factor_id,
    objectRef: boundReference(item, 'factor_definition', factor_id, version),
    state,
    selectableForBacktest: item.selectable_for_backtest,
    tradable: item.tradable,
    access: accessView,
  };
  if (details.kind === 'factor') {
    const parameters = details.parameters
      ? Object.fromEntries(
          Object.entries(details.parameters).map(([name, param]) => [
            name,
            { kind: param.kind, value: param.value },
          ]),
        )
      : undefined;
    return {
      ...base,
      studyReports: reviewedReports(item),
      approvalHorizon: approvalHorizon(details),
      definition: details.definition,
      dataVersion: details.data_version,
      availability: details.availability_rule,
      warmupSessions: details.warmup_sessions,
      assetScope: details.asset_scope,
      unit: details.unit,
      missingPolicy: details.missing_policy,
      parameters:
        parameters && Object.keys(parameters).length > 0
          ? parameters
          : undefined,
      governanceHistory: Array.isArray(details.history)
        ? details.history.map((change) => ({
            previous: change.previous,
            current: change.current,
            reason: change.reason,
            evidenceRef: change.evidence_ref ?? null,
          }))
        : undefined,
    };
  }
  const comparisons: Record<string, SharpeComparisonView> = {};
  for (const [windowName, comp] of Object.entries(
    details.decision.comparisons ?? {},
  )) {
    comparisons[windowName] = {
      mainSharpe: comp.main_sharpe ?? null,
      staticSharpe: comp.static_sharpe ?? null,
      difference: comp.difference ?? null,
      outperformance: comp.outperformance ?? null,
      flip: comp.flip ?? null,
    };
  }
  return {
    ...base,
    definition: details.decision.verdict,
    dataVersion: details.source_commit,
    availability: details.decision.rule,
    warmupSessions: null,
    summaryRef: details.summary_ref,
    historicalCostBps: details.decision.cost_bps,
    historicalPassed: details.decision.passed,
    historicalComparisons:
      Object.keys(comparisons).length > 0 ? comparisons : undefined,
  };
}

function evaluationRef(report: FactorEvaluationItem) {
  return boundReference(
    report,
    'study_run',
    report.factor_id + '/' + report.evaluation_id,
    report.version,
  );
}

function evaluationView(report: FactorEvaluationItem): FactorReport {
  return {
    evaluationId: report.evaluation_id,
    objectRef: evaluationRef(report),
    dataVersion: report.data_version,
    peerFactors: Array.isArray(report.peer_factors)
      ? report.peer_factors.map((peer) => ({
          id: peer.factor_id,
          version: peer.version,
          dataVersion: peer.data_version,
        }))
      : undefined,
    costBps: report.cost_bps,
    windows: report.windows.map(
      ({
        window,
        scored_coverage,
        factor_coverage,
        gross_information,
        net_information,
        redundancy,
        ic,
        quantiles,
        benchmark,
      }) => ({
        start: window.start,
        end: window.end,
        phase: window.phase,
        coverage: scored_coverage ?? null,
        factorCoverage: factor_coverage ?? null,
        grossInformation: gross_information
          ? {
              count: gross_information.count,
              mean: gross_information.mean ?? null,
              ratio: gross_information.ratio ?? null,
              sampleStd: gross_information.sample_std ?? null,
            }
          : undefined,
        netInformation: net_information
          ? {
              count: net_information.count,
              mean: net_information.mean ?? null,
              ratio: net_information.ratio ?? null,
              sampleStd: net_information.sample_std ?? null,
            }
          : undefined,
        redundancy:
          redundancy && Object.keys(redundancy).length > 0
            ? Object.fromEntries(
                Object.entries(redundancy).map(([peer, dist]) => [
                  peer,
                  {
                    count: dist.count,
                    mean: dist.mean ?? null,
                    ratio: dist.ratio ?? null,
                    sampleStd: dist.sample_std ?? null,
                  },
                ]),
              )
            : undefined,
        decay: Object.entries(ic).map(([sessions, point]) => ({
          sessions: Number(sessions),
          observations: point.count,
          rankIc: point.mean ?? null,
          icir: point.ratio ?? null,
        })),
        quantiles: quantiles.map((bucket, index) => ({
          name: `Q${index + 1}`,
          grossReturn: bucket.cumulative_gross_return ?? null,
          netReturn: bucket.cumulative_net_return ?? null,
          feeFraction: bucket.total_fee_fraction ?? null,
          turnover: bucket.total_turnover ?? null,
          periods: bucket.periods,
        })),
        benchmarkNetReturn: benchmark.cumulative_net_return ?? null,
      }),
    ),
  };
}

function requestView(request: BundleRequestView, bars?: string): RunRequest {
  const original = {
    start: text(request.start) ?? '',
    end: text(request.end) ?? '',
  };
  return {
    ...(runWindow(original) ?? original),
    datasetId: bars ?? '未提供',
    revision: revision({
      ...request.source,
      content_sha256: request.content_sha256,
    }),
  };
}

function summary(job: WebJob, request: BundleRequestView): RunSummary {
  const status = job.error === 'job_cancelled' ? 'cancelled' : job.status;
  return { id: job.id, status, request: requestView(request) };
}

function resultView(report: BacktestSummary): RunResult | null {
  const manifest = report.run_manifest;
  const result = report.strategy_report;
  if (!manifest || !result) return null;
  const data = object(manifest.data);
  const calendar = object(manifest.calendar);
  const costs = object(manifest.costs);
  const { account_type: accountKind } = object(manifest.account);
  const equity = object(result.equity);
  return {
    currency: report.currency,
    reviewAvailable: report.review_schema === backtestReviewSchema,
    finalEquity: decimal(equity[text(result.pnl_as_of) ?? '']),
    equity: Object.entries(equity)
      .filter(([session]) => sessionDate(session) !== undefined)
      .map(([session, value]) => ({ session, value: reportedDecimal(value) }))
      .sort((left, right) => left.session.localeCompare(right.session)),
    performance: performanceView(result.windows),
    windows: windowsView(result.windows),
    manifest: {
      planVersion: text(manifest.plan_version) ?? '未提供',
      engine: text(object(manifest.engine).id) ?? '未提供',
      snapshotSha256: text(data.snapshot_sha256) ?? '未提供',
      universe: text(data.universe_ref) ?? '未提供',
      calendar: text(calendar.id) ?? '未提供',
      timezone: text(calendar.timezone) ?? '未提供',
      warmupSessions: sessionCount(object(manifest.interval).warmup_sessions),
      priceBasis: text(data.price_basis) ?? '未提供',
      accountKind:
        accountKind === 'cash' || accountKind === 'margin'
          ? accountKind
          : undefined,
      commissionBps: decimal(costs.commission_bps),
      slippageBps: decimal(costs.slippage_bps),
    },
    ledger: (Array.isArray(result.fills) ? result.fills : []).map(
      (value: unknown) => {
        const fill = object(value);
        return {
          session: text(fill.fill_date) ?? '未提供',
          instrument: text(fill.instrument_id) ?? '未提供',
          fillNanos: text(fill.fill_ts),
          side: text(fill.side),
          quantity: decimal(fill.quantity),
          price: decimal(fill.price),
          fee: decimal(fill.commission),
        };
      },
    ),
  };
}

async function listRunPage(cursor?: string) {
  const page = await readBacktestPage(
    cursor,
    AbortSignal.timeout(10_000),
    true,
  );
  return {
    runs: page.items.flatMap((job) =>
      'source' in job.request ? [summary(job, job.request)] : [],
    ),
    next: page.next_cursor ?? undefined,
  };
}

export const webResearch: ResearchAdapter = {
  source: 'web',
  paper: paperStrategiesWeb,
  studies: studiesWeb,
  async listStrategies() {
    const items = await readPages(
      async (after) =>
        (await strategyVersions({ ...http(), query: { after, limit: 100 } }))
          .data,
    );
    return items.map((item) => ({
      ...revision(item),
      title: item.id,
      kind: 'backtest',
    }));
  },
  async compile(source): Promise<Compilation> {
    try {
      const { data } =
        source.kind === 'registered'
          ? await strategyVersion({ ...http(), path: source.selection })
          : await validateStrategy({
              ...http(),
              headers: await adminMutationHeaders(product),
              body: { format: 'yaml', content: source.content },
            });
      return { kind: 'compiled', plan: compilePlan(data) };
    } catch (error) {
      const diagnostic = validationDiagnostic(error);
      if (!diagnostic) throw error;
      return { kind: 'invalid', diagnostics: [diagnostic] };
    }
  },
  async register(content) {
    const { data } = await register({
      ...http(),
      headers: await adminMutationHeaders(product),
      body: { format: 'yaml', content },
    });
    return revision(data);
  },
  // W2b binds bundle replay inputs in finance at submission time.
  async listDatasets() {
    return [];
  },
  async listFactors() {
    const items = await readPages(
      async (after) =>
        (await factorList({ ...http(), query: { after, limit: 100 } })).data,
    );
    return items.map(factorView);
  },
  async factorReport({ id, version, studyDataVersion, evaluation }) {
    const matches = (r: FactorEvaluationItem) =>
      r.factor_id === id &&
      r.version === version &&
      !!r.evaluation_id.trim() &&
      !!r.data_version.trim() &&
      (studyDataVersion === undefined ||
        (r.data_version === studyDataVersion &&
          approvedAccess(r) &&
          r.peer_factors.every(approvedAccess)));
    let evaluationId: string;
    let reference: ObjectRefView | undefined;
    let dataVersion: string | undefined;
    if (evaluation) {
      const prefix = id + '/';
      if (
        !pinnedObject(evaluation) ||
        evaluation.kind !== 'study_run' ||
        evaluation.version !== version ||
        !evaluation.id.startsWith(prefix) ||
        evaluation.id.slice(prefix.length).includes('/')
      )
        throw new Error('Invalid evaluation reference');
      evaluationId = evaluation.id.slice(prefix.length);
      reference = evaluation;
    } else {
      const { data } = await factorEvaluations({
        ...http(),
        path: { id },
        query: { version, limit: 1 },
      });
      const first = data.items[0];
      if (!first) return null;
      if (!matches(first)) throw new Error('Mismatched factor evaluation');
      evaluationId = first.evaluation_id;
      dataVersion = first.data_version;
      reference = evaluationRef(first);
    }
    const { data: report } = await factorEvaluation({
      ...http(),
      path: { id, evaluation_id: evaluationId },
      query: { version },
    });
    if (
      !matches(report.item) ||
      report.item.evaluation_id !== evaluationId ||
      (dataVersion !== undefined && report.item.data_version !== dataVersion) ||
      (reference && !matchesReference(reference, evaluationRef(report.item)))
    )
      throw new Error('Mismatched factor detail');
    return evaluationView(report.item);
  },
  async listFactorEvaluations(
    { id, version, studyDataVersion, limit = 10, after },
    signal,
  ) {
    const requestSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(10_000)])
      : AbortSignal.timeout(10_000);
    const { data } = await factorEvaluations({
      ...privateOptions,
      signal: requestSignal,
      path: { id },
      query: { version, limit, ...(after ? { after } : {}) },
    });
    const matches = (r: FactorEvaluationItem) =>
      r.factor_id === id &&
      r.version === version &&
      !!r.evaluation_id.trim() &&
      !!r.data_version.trim() &&
      (studyDataVersion === undefined ||
        (r.data_version === studyDataVersion &&
          approvedAccess(r) &&
          r.peer_factors.every(approvedAccess)));
    const items: FactorEvaluationRound[] = data.items
      .filter(matches)
      .map((item) => ({
        evaluationId: item.evaluation_id,
        dataVersion: item.data_version,
        costBps: item.cost_bps,
        quantileCount: item.quantile_count,
        peerFactors: item.peer_factors.map(
          (peer) => `${peer.factor_id}@${peer.version}`,
        ),
        report: evaluationView(item),
      }));
    return {
      asOf: data.as_of ?? null,
      items,
      nextCursor: data.next_cursor ?? null,
    };
  },
  async factorScreener(
    selection,
    signal,
  ): Promise<FactorScreenerSnapshot | null> {
    const requestSignal = AbortSignal.any([
      signal,
      AbortSignal.timeout(10_000),
    ]);
    const items: FactorScreenerItem[] = [];
    const cursors = new Set<string>();
    let after: string | undefined;
    let asOf: string | undefined;
    let freshness: FactorScreenerSnapshot['freshness'] = 'unknown';
    do {
      try {
        const { data } = await factorScreener({
          ...privateOptions,
          signal: requestSignal,
          query: { after, limit: 100 },
        });
        if (asOf === undefined && data.as_of) asOf = data.as_of;
        freshness = data.freshness;
        items.push(...data.items);
        after = data.next_cursor ?? undefined;
        if (after !== undefined) {
          if (cursors.has(after)) throw new Error('Repeated screener cursor');
          cursors.add(after);
        }
      } catch (error) {
        if (error instanceof WebRequestError && error.status === 404) {
          return null;
        }
        throw error;
      }
    } while (after !== undefined);
    if (!items.length) return null;
    const matched = findFactorVersion(
      items,
      selection,
      (item) => item.object_ref,
    );
    if (!matched) return null;
    const leaderboard: FactorLeaderboardItem[] = [...items]
      .sort((left, right) => left.rank - right.rank)
      .map((item) => ({
        rank: item.rank,
        title: item.title,
        objectRef: {
          kind: item.object_ref.kind,
          id: item.object_ref.id,
          version: item.object_ref.version,
          digest: item.object_ref.digest,
        },
        reviewState: item.review_state,
        tradable: item.tradable,
        studyDigest: item.study_digest,
        rankIc: item.rank_ic,
        icir: item.icir,
        netReturn: item.net_return,
        grossReturn: item.gross_return ?? null,
        turnover: item.turnover,
        maxPairwiseCorr: item.max_pairwise_corr ?? null,
        coverageRatio: item.coverage_ratio ?? null,
        datasetWindow: {
          asOf: item.dataset_window.as_of,
          barFrequency: item.dataset_window.bar_frequency,
          start: item.dataset_window.start,
          end: item.dataset_window.end,
          datasetRef: item.dataset_window.dataset_ref
            ? {
                kind: item.dataset_window.dataset_ref.kind,
                id: item.dataset_window.dataset_ref.id,
                version: item.dataset_window.dataset_ref.version,
                digest: item.dataset_window.dataset_ref.digest,
              }
            : null,
        },
        applicabilityBounds: {
          assetScope: item.applicability_bounds.asset_scope,
          horizonBars: item.applicability_bounds.horizon_bars,
          universeId: item.applicability_bounds.universe_id,
          minLiquidityNotional:
            item.applicability_bounds.min_liquidity_notional ?? null,
          maxCapacityNotional:
            item.applicability_bounds.max_capacity_notional ?? null,
          regimeNotes: item.applicability_bounds.regime_notes ?? [],
        },
      }));
    const universes = (matched.universes ?? []).map((universe) => ({
      id: universe.id,
      label: universe.label,
      tradedValueCurrency: universe.traded_value_currency ?? null,
      rows: universe.rows.map((row) => ({
        rank: row.rank,
        instrument: row.instrument,
        value: row.value ?? null,
        percentile: row.percentile ?? null,
        return5dPercent: row.return_5d_percent ?? null,
        return20dPercent: row.return_20d_percent ?? null,
        tradedValue: row.traded_value ?? null,
        freshness: row.freshness,
      })),
    }));
    return {
      asOf: asOf ?? matched.dataset_window.as_of ?? '',
      freshness,
      universes,
      leaderboard,
    };
  },
  async listRuns() {
    return (await listRunPage()).runs;
  },
  listRunPage,
  async run(id): Promise<RunDetail | null> {
    if (!isJobId(id)) return null;
    try {
      const job = await readBacktestJob(id, AbortSignal.timeout(10_000), true);
      if (!('source' in job.request)) return null;
      const value = summary(job, job.request);
      switch (value.status) {
        case 'succeeded':
          return {
            ...value,
            status: value.status,
            request: requestView(
              job.request,
              text(object(job.summary?.run_manifest?.data).bars_ref),
            ),
            result: job.summary ? resultView(job.summary) : null,
          };
        case 'cancelled':
        case 'failed':
        case 'timed_out':
          return {
            ...value,
            status: value.status,
            message: job.error ?? '作业未成功完成。',
          };
        default:
          return { ...value, status: value.status };
      }
    } catch (error) {
      if (
        error instanceof WebRequestError &&
        error.status === 404 &&
        error.code === 'job_not_found'
      )
        return null;
      throw error;
    }
  },
  async submit({ revision: { id, version }, start, end }, key) {
    const window = runWindow({ start, end });
    if (!window) throw new OperationError('invalid');
    const headers = await adminMutationHeaders('backtest_submission');
    return submitBacktest(
      {
        strategy: 'StrategyBundle',
        source: { kind: 'registered', id, version },
        start: window.start + 'T00:00:00Z',
        end: window.end + 'T00:00:00Z',
      },
      key,
      headers,
    );
  },
  async byKey(key) {
    try {
      const { id } = await lookupBacktest(key);
      return { kind: 'found', id };
    } catch (error) {
      if (
        error instanceof WebRequestError &&
        error.status === 404 &&
        error.code === 'job_not_found'
      )
        return { kind: 'missing' };
      throw error;
    }
  },
  async workerStatus(signal) {
    const status = await readBacktestWorkerStatus({ signal });
    return {
      asOf: status.as_of,
      queuePresent: status.queue_present,
      queued: status.queued,
      running: status.running,
      leasedRunning: status.leased_running,
      unleasedRunning: status.unleased_running,
    };
  },
  async cancelRun(id) {
    const job = await cancelBacktestJob(id);
    if (!('source' in job.request)) {
      throw new OperationError('invalid');
    }
    return summary(job, job.request);
  },
};
