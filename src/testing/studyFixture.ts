// Invented bounded reading regions and event counts. No external inputs.
import { createHash } from 'node:crypto';
import type { ObjectRefView } from '../domain/research/lineage';
import type {
  DailyStudy,
  MatrixStudy,
  StudyRow,
  v4MatrixLayouts,
  v4TaskTypes,
} from '../domain/research/studies';
import type { DriveSpec } from '../domain/research/driveTasks';

export const marker = '0.1234567890123456789012345678900000';
export const pairedRate = '0.4166666666666666666666666666666667';
export function reading() {
  const columns = [
    '日期',
    '类别',
    '编号',
    '原始小数',
    '说明',
    '文本',
    '另一个说明',
    '精确值',
  ];
  const source = {
    scope: '1'.repeat(64),
    revision: 'r12',
    cutoff_ns: '1704067200000000000',
    export_sha256: '2'.repeat(64),
  };
  const mapping = {
    category: 'prediction',
    verification: 'verified',
    visibility: 'recorded',
    source_id: 'synthetic.v1',
    instrument: 'SYN',
    window_ns: '1800000000000',
    latency_ns: '1',
    timezone: 'UTC',
    baseline: 'equal-width-v1',
    train: 60,
    validation: 30,
  };
  const card = {
    research_id: 'synthetic-reading',
    version: 3,
    template: 'prediction-audit-v1',
    as_of_ns: '1704067200000000001',
    documents: ['article'],
    tables: ['records'],
    hypothesis: '合成假设是否成立',
    formula: '=SYNTHETIC(1)',
    baseline: '事前等宽区间',
    cost_bps: '0.0500',
    counterexamples: ['延迟后方向消失'],
    data_gaps: [] as string[],
    status: 'historical',
    calendar: '合成日历',
    cutoffs: '按可见时点切分',
    freeze_rule: '独立留出',
    card_digest: '3'.repeat(64),
  };
  return {
    version: 2,
    as_of: '2024-02-29',
    published_at: '2024-03-01T00:00:00Z',
    valid_until: '2099-03-01T00:00:00Z',
    documents: [
      {
        id: 'article',
        kind: 'kol',
        title: '合成文档',
        source_url: 'https://docs.google.com/document/d/synthetic/edit?tab=t.1',
        sections: [
          {
            heading: '合成节',
            body:
              '第一段\n\n<script>仅作文本</script>\n' +
              '很长的合成中文'.repeat(80),
            table: [
              ['项目', '结论'],
              ['文内样例', '未结算'],
            ],
          },
        ],
      },
    ],
    tables: [
      {
        id: 'records',
        kind: 'strategy',
        title: '合成原表',
        source_url:
          'https://docs.google.com/spreadsheets/d/synthetic/edit#gid=8',
        description: '保留原行和原列',
        date_column: '日期',
        category_column: '类别',
        columns,
        rows: Array.from({ length: 18 }, (_, i) =>
          i === 1
            ? columns.map(() => '')
            : [
                i === 2 ? '' : '2024-01-' + String(i + 1).padStart(2, '0'),
                i % 2 ? '甲' : '乙',
                '90071992547409930' + i,
                '1,200.0300',
                i === 0 ? '未结算' : '已核查',
                '=TEXT(0)',
                '文字与数字'.repeat(35),
                i === 0 ? marker : 'N/A',
              ],
        ),
      },
    ],
    sources: [
      {
        ...source,
        entry_id: 'article',
        role: 'body',
        locator: 'sections:1-1',
        columns: [],
        digest: '4'.repeat(64),
      },
      {
        ...source,
        entry_id: 'records',
        role: 'data',
        locator: 'B5:I22@4',
        digest: '5'.repeat(64),
        columns: columns.map((name, i) => ({
          name,
          label: i === 6 ? '说明' : name,
          kind: i === 0 ? 'date' : 'text',
          unit: '原文',
          zone: 'UTC',
          missing: ['', 'N/A'],
        })),
      },
    ],
    cards: [{ ...card, study_scope: mapping, study_ready: true }],
  };
}
// Two category values and two rate names differ only in ASCII whitespace.
export function literalTable() {
  const data = reading();
  data.as_of = '2024-03-06';
  data.published_at = '2024-03-07T00:00:00Z';
  const table = data.tables[0];
  const source = data.sources[1];
  source.columns[0].kind = 'text';
  source.locator = 'B5:I12@4';
  ['命中率', '近月  覆盖率', '近月 覆盖率'].forEach((name, i) => {
    table.columns[2 + i] = name;
    source.columns[2 + i] = {
      name,
      label: name,
      kind: 'percent',
      unit: '%',
      zone: '',
      missing: [''],
    };
  });
  const days = ['2024-02-29', '2024-03-01', '2024-03-02', '2024-03-04'];
  table.rows = Array.from({ length: 8 }, (_, i) => {
    const row = [...table.rows[0]];
    row[0] = days[i % 4];
    row[1] = i < 4 ? 'Beta' : 'Beta ';
    row[2] = i < 4 ? '99%' : 16 + i + '%';
    row[3] = 30 + i + '%';
    row[4] = 40 + i + '%';
    return row;
  });
  return data;
}

