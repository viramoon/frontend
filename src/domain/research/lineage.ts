import type { PlanBinding } from './studyRuntime';
import type { GapSpan } from '../gapSpans';
// Pure domain models and exact-version ObjectRef routing helpers for cross-page research lineage.

export type ObjectRefView = {
  kind: string;
  id: string;
  version: string;
  digest: string;
};

export type ResearchPageTarget =
  | 'library'
  | 'factors'
  | 'strategies'
  | 'backtests';

export const objectKindLabels: Record<string, string> = {
  dataset_bars: 'K 线数据集',
  dataset_options: '期权数据集',
  dataset_macro: '宏观与事件数据集',
  library_card: '研究卡',
  library_source: '研究原件',
  factor_definition: '因子定义',
  factor_panel: '因子截面面板',
  factor_corr_matrix: '因子相关性矩阵',
  study_plan: '研究计划',
  study_run: '研究执行记录',
  model_artifact: '模型权重产物',
  strategy_template: '策略模板',
  strategy_binding: '策略绑定配置',
  paper_strategy: 'Paper 分钟策略',
  backtest_report: '回测报告',
};

export const categoryLabels: Record<string, string> = {
  bars: 'K 线行情',
  options: '期权行情',
  macro: '宏观与财报',
  library: '研究资料',
  factors: '因子',
  studies: '研究计划',
  strategies: '策略与回测',
};

export const reviewStateLabels: Record<string, string> = {
  draft: '草稿',
  awaiting_data: '等待数据',
  research_only: '研究专用',
  research: '研究中',
  out_of_sample_validation: '样本外验证',
  observe_only: '仅观察',
  candidate: '候选待审',
  approved: '已批准',
  backtest_selectable: '可用于配置回测',
  rejected: '已拒绝',
  archived: '已归档',
  revoked: '已吊销',
};

export const qualityStatusLabels: Record<string, string> = {
  verified: '已核验',
  provisional: '临时待复核',
  degraded: '存在缺口降级',
  blocked: '阻断',
  synthetic: '合成输入',
  unknown: '待核对',
};

export const relationLabels: Record<string, string> = {
  depends_on: '上游依赖',
  derived_from: '衍生自',
  evaluated_by: '验证于',
  consumed_by: '下游消费方',
  emits: '产出对象',
};

export const gapClassLabels: Record<string, string> = {
  settled_sparse: '已复核无成交稀疏日',
  retryable_gap: '待重试缺口',
  retry: '待重试缺口',
  blocked_entitlement: '权限受阻缺口',
  blocked: '阻断缺口',
  missing_minutes: '分钟缺报',
  partial: '部分返回',
  unplanned: '未排程',
  none: '无缺口',
};

export const verificationModeLabels: Record<string, string> = {
  seeded_cpu_spotcheck: '固定种子 CPU 抽检核验',
  full_cpu_replay: '全量 CPU 精确复算',
  equivalence_bound: '误差界等价性核验',
  hardware_verified: '真实硬件核验',
  simulated_verification: '合成模拟核验',
  cpu_exact: 'CPU 精确执行',
};

export const capacityStateLabels: Record<string, string> = {
  current: '近期观测',
  stale: '状态已过期',
  unconfigured: '无算力快照',
  invalid: '状态校验失败',
};

export const dispatcherStatusLabels: Record<string, string> = {
  unconfigured: '未配置或未上报',
  waiting: '等待中',
  starting: '启动中',
  running: '运行中',
  recovering: '恢复中',
  attention: '需处理',
  retrying: '等待重试',
  disabled: '未启用',
};

export const nodeStateLabels: Record<string, string> = {
  offline: '离线',
  waiting_grant: '等待授权',
  ready_idle: '空闲就绪',
  running: '计算中',
  degraded: '降级运行',
  error: '异常',
};

