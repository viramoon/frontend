import type { ReactNode } from 'react';
import { compareDecimals } from '../../domain/decimal';
import { compact, type MoneyValue } from './accountMath';

export const modes: Record<string, string> = {
  paper: 'Paper 模拟盘',
  live: '实盘',
  simulation: '本地模拟',
  backtest: '回测',
};
export const venues: Record<string, string> = {
  ibkr: 'IBKR',
  binance_spot: 'Binance',
  binance_usdm: 'Binance',
  hyperliquid: 'Hyperliquid',
  hyperliquid_spot: 'Hyperliquid',
  statement: '文件导入',
};
export const kinds: Record<string, string> = {
  unknown: '性质待核实',
  spot: '现货',
  perpetual: '永续',
  margin: '保证金',
  cash: '现金',
  portfolio: '组合',
};
export const assets: Record<string, string> = {
  ...kinds,
  stock: '股票',
  etf: 'ETF',
  option: '期权',
  other: '其他',
  forex: '外汇',
  future: '期货',
  crypto: '加密资产',
};
export const labels: Record<string, string> = {
  ...assets,
  unassigned: '未归因',
  mixed: '多策略',
  net: '净仓',
  short: '空头',
  long: '多头',
  buy: '买入',
  sell: '卖出',
  group: '组合',
  funding: '资金费',
  transfer: '划转',
  interest: '利息',
  deposit: '入金',
  withdrawal: '出金',
  commission: '费用',
  dividend: '分红',
  tax: '税费',
  adjustment: '待分类',
  rebate: '返佣',
  recorded: '已记录',
  matched: '已匹配',
  group_conflict: '组合标注冲突',
  open: '尚有未平仓',
  incomplete: '未完整',
  pending: '待确认',
  confirmed: '已核对',
  mismatch: '存在偏差',
  not_sent: '未发送',
  session_buy_count: '当日买入次数已满',
  session_buy_budget: '当日买入预算不足',
  position_value_limit: '超过持仓金额上限',
  Filled: '全部成交',
  Cancelled: '已取消',
  ApiCancelled: '接口已取消',
  fee_missing: '费用不完整',
  funding_unknown: '资金费归属未知',
  missing_basis: '缺成本',
};
const issues: Record<string, string> = {
  ibkr_history: 'IBKR 可见的成交历史受网关和客户端设置限制。',
  cash_history: '需用完整资金流水核验 IBKR 的净值变化。',
  bounded_history: '明细受交易所可回查时段限制。',
  symbol_scope: '成交只覆盖已配置或支持的交易对。',
  legacy_gateway: '旧版 Paper 网关无法返回只读设置。',
  inventory_gap: '成交前持仓不连续，已断开成本匹配。',
  ambiguous_sequence: '同一合约的成交时间与顺序重复，需要明确先后顺序。',
  statistics_window:
    '归因明细已按成交笔数限制行数，总计和成交流水仍覆盖全部记录。',
  history_window: '走势只包括最近 400 个采样点。',
  initial_holdings: '接入时已有持仓，缺失的期初成本不会估算。',
  missing_basis: '部分平仓没有可核实的开仓成本。',
  unclassified_flow: '有尚未分类的资金变动。',
  unvalued_flow: '部分区间的净转入无法核实，期间损益留空。',
  unpriced_asset: '存在无法估价的资产，总额可能不可用。',
  position_mismatch: '账本数量与账户持仓存在偏差。',
  group_conflict: '开平仓的组合标注冲突，保留单笔收益，相关组合收益留空。',
  unallocated_funding: '有不能准确分摊到仓位的资金费。',
  marks_window: '原始估价仅保存 90 天，较早持仓的采样可能不完整。',
  foreign_currency: '含其他币种，未自动折算汇率。',
  fee_missing: '部分交易的费用缺失或以其他币种计价。',
  partial_realized: '已实现收益不完整，仅统计可核验的交易。',
  paper_ledger: '未能读取 Paper 委托或原始决策账本。',
  paper_fee_missing: 'Paper 成交仍缺佣金回报。',
  paper_no_orders: '未发现可核对的 Paper 委托。',
  paper_fill_mismatch: 'Paper 成交与委托记录不符。',
  paper_pending: '存在等待最终回报的 Paper 委托。',
  paper_holdings: 'Paper 执行台账与账户持仓不符。',
  rate_limit: '服务商限流，正在延后重试。',
  permissions: '采集权限不足。',
  read_only_required: '未核实只读权限。',
  account_mismatch: '账户身份核验失败。',
  source_changed: '原账户发生变更。',
  duplicate_account: '同一来源账户重复接入。',
  unsupported_margin: '不支持当前保证金或共享抵押品模式。',
  currency_mismatch: '计价币种不符。',
  history_limit: '请求窗口内记录过多，无法确认数据完整。',
  gateway_offline: '网关未连接。',
  history_backfill: '历史成交分段补录中，完成后刷新账户数据。',
  price_revision_pending: 'IBKR 成交价仍待修订，等待最终回报。',
  snapshot_changed: '采样期间持仓变化，等待下一次一致的快照。',
  gateway_timeout: '网关查询超时。',
  unreachable: '读取服务不可达。',
  private_file: '无法读取私有配置文件。',
  conflicting_record: '同一记录存在冲突。',
  storage: '本地存储暂不可用。',
  regressed_snapshot: '数据时间早于上次快照。',
};
export const explain = (reason: string) =>
  issues[reason] ?? '需要核查 · ' + reason;

