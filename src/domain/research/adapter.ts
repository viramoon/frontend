import type { ObjectRefView } from './lineage';
import type { CorrelationReader } from './correlations';
import type { HistogramBin } from './readings';

// View models shared by the web adapter and the synthetic research screens.
export type Version = { id: string; version: string };
// Published ObjectRefs use slash paths while some factor catalogs use dots.
export const normalizeFactorId = (id: string) => id.replaceAll('.', '/');

export function findFactorVersion<T>(
  items: readonly T[],
  selection: Version,
  refOf: (item: T) => Version,
) {
  const candidates = items.filter((item) => {
    const ref = refOf(item);
    return (
      ref.version === selection.version &&
      normalizeFactorId(ref.id) === normalizeFactorId(selection.id)
    );
  });
  const exact = candidates.filter((item) => refOf(item).id === selection.id);
  const matches = exact.length ? exact : candidates;
  return matches.length === 1 ? matches[0] : undefined;
}

export type Revision = Version & { contentSha256: string };
export type DecimalText = string;

type StrategyVersion = Version & { title: string };
export type Strategy = StrategyVersion &
  (
    | { kind: 'backtest'; contentSha256?: string }
    | { kind: 'research_only'; definition: string; conclusion: string }
  );

export type StrategyCandidate = {
  instrument: string;
  signal: 'entry' | 'hold';
  score: DecimalText | null;
  targetWeight: DecimalText | null;
};

export type StrategyCandidateReading =
  | { state: 'unpublished' }
  | {
      state: 'published';
      asOf: string;
      freshness: 'current' | 'stale' | 'unknown';
      candidates: readonly StrategyCandidate[];
    };

export type StrategySource =
  | { kind: 'registered'; selection: Version }
  | { kind: 'yaml'; content: string };

export type Diagnostic = {
  code: string;
  message: string;
  path?: string;
  location?: { line: number; column: number };
};

export type ConflictRulesView = {
  decisionSnapshot: string;
  duplicateIntents: string;
  equalPriority: string;
  missingInput: string;
  onEntryExitCollision: string;
  onMissingExecutionPrice: string;
  phaseOrder: readonly string[];
  positionChangeOrder: readonly string[];
  priority: string;
  sameSessionReentry: boolean;
  sleeveAccounting: string;
  targetConstraintsOrder: readonly string[];
  wholeLotRemainderOrder: readonly string[];
};

export type CompiledPipelineNodeView = {
  stage: 'factor' | 'module';
  localId: string;
  component: string;
  kind: string;
  dependsOn: readonly string[];
  warmupSessions: number;
  availableAt: string;
  output: string | null;
};

export type CompiledInputSpecView = {
  bars: {
    id: string;
    asset: string;
    timeframe: string;
    priceBasis: string;
    availableAt: string;
  };
  universe: {
    id: string;
    asset: string;
    pointInTime: boolean;
    availableAt: string;
  };
};

export type CompiledPlan = {
  revision: Revision;
  title: string;
  planVersion: string;
  engine: string;
  executionModel?: string;
  sourceSha256?: string;
  conflictRules?: ConflictRulesView;
  inputSpec?: CompiledInputSpecView;
  pipelineNodes?: readonly CompiledPipelineNodeView[];
  bars: string;
  universe: string;
  calendar: string;
  warmupSessions: number | '未提供';
  timing: string;
  dependencies: { name: string; ref: string }[];
  sleeves: { recipe: string; budgetWeight: DecimalText; priority: number }[];
  cash: DecimalText;
  currency: string;
  commissionBps: DecimalText;
  slippageBps: DecimalText;
};

export type Compilation =
  | { kind: 'compiled'; plan: CompiledPlan }
  | { kind: 'invalid'; diagnostics: Diagnostic[] };

export type DateWindow = { start: string; end: string };
export type Dataset = {
  id: string;
  title: string;
  bars: string;
  universe: string;
  windows: DateWindow[];
};

export type SharpeComparisonView = {
  mainSharpe: DecimalText | null;
  staticSharpe: DecimalText | null;
  difference: DecimalText | null;
  outperformance: boolean | null;
  flip: boolean | null;
};

export type FactorStateKind =
  | 'research_only'
  | 'research'
  | 'out_of_sample_validation'
  | 'observe_only'
  | 'backtest_selectable';

export type FactorGovernanceStepView = {
  previous: FactorStateKind;
  current: FactorStateKind;
  reason: string;
  evidenceRef: string | null;
};

export type FactorParameterView = {
  kind: string;
  value: string | boolean;
};

export type FactorAccessView = {
  license: string;
  recordLocal: boolean;
  deriveNonDisplay: boolean;
  redistribute: boolean;
};

