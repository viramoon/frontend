import {
  isOptionRoot,
  validMarketRoot as validRoot,
} from '../../domain/market/reference';
import type {
  BoardState,
  FeedState,
  RadarFocus,
  ScannerCode,
  LineState,
  MarketRadarAlertsData,
  MarketRadarData,
  MarketRadarInterestData,
  PrintKind,
  RadarGroup,
  RadarScope,
  Signal,
  TakerSide,
} from '../../api/generated/types.gen';

export const scopes = {
  all: '全部候选',
  selected: '已入池',
  live: '实时',
  expiring: '0DTE',
  flow: '有大单',
  premarket: '盘前',
  waiting: '候补',
} satisfies Record<RadarScope, string>;
export const groups = {
  locked: '保护',
  scanner: '扫描',
  core: '常驻',
  expiring: '0DTE',
  flow: '期权异动',
  premarket: '盘前',
} satisfies Record<RadarGroup, string>;
export const feeds = {
  disabled: '未启用',
  connecting: '连接中',
  connected: '已连接',
  offline: '离线',
  refused: '已拒绝',
  paused: '暂停',
} satisfies Record<FeedState, string>;
export const states = {
  live: '实时',
  pending: '待订阅',
  subscribed: '待首笔',
  delayed: '延迟',
  stale: '过期',
  blocked: '受限',
  closed: '盘外',
  waiting: '候补',
} satisfies Record<LineState, string>;
export const kinds = {
  block: '单笔大单',
  sweep: '扫单标记',
  cluster: '疑似扫单',
  complex: '组合',
  auction: '拍卖',
  unclassified: '未分类',
} satisfies Record<PrintKind, string>;
export const sides = {
  buy: '主动买',
  sell: '主动卖',
  unknown: '方向未知',
} satisfies Record<TakerSide, string>;
export const strategies = {
  rsi1m: '1 分 RSI 下穿 30',
  rsi5m: '5 分 RSI 下穿 30',
  breakout: '放量突破',
  vwap_reclaim: '上穿 VWAP',
} satisfies Record<Signal, string>;
export const boards = {
  TOP_PERC_GAIN: '当日涨幅',
  TOP_PERC_LOSE: '当日跌幅',
  HOT_BY_VOLUME: '异常放量',
  MOST_ACTIVE: '成交量最活跃',
  TOP_OPEN_PERC_GAIN: '开盘以来涨幅',
  TOP_OPEN_PERC_LOSE: '开盘以来跌幅',
  TOP_TRADE_RATE: '成交笔数速率',
  TOP_VOLUME_RATE: '成交量速率',
  HOT_BY_OPT_VOLUME: '期权异常放量',
  TOP_OPT_IMP_VOLAT_GAIN: '隐含波动率上升',
  MOST_ACTIVE_USD: '美元成交额',
  HIGH_OPEN_GAP: '向上跳空',
  LOW_OPEN_GAP: '向下跳空',
  HIGH_VS_13W_HL: '接近 13 周高点',
  LOW_VS_13W_HL: '接近 13 周低点',
  HIGH_VS_26W_HL: '接近 26 周高点',
  LOW_VS_26W_HL: '接近 26 周低点',
  HIGH_VS_52W_HL: '接近 52 周高点',
  LOW_VS_52W_HL: '接近 52 周低点',
  TOP_OPT_IMP_VOLAT_LOSE: '隐含波动率下降',
  HIGH_OPT_IMP_VOLAT_OVER_HIST: '隐波相对历史高',
  HIGH_OPT_VOLUME_PUT_CALL_RATIO: '期权量看跌/看涨比高',
  LOW_OPT_VOLUME_PUT_CALL_RATIO: '期权量看跌/看涨比低',
  HIGH_STVOLUME_5MIN: '近 5 分钟成交量',
} satisfies Record<ScannerCode, string>;
export const boardStates = {
  paused: '时段外暂停',
  connecting: '等候榜单',
  active: '接收中',
  unsupported: '目录不支持',
  refused: '已拒绝',
  offline: '离线',
  stale: '已超时',
  paced: '限频中',
} satisfies Record<BoardState, string>;
export const focuses = {
  scanned: '全部上榜',
  multiple: '多榜命中',
  rapid_up: '3 分急涨',
  rapid_down: '3 分急跌',
} satisfies Record<RadarFocus, string>;
export const views = {
  pool: '候选池',
  scan: '市场扫描',
  tape: '期权大单',
  signals: '信号与调度',
  review: '盘后复盘',
  oi: '两日 OI',
};
export type View = keyof typeof views;
export type TapeFilters = Omit<
  MarketRadarAlertsData['query'],
  'before' | 'symbol'
