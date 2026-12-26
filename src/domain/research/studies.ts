import type { ObjectRefView } from './lineage';
import {
  eventFields,
  type MappedScope,
  type Template,
  type EventFinding,
  type EventGaps,
} from './studyEvents';
// The browser edits declarative values only. Finance owns compilation,
// admissibility, budget ownership and immutable registration.
export const studyBytes = 16 * 1024;
export const studyV4Bytes = 64 * 1024;
export const studyV4EnvelopeBytes = studyV4Bytes + 4096;
export const studyFields = {
  research_id: '研究代号',
  version: '版本',
  snapshot: '输入快照',
  method: '搜索方法',
  seed: '随机种子',
  lookbacks: '候选窗口',
  train: '训练期',
  validation: '验证期',
  cost_bps: '成本（基点）',
  trials: '候选总数',
  batch_size: '每轮候选数',
  retries: '共享重试次数',
  priority: '优先级',
  compute: '计算要求',
  cpu_fallback: '允许经验证的 CPU 回退',
  budget: '预算约束',
  expires_at: '到期时间（UTC）',
  schema: '声明协议',
  template: '研究模板',
} as const;

export const v4Fields = {
  schema: '声明协议',
  research_id: '研究代号',
  version: '版本',
  request_id: '请求代号',
  task_type: '矩阵任务类型',
  execution_venue: '执行场所',
  as_of_ns: '截止时点（UTC 纳秒）',
  compute: '计算要求',
  cpu_fallback: '允许经验证的 CPU 回退',
  universe_ref: '股票池引用',
  dataset_refs: '数据集引用',
  factor_refs: '输入因子引用',
  corr_matrix_refs: '相关性矩阵引用',
  model_refs: '模型产物引用',
  windows: '训练与验证切分',
  cost_model: '交易成本模型',
  search_space: '搜索空间与架构',
  constraints: '组合与换手约束',
  objective: '优化目标',
  budget: '算力与时长预算',
  matrix_mode: '矩阵分片与核验策略',
  gpu_policy: 'GPU 显存与规格策略',
} as const;

export const allFields = { ...studyFields, ...eventFields };
// The event split counts distinct UTC decision dates. The rolling statistic
// counts eligible, non-overlapping pairs, including multiple pairs per date.
export const eventStudyFields = {
  ...allFields,
  lookbacks: '候选滚动窗口（有效配对数）',
  train: '训练期（UTC 决策日期数）',
  validation: '验证期（UTC 决策日期数）',
} as const;
type StudyBase = {
  research_id: string;
  version: number;
  snapshot: string;
  method: 'grid' | 'random' | 'sobol' | 'bayes';
  seed: number;
  lookbacks: number[];
  train: number;
  validation: number;
  cost_bps: string;
  trials: number;
  batch_size: number;
  retries: number;
  priority: number;
  compute: 'cpu' | 'prefer_gpu' | 'gpu_only' | 'data_local';
  cpu_fallback: boolean;
  budget: 'bounded' | 'exclusive';
  expires_at: number;
};
export type DailyStudy = StudyBase & {
  schema: 'research.v2';
  template: 'daily-ridge-v1';
};
export type EventStudy = StudyBase &
  MappedScope & { schema: 'research.v3'; template: Template };

export const v4TaskTypes = {
  factor_mining: '因子挖掘（矩阵扫描）',
  factor_correlation: '因子相关性矩阵',
  deep_learning_factor: '深度学习序列因子',
  factor_combination_search: '因子组合权重搜索',
} as const;

export const v4ExecutionVenues = {
  hosted_colab: '托管 Colab GPU',
  research_node: '24h 在线研究节点',
  local_worker: '本地离线工作进程',
} as const;

export const v4MatrixLayouts = {
  panel_chunked: '面板分块（panel_chunked）',
  time_major: '时间主序（time_major）',
  asset_major: '资产主序（asset_major）',
  symmetric_tiles: '对称分块（symmetric_tiles）',
} as const;

export const v4ComputeDtypes = {
  decimal_exact: '定点十进制精确（decimal_exact）',
  float64: '双精度张量（float64）',
  float32: '单精度张量（float32）',
} as const;

export const v4VerificationModes = {
  seeded_cpu_spotcheck: '固定种子 CPU 抽检',
  full_cpu_replay: '全量 CPU 复算',
  equivalence_bound: '误差界等价核验',
} as const;

