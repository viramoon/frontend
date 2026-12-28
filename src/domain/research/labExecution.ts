export const executionChannels = {
  simulate: '本机模拟',
  paper: '模拟账户',
};
export const executionStates = {
  unbound: '尚未绑定',
  inactive: '尚未启动',
  armed: '已启动，等待调度',
  waiting: '等待执行条件',
  executed: '已处理本期信号',
  blocked: '执行已拦截',
  stopped: '执行已停止',
  reconcile_required: '需要人工对账',
};
export const receiptStates = {
  simulated: '已模拟',
  filled: '已成交',
  unchanged: '目标未变',
  blocked: '已拦截',
  pending: '回执待确认',
};
export const executionPhases = {
  entry: '入场',
  stop: '止损',
  close: '收盘退出',
};
export type ExecutionReceipt = {
  phase: keyof typeof executionPhases;
  status: keyof typeof receiptStates;
  date: string;
  at_ns: string;
};
export type ExecutionTarget = {
  strategy_id: string;
  version: string;
  run_id: string;
  channel: keyof typeof executionChannels;
  binding_revision: string;
};
export type BoundExecution = ExecutionTarget & {
  ready: boolean;
  enabled: boolean;
  status: Exclude<keyof typeof executionStates, 'unbound'>;
  last_receipt: ExecutionReceipt | null;
};
export type Execution =
  | BoundExecution
  | {
      status: 'unbound';
      enabled: false;
      ready: false;
      channel: null;
      run_id: null;
      strategy_id: null;
      version: null;
      binding_revision: null;
      last_receipt: null;
    };

export function sameExecution(a: ExecutionTarget, b: ExecutionTarget) {
  return (
    a.channel === b.channel &&
    a.strategy_id === b.strategy_id &&
    a.version === b.version &&
    a.run_id === b.run_id
  );
}
export function canStartExecution(state: BoundExecution) {
  return (
    state.ready &&
    !state.enabled &&
    (state.status === 'inactive' || state.status === 'stopped') &&
    state.last_receipt === null
  );
}
export function receiptTime(ns: string) {
  return new Date(Number(BigInt(ns) / 1_000_000n)).toISOString();
}