export function observation() {
  return {
    chosen_lag: 5,
    at_boundary: false,
    tied: 1,
    evaluated: 12,
    excluded: 3,
    overlapping: 1,
    joint_misses: 2,
    hit_rate: pairedRate,
    baseline_rate: '0.50',
    brier: null,
    baseline_brier: null,
    score: '-0.07',
    mean_net_return: null,
    source_sha256: '1'.repeat(64),
    development_sha256: '2'.repeat(64),
    holdout_sha256: '3'.repeat(64),
    code_sha256: '4'.repeat(64),
    checkpoint: null,
    exclusions: { overlap: 1, unsettled: 2 },
  };
}

// Immutable historical records. These fixtures never enter the product bundle.
export const daily: DailyStudy = {
  schema: 'research.v2',
  template: 'daily-ridge-v1',
  research_id: 'simulation',
  version: 1,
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
  expires_at: 4102444800,
};

export function eventStudy() {
  const card = reading().cards[0];
  return {
    ...daily,
    ...card.study_scope,
    research_id: card.research_id,
    version: card.version,
    card_digest: card.card_digest,
    schema: 'research.v3',
    template: card.template,
    as_of_ns: card.as_of_ns,
    cost_bps: card.cost_bps,
  };
}

export function projection(source: object) {
  const canonical = JSON.stringify(source, Object.keys(source).sort());
  return {
    canonical,
    digest: createHash('sha256').update(canonical).digest('hex'),
  };
}

// Shared synthetic Drive projection for list, permission and browser tests.
export const driveSpec: DriveSpec = {
  allow_partial_symbols: false,
  end_date: '2025-11-28',
  expires_at: 1900000000,
  frequency: '1m',
  hardware: 'CPU',
  manifest_sha256: 'a'.repeat(64),
  option_count: 2,
  schema: 'colab-task.v1',
  start_date: '2025-11-26',
  symbol_count: 3,
  task_id: 'demo-abc',
  timeout_seconds: 600,
};

export function driveEntry(
  state = 'DISCOVERED',
  reason = 'none',
  coverage = '0/0/0',
  spec = driveSpec,
) {
  return {
    plan: {
      ...projection(spec),
      research_id: spec.task_id,
      version: 1,
      rounds: 1,
      max_attempts: 1,
    },
    revision: 0,
    actions: [],
    attempt_limit: 1,
    priority: 1000,
    state,
    progress: {
      status: state,
      revision: 0,
      synced_at: Math.floor(Date.now() / 1000),
      reason,
      coverage,
      accepted: [],
      pending: [],
      sessions: [],
      attempts: 0,
      failures: 0,
      duplicates: 0,
      conflicts: 0,
      permission: 'unknown',
      paper: 'unknown',
      verdict: 'unknown',
      resource_trend: 'unknown',
      report: '',
    },
  };
}