export const v4Architectures = {
  ridge_linear_v1: 'Ridge 线性回归 v1',
  elastic_net_v1: 'ElasticNet 弹性网 v1',
  mlp_tabular_v1: 'MLP 截面网络 v1',
  tcn_sequence_v1: 'TCN 时序卷积 v1',
  gru_sequence_v1: 'GRU 门控循环 v1',
} as const;

export const v4WeightsFormats = {
  safetensors: 'SafeTensors（纯张量，禁任意代码）',
  canonical_json_weights: '规范 JSON 权重',
} as const;

export const v4GpuTiers = ['T4', 'L4', 'A100', 'H100'] as const;
export type V4GpuTier = (typeof v4GpuTiers)[number];

export const v4DegradationReasons: Record<string, string> = {
  none: '无降级（按首选规格完成）',
  tier_downgrade: '首选 GPU 忙碌，已降档至兼容 GPU',
  chunk_downsized: '按可用显存自动缩小分块尺寸',
  cpu_fallback: '无可用 GPU，已按等价性策略回退至 CPU',
  colab_quota_fallback: 'Colab 配额受限，转由在线 24h 研究节点执行',
};

export type MatrixStudy = {
  schema: 'research.v4';
  task_type: keyof typeof v4TaskTypes;
  request_id: string;
  research_id: string;
  version: number;
  as_of_ns: string;
  execution_venue: keyof typeof v4ExecutionVenues;
  universe_ref: ObjectRefView;
  dataset_refs: ObjectRefView[];
  factor_refs: ObjectRefView[];
  corr_matrix_refs: ObjectRefView[];
  model_refs: ObjectRefView[];
  windows: {
    train: { start_ns: string; end_ns: string; bars: number };
    validation: { start_ns: string; end_ns: string; bars: number };
    bar_interval_ns: string;
    label_horizon_bars: number;
    purge_bars: number;
    embargo_bars: number;
  };
  cost_model: {
    commission_bps: string;
    slippage_bps: string;
    borrow_bps_annual: string;
    min_trade_notional: string;
  };
  search_space: {
    method: keyof typeof methods;
    seed: number;
    trials: number;
    batch_size: number;
    param_grid: Record<string, string[]>;
    architecture_id: string | null;
    weights_format: string | null;
  };
  constraints: {
    long_only: boolean;
    max_turnover: string;
    max_pairwise_corr: string;
    min_single_weight: string;
    max_single_weight: string;
    min_coverage_ratio: string;
  };
  objective: {
    primary_metric: string;
    direction: 'maximize' | 'minimize';
    min_accept_threshold: string;
    weights: Record<string, string>;
  };
  budget: {
    max_wall_seconds: number;
    max_compute_units: string;
    max_attempts: number;
    priority: number;
    expires_at: number;
  };
  matrix_mode: {
    layout: keyof typeof v4MatrixLayouts;
    tensor_shape: [number, number, number];
    block_shape: [number, number];
    max_parallel_shards: number;
    compute_dtype: keyof typeof v4ComputeDtypes;
    verification_policy: {
      mode: keyof typeof v4VerificationModes;
      abs_tol: string;
      rel_tol: string;
      spotcheck_fraction: string;
      deterministic_seed: number;
    };
  };
  compute: 'cpu' | 'prefer_gpu' | 'gpu_only' | 'data_local';
  cpu_fallback: boolean;
  gpu_policy: {
    estimated_vram_mb: number;
    preferred_tiers: V4GpuTier[];
    allow_chunk_downsize: boolean;
    min_block_shape: [number, number];
  };
};

export type MatrixFindingView = {
  schema: string;
  task_type: string;
  request_digest: string;
  completed_shards: number;
  total_shards: number;
  verification_mode: string;
  verification_passed: boolean;
  max_abs_error: string;
  max_rel_error: string;
  allocated_tier: string;
  estimated_vram_mb: number;
  peak_vram_mb: number;
  compute_units_charged: string;
  wall_seconds: number;
  degradation_reason: string;
  execution_verification: string;
  primary_metric_name: string;
  primary_metric_value: string;
  rank_ic?: string | null;
  net_return?: string | null;
  turnover?: string | null;
  emitted_refs: ObjectRefView[];
};

export type StudySpec = DailyStudy | EventStudy;
export type AnyStudySpec = StudySpec | MatrixStudy;