export type LicenseSummaryView = {
  licenseId: string;
  deriveAllowed: boolean;
  displayAllowed: boolean;
  crossDevice: boolean;
  hostedColab: boolean;
  expiresAtNs?: number | null;
  revoked: boolean;
  revokedReason: string | null;
};

export type CatalogFilterParams = {
  kind?: string;
  instrument?: string;
  topic?: string;
  qualityStatus?: string;
  reviewState?: string;
  visibilityPartition?: string;
};

export type ArtifactMetadataView = {
  title: string | null;
  hypothesis: string | null;
  formulaDag: {
    expression: string;
    operators: readonly string[];
    lookbackBars: number;
    nodeCount: number;
    dagDigest: string | null;
  } | null;
  parameters: Readonly<Record<string, string>>;
  sourceReference: {
    sourceKind: string;
    sourceRef: string;
    section: string | null;
    tab: string | null;
    cellRange: string | null;
    revision: string | null;
  } | null;
  sampleInterval: {
    startNs: number;
    endNs: number;
    frequency: string;
    barCount: number | null;
    calendar: string | null;
  } | null;
  gapSpans?: readonly GapSpan[];
  dataGaps: readonly {
    gapClass: string;
    count: number;
    affectedInstruments: readonly string[];
    note: string | null;
  }[];
  validationAndHoldout: {
    validationPassed: boolean;
    verificationMode: string;
    primaryMetric: string | null;
    validationScore: string | null;
    deflatedScore: string | null;
    holdoutRevealed: boolean;
    holdoutRevealCount: number;
    holdoutRevealedAt: string | null;
    holdoutScore: string | null;
  } | null;
  correlationBlocks: {
    factorCount: number;
    method: string;
    populatedTiles: number;
    tileSize: number;
    maxAbsCorr: string | null;
    meanAbsCorr: string | null;
  } | null;
  combinationWeights: Readonly<Record<string, string>>;
  applicabilityLimits: readonly string[];
};

export type CatalogItemView = {
  objectRef: ObjectRefView;
  category: string;
  canonicalUri: string;
  source: string;
  createdAtNs: number;
  asOfNs: number;
  windowStartNs: number | null;
  windowEndNs: number | null;
  qualityStatus: string;
  reviewState: string;
  visibilityPartition: string;
  instruments: readonly string[];
  topics: readonly string[];
  license: LicenseSummaryView;
  dependencies: readonly ObjectRefView[];
  outputs: readonly ObjectRefView[];
  consumers: readonly ObjectRefView[];
  legacyAliases: readonly string[];
  metadata: ArtifactMetadataView | null;
};

export type LineageNeighborView = {
  objectRef: ObjectRefView;
  relation: string;
  distance: number;
  taintedLicense: boolean;
  visibilityPartition?: string;
  displayAllowed?: boolean;
  primaryMetric?: string | null;
  validationScore?: string | null;
  deflatedScore?: string | null;
  gapCount?: number | null;
  combinationWeight?: string | null;
  category: string | null;
  reviewState: string | null;
  qualityStatus: string | null;
  title: string | null;
};

export type LineageEdgeView = {
  edgeType: string;
  from: ObjectRefView;
  to: ObjectRefView;
};

export type LineageSnapshotView = {
  schemaVersion: string;
  lineageDigest: string | null;
  root: CatalogItemView;
  forwardDependencies: readonly LineageNeighborView[];
  reverseConsumers: readonly LineageNeighborView[];
  edges: readonly LineageEdgeView[];
  totalEdges: number;
  integrity: {
    danglingRefsCount: number;
    hasCycles: boolean;
    holdoutLeakDetected: boolean;
    licenseTainted: boolean;
  };
};