export function Amount({
  value,
  unit = '',
  tone = false,
  exact = false,
  places = 2,
  emptyTitle = '数据不可用',
}: {
  value: MoneyValue;
  unit?: string;
  tone?: boolean;
  exact?: boolean;
  places?: number;
  emptyTitle?: string;
}) {
  if (value == null)
    return (
      <span className="ac-empty" title={emptyTitle}>
        —
      </span>
    );
  const sign = tone ? compareDecimals(value, '0') : 0;
  const numeric = exact ? value : compact(value, places);
  const suffix = unit === '%' ? '%' : unit ? ' ' + unit : '';
  return (
    <span className="ac-amount" data-sign={sign} title={value + suffix}>
      {sign === 1 ? '+' : ''}
      {numeric}
      {suffix}
    </span>
  );
}

export function Indicator({
  name,
  children,
  caption,
}: {
  name: string;
  children: ReactNode;
  caption?: ReactNode;
}) {
  return (
    <div className="ac-metric">
      <dt>{name}</dt>
      <dd>{children}</dd>
      {caption != null && <dd className="ac-muted">{caption}</dd>}
    </div>
  );
}

export function Stamp({
  at,
  date = false,
}: {
  at: number | null | undefined;
  date?: boolean;
}) {
  if (at == null) return <>尚无快照</>;
  const iso = new Date(at).toISOString();
  return (
    <time dateTime={iso} title={iso}>
      {iso.slice(0, date ? 10 : 19).replace('T', ' ')}
    </time>
  );
}

export function State({ value }: { value: string }) {
  return (
    <span className="ac-badge" data-state={value}>
      {value === 'ready' ? '可用' : value === 'stale' ? '已过期' : '采集失败'}
    </span>
  );
}

export function Toggle({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Record<string, string>;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="ac-toggle" role="group" aria-label={label}>
      {Object.entries(options).map(([key, title]) => (
        <button
          type="button"
          key={key}
          aria-pressed={key === value}
          onClick={() => onChange(key)}
        >
          {title}
        </button>
      ))}
    </div>
  );
}

export function Options({
  label,
  options,
  value,
  onChange,
  all = true,
}: {
  label: string;
  options: Record<string, string>;
  value: string;
  onChange: (v: string) => void;
  all?: boolean;
}) {
  return (
    <label className="ac-select">
      {label}
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
      >
        {all && <option value="">全部</option>}
        {Object.entries(options).map(([key, title]) => (
          <option key={key} value={key}>
            {title}
          </option>
        ))}
      </select>
    </label>
  );
}