export const methods = {
  grid: '网格',
  random: '随机',
  sobol: 'Sobol 序列',
  bayes: '贝叶斯',
};
export const computeModes = {
  cpu: 'CPU',
  prefer_gpu: '优先 GPU',
  gpu_only: '仅限 GPU',
  data_local: '数据就近',
};
export const budgetModes = {
  bounded: '有限尝试，允许重复计算',
  exclusive: '严格排他，无所有权证明则阻塞',
};
export const studyStates = {
  active: '已登记',
  paused: '已暂停',
  cancelled: '已取消',
};
export const actionNames = {
  pause: '暂停',
  resume: '恢复',
  cancel: '取消',
  priority: '调整优先级',
  lower_budget: '收紧预算',
};
export const phaseNames = {
  queued: '排队中',
  running: '计算中',
  complete: '已完成',
  review: '待复核',
  blocked: '已阻塞',
  paused: '已暂停',
  cancelled: '已取消',
  expired: '已过期',
};
export const reasons = {
  none: '暂无需处理的问题',
  budget: '尝试额度耗尽，请核对已用尝试和失败记录',
  ownership: '不能确认排他预算归属，暂停新增计算',
  expired: '授权或计划已到期，请复核有效期',
  cancelled: '取消已同步，核对迟到的结果',
  paused: '已暂停，等待新的控制修订',
  permission: '数据或报告许可不足，请由授权方核对',
  resources: '资源保护生效，等待稳定空闲',
  incompatible: '暂无兼容会话，请核对输入及计算要求',
  lease: '等待当前租约确认或失效',
  conflict: '证据冲突，需隔离复核',
  input: '输入未就绪，请核对覆盖与时点',
  no_score: '有效样本不足，无法评分',
  holdout: '独立留出待核对，请检查先前揭示记录',
  offline: '同步离线，以最近一次成功回读为准',
  unverified: '等待独立复算与回读',
  divergence: '候选提案不一致，暂停有分歧的分支',
  failed: '尝试失败，请复核失败记录',
};
export const permissions = {
  generated: '合成输入',
  policy_derived: '策略衍生已批准',
  report_approved: '报告用途已批准',
  unknown: '许可待核',
};
export const availability = {
  ready: '可用',
  busy: '忙碌',
  incompatible: '不兼容',
  protected: '资源保护中',
};
export const verdictNames = {
  unknown: '尚无结论',
  simulation: '合成演练',
  rejected: '假设被否定',
  inconclusive: '证据不足',
  candidate_verified: '候选已通过核验',
};
export const coverageNames = {
  ready: '已就绪',
  review: '待复核',
  blocked: '阻塞',
  unknown: '未知',
};
export const paperNames = {
  matched: '证据吻合',
  review: '待复核',
  unknown: '未知',
};
export const trendNames = {
  rising: '上升',
  stable: '稳定',
  falling: '下降',
  unknown: '缺少观测',
};

export type StudyPlan = {
  spec: AnyStudySpec;
  digest: string;
  canonical: string;
  // v3 and v4 registrations repeat the exact text of the accepted preview.
  original?: string;
  rounds: number;
  max_attempts: number;
};

export type StudyUpdate = {
  digest: string;
  expected_revision: number;
  action: keyof typeof actionNames;
  value: number;
};
export type StudyAction = Pick<StudyUpdate, 'action' | 'value'> & {
  created: number;
  revision: number;
};

export type StudyProgress = {
  revision: number;
  synced_at: number;
  status: keyof typeof phaseNames;
  reason: keyof typeof reasons;
  accepted: number[];
  pending: number[];
  attempts: number;
  failures: number;
  duplicates: number;
  conflicts: number;
  permission: keyof typeof permissions;
  coverage: keyof typeof coverageNames;
  paper: keyof typeof paperNames;
  resource_trend: keyof typeof trendNames;
  verdict: keyof typeof verdictNames;
  report: string;
  event_finding?: EventFinding | null;
  event_gaps?: EventGaps | null;
  matrix_finding?: MatrixFindingView | null;
  finding?: {
    chosen_lag: number;
    at_boundary: boolean;
    tied: number;
    rank_ic?: string | null;
    net_return: string;
    benchmark: string;
    drawdown: string;
    turnover: string;
  } | null;
  sessions: Array<{
    session: string;
    capability: 'cpu' | 'gpu';
    availability: keyof typeof availability;
    attempts: number;
    accepted: number;
  }>;
};
export type StudyRow = {
  plan: StudyPlan;
  actions: StudyAction[];
  revision: number;
  state: keyof typeof studyStates;
  attempt_limit: number;
  priority: number;
  progress?: StudyProgress | null;
};