export type LibrarySummaryView = {
  version: number;
  asOf: string;
  publishedAt: string;
  validUntil: string | null;
  staleReason: string | null;
  documentCount: number;
  tableCount: number;
  cardCount: number;
  sourceCount: number;
  documents: readonly {
    id: string;
    kind: string;
    title: string;
    sectionCount: number;
    sourceUrl: string;
  }[];
  tables: readonly {
    id: string;
    kind: string;
    title: string;
    rowCount: number;
    columns: readonly string[];
    description: string;
    sourceUrl: string;
  }[];
  cards: readonly {
    researchId: string;
    version: number;
    template: string;
    hypothesis: string;
    cardDigest: string;
    studyReady: boolean;
    documents: readonly string[];
    tables: readonly string[];
  }[];
  sources: readonly {
    entryId: string;
    locator: string;
    revision: string;
    digest: string;
    role: string;
  }[];
};

export type SurfacePoint = {
  listingRoot: string;
  contractId: string;
  expiry: string;
  strike: string;
  right: string;
  iv: string;
};

export type OptionOverlayView = {
  listingRoot: string;
  underlyingId: string | null;
  assetClass: string | null;
  referenceSource: string | null;
  referenceAvailableNs: number | null;
  missingReason: string | null;
  terms: readonly SurfacePoint[];
  smile: readonly SurfacePoint[];
  symbol: string;
  sessionDate: string;
  barMinute: number;
  barOpenNs: number;
  barCloseNs: number;
  underlyingBar: {
    minute: number;
    open: string;
    high: string;
    low: string;
    close: string;
    volume: string | null;
    gapClass: string;
  } | null;
  activitySummary: {
    totalVolume: string;
    callVolume: string;
    putVolume: string;
    callPremium: string | null;
    putPremium: string | null;
    knownPremium: string | null;
    priced: string | null;
    unpriced: string | null;
    amountReason: string | null;
    netSignedVolume: string;
    putCallVolumeRatio: string | null;
    totalVisibleOi: string;
    visibleCallOi: string;
    visiblePutOi: string;
    putCallOiRatio: string | null;
    visibleContracts: number;
    excludedFutureQuotes: number;
    excludedFutureOi: number;
  };
  skewSummary: {
    referenceSpot: string | null;
    atmIv: string | null;
    put25dProxyIv: string | null;
    call25dProxyIv: string | null;
    putCallIvSkew: string | null;
  };
  termStructure?: readonly {
    contractId?: string;
    expiry: string;
    atmStrike: string;
    atmIv: string;
  }[];
  smilePoints?: readonly {
    contractId?: string;
    expiry: string;
    strike: string;
    right: string;
    iv: string;
  }[];
  chain: readonly {
    listingRoot: string;
    contractId: string | null;
    specVersion: string | null;
    unpriced: string | null;
    knownPremium: string | null;
    amountReason: string | null;
    expiry: string;
    strike: string;
    right: string;
    bid: string | null;
    ask: string | null;
    mid: string | null;
    lastTradePrice: string | null;
    cumulativeVolume: string;
    tradeCount: number;
    visibleOi: string | null;
    iv: string | null;
    gamma: string | null;
  }[];
};

export type ResearchCapacityView = {
  state: string;
  observedAt: string | null;
  dispatcher: {
    activePlans?: readonly PlanBinding[];
    status: string;
    activeColabSessions: number;
    maxColabSessions: number;
    remainingDailyCu: string | null;
    lowCuAlert: boolean;
    availableTiers: readonly string[];
    lastOrphanReapAt: string | null;
    reapedOrphans: number;
    onlineResearchNodes: number;
  };
  nodes: readonly {
    activePlans?: readonly PlanBinding[];
    nodeId: string;
    state: string;
    gpuTier: string;
    gpuModel: string | null;
    vramMb: number;
    freeVramMb: number | null;
    cudaVersion: string | null;
    verificationMode: string;
    verifiedAt: string;
    expiresAt: string | null;
  }[];
};

export function validObjectId(id: string) {
  const parts = id.split('/');
  return (
    id.length <= 255 &&
    parts.length <= 8 &&
    parts.every((part) => /^[a-z0-9][a-z0-9_.-]{0,63}$/.test(part))
  );
}

