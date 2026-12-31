import {
  futureExpiry,
  historicalIndex,
  listingUnderlying,
  marketStatistic,
  validMarketRoot,
} from '../../domain/market/reference';
import type {
  CoverageDay,
  MarketMinuteCoverageData,
} from '../../api/generated/types.gen';
import { sessionDate } from '../../domain/sessionDate';

export type Query = MarketMinuteCoverageData['query'] & {
  detail: string;
  product?: 'mini';
};
export function coverageRequest({
  product,
  ...query
}: Query): MarketMinuteCoverageData['query'] {
  return product === 'mini'
    ? { ...query, symbol: `EQUS.MINI:${query.symbol}` }
    : query;
}
export type Change = (next: Query, replace?: boolean) => void;
export const first = '2007-01-01';
export const replayDay = '2026-11-19';
const dayMs = 86_400_000;
const timeZone = 'America/New_York';
export function dateLimits(replay: boolean, now = new Date()) {
  if (replay) return { regular: replayDay, future: replayDay };
  const regular = new Intl.DateTimeFormat('sv-SE', { timeZone }).format(now);
  const hour = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  return { regular, future: hour >= '18' ? shift(regular, 1) : regular };
}
export type DateLimits = ReturnType<typeof dateLimits>;
export function lastSession(limits: DateLimits, symbol: string) {
  return futureExpiry(symbol) ? limits.future : limits.regular;
}
export function asOf(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(value));
}
export function shift(date: string, delta: number) {
  return new Date(Date.parse(date) + delta * dayMs).toISOString().slice(0, 10);
}
export function dateLabel(date: string) {
  return (
    date.slice(5).replace('-', '/') +
    ' 周' +
    '日一二三四五六'[new Date(date).getUTCDay()]
  );
}
// Extended futures use offsets from 18:00 ET on the previous date. Older
// VX receipts retain wall-clock minutes, just like stocks and options.
export const priorEvening = 6 * 60;
export function clock(minute: number, extended = false) {
  const local = extended ? (minute + 18 * 60) % 1440 : minute;
  return [Math.floor(local / 60), local % 60]
    .map((m) => String(m).padStart(2, '0'))
    .join(':');
}
export function minuteLabel(minute: number, extended: boolean) {
  return (
    (extended && minute < priorEvening ? '前日 ' : '') + clock(minute, extended)
  );
}
export function coverageMinute(local: number, extended: boolean) {
  return extended ? (local + priorEvening) % 1440 : local;
}
export function validFinalSession(
  day: CoverageDay,
  symbol: string,
  asset: string,
) {
  if (day.last_trade_at == null) return !day.minutes.includes('o');
  const end = new Date(day.last_trade_at);
  if (
    !Number.isFinite(end.getTime()) ||
    asset !== 'future' ||
    day.start_minute !== 0 ||
    futureExpiry(symbol) !== day.session_date ||
    dateLimits(false, end).regular !== day.session_date ||
    ![1140, 1380].includes(day.minutes.length)
  )
    return false;
  const [hour, minute] = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(end)
    .split(':')
    .map(Number);
  const limit = priorEvening + hour * 60 + minute;
  const tail = day.minutes.slice(limit);
  return (
    limit <= 1380 &&
    !day.minutes.slice(0, limit).includes('o') &&
    tail === 'o'.repeat(tail.length)
  );
}
export function validate(q: Query, until: string) {
  if (!validMarketRoot(q.symbol))
    return '请填写有效的标的代码或期权根，定月期货须包含 YYYYMMDD 格式的核准最后交易日。';
  if (
    q.product === 'mini' &&
    (q.expiry !== undefined ||
      futureExpiry(q.symbol) ||
      historicalIndex(listingUnderlying(q.symbol)))
  )
    return 'EQUS.MINI 仅支持股票和 ETF。请为指数或定月期货选择 IBKR。';
  if (
    q.expiry !== undefined &&
    (futureExpiry(q.symbol) || marketStatistic(q.symbol))
  )
    return '期货合约或市场统计不能用作期权根。';
  if (
    q.expiry !== undefined ||
    q.right !== undefined ||
    q.strike !== undefined
  ) {
    if (!q.expiry || !sessionDate(q.expiry) || q.expiry < first)
      return '请填写有效的到期日。';
    if (
      !q.strike ||
      !/^(?:(?:0|[1-9]\d{0,7})(?:\.\d{1,3}0*)?|100000000(?:\.0+)?)$/.test(
        q.strike,
      ) ||
      !/[1-9]/.test(q.strike) ||
      q.strike.replace('.', '').length > 28
    )
      return '请输入大于 0 的行权价，精度最多为 0.001。';
    if (q.right !== 'P' && q.right !== 'C') return '请选择 Call 或 Put。';
  }
  if (
    !sessionDate(q.start) ||
    !sessionDate(q.end) ||
    q.start < first ||
    q.end > until ||
    q.start > q.end
  )
    return '开始和结束日期须按先后顺序，且位于支持范围内。';
  if (Date.parse(q.end) - Date.parse(q.start) >= 93 * dayMs)
    return '一次最多查看 93 个自然日，可按区间前后翻页。';
  if (!sessionDate(q.detail) || q.detail < q.start || q.detail > q.end)
    return '明细日期须在查询区间内。';
  return '';
}
export function selectedDay(start: string, end: string) {
  let date = end;
  while (date > start && [0, 6].includes(new Date(date).getUTCDay()))
    date = shift(date, -1);
  return date;
}
export function range(q: Query, start: string, end: string): Query {
  return { ...q, start, end, detail: selectedDay(start, end) };
}
export function period(q: Query, direction: -1 | 1, until: string) {
  const length =
    Math.round((Date.parse(q.end) - Date.parse(q.start)) / dayMs) + 1;
  const from = direction === 1 ? shift(q.end, 1) : shift(q.start, -length);
  const to = direction === 1 ? shift(q.end, length) : shift(q.start, -1);
  if (from > until || to < first) return;
  return range(q, from < first ? first : from, to > until ? until : to);
}
export function selection(
  search: URLSearchParams,
  until: string,
): Query | undefined {
  const keys = [
    'product',
    'symbol',
    'start',
    'end',
    'detail',
    'expiry',
    'strike',
    'right',
  ] as const;
  if (keys.some((k) => search.getAll(k).length > 1)) return;
  const symbol = (search.get('symbol') ?? 'SPY').toUpperCase();
  const end = search.get('end') ?? until;
  if (!sessionDate(end) || end < first || end > until) return;
  const from = shift(end, -13);
  const start = search.get('start') ?? (from < first ? first : from);
  if (!sessionDate(start) || start < first || start > end) return;
  const q: Query = {
    symbol,
    start,
    end,
    detail: search.get('detail') ?? selectedDay(start, end),
  };
  const product = search.get('product');
  if (product !== null) {
    if (product !== 'mini') return;
    q.product = product;
  }
  for (const key of ['expiry', 'strike', 'right'] as const) {
    const value = search.get(key);
    if (value !== null) q[key] = value;
  }
  if (!validate(q, until)) return q;
}