export interface StudyLibrary {
  list(signal: AbortSignal): Promise<StudyRow[]>;
  preview(content: string, signal: AbortSignal): Promise<StudyPlan>;
  register(plan: StudyPlan, signal: AbortSignal): Promise<StudyRow | null>;
  control(
    update: StudyUpdate,
    signal: AbortSignal,
    expiresAt: number,
  ): Promise<StudyRow | null>;
}

export function specExpiresAt(spec: AnyStudySpec): number {
  return spec.schema === 'research.v4'
    ? spec.budget.expires_at
    : spec.expires_at;
}

export function specPriority(spec: AnyStudySpec): number {
  return spec.schema === 'research.v4' ? spec.budget.priority : spec.priority;
}

export function specTrials(spec: AnyStudySpec): number {
  return spec.schema === 'research.v4' ? spec.search_space.trials : spec.trials;
}

export function specBatchSize(spec: AnyStudySpec): number {
  return spec.schema === 'research.v4'
    ? spec.search_space.batch_size
    : spec.batch_size;
}

export function specMethod(spec: AnyStudySpec): keyof typeof methods {
  return spec.schema === 'research.v4' ? spec.search_space.method : spec.method;
}

export function isV4Synthetic(spec: MatrixStudy): boolean {
  const allRefs = [
    spec.universe_ref,
    ...spec.dataset_refs,
    ...spec.factor_refs,
    ...spec.corr_matrix_refs,
    ...spec.model_refs,
  ];
  return allRefs.every((ref) => ref.id.startsWith('synthetic/'));
}

export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new SyntaxError();
    return String(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalJson(item)).join(',') + ']';
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(
      ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0),
    );
    return (
      '{' +
      entries
        .map(([k, v]) => JSON.stringify(k) + ':' + canonicalJson(v))
        .join(',') +
      '}'
    );
  }
  throw new SyntaxError();
}

export function isV4CandidateText(text: string): boolean {
  if (!text.trimStart().startsWith('{')) return false;
  try {
    const parsed = JSON.parse(text) as { schema?: unknown };
    return parsed?.schema === 'research.v4';
  } catch {
    return false;
  }
}

// The optional wrapper is the exact one-field document used by the CLI.
// Never parse and reserialize an unvalidated plan. Ambiguous wrappers remain
// untouched, so repeated or extra fields reach the strict upstream parser.
export function studyFile(text: string) {
  const envelope = /^\s*\{\s*"content"\s*:\s*("(?:[^"\\]|\\.)*")\s*\}\s*$/u;
  const wrapper = envelope.exec(text);
  if (!wrapper) return text;
  const inner = JSON.parse(wrapper[1]) as string;
  // Loading a file and then submitting its text must not unwrap twice.
  if (envelope.test(inner)) throw new SyntaxError();
  return inner;
}

export function nextVersion(rows: StudyRow[], id: string) {
  return (
    Math.max(
      0,
      ...rows
        .filter((row) => row.plan.spec.research_id === id)
        .map((row) => row.plan.spec.version),
    ) + 1
  );
}

export function freshExample(rows: StudyRow[], now: number): DailyStudy {
  return {
    schema: 'research.v2',
    template: 'daily-ridge-v1',
    research_id: 'simulation',
    version: nextVersion(rows, 'simulation'),
    snapshot: 'synthetic',
    method: 'grid',
    seed: 42,
    lookbacks: [2, 5, 10],
    train: 60,
    validation: 30,
    cost_bps: '5',
    trials: 3,
    batch_size: 2,
    retries: 2,
    priority: 1,
    compute: 'cpu',
    cpu_fallback: false,
    budget: 'bounded',
    expires_at: Math.floor(now / 1000) + 86400,
  };
}

function syntheticRef(
  kind: string,
  id: string,
  hexChar: string,
): ObjectRefView {
  return {
    kind,
    id,
    version: '1.0.0',
    digest: 'sha256:' + hexChar.repeat(64),
  };
}