// A published reference is immutable. In particular, an old URL without
// a digest is not sufficient to request a correlation block.
export function pinnedObject(ref: unknown): ref is ObjectRefView {
  if (
    !ref ||
    typeof ref !== 'object' ||
    !('id' in ref) ||
    !('kind' in ref) ||
    !('version' in ref) ||
    !('digest' in ref) ||
    typeof ref.id !== 'string' ||
    typeof ref.kind !== 'string' ||
    !Object.hasOwn(objectKindLabels, ref.kind) ||
    typeof ref.digest !== 'string' ||
    !/^sha256:[a-f0-9]{64}$/.test(ref.digest) ||
    typeof ref.version !== 'string' ||
    /latest/i.test(ref.version) ||
    !validObjectId(ref.id)
  )
    return false;
  const version = ref.version;
  if (/^[1-9]\d{0,9}$/.test(version)) return BigInt(version) <= 2147483647n;
  if (/^(?:rev-|r|v)[1-9]\d{0,17}(?:\.\d+){0,2}$/.test(version)) return true;
  return (
    version !== '0.0.0' &&
    /^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}(?:-[a-z0-9][a-z0-9.-]{0,31})?$/.test(
      version,
    )
  );
}

export function sameObjectRef(a: ObjectRefView, b: ObjectRefView) {
  return (
    a.kind === b.kind &&
    a.id === b.id &&
    a.version === b.version &&
    a.digest === b.digest
  );
}

// An absent legacy reference is allowed. A present but inconsistent
// reference must never silently fall back to an unpinned identity.
export function boundReference(
  record: object,
  kind: string,
  id: string,
  version: string,
  digest?: string,
) {
  if (!('object_ref' in record)) return undefined;
  const ref = record.object_ref;
  if (
    !pinnedObject(ref) ||
    ref.kind !== kind ||
    ref.id !== id ||
    ref.version !== version ||
    (digest !== undefined && ref.digest !== lineageDigest(digest))
  )
    throw new Error('Invalid embedded object reference');
  return ref;
}

export function matchesReference(
  request: ObjectRefView | null,
  source: ObjectRefView | undefined,
) {
  return (
    !!request &&
    !!source &&
    pinnedObject(source) &&
    sameObjectRef(
      {
        ...request,
        digest: request.digest ? lineageDigest(request.digest) : source.digest,
      },
      source,
    )
  );
}

export function setObjectRef(params: URLSearchParams, ref: ObjectRefView) {
  params.set('ref_kind', ref.kind);
  params.set('ref_id', ref.id);
  params.set('ref_version', ref.version);
  if (ref.digest) params.set('ref_digest', ref.digest);
}

export function formatObjectRefShort(ref: ObjectRefView) {
  const shortDigest = ref.digest.startsWith('sha256:')
    ? ref.digest.slice(7, 19)
    : ref.digest.slice(0, 12);
  return `${ref.kind}:${ref.id}@${ref.version}#${shortDigest}`;
}

export function defaultTargetForKind(kind: string): ResearchPageTarget {
  switch (kind) {
    case 'library_card':
    case 'library_source':
      return 'library';
    case 'factor_definition':
    case 'factor_panel':
    case 'factor_corr_matrix':
      return 'factors';
    case 'backtest_report':
    case 'dataset_bars':
    case 'dataset_options':
    case 'dataset_macro':
      return 'backtests';
    default:
      return 'strategies';
  }
}