export type Factor = Version & {
  objectRef?: ObjectRefView;
  approvalHorizon?: number | 'default';
  studyReports?: string[];
  title: string;
  definition: string;
  dataVersion: string;
  availability: string;
  warmupSessions: number | string | null;
  assetScope?: readonly string[];
  unit?: string;
  missingPolicy?: string;
  parameters?: Readonly<Record<string, FactorParameterView>>;
  governanceHistory?: readonly FactorGovernanceStepView[];
  selectableForBacktest?: boolean;
  tradable?: boolean;
  access?: FactorAccessView;
  summaryRef?: string;
  historicalCostBps?: DecimalText;
  historicalPassed?: boolean;
  historicalComparisons?: Readonly<Record<string, SharpeComparisonView>>;
  state: FactorStateKind;
};

type FactorFreshness = 'fresh' | 'stale' | 'unknown';

export type FactorRankRow = {
  rank: number;
  instrument: string;
  value: DecimalText | null;
  percentile: DecimalText | null;
  return5dPercent: DecimalText | null;
  return20dPercent: DecimalText | null;
  tradedValue: DecimalText | null;
  freshness: FactorFreshness;
};

export type FactorUniverseRanks = {
  id: string;
  label: string;
  tradedValueCurrency: string | null;
  rows: readonly FactorRankRow[];
  histogramBins?: readonly HistogramBin[];
};

export type FactorLeaderboardItem = {
  rank: number;
  title: string;
  objectRef: {
    kind: string;
    id: string;
    version: string;
    digest: string;
  };
  reviewState: string;
  tradable: boolean;
  studyDigest: string;
  rankIc: DecimalText;
  icir: DecimalText;
  netReturn: DecimalText;
  grossReturn: DecimalText | null;
  turnover: DecimalText;
  maxPairwiseCorr: DecimalText | null;
  coverageRatio: DecimalText | null;
  datasetWindow: {
    asOf: string;
    barFrequency: string;
    start: string;
    end: string;
    datasetRef?: {
      kind: string;
      id: string;
      version: string;
      digest: string;
    } | null;
  };
  applicabilityBounds: {
    assetScope: readonly string[];
    horizonBars: number;
    universeId: string;
    minLiquidityNotional: DecimalText | null;
    maxCapacityNotional: DecimalText | null;
    regimeNotes: readonly string[];
  };
};

export type FactorPublication = {
  objectRef: ObjectRefView;
  studyDigest: string;
  asOf: string;
};

export type FactorScreenerSnapshot = {
  publication?: FactorPublication;
  asOf: string;
  freshness: FactorFreshness;
  universes: readonly FactorUniverseRanks[];
  leaderboard?: readonly FactorLeaderboardItem[];
};

export type FactorDistributionView = {
  count: number;
  mean: DecimalText | null;
  ratio: DecimalText | null;
  sampleStd?: DecimalText | null;
};

export type FactorPeerView = {
  id: string;
  version: string;
  dataVersion: string;
};

export type FactorReport = {
  objectRef?: ObjectRefView;
  evaluationId?: string;
  dataVersion?: string;
  peerFactors?: readonly FactorPeerView[];
  costBps: DecimalText;
  windows: (DateWindow & {
    phase: 'train' | 'validation' | 'out_of_sample';
    rollingIcSeries?: readonly {
      date: string;
      horizon: number;
      ic: DecimalText;
    }[];
    quantileEquitySeries?: readonly {
      date: string;
      quantile: number;
      equity: DecimalText;
    }[];
    seriesTruncated?: boolean;
    coverage: DecimalText | null;
    factorCoverage?: DecimalText | null;
    scored?: number;
    eligible?: number;
    grossInformation?: FactorDistributionView;
    netInformation?: FactorDistributionView;
    redundancy?: Readonly<Record<string, FactorDistributionView>>;
    decay: {
      sessions: number;
      observations: number;
      rankIc: DecimalText | null;
      icir: DecimalText | null;
    }[];
    quantiles: {
      name: string;
      grossReturn: DecimalText | null;
      netReturn: DecimalText | null;
      feeFraction?: DecimalText | null;
      turnover: DecimalText | null;
      periods?: number;
    }[];
    benchmarkNetReturn: DecimalText | null;
  })[];
};

export type FactorEvaluationRound = {
  evaluationId: string;
  dataVersion: string;
  costBps: DecimalText;
  quantileCount: number;
  peerFactors: readonly string[];
  report: FactorReport;
};

// Only immutable references are needed to recover a submission after a reload.
export type RunRequest = DateWindow & { revision: Revision; datasetId: string };
export type RunStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'timed_out'
  | 'cancelled';
export type RunSummary = {
  id: string;
  request: RunRequest;
  status: RunStatus;
};