// Synthetic identity and envelope for a historical matrix record. Its
// nested evidence is intentionally never part of the browser's view model.
export function matrixEntry() {
  const ref = (id: string, mark: string) => ({
    digest: 'sha256:' + mark.repeat(64),
    id: 'synthetic/' + id,
    kind: 'dataset_bars',
    version: 1,
  });
  const doc = {
    as_of_ns: '1751328000000000000',
    budget: {
      expires_at: 1900000000,
      max_attempts: 8,
      max_compute_units: '12',
      max_wall_seconds: 900,
      priority: 2,
    },
    compute: 'cpu',
    constraints: {
      long_only: true,
      max_pairwise_corr: '0.8',
      max_single_weight: '0.3',
      max_turnover: '1',
      min_coverage_ratio: '0.9',
      min_single_weight: '0',
    },
    corr_matrix_refs: [],
    cost_model: {
      borrow_bps_annual: '0',
      commission_bps: '1',
      min_trade_notional: '10',
      slippage_bps: '2',
    },
    cpu_fallback: false,
    dataset_refs: [ref('matrix_sample', '6')],
    execution_venue: 'local_worker',
    factor_refs: [],
    gpu_policy: {
      allow_chunk_downsize: false,
      estimated_vram_mb: 0,
      min_block_shape: [8, 4],
      preferred_tiers: [],
    },
    matrix_mode: {
      block_shape: [8, 4],
      compute_dtype: 'decimal_exact',
      layout: 'panel_chunked',
      max_parallel_shards: 2,
      tensor_shape: [64, 16, 4],
      verification_policy: {
        abs_tol: '0',
        deterministic_seed: 3,
        mode: 'exact_decimal',
        rel_tol: '0',
        spotcheck_fraction: '1',
      },
    },
    model_refs: [],
    objective: {
      direction: 'maximize',
      min_accept_threshold: '0.01',
      primary_metric: 'rank_ic',
      weights: { rank_ic: '1' },
    },
    request_id: 'synthetic_matrix_request',
    research_id: 'synthetic-matrix',
    schema: 'research.v4',
    search_space: {
      architecture_id: null,
      batch_size: 2,
      method: 'grid',
      param_grid: { lookback: ['4', '8'] },
      seed: 3,
      trials: 2,
      weights_format: null,
    },
    task_type: 'factor_mining',
    universe_ref: ref('matrix_set', '7'),
    version: 1,
    windows: {
      bar_interval_ns: '86400000000000',
      embargo_bars: 1,
      label_horizon_bars: 1,
      purge_bars: 1,
      train: {
        bars: 32,
        end_ns: '1710000000000000000',
        start_ns: '1700000000000000000',
      },
      validation: {
        bars: 16,
        end_ns: '1730000000000000000',
        start_ns: '1720000000000000000',
      },
    },
  };
  const canonical = JSON.stringify(doc);
  return {
    actions: [],
    attempt_limit: doc.budget.max_attempts,
    lifecycle_stage: 'registered',
    plan: {
      canonical,
      digest: createHash('sha256').update(canonical).digest('hex'),
      lifecycle_stage: 'draft',
      max_attempts: doc.budget.max_attempts,
      request_id: doc.request_id,
      research_id: doc.research_id,
      rounds: 1,
      schema_version: doc.schema,
      task_type: doc.task_type,
      version: doc.version,
    },
    priority: doc.budget.priority,
    revision: 0,
    state: 'active',
  };
}

// Matrix/GPU declarations use synthetic references, fixed budgets and a caller-supplied clock.
function nextVersion(rows: StudyRow[], id: string) {
  return (
    Math.max(
      0,
      ...rows
        .filter((row) => row.plan.spec.research_id === id)
        .map((row) => row.plan.spec.version),
    ) + 1
  );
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