>;
export type RadarSelection = {
  view?: View;
  symbol?: string;
  scope?: RadarScope;
  board?: ScannerCode;
  focus?: RadarFocus;
  offset?: number;
  interest?: MarketRadarInterestData['query'];
  filters?: TapeFilters;
};
export type RadarLink = (next: RadarSelection) => string;
export type RadarQuery = NonNullable<MarketRadarData['query']>;
export type InterestQuery = MarketRadarInterestData['query'];
export const pageSize = 25;

export { validRoot };
function validDate(v: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(v) || v < '2000-01-01') return false;
  const d = new Date(v + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
export const replaySession = '2026-11-19';
const amRoots = ['SPX', 'NDX', 'RUT', 'VIX', 'VIXW'];
const weekend = (day: string) =>
  [0, 6].includes(new Date(day + 'T00:00:00Z').getUTCDay());

// Only the synthetic three-session window uses this weekday-only calendar.
// The live service owns holidays, custom sessions and the New York clock.
function preceding(day: string) {
  const d = new Date(day + 'T00:00:00Z');
  do {
    d.setUTCDate(d.getUTCDate() - 1);
  } while ([0, 6].includes(d.getUTCDay()));
  return d.toISOString().slice(0, 10);
}

export function replayOiDates(q: InterestQuery) {
  const last = amRoots.includes(q.root) ? preceding(q.expiry) : q.expiry;
  const limit = last < replaySession ? last : replaySession;
  const current = q.session_date ?? (weekend(limit) ? preceding(limit) : limit);
  const prior = q.compare_date ?? preceding(current);
  return { current, prior, last };
}

export function checkInterest(q: InterestQuery, replay = false) {
  const { root, expiry, session_date: day, compare_date: prior } = q;
  if (!isOptionRoot(root)) return '请输入实际期权根，例如 SPXW。';
  if (
    !validDate(expiry) ||
    (day != null && !validDate(day)) ||
    (prior != null && !validDate(prior))
  )
    return '请填写有效的到期日和公布日。';
  if (day && day > expiry) return '公布日不能晚于到期日。';
  if (day === expiry && amRoots.includes(root))
    return '上午结算合约的最后交易日早于到期日。';
  if (replay) {
    const dates = replayOiDates(q);
    if (dates.current > replaySession)
      return '公布日不能晚于回放日期 ' + replaySession + '。';
    if (dates.current > dates.last) return '公布日不能晚于最后交易日。';
    if (weekend(dates.current) || weekend(dates.prior))
      return '回放的公布日和比较日应为工作日。';
    if (dates.prior >= dates.current) return '比较日必须早于本次公布日。';
  }
  if (prior && prior >= (day ?? expiry)) return '比较日必须早于本次公布日。';
  return null;
}

export function radarSelection(
  params: URLSearchParams,
  replay = params.get('market') === 'replay',
): RadarSelection | null {
  for (const key of [
    'view',
    'scope',
    'focus',
    'board',
    'symbol',
    'offset',
    'root',
    'expiry',
    'session_date',
    'compare_date',
    'market',
    'kind',
    'taker',
    'min_premium',
  ]) {
    if (params.getAll(key).length > 1) return null;
  }
  const view = params.get('view') ?? 'pool';
  if (!Object.hasOwn(views, view)) return null;
  const focus = params.get('focus') ?? undefined;
  const board = params.get('board') ?? undefined;
  if (
    (view !== 'scan' && (focus !== undefined || board !== undefined)) ||
    (focus !== undefined && !Object.hasOwn(focuses, focus)) ||
    (board !== undefined && !Object.hasOwn(boards, board))
  )
    return null;
  const scope = params.get('scope') ?? 'all';
  const symbol = params.get('symbol')?.toUpperCase();
  const page = params.get('offset') ?? '0';
  if (
    !Object.hasOwn(scopes, scope) ||
    (symbol !== undefined && !validRoot(symbol)) ||
    !/^(0|[1-9]\d{0,5})$/u.test(page) ||
    Number(page) > 100_000
  )
    return null;
  const hasFilters = ['kind', 'taker', 'min_premium'].some((k) =>
    params.has(k),
  );
  if (view === 'tape') {
    if (symbol && !isOptionRoot(symbol)) return null;
    if (
      ['offset', 'scope', 'root', 'compare_date', 'before'].some((k) =>
        params.has(k),
      )
    )
      return null;
    if (!hasFilters && !params.has('expiry') && !params.has('session_date'))
      return { view, symbol };
    const session_date = params.get('session_date') ?? '';
    const expiry = params.get('expiry') ?? undefined;
    const min_premium = params.get('min_premium') ?? undefined;
    const kind = params.get('kind') ?? undefined;
    const taker = params.get('taker') ?? undefined;
    if (
      !validDate(session_date) ||
      (expiry !== undefined && (!validDate(expiry) || expiry < session_date)) ||
      (min_premium !== undefined && !/^\d{1,12}$/u.test(min_premium)) ||
      (kind !== undefined && !Object.hasOwn(kinds, kind)) ||
      (taker !== undefined && !Object.hasOwn(sides, taker))
    )
      return null;
    return {
      view,
      symbol,
      filters: {
        session_date,
        expiry,
        min_premium,
        kind: kind as PrintKind | undefined,
        taker: taker as TakerSide | undefined,
      },
    };
  }
  if (hasFilters || params.has('before')) return null;
  const hasInterest = ['root', 'expiry', 'session_date', 'compare_date'].some(
    (k) => params.has(k),
  );
  if (view === 'oi') {
    if (symbol || params.has('offset') || params.has('scope')) return null;
    if (!hasInterest) return { view };
    const interest = {
      root: params.get('root')?.toUpperCase() ?? '',
      expiry: params.get('expiry') ?? '',
      session_date: params.get('session_date') ?? undefined,
      compare_date: params.get('compare_date') ?? undefined,
    };
    return checkInterest(interest, replay) ? null : { view, interest };
  }
  if (
    hasInterest ||
    (view !== 'pool' &&
      view !== 'scan' &&
      (params.has('offset') || params.has('scope')))
  )
    return null;
  return {
    view: view as View,
    ...(view === 'scan' && {
      focus: (focus ?? 'scanned') as RadarFocus,
      board: board as ScannerCode | undefined,
    }),
    scope: scope as RadarScope,
    symbol,
    offset: Number(page),
  };
}

export function radarSearch(next: RadarSelection, base: string) {
  const params = new URLSearchParams(base);
  if (next.view && next.view !== 'pool') params.set('view', next.view);
  if (next.symbol && next.view !== 'oi') params.set('symbol', next.symbol);
  if (next.view === 'scan') {
    if (next.focus && next.focus !== 'scanned') params.set('focus', next.focus);
    if (next.board) params.set('board', next.board);
  }
  if (!next.view || next.view === 'pool' || next.view === 'scan') {
    if (next.scope && next.scope !== 'all') params.set('scope', next.scope);
    if (next.offset) params.set('offset', String(next.offset));
  }
  const filters =
    next.view === 'oi'
      ? next.interest
      : next.view === 'tape'
        ? next.filters
        : undefined;
  if (filters) {
    for (const [key, value] of Object.entries(filters))
      if (value) params.set(key, value);
  }
  return params.size ? '?' + params.toString() : '';
}

export function exact(value?: string | number | null, signed = false) {
  if (value == null) return '—';
  const [whole, fraction] = String(value).split('.');
  const sign =
    signed && !whole.startsWith('-') && /[1-9]/u.test(String(value)) ? '+' : '';
  return (
    sign +
    whole.replace(/\B(?=(\d{3})+(?!\d))/gu, ',') +
    (fraction ? '.' + fraction : '')
  );
}
// The UI never converts a price, a count or a threshold to a JS double.
export function compareUnsigned(a: string, b: string) {
  const [ai, af = ''] = a.split('.');
  const [bi, bf = ''] = b.split('.');
  if (BigInt(ai) !== BigInt(bi)) return BigInt(ai) > BigInt(bi) ? 1 : -1;
  const n = Math.max(af.length, bf.length);
  const left = af.padEnd(n, '0'),
    right = bf.padEnd(n, '0');
  return left === right ? 0 : left > right ? 1 : -1;
}
export function tone(text?: string | null) {
  if (!text || !/[1-9]/u.test(text)) return '';
  return text.startsWith('-') ? 'rd-down' : 'rd-up';
}
const pad = (n: number) => String(n).padStart(2, '0');
export function clock(minute: number) {
  return pad(Math.floor(minute / 60)) + ':' + pad(minute % 60);
}
export function instant(ms?: number | null, fine = false) {
  return ms == null
    ? '—'
    : clock(Math.floor(ms / 60_000)) +
        ':' +
        pad(Math.floor(ms / 1000) % 60) +
        (fine ? '.' + String(ms % 1000).padStart(3, '0') : '');
}
export function rate(a: number, b: number) {
  return b ? Math.round((a * 1000) / b) / 10 + '%' : '—';
}
export const seed = 'radar-session-' + replaySession;