export const states: Record<string, string> = {
  complete: '已覆盖',
  pending: '采集中',
  checked: '已复核',
  settled_sparse: '已复核无成交稀疏日',
  partial: '部分返回',
  retry: '重试中',
  blocked: '已阻断',
  unplanned: '未排程',
  unlisted: '不在名录',
  closed: '休市',
  outside: '已过最后交易日',
  paused: '已暂停',
  seed: '独立种子',
  archived: '已归档',
};
export const watermarkSources: Record<string, string> = {
  ib: 'IBKR 行情',
  options: 'ThetaData 期权',
  tape: '成交流',
  events: '宏观与财报',
};
export function isSettledSparse(day: CoverageDay) {
  return day.state === 'settled_sparse' || day.receipt?.settled_sparse === true;
}
export function dayStateLabel(day: CoverageDay) {
  return isSettledSparse(day)
    ? states.settled_sparse
    : (states[day.state] ?? '待核对');
}
export function isUnresolvedGapDay(day: CoverageDay) {
  return !isSettledSparse(day) && /[nlwrxu]/.test(day.minutes);
}
export function formatDueMs(dueMs?: number | null) {
  if (
    dueMs === null ||
    dueMs === undefined ||
    !Number.isFinite(dueMs) ||
    dueMs <= 0
  )
    return null;
  return new Date(dueMs).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
}
export const reasons: Record<string, string> = {
  outside_lifecycle: '请求日期超出期货合约有效期',
  no_trade_confirmed: '已复核无成交',
  settled_sparse: '已复核无成交稀疏日',
  not_entitled: '行情权限不足',
  contract: '合约未确认',
  invalid: '无效合约或数据',
  calendar: '交易时段不一致',
  damaged: '本地记录损坏',
  unselected: '已退出采集范围',
  timeout: '请求超时',
  pacing: '供应商限速',
  disconnected: '连接中断',
  transport: '传输异常',
  foreground: '优先处理盘中请求',
  empty: '空响应',
  partial: '仅返回部分分钟',
  revision: '成交记录修订',
  collecting: '盘中刷新',
  in_flight: '请求进行中',
  missing_minutes: '部分分钟缺报',
  parameters: '供应商拒绝参数',
  oversized: '响应过大',
  terminal: '行情终端不可用',
  unreported: '等待数据发布',
  pending: '等待调度',
  payment_required: '本次请求需付费，已停止下载',
  unavailable: '本次请求未能完成',
  other: '待排查',
};
export const labels: Record<string, string> = {
  b: '已返回分钟柱',
  p: '临时分钟柱',
  z: '明确零成交',
  q: '临时零成交',
  n: '已查未返回',
  l: '盘中暂未返回',
  u: '未排程',
  w: '等待采集',
  r: '请求重试',
  x: '阻断或暂停',
  a: '已归档释放',
  s: '独立种子未展示',
  f: '尚未收完',
  o: '已过最后交易时刻',
};
export function group(code: string) {
  if (code === 'b') return 'bar';
  if (code === 'p') return 'pending';
  if (code === 'z' || code === 'q') return 'zero';
  if (code === 'n' || code === 'l') return 'empty';
  if (code === 'x' || code === 'r') return 'error';
  if (code === 'w') return 'waiting';
  if (code === 's' || code === 'a') return 'stored';
  if (code === 'u') return 'unknown';
  if (code === 'o') return 'outside';
  return 'future';
}
export type Segment = { start: number; end: number; code: string };
export function segments(day: CoverageDay): Segment[] {
  const spans: Segment[] = [];
  for (const [i, code] of Array.from(day.minutes).entries()) {
    const tail = spans.at(-1);
    const start = day.start_minute + i;
    if (tail?.code === code) tail.end++;
    else spans.push({ start, end: start + 1, code });
  }
  return spans;
}
export function gap(code: string) {
  return 'nlwrxu'.includes(code) && code.length === 1;
}
export function confirmedNoTrade(day: CoverageDay, code: string) {
  return code === 'n' && isSettledSparse(day);
}
export function minuteStatus(day: CoverageDay, code: string) {
  return confirmedNoTrade(day, code) ? '已复核无成交' : labels[code];
}
export function counts(days: CoverageDay[]) {
  const result = {
    bars: 0,
    provisional: 0,
    zero: 0,
    empty: 0,
    open: 0,
    stored: 0,
    total: 0,
  };
  for (const d of days)
    for (const c of d.minutes) {
      if (c === 'f' || c === 'o') continue;
      result.total++;
      if (c === 'b' || c === 'p') result.bars++;
      if (c === 'p') result.provisional++;
      if (c === 'z' || c === 'q') result.zero++;
      if ((c === 'n' || c === 'l') && !confirmedNoTrade(d, c)) result.empty++;
      if ('wrxu'.includes(c)) result.open++;
      if ('as'.includes(c)) result.stored++;
    }
  return result;
}
export function hint(
  day: CoverageDay,
  code: string,
  option: boolean,
  mini = false,
) {
  if (code === 'o')
    return '此合约已停止交易。截止后的时段不计入应采分钟，也不表示零成交。';
  if (day.reason === 'calendar')
    return '交易日历与已排程的时段不一致，请先核对当天收盘时间。';
  if (day.state === 'outside') return '已过最后交易日，这一天不计入缺口。';
  if (day.state === 'closed') return '休市日不计入应采分钟。';
  if (day.state === 'unlisted')
    return '名录中没有该日有效的标的，请核对上市日期、历史代码和名录版本。';
  if (confirmedNoTrade(day, code))
    return '已由多轮回补复核确认为无成交稀疏日，不计入可重试或受阻缺口。';
  switch (code) {
    case 'u':
      if (mini)
        return '请核对 EQUS.MINI 授权、当日名录和历史起点。其他产品的记录不能补齐本页。';
      return option
        ? '请核对期权根与 OHLC 范围，并检查是否为这段日期安排了分钟计划。'
        : '请检查有效名录或参考合约、历史起始日及 IBKR 排程进度。';
    case 'z':
    case 'q':
      return '来源明确报告零量零笔，不生成虚拟价格。';
    case 'n':
    case 'l':
      return '已请求，但该分钟没有返回柱。可能无成交、尚未挂牌或存在缺报，不能推断为零。';
    case 'p':
      return '盘中已收到成交柱，等待收市后复核。';
    case 'w':
      return '等待采集或盘后复核，可在下一轮刷新后再看。';
    case 'f':
      return '尚未闭合的分钟不计入缺口。';
    case 'x':
    case 'r':
      return day.reason === 'not_entitled'
        ? '请核对供应商订阅权限。拒权任务需复核后重新排程。'
        : '请结合当天的原因和采集状态检查权限、连接与重试队列。';
    case 'a':
      return '分钟数据已从本地释放，此页不读取冷归档。';
    case 's':
      return '种子数据有独立展示权限，此页不展示其中的价格和明细。';
    default:
      return '纽约时间按分钟起点对齐，结束时间不计入该分钟。';
  }
}