export function objectRefHref(
  ref: ObjectRefView,
  target: ResearchPageTarget = defaultTargetForKind(ref.kind),
  options?: { replay?: boolean },
) {
  const params = new URLSearchParams();
  if (
    target === 'strategies' &&
    (ref.kind === 'study_plan' ||
      ref.kind === 'study_run' ||
      ref.kind === 'model_artifact')
  ) {
    params.set('library', 'studies');
  } else if (
    target === 'strategies' &&
    (ref.kind === 'paper_strategy' ||
      ref.id.startsWith('paper:') ||
      ref.id.startsWith('paper/'))
  ) {
    params.set('library', 'paper');
  }
  if (target === 'backtests') {
    params.set('view', 'strategy');
  }
  if (options?.replay) {
    params.set('research', 'replay');
  }
  setObjectRef(params, ref);
  if (target === 'factors' && ref.kind === 'factor_panel' && !options?.replay)
    params.set('view', 'screener');
  const basePath =
    target === 'library'
      ? '/research-library'
      : target === 'factors'
        ? '/factors'
        : target === 'backtests'
          ? '/backtests'
          : '/strategies';
  return `${basePath}?${params.toString()}`;
}

const refFields = ['ref_kind', 'ref_id', 'ref_version', 'ref_digest'];

// Only a page opened without a reference may default to its first record.
// A partial or ambiguous reference is a failed lookup, not an empty request.
export function requestedObjectRef(
  params: URLSearchParams,
): ObjectRefView | null | undefined {
  if (!refFields.some((name) => params.has(name))) return undefined;
  return parseObjectRefParams(params);
}

export function matchesObjectDigest(expected: string, actual: string) {
  return !expected || expected.replace(/^sha256:/i, '') === actual;
}

export function parseObjectRefParams(
  params: URLSearchParams,
): ObjectRefView | null {
  const kind = params.get('ref_kind')?.trim() ?? '';
  const id = params.get('ref_id')?.trim() ?? '';
  const version = params.get('ref_version')?.trim() ?? '';
  const digest = params.get('ref_digest')?.trim() ?? '';
  if (!kind || !id || !version || (params.has('ref_digest') && !digest))
    return null;
  if (refFields.some((name) => params.getAll(name).length > 1)) return null;
  return { kind, id, version, digest };
}