export function freshV4Example(
  rows: StudyRow[],
  now: number,
  taskType: keyof typeof v4TaskTypes = 'factor_mining',
): MatrixStudy {
  const id = 'v4-' + taskType.replaceAll('_', '-');
  const dataset = syntheticRef('dataset_bars', 'synthetic/us_core', 'a');
  const factorA = syntheticRef('factor_definition', 'synthetic/mom_20d', 'b');
  const factorB = syntheticRef('factor_definition', 'synthetic/rev_5d', 'c');
  const corr = syntheticRef('factor_corr_matrix', 'synthetic/corr_core', 'd');
  const layout: keyof typeof v4MatrixLayouts =
    taskType === 'factor_correlation'
      ? 'symmetric_tiles'
      : taskType === 'deep_learning_factor'
        ? 'time_major'
        : taskType === 'factor_combination_search'
          ? 'asset_major'
          : 'panel_chunked';
  const blockShape: [number, number] =
    taskType === 'factor_correlation'
      ? [8, 8]
      : taskType === 'deep_learning_factor'
        ? [64, 16]
        : [32, 16];
  return {
    schema: 'research.v4',
    task_type: taskType,
    request_id: `req_${taskType}`,
    research_id: id,
    version: nextVersion(rows, id),
    as_of_ns: '1764374400000000000',
    execution_venue: 'hosted_colab',
    universe_ref: dataset,
    dataset_refs: taskType === 'factor_correlation' ? [] : [dataset],
    factor_refs:
      taskType === 'factor_mining'
        ? []
        : taskType === 'deep_learning_factor'
          ? [factorA]
          : [factorA, factorB],
    corr_matrix_refs: taskType === 'factor_combination_search' ? [corr] : [],
    model_refs: [],
    windows: {
      train: {
        start_ns: '1704067200000000000',
        end_ns: '1735689600000000000',
        bars: 120,
      },
      validation: {
        start_ns: '1736294400000000000',
        end_ns: '1751328000000000000',
        bars: 60,
      },
      bar_interval_ns: '86400000000000',
      label_horizon_bars: 5,
      purge_bars: 5,
      embargo_bars: 2,
    },
    cost_model: {
      commission_bps: '1.5000',
      slippage_bps: '3.5000',
      borrow_bps_annual: '25.0000',
      min_trade_notional: '1000.00',
    },
    search_space: {
      method: 'bayes',
      seed: 42,
      trials: 4,
      batch_size: 2,
      param_grid: {
        lookback: ['10', '20'],
        l2_penalty: ['0.01', '0.10'],
      },
      architecture_id:
        taskType === 'deep_learning_factor' ? 'tcn_sequence_v1' : null,
      weights_format:
        taskType === 'deep_learning_factor' ? 'safetensors' : null,
    },
    constraints: {
      long_only: false,
      max_turnover: '1.5000',
      max_pairwise_corr: '0.7000',
      min_single_weight: '-0.1000',
      max_single_weight: '0.1000',
      min_coverage_ratio: '0.8500',
    },
    objective: {
      primary_metric: 'rank_ic',
      direction: 'maximize',
      min_accept_threshold: '0.0200',
      weights: { rank_ic: '1.0000' },
    },
    budget: {
      max_wall_seconds: 1800,
      max_compute_units: '25.0000',
      max_attempts: 32,
      priority: 4,
      expires_at: Math.floor(now / 1000) + 86400,
    },
    matrix_mode: {
      layout,
      tensor_shape: [256, 64, 16],
      block_shape: blockShape,
      max_parallel_shards: 4,
      compute_dtype: 'float32',
      verification_policy: {
        mode: 'seeded_cpu_spotcheck',
        abs_tol: '0.0001',
        rel_tol: '0.0010',
        spotcheck_fraction: '0.1000',
        deterministic_seed: 7,
      },
    },
    compute: 'prefer_gpu',
    cpu_fallback: true,
    gpu_policy: {
      estimated_vram_mb: 8192,
      preferred_tiers: ['L4', 'A100'],
      allow_chunk_downsize: true,
      min_block_shape: [8, 8],
    },
  };
}

export function utcInput(seconds: number) {
  // HTML uses unsigned years with at least four digits. ISO uses a sign
  // and six digits past 9999. Keep the full date and seconds for both.
  return new Date(seconds * 1000)
    .toISOString()
    .replace(/\.000Z$/, '')
    .replace(/^\+0?/, '');
}

export function utcSeconds(input: string) {
  const iso = input.replace(
    /^(\d{5,6})-/,
    (_, year: string) => '+' + year.padStart(6, '0') + '-',
  );
  const seconds = Date.parse(iso + 'Z') / 1000;
  if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > 2 ** 40)
    throw new Error();
  return seconds;
}

export function utc(seconds: number) {
  return utcInput(seconds).replace('T', ' ') + ' UTC';
}

export class ExpiredStudy extends Error {}

export function checkExpiry(expiresAt: number, action?: StudyUpdate['action']) {
  if (action === 'cancel' || action === 'pause' || action === 'lower_budget')
    return;
  if (expiresAt * 1000 <= Date.now()) throw new ExpiredStudy();
}