export type RunPerformance = {
  start?: string;
  end?: string;
  riskFree?: string;
  returnPct?: DecimalText | null;
  cagr?: DecimalText | null;
  volatility?: DecimalText | null;
  sharpe: DecimalText | null;
  maxDrawdown: DecimalText | null;
  turnover: DecimalText | null;
};

export type RunWindowSummary = {
  window: string;
  coverage: string;
  start?: string;
  end?: string;
  riskFree?: string;
  returnPct: DecimalText | null;
  cagr: DecimalText | null;
  volatility: DecimalText | null;
  sharpe: DecimalText | null;
  maxDrawdown: DecimalText | null;
  turnover: DecimalText | null;
};

export type RunResult = {
  manifest: {
    planVersion: string;
    engine: string;
    snapshotSha256: string;
    universe: string;
    calendar: string;
    timezone: string;
    warmupSessions: number | '未提供';
    priceBasis: string;
    accountKind?: 'cash' | 'margin';
    commissionBps: DecimalText;
    slippageBps: DecimalText;
  };
  currency: string;
  finalEquity: DecimalText;
  equity: readonly { session: string; value: DecimalText | null }[];
  reviewAvailable?: boolean;
  benchmark?: { title: string; finalEquity: DecimalText };
  performance?: RunPerformance;
  windows?: readonly RunWindowSummary[];
  ledger: {
    session: string;
    instrument: string;
    fillNanos?: string;
    recipe?: string;
    side?: string;
    quantity: DecimalText;
    price: DecimalText;
    fee: DecimalText;
    cashAfter?: DecimalText;
  }[];
};

export type RunDetail = RunSummary &
  (
    | { status: 'queued' | 'running' }
    | { status: 'failed' | 'timed_out' | 'cancelled'; message: string }
    | { status: 'succeeded'; result: RunResult | null }
  );

export type RunLookup = { kind: 'found'; id: string } | { kind: 'missing' };

type StrategyExampleFile = { filename: string; yaml: string };

export type BacktestWorkerStatusView = {
  asOf: string;
  queuePresent: boolean;
  queued: number;
  running: number;
  leasedRunning: number;
  unleasedRunning: number;
};

export interface ResearchAdapter {
  readonly paper?: import('./paper').PaperLibrary;
  readonly studies?: import('./studies').StudyLibrary;
  readonly source: 'fixture' | 'web';
  readonly examples?: {
    forVersion(selection: Version): StrategyExampleFile | undefined;
    invalidYaml: StrategyExampleFile;
  };
  listStrategies(): Promise<Strategy[]>;
  latestCandidates?(
    selection: Version,
    signal: AbortSignal,
  ): Promise<StrategyCandidateReading>;
  compile(source: StrategySource): Promise<Compilation>;
  register?(content: string): Promise<Revision>;
  listDatasets(
    input: Pick<CompiledPlan, 'bars' | 'universe'>,
  ): Promise<Dataset[]>;
  listFactors(signal?: AbortSignal): Promise<Factor[]>;
  factorCorrelations?: CorrelationReader;
  factorReport(
    selection: Version & {
      studyDataVersion?: string;
      evaluation?: ObjectRefView;
    },
    signal?: AbortSignal,
  ): Promise<FactorReport | null>;
  listFactorEvaluations?(
    selection: Version & {
      studyDataVersion?: string;
      limit?: number;
      after?: string;
    },
    signal?: AbortSignal,
  ): Promise<{
    asOf: string | null;
    items: readonly FactorEvaluationRound[];
    nextCursor: string | null;
  }>;
  factorUniverse?(
    publication: FactorPublication,
    universe: FactorUniverseRanks,
    signal: AbortSignal,
  ): Promise<FactorUniverseRanks | null>;
  // null opens the published ranking without a catalog selection.
  factorScreener?(
    selection: Version | ObjectRefView | null,
    signal: AbortSignal,
  ): Promise<FactorScreenerSnapshot | null>;
  listRuns(): Promise<RunSummary[]>;
  listRunPage?(cursor?: string): Promise<{ runs: RunSummary[]; next?: string }>;
  run(id: string): Promise<RunDetail | null>;
  submit(request: RunRequest, key: string): Promise<{ id: string }>;
  byKey(key: string): Promise<RunLookup>;
  workerStatus?(signal?: AbortSignal): Promise<BacktestWorkerStatusView>;
  cancelRun?(id: string): Promise<RunSummary>;
}

// Only the local adapter can resolve queries while the browser is offline.
export function researchNetworkMode(source: ResearchAdapter['source']) {
  return source === 'fixture' ? 'always' : 'online';
}

export function researchHref(path: string, search: URLSearchParams) {
  if (search.get('research') !== 'replay') return path;
  return path + (path.includes('?') ? '&' : '?') + 'research=replay';
}
