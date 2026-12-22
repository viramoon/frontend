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
export type StudySpec = DailyStudy | EventStudy;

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
  spec: StudySpec;
  digest: string;
  canonical: string;
  // v3 registration repeats the exact text of the accepted preview.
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

export function fieldText(spec: StudySpec, key: keyof typeof allFields) {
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
      if (spec.schema === 'research.v3') return String(spec[key]);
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