export function fieldText(
  spec: AnyStudySpec,
  key: keyof typeof allFields | keyof typeof v4Fields,
) {
  if (spec.schema === 'research.v4') {
    switch (key) {
      case 'task_type':
        return v4TaskTypes[spec.task_type] ?? spec.task_type;
      case 'execution_venue':
        return v4ExecutionVenues[spec.execution_venue] ?? spec.execution_venue;
      case 'compute':
        return computeModes[spec.compute];
      case 'cpu_fallback':
        return spec.cpu_fallback ? '允许' : '不允许';
      case 'universe_ref':
        return `${spec.universe_ref.kind}:${spec.universe_ref.id}@${spec.universe_ref.version}`;
      case 'dataset_refs':
      case 'factor_refs':
      case 'corr_matrix_refs':
      case 'model_refs': {
        const list = spec[key];
        return list.length
          ? list.map((r) => `${r.kind}:${r.id}@${r.version}`).join('、')
          : '无';
      }
      case 'windows':
        return `训练 ${spec.windows.train.bars} 根 / 验证 ${spec.windows.validation.bars} 根（标签步长 ${spec.windows.label_horizon_bars}，清洗 ${spec.windows.purge_bars}，隔离 ${spec.windows.embargo_bars}）`;
      case 'cost_model':
        return `佣金 ${spec.cost_model.commission_bps} bp · 滑点 ${spec.cost_model.slippage_bps} bp · 融券年化 ${spec.cost_model.borrow_bps_annual} bp`;
      case 'search_space':
        return `${methods[spec.search_space.method]} · ${spec.search_space.trials} 次候选（批大小 ${spec.search_space.batch_size}）${spec.search_space.architecture_id ? ` · ${spec.search_space.architecture_id} (${spec.search_space.weights_format})` : ''}`;
      case 'constraints':
        return `${spec.constraints.long_only ? '仅做多' : '多空'} · 最大换手 ${spec.constraints.max_turnover} · 最大相关性 ${spec.constraints.max_pairwise_corr}`;
      case 'objective':
        return `${spec.objective.primary_metric} (${spec.objective.direction === 'maximize' ? '最大化' : '最小化'} ≥ ${spec.objective.min_accept_threshold})`;
      case 'budget':
        return `上限 ${spec.budget.max_compute_units} CU · ${spec.budget.max_wall_seconds}s · 最多 ${spec.budget.max_attempts} 次尝试 · 到期 ${utc(spec.budget.expires_at)}`;
      case 'matrix_mode':
        return `${v4MatrixLayouts[spec.matrix_mode.layout]} · 张量 [${spec.matrix_mode.tensor_shape.join('×')}] · 分块 [${spec.matrix_mode.block_shape.join('×')}] · 至多 ${spec.matrix_mode.max_parallel_shards} 分片 · ${spec.matrix_mode.compute_dtype}`;
      case 'gpu_policy':
        return `预估显存 ${spec.gpu_policy.estimated_vram_mb} MiB · 首选 [${spec.gpu_policy.preferred_tiers.join(', ')}] · ${spec.gpu_policy.allow_chunk_downsize ? `允许缩块至 [${spec.gpu_policy.min_block_shape.join('×')}]` : '禁止缩块'}`;
      default:
        return Object.hasOwn(spec, key)
          ? String(Reflect.get(spec, key))
          : '不适用';
    }
  }
  switch (key) {
    case 'expires_at':
      return utc(spec.expires_at);
    case 'snapshot':
      return spec.snapshot === 'synthetic' ? '合成数据' : spec.snapshot;
    case 'compute':
      return computeModes[spec.compute];
    case 'budget':
      return budgetModes[spec.budget];
    case 'method':
      return methods[spec.method];
    case 'cpu_fallback':
      return spec.cpu_fallback ? '允许' : '不允许';
    case 'lookbacks':
      return spec.lookbacks.join('、');
    default:
      if (spec.schema === 'research.v3' && key in spec)
        return String(Reflect.get(spec, key));
      return Object.hasOwn(spec, key)
        ? String(Reflect.get(spec, key))
        : '不适用';
  }
}

export function acknowledged(
  rows: StudyRow[],
  target: StudyUpdate | StudyPlan,
) {
  const row = rows.find((x) => x.plan.digest === target.digest);
  if (!row) return false;
  if ('canonical' in target) return row.plan.canonical === target.canonical;
  const change = row.actions[target.expected_revision];
  return change?.action === target.action && change.value === target.value;
}
