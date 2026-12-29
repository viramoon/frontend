import type { StudyRuntime } from './studyRuntime';
import type { StudyContext } from './studies';
import type { SourceReading } from './sourceCoverage';
import type { ObjectRefView } from './lineage';
// Display-only projection. Neither the manifest nor its payload reaches the browser.
export type DriveSpec = {
  schema: 'colab-task.v1';
  task_id: string;
  manifest_sha256: string;
  start_date: string;
  end_date: string;
  frequency: '1m' | '1d';
  hardware: 'CPU' | 'T4' | 'L4' | 'A100' | 'H100';
  timeout_seconds: number;
  expires_at: number;
  symbol_count: number;
  option_count: number;
  allow_partial_symbols: boolean;
};

export const driveStages = {
  DISCOVERED: '排队中',
  CHECKING_DATA: '核对数据中',
  PULLING_DATABENTO: '拉取 Databento 数据中',
  PULLING_IBKR: '拉取 IBKR 数据中',
  PULLING_THETADATA: '拉取 ThetaData 数据中',
  PULLING_BOTH: '多来源补数中',
  SYNCING_CLOUD: '云端同步中',
  READY_FOR_COLAB: '等待启动 Colab',
  RUNNING_COLAB: '运行 Colab',
  COMPLETED: '已完成',
  BLOCKED: '已阻断',
  FAILED: '执行失败',
  CONFLICT: '任务冲突',
  CANCELLED: '已取消',
  UNKNOWN: '未知阶段',
};

export const driveReasons = {
  none: '',
  resources: '资源保护生效，等待主机与数据源有可用余量。',
  expired: '任务已到期。',
  conflict: '同名任务的清单摘要不同，请核对任务标识和摘要。',
  permission: '缺少访问许可，请核对授权。',
  not_entitled: '行情订阅未授权，请核对数据源许可。',
  denied: '访问被拒绝，请核对权限。',
  parameters: '任务参数不符合要求。',
  oversized: '任务超出大小限制。',
  contract: '无法确认合约，请核对标的与交易所。',
  invalid: '数据校验失败。',
  unlisted: '标的未列入名录。',
  outside_lifecycle: '请求日期超出合约有效期。',
  retry_exhausted: '补数重试已达上限。',
  unreported: '数据源尚无可核实的记录。',
  partial_symbols: '已排除部分标的，请核对排除数量。',
  input: '输入数据尚未就绪。',
  offline: '同步离线，请核对最近更新时间。',
  failed: '任务失败，请在获准环境核对回执。',
  timeout: '执行超时。',
  cancelled: '任务已取消。',
  unconfigured: '服务尚未配置。',
  verifying_release: '正在核对 Colab 实例回收情况。',
};

export type DriveTask = {
  runtime?: StudyRuntime;
  context?: StudyContext;
  objectRef?: ObjectRefView;
  kind: 'drive';
  plan: { spec: DriveSpec; digest: string };
  priority: number;
  progress: {
    status: keyof typeof driveStages;
    reason: keyof typeof driveReasons;
    synced_at: number;
    instrumentCount?: number;
    sources?: readonly SourceReading[];
    verified: number;
    required: number;
    excluded: number;
    report: string;
  };
};
