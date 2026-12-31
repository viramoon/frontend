import { isOptionRoot } from '../../../domain/market/reference';
import type {
  MarketRadarHeatmapData,
  MarketRadarPrintsData,
  MarketRadarReconciliationData,
  OptionCell,
  OptionHeatmap,
  OptionPrint,
  QuoteMatch,
  OptionSession,
  PairComparison,
} from '../../../api/generated/types.gen';
import {
  fixedDecimal,
  fixedText,
  decimalAdd,
  decimalSubtract,
  decimalNegate,
  decimalDivide,
  decimalMultiply,
  zeroDecimal,
  compareDecimals,
} from '../../../domain/decimal';
import { sessionDate } from '../../../domain/sessionDate';

export type MatrixQuery = MarketRadarHeatmapData['query'];
export type PrintQuery = MarketRadarPrintsData['query'];
export type AuditQuery = MarketRadarReconciliationData['query'];
export const views = {
  chain: '全链矩阵',
  zero: '0DTE 专区',
  blocks: '异常大单',
  audit: '采集核验',
} as const;
export type View = keyof typeof views;
export const metrics = {
  oi: ['未平仓量', '张', '当日公布的 OI 代表上一交易日清算后的数量。'],
  change: [
    'OI 变化',
    '张',
    '连续两次公布的同一合约之差，任意一日缺报就不计算。',
  ],
  volume: [
    '成交量',
    '张',
    '只统计去重后的逐笔成交。缺少逐笔时留空，日终量单独查看。',
  ],
  eod_volume: ['日终量', '张', '供应商公布的日终成交量，未公布时留空。'],
  premium: [
    '成交权利金',
    '美元',
    '逐笔成交价 × 张数 × 已知乘数。只统计去重后的可用成交。',
  ],
  pressure: [
    '主动净额',
    '美元',
    '可判向成交的主动买入权利金减主动卖出权利金。',
  ],
  dealer: [
    '对侧流量',
    '等效张',
    '按成交在价差中的偏移加权，假设被动方承接。开平仓和交易者身份未知。',
  ],
  gross: [
    '绝对 GEX',
    '美元 / 1%',
    'Gamma × OI × 乘数 × 标的价² × 1%。双边取绝对暴露之和。',
  ],
  net: [
    '情景 GEX',
    '美元 / 1%',
    '按 Call 正、Put 负假设计算 OI 情景，不代表做市商真实净持仓。',
  ],
  flow: [
    '流量 GEX',
    '美元 / 1%',
    '用估值前已闭合分钟的当日对侧流量替代 OI。仅反映可判向成交。',
  ],
  unknown: [
    '未判向量',
    '张',
    '含缺报、中间价、特殊条件、同毫秒不稳等无法确认方向的成交。',
  ],
} as const;
export type Metric = keyof typeof metrics;
export type Side = 'C' | 'P' | 'both';
export type Leg = 'C' | 'P';
export type Selection = { root: string; day: string; view: View };
export type Coordinate = { strike: string; expiry: string };
export type Contract = Coordinate & { right: Leg };
export type Select = (s: Selection) => void;
export const methods = {
  live: '实时实收',
  ordered: '当日顺序',
  strict: '历史严格',
  inclusive: '历史含同毫秒',
} as const;
export type Method = keyof typeof methods;
export const pairs = {
  live_ordered: '实时实收 / 当日顺序',
  live_strict: '实时实收 / 历史严格',
  live_inclusive: '实时实收 / 历史含同毫秒',
  ordered_strict: '当日顺序 / 历史严格',
  ordered_inclusive: '当日顺序 / 历史含同毫秒',
  strict_inclusive: '历史严格 / 历史含同毫秒',
} as const;
export const seed = 'option-evidence-v1';
export const syntheticDate = '2026-11-19';
export { isOptionRoot as rootOk } from '../../../domain/market/reference';
export function centerOk(s: string) {
  return (
    /^\d{1,9}(?:\.\d{1,3})?$/u.test(s) &&
    compareDecimals(s, '0') === 1 &&
    compareDecimals(s, '100000000') !== 1
  );
}
export function dayOf(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  return ['year', 'month', 'day']
    .map((k) => parts.find((p) => p.type === k)?.value)
    .join('-');
}
export function shift(day: string, n: number) {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function weekday(day: string, step: number) {
  let d = day;
  do {
    d = shift(d, step);
  } while ([0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay()));
  return d;
}
export function selection(
  params: URLSearchParams,
  replay: boolean,
): Selection | null {
  const today = replay ? syntheticDate : dayOf();
  const defaultDay = [0, 6].includes(new Date(today + 'T00:00:00Z').getUTCDay())
    ? weekday(today, -1)
    : today;
  const day = params.get('session_date') ?? defaultDay;
  const root = (params.get('root') ?? 'SPY').toUpperCase();
  const view = params.get('view') ?? 'chain';
  if (
    ['root', 'session_date', 'view'].some((k) => params.getAll(k).length > 1) ||
    !isOptionRoot(root) ||
    !sessionDate(day) ||
    day < '2012-01-01' ||
    day > today ||
    !Object.hasOwn(views, view)
  )
    return null;
  return { root, day, view: view as View };
}
export const two = (n: number) => String(n).padStart(2, '0');
export function clock(ms?: number | null, fine = false) {
  if (ms == null) return '—';
  return (
    two(Math.floor(ms / 3600000)) +
    ':' +
    two(Math.floor(ms / 60000) % 60) +
    (fine
      ? ':' +
        two(Math.floor(ms / 1000) % 60) +
        '.' +
        String(ms % 1000).padStart(3, '0')
      : '')
  );
}
export function stamp(ns?: string | null) {
  if (!ns || !/^\d{1,19}$/u.test(ns)) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(Number(BigInt(ns) / 1000000n));
}
export type Value = string | null | undefined;
export function full(v: Value | number, sign = false) {
  if (v == null) return '—';
  const [whole, fraction] = String(v).split('.');
  return (
    (sign && compareDecimals(String(v), '0') === 1 ? '+' : '') +
    whole.replace(/\B(?=(\d{3})+(?!\d))/gu, ',') +
    (fraction ? '.' + fraction : '')
  );
}
const read = (v: Value) => (v == null ? null : fixedDecimal(v));
const unit = (n: bigint) => ({ units: n, places: 0 });
export function compact(v: Value, sign = false) {
  const x = read(v);
  if (!x) return '—';
  const length =
    (x.units < 0n ? -x.units : x.units).toString().length - x.places;
  const [power, suffix] =
    length > 12
      ? ([12, 'T'] as const)
      : length > 9
        ? ([9, 'B'] as const)
        : length > 6
          ? ([6, 'M'] as const)
          : length > 3
            ? ([3, 'K'] as const)
            : ([0, ''] as const);
  const scaled = decimalDivide(x, unit(10n ** BigInt(power)), power ? 1 : 2);
  if (!scaled) return '—';
  if (x.units !== 0n && scaled.units === 0n)
    return x.units < 0n ? '−<0.01' : '<0.01';
  return full(fixedText(scaled, true), sign) + suffix;
}
export function ratio(a: Value | number, b: Value | number = '1') {
  const x = read(a?.toString());
  const y = read(b?.toString());
  if (!x || !y) return '—';
  const n = decimalDivide(x, y, 1, 2);
  return n ? fixedText(n, true) + '%' : '—';
}
export const abs = (v: Value) => v?.replace(/^-/u, '') ?? '0';
export function delta(a: Value, b: Value) {
  const x = read(a),
    y = read(b);
  return x && y ? fixedText(decimalSubtract(x, y), true) : null;
}
export function sum(values: Value[]) {
  if (!values.length) return null;
  let total = zeroDecimal;
  for (const value of values) {
    const n = read(value);
    if (!n) return null;
    total = decimalAdd(total, n);
  }
  return fixedText(total, true);
}
export function multiply(...values: Value[]) {
  if (!values.length) return null;
  let product = unit(1n);
  for (const value of values) {
    const n = read(value);
    if (!n) return null;
    product = decimalMultiply(product, n);
  }
  return fixedText(product, true);
}

// A day's multiplier cannot price a print. Only use the version attached
// at the actual execution timestamp, with the exact native identity.
export function tradePremium(
  root: string,
  row: OptionPrint,
  quote: Pick<QuoteMatch, 'price' | 'size'>,
) {
  const n = row.multiplier,
    strike = read(row.strike);
  if (
    row.amount_reason ||
    !n ||
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 1000000 ||
    !row.contract_id ||
    !row.underlying_id ||
    !/^[0-9a-f]{64}$/u.test(row.spec_version ?? '') ||
    !strike ||
    strike.places > 28 ||
    strike.units <= 0n ||
    !['C', 'P'].includes(row.right) ||
    !/^\d+$/u.test(quote.size) ||
    compareDecimals(quote.price, '0') !== 1
  )
    return null;
  const mills = strike.units * 1000n;
  const scale = 10n ** BigInt(strike.places);
  if (
    mills % scale ||
    row.native_id !== [root, row.expiry, mills / scale, row.right].join(':')
  )
    return null;
  return multiply(quote.price, quote.size, String(n));
}
export function peak(values: Value[]) {
  return values.reduce<string>(
    (a, v) => (compareDecimals(abs(v), a) === 1 ? abs(v) : a),
    '0',
  );
}
// Only a bounded display coordinate is converted to Number.
export function proportion(v: Value, range: Value) {
  const x = read(v),
    y = read(range);
  if (!x || !y) return 0;
  const n = decimalDivide(x, y, 4);
  return n ? Math.max(-1, Math.min(1, Number(n.units) / 10000)) : 0;
}
export const directional = (metric: Metric) =>
  ['change', 'dealer', 'pressure', 'net', 'flow'].includes(metric);
export function single(c: OptionCell | undefined, metric: Metric): Value {
  if (!c) return null;
  if (
    c.unpriced != null &&
    c.unpriced !== '0' &&
    ['premium', 'pressure'].includes(metric)
  )
    return null;
  switch (metric) {
    case 'volume':
      return c.tape_volume;
    case 'pressure':
      return c.dealer == null ? null : delta(c.buy, c.sell);
    case 'flow':
      return c.flow_gex;
    case 'net': {
      const x = read(c.gex);
      return x ? fixedText(c.right === 'P' ? decimalNegate(x) : x, true) : null;
    }
    case 'gross':
      return c.gex;
    default:
      return c[metric];
  }
}
export type Tile = Coordinate & { C?: OptionCell; P?: OptionCell };
export function amount(t: Tile, m: Metric, s: Side): Value {
  if (s === 'both') return sum([single(t.C, m), single(t.P, m)]);
  return single(t[s], m);
}
export function matrix(page: OptionHeatmap) {
  const cells = new Map(
    page.cells.map((c) => [[c.expiry, c.strike, c.right].join('|'), c]),
  );
  return page.strikes.map((strike) =>
    page.expiries.map((expiry) => ({
      strike,
      expiry,
      C: cells.get([expiry, strike, 'C'].join('|')),
      P: cells.get([expiry, strike, 'P'].join('|')),
    })),
  );
}
export function closest(strikes: string[], spot: Value) {
  if (!spot) return strikes[Math.floor(strikes.length / 2)];
  return strikes.reduce(
    (a, s) =>
      compareDecimals(abs(delta(s, spot)), abs(delta(a, spot))) === -1 ? s : a,
    strikes[0],
  );
}
export function combine(rows: PairComparison[]) {
  const count = (
    key:
      | 'base'
      | 'other'
      | 'matched'
      | 'signed'
      | 'agreed'
      | 'quoted'
      | 'same_quote'
      | 'conflicts',
  ) => rows.reduce((a, b) => a + BigInt(b[key]), 0n).toString();
  const unpriced = rows.reduce((n, row) => n + BigInt(row.unpriced ?? 0), 0n);
  return {
    unpriced: unpriced.toString(),
    base: count('base'),
    other: count('other'),
    matched: count('matched'),
    signed: count('signed'),
    agreed: count('agreed'),
    conflicts: count('conflicts'),
    quoted: count('quoted'),
    sameQuote: count('same_quote'),
    premium: unpriced ? null : sum(rows.map((c) => c.premium)),
    agreedPremium: unpriced ? null : sum(rows.map((c) => c.agreed_premium)),
  };
}
export function risk(s: OptionSession) {
  if (!s.curve.length) return '输入不足';
  if (!s.crossings.length) return '区间内无翻转';
  return s.crossings
    .map((b) =>
      b.lower_spot === b.upper_spot
        ? b.lower_spot
        : b.lower_spot + ' – ' + b.upper_spot,
    )
    .join(' · ');
}
