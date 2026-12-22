// The same closed vocabulary is used for imported requests and reviewed
// card mappings. Narrative fields never become parameters.
export const templates = {
  'prediction-audit-v1': '观点与区间核验',
  'drawdown-audit-v1': '回撤概率核验',
  'expiry-pricing-v1': '到期定价',
  'intraday-direction-v1': '盘中半小时方向',
  'event-surprise-v1': '宏观与财报首报',
  'decision-window-v1': '政策决定窗口',
  'news-window-v1': '消息窗口',
};
export type Template = keyof typeof templates;
const categories: Record<Template, string[]> = {
  'prediction-audit-v1': ['prediction'],
  'drawdown-audit-v1': ['drawdown'],
  'expiry-pricing-v1': ['expiry'],
  'intraday-direction-v1': ['intraday'],
  'event-surprise-v1': ['macro', 'earnings'],
  'decision-window-v1': ['macro'],
  'news-window-v1': ['news'],
};
export const baselines = {
  'matched-direction-v1': '配对方向',
  'equal-width-v1': '等宽区间',
  'matched-probability-v1': '配对概率',
};
export function compatibleBaselines(template: Template, description: string) {
  return Object.keys(baselines).filter(
    (k) =>
      (!Object.hasOwn(baselines, description) || description === k) &&
      (k === 'matched-direction-v1' ||
        (k === 'equal-width-v1' && template === 'prediction-audit-v1') ||
        (k === 'matched-probability-v1' && template === 'drawdown-audit-v1')),
  );
}
export function isTemplate(name: unknown): name is Template {
  return typeof name === 'string' && Object.hasOwn(templates, name);
}
export const eventFields = {
  card_digest: '研究卡摘要',
  as_of_ns: '截止时点（UTC 纳秒）',
  category: '事件类别',
  verification: '核实级别',
  visibility: '可见口径',
  source_id: '匿名来源',
  instrument: '标的',
  window_ns: '事件窗口（纳秒）',
  latency_ns: '延迟（纳秒）',
  timezone: '时区',
  baseline: '配对基准',
} as const;
export const scopeKeys = [
  'category',
  'verification',
  'visibility',
  'source_id',
  'instrument',
  'window_ns',
  'latency_ns',
  'timezone',
  'baseline',
  'train',
  'validation',
] as const;
export type MappedScope = Record<keyof typeof eventFields, string> & {
  train: number;
  validation: number;
};
export type Scope = Pick<MappedScope, (typeof scopeKeys)[number]>;
export const minSyntheticCutoff = 1704067200000000000n;
export function nanos(value: unknown, zero = false): value is string {
  return (
    typeof value === 'string' &&
    /^(0|[1-9]\d{0,18})$/.test(value) &&
    (zero || value !== '0') &&
    BigInt(value) <= 9223372036854775807n
  );
}
export function cost(value: unknown) {
  return (
    typeof value === 'string' &&
    /^(?:(?:0|[1-9]\d{0,2})(?:\.\d{1,16})?|1000(?:\.0{1,16})?)$/.test(value)
  );
}
export function validScope(
  template: Template,
  s: Scope,
  synthetic: boolean,
  description = '',
) {
  if (!nanos(s.window_ns) || !nanos(s.latency_ns, true)) return false;
  const width = BigInt(s.window_ns),
    delay = BigInt(s.latency_ns);
  return (
    categories[template].includes(s.category) &&
    (s.verification === 'verified' ||
      (s.verification === 'historical' &&
        !['macro', 'earnings', 'news'].includes(s.category))) &&
    (s.visibility === 'public' || s.visibility === 'recorded') &&
    typeof s.source_id === 'string' &&
    /^[a-z0-9][a-z0-9._-]{0,63}$/.test(s.source_id) &&
    typeof s.instrument === 'string' &&
    /^[A-Z][A-Z0-9.-]{0,23}$/.test(s.instrument) &&
    s.timezone === 'UTC' &&
    width <= 366n * 86400000000000n &&
    delay <= 86400000000000n &&
    (s.category !== 'intraday' || width === 1800000000000n) &&
    Number.isSafeInteger(s.train) &&
    s.train >= 5 &&
    s.train <= 12000 &&
    Number.isSafeInteger(s.validation) &&
    s.validation >= 3 &&
    s.validation <= 12000 &&
    (!synthetic ||
      (s.train + s.validation <= 117 &&
        width + (delay || 1n) <= 14400000000000n)) &&
    compatibleBaselines(template, description).includes(s.baseline)
  );
}
export function simulationScope(template: Template): Scope {
  return {
    category: categories[template][0],
    verification: 'verified',
    visibility: 'recorded',
    source_id: 'synthetic',
    instrument: 'SYN',
    window_ns: '1800000000000',
    latency_ns: '1',
    timezone: 'UTC',
    train: 60,
    validation: 30,
    baseline: '',
  };
}

export const exclusions = {
  unsettled: '未结算',
  unscored: '未评分',
  missing_partition: '缺少分区',
  withdrawn: '已撤回',
  insufficient_evidence: '证据不足',
  untradable: '不可成交',
  overlap: '窗口重叠',
  expiry_mismatch: '到期日不符',
  iv_outside_quote: '隐波超出报价',
  self_report: '自行申报',
  horizon_mismatch: '期限不符',
  flat_surprise: '首报与预期一致',
  unchanged_decision: '决定未变化',
  outside_session: '交易时段外',
  incomplete_window: '窗口不完整',
  missing_verified_first: '缺少核实首报',
  missing_comparable_snapshot: '缺少可比快照',
  non_point_value: '非点值',
  incomplete_tradable_window: '可交易窗口不完整',
};

export type EventCounts = {
  evaluated: number;
  excluded: number;
  exclusions: Partial<Record<keyof typeof exclusions, number>>;
};
export type EventGaps = EventCounts & { phase: 'validation' | 'holdout' };
export type EventFinding = EventCounts & {
  chosen_lag: number;
  at_boundary: boolean;
  tied: number;
  overlapping: number;
  joint_misses: number;
  hit_rate: string;
  baseline_rate: string;
  brier?: string | null;
  baseline_brier?: string | null;
  score?: string | null;
  mean_net_return?: string | null;
  source_sha256: string;
  development_sha256: string;
  holdout_sha256: string;
  code_sha256: string;
  checkpoint?: string | null;
};