export function parseDependencyObjectRef(rawRef: string): ObjectRefView | null {
  const trimmed = rawRef.trim();
  if (!trimmed) return null;
  // Full canonical form: kind:id@version#digest
  const canonicalMatch =
    /^([a-z0-9_]+):([^@#\s]+)@([^#\s]+)(?:#([^\s]+))?$/i.exec(trimmed);
  if (canonicalMatch) {
    const [, kind, id, version, digest = ''] = canonicalMatch;
    return { kind, id, version, digest };
  }
  // Component or factor form: factor.close_return@1.0.0 or alpha/mom_20d@1.0.0
  const atMatch = /^([^@\s]+)@([^\s#]+)(?:#([^\s]+))?$/.exec(trimmed);
  if (!atMatch) return null;
  const [, id, version, digest = ''] = atMatch;
  const isFactorLike =
    id.startsWith('factor.') ||
    id.startsWith('factor/') ||
    id.startsWith('alpha/') ||
    id.startsWith('indicator.');
  return {
    kind: isFactorLike ? 'factor_definition' : 'strategy_template',
    id,
    version,
    digest,
  };
}

export type ParsedStrategyVersionRef = {
  id: string;
  version: string;
  digest: string;
  isPaper: boolean;
};

export function parseStrategyRefString(
  rawRef: string,
  digest?: string | null,
): ParsedStrategyVersionRef | null {
  const trimmed = rawRef.trim();
  if (!trimmed) return null;
  const withoutKind = trimmed.replace(
    /^(?:strategy_template|strategy_binding):/i,
    '',
  );
  const atIndex = withoutKind.lastIndexOf('@');
  const rawId = atIndex > 0 ? withoutKind.slice(0, atIndex) : withoutKind;
  const rawVersion = atIndex > 0 ? withoutKind.slice(atIndex + 1) : 'v1';
  const isPaper =
    /^paper[:/_-]/i.test(rawId) || trimmed.toLowerCase().startsWith('paper:');
  const cleanId = rawId.replace(/^paper:/i, '');
  const normalizedDigest = digest
    ? digest.startsWith('sha256:')
      ? digest
      : `sha256:${digest}`
    : '';
  if (!cleanId) return null;
  return {
    id: cleanId,
    version: rawVersion,
    digest: normalizedDigest,
    isPaper,
  };
}

/** Finance adds exactly one literal v between the ID and the native version. */
export function boundStrategyRef(rawRef: string) {
  return rawRef.replace('@v', '@');
}

export function strategyRefVerificationHref(
  rawRef: string,
  options?: {
    digest?: string | null;
    replay?: boolean;
    forcePaper?: boolean;
  },
): string {
  const parsed = parseStrategyRefString(rawRef, options?.digest);
  if (!parsed) return '/strategies';
  if (options?.forcePaper ?? parsed.isPaper) {
    const params = new URLSearchParams();
    params.set('library', 'paper');
    params.set('paper_id', parsed.id);
    params.set('paper_version', parsed.version);
    params.set('ref_kind', 'paper_strategy');
    params.set('ref_id', parsed.id);
    params.set('ref_version', parsed.version);
    if (parsed.digest) params.set('ref_digest', parsed.digest);
    return `/strategies?${params.toString()}`;
  }
  const params = new URLSearchParams();
  params.set('version', parsed.version);
  if (options?.replay) params.set('research', 'replay');
  return `/strategies/${encodeURIComponent(parsed.id)}?${params.toString()}`;
}

export function subaccountPrepareBindHref({
  strategyId,
  paper,
  version,
  digest,
  accountId,
  subAccountId,
  replay,
}: {
  strategyId: string;
  paper?: boolean;
  version: string;
  digest?: string | null;
  accountId?: string;
  subAccountId?: string;
  replay?: boolean;
}) {
  const params = new URLSearchParams();
  if (replay) {
    params.set('portfolio', 'replay');
    params.set('view', 'subaccounts');
  } else {
    params.set('portfolio', 'subaccounts');
  }
  params.set('tab', 'bind');
  if (paper) params.set('bind_kind', 'paper');
  if (accountId) params.set('account', accountId);
  if (subAccountId) params.set('subaccount', subAccountId);
  if (strategyId) params.set('bind_strategy', strategyId);
  if (version) params.set('bind_version', version);
  // A Paper revision digest identifies the document only. The private
  // account catalog supplies independently approved execution plan digests.
  if (digest && !paper) {
    params.set('bind_digest', digest.replace(/^sha256:/i, ''));
  }
  return `/portfolio?${params.toString()}`;
}

export function lineageDigest(value: string): string {
  return /^[0-9a-f]{64}$/.test(value) ? 'sha256:' + value : value;
}

export function reviewJournalPrefillHref({
  kind,
  reference,
  title,
  instrument,
  asOf,
}: {
  kind: 'market' | 'run' | 'job' | 'object' | 'fill';
  reference: string;
  title?: string;
  instrument?: string;
  asOf?: string;
}) {
  const params = new URLSearchParams();
  params.set('kind', kind);
  params.set('reference', reference);
  if (title) params.set('title', title);
  if (instrument) params.set('instrument', instrument);
  if (asOf) params.set('asOf', asOf);
  return `/review-journal?${params.toString()}`;
}

export function formatUtcNanos(ns: number | null | undefined) {
  if (ns === null || ns === undefined || !Number.isFinite(ns) || ns <= 0) {
    return '未提供';
  }
  const ms = Math.floor(ns / 1_000_000);
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
}

export function defaultSessionDateFromNanos(ns: number | null | undefined) {
  if (ns === null || ns === undefined || !Number.isFinite(ns) || ns <= 0) {
    return '2025-11-28';
  }
  return new Date(Math.floor(ns / 1_000_000)).toISOString().slice(0, 10);
}
