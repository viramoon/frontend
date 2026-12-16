// Deterministic synthetic radar. Fixed clock, invented prices and no provider data.
import type {
  MarketRadarAlertsData,
  ProductPolicy,
  RadarAlert,
  RadarAlertPage,
  RadarGroup,
  RadarOiContract,
  RadarOiWindow,
  RadarResponse,
  RadarRow,
  RadarScope,
  RadarOutcome,
  RadarSignal,
} from '../../api/generated/types.gen';
import {
  checkInterest,
  compareUnsigned,
  replayOiDates,
  replaySession as session,
  type RadarQuery,
  type InterestQuery,
} from './model';

const now = 11 * 3_600_000 + 12 * 60_000 + 28_000;
const access = (source: string, product: string): ProductPolicy => ({
  source,
  product,
  license: 'synthetic',
  record_local: true,
  display_live: true,
  derive_non_display: true,
  backup_personal_drive: false,
});
const theta = access('thetadata', 'options');
const symbols = [
  'SPY',
  'SPX',
  'VIX',
  'VX-20261216',
  'QQQ',
  'NVDA',
  'IWM',
  'AAPL',
  'AMD',
  'TSLA',
  'DIA',
  'XLF',
  'MSFT',
  'GLD',
  'META',
  'AMZN',
];
const ticks = [
  '610.12',
  '6104.6',
  '17.85',
  '18.4',
  '530.1',
  '173.2',
  '225.4',
  '248.19',
  '126.86',
  '340.12',
];
function print(i: number): RadarAlert {
  const symbol =
    i === 0
      ? 'FAR'
      : i === 1
        ? 'SPX'
        : i === 2
          ? 'VIX'
          : i === 3
            ? 'NVDA'
            : i === 4
              ? 'SPY'
              : i === 5
                ? 'AAPL'
                : 'DEMO' + (100 + (i % 95));
  const root = symbol === 'SPX' ? 'SPXW' : symbol === 'VIX' ? 'VIXW' : symbol;
  const expiry =
    i === 0
      ? '2027-06-18'
      : i === 1 || i === 4
        ? session
        : i === 2
          ? '2026-11-25'
          : '2026-12-18';
  const kind =
    i === 1
      ? 'cluster'
      : i === 2
        ? 'sweep'
        : i === 3
          ? 'complex'
          : i === 5
            ? 'auction'
            : 'block';
  const taker =
    i === 3 || i === 5 || i % 11 === 6
      ? 'unknown'
      : i % 2 === 0
        ? 'buy'
        : 'sell';
  const size = i === 0 ? 3600 : i === 1 ? 250 : 600 + i;
  const cost = taker === 'buy' ? 350 : taker === 'sell' ? 330 : 340;
  return {
    root,
    symbol,
    expiry,
    session,
    ms: now - 4000 - 27_500 * i,
    exchange: 8 + (i % 9),
    condition: [18, 18, 95, 35, 18, 92][i] ?? 18,
    sequence: String(88_000 - i),
    strike: ['82', '6100', '21', '175', '610', '250'][i] ?? String(40 + i),
    right: i % 3 === 1 ? 'P' : 'C',
    kind,
    taker,
    price: cost === 350 ? '3.5' : cost === 330 ? '3.3' : '3.4',
    contracts: String(size),
    premium_estimate: String(BigInt(cost) * BigInt(size)),
    cluster_premium: kind === 'cluster' ? '255750' : null,
    bid: i === 5 ? null : '3.3',
    ask: i === 5 ? null : '3.5',
    quote_age_ms: i === 5 ? null : 36 + i,
    inferred_dealer_change:
      taker === 'unknown' ? null : String(taker === 'buy' ? -size : size),
  };
}
const events = Array.from({ length: 107 }, (_, i) => print(i));
function candidate(i: number): RadarRow {
  const symbol = symbols[i] ?? 'DEMO' + (i + 84);
  const group: RadarGroup =
    i === 0
      ? 'locked'
      : i < 5
        ? 'core'
        : i % 4 === 1
          ? 'flow'
          : i % 4 === 2
            ? 'expiring'
            : 'premarket';
  const expiring = group === 'expiring' || [0, 1, 4].includes(i);
  const expires = expiring && symbol !== 'VIX';
  const series = expires
    ? symbol === 'SPX'
      ? [
          { root: 'SPXW', expiry: session },
          { root: 'SPX', expiry: '2026-11-20' },
        ]
      : [{ root: symbol, expiry: session }]
    : [];
  const state =
    i >= 95
      ? 'waiting'
      : i === 7
        ? 'delayed'
        : i === 9
          ? 'stale'
          : i === 10
            ? 'subscribed'
            : i === 93 || i === 94
              ? 'pending'
              : 'live';
  const spot = ticks[i] ?? String(80 + i);
  const ready = state === 'live' && i % 12 !== 11;
  const trades = events.filter((e) => e.symbol === symbol);
  const history = i !== 2 && i !== 3 && i % 17 !== 16;
  const daily = [
    '37.84',
    '42.06',
    '54.73',
    '51.35',
    '31.02',
    '62.64',
    '30.68',
    '24.16',
  ];
  return {
    symbol,
    group: i === 2 ? 'core' : group,
    score: Math.max(15, 140 - i),
    core: i >= 1 && i < 5,
    locked: !i,
    watched: i === 8,
    state,
    expiring: expires,
    series,
    zero_volume: expires ? String(39127 - i * 73) : '0',
    premarket: history
      ? {
          as_of: '2026-11-18',
          close: spot,
          rsi: daily[i % 8],
          oversold_at: String(BigInt(spot.split('.')[0]) - 2n),
          atr: '4.15',
          distance_atr: '0.51',
          high_20: String(BigInt(spot.split('.')[0]) + 10n),
          low_20: String(BigInt(spot.split('.')[0]) - 16n),
          ma_20: spot,
          priority: group === 'premarket' ? 38 : 0,
        }
      : null,
    flow_at: i === 3 ? null : now - 1200 - i * 140,
    alert_count: trades.length,
    gross_premium: i === 3 ? '0' : String(3_800_000 - i * 830),
    selected_since: i < 95 ? (555 + Math.min(i, 50)) * 60_000 : null,
    quote_ms:
      state === 'live'
        ? now - 620 - i * 117
        : state === 'stale'
          ? now - 126_000
          : null,
    price: state === 'live' || state === 'stale' ? spot : null,
    ready,
    consecutive: i < 93 ? (ready ? 102 : 9) : 0,
    history_stopped: i === 11,
    latest:
      i < 93
        ? {
            end_minute: 672,
            close: spot,
            rsi_1m: ready
              ? ['48.16', '52.21', '75.42', '62.19', '28.65', '64.02', '44.82'][
                  i % 7
                ]
              : null,
            rsi_5m: ready
              ? ['56.82', '45.71', '64.13', '55.89', '37.81'][i % 5]
              : null,
            vwap_estimate: i === 1 || i === 2 || !ready ? null : spot,
            volume_ratio: i === 1 || i === 2 ? null : '1.43',
          }
        : null,
  };
}
const rows = Array.from({ length: 120 }, (_, i) => candidate(i));
const signals: RadarSignal[] = [
  {
    symbol: 'QQQ',
    minute: 672,
    signal: 'rsi1m',
    group: 'core',
    emitted_ms: 672 * 60_000 + 8800,
  },
  {
    symbol: 'NVDA',
    minute: 638,
    signal: 'breakout',
    group: 'flow',
    emitted_ms: 638 * 60_000 + 4020,
  },
  {
    symbol: 'SPY',
    minute: 605,
    signal: 'vwap_reclaim',
    group: 'locked',
    emitted_ms: 605 * 60_000 + 3900,
  },
];
const outcomes: RadarOutcome[] = [
  {
    symbol: 'SPX',
    minute: 901,
    signal: 'rsi5m',
    group: 'core',
    captured: true,
    return_15m_pct: '0.421',
  },
  {
    symbol: 'FAR',
    minute: 828,
    signal: 'breakout',
    group: null,
    captured: false,
    return_15m_pct: '1.085',
  },
  {
    symbol: 'NVDA',
    minute: 759,
    signal: 'breakout',
    group: 'flow',
    captured: true,
    return_15m_pct: '-0.48',
  },
  {
    symbol: 'AMD',
    minute: 601,
    signal: 'vwap_reclaim',
    group: 'premarket',
    captured: true,
    return_15m_pct: null,
  },
];
function inScope(row: RadarRow, scope?: RadarScope) {
  switch (scope) {
    case 'selected':
      return row.selected_since != null;
    case 'waiting':
      return row.selected_since == null;
    case 'flow':
      return row.alert_count > 0;
    case 'expiring':
      return row.expiring;
    case 'live':
      return row.state === 'live';
    case 'premarket':
      return row.watched || (row.premarket?.priority ?? 0) > 0;
    default:
      return true;
  }
}
export function replayRadar({
  scope,
  symbol,
  offset = 0,
  limit = 25,
}: RadarQuery): RadarResponse {
  const match = (r: { symbol: string }) => !symbol || r.symbol === symbol;
  const page = rows.filter((r) => match(r) && inScope(r, scope));
  const count = (s: RadarScope) => rows.filter((r) => inScope(r, s)).length;
  return {
    session,
    generated_at: '2026-11-19T16:12:28Z',
    minute: 672,
    close_minute: 960,
    regular: true,
    access: [access('ibkr', 'underlying'), theta, access('local', 'ohlcv')],
    ib: 'connected',
    theta: 'connected',
    minutes: 'connected',
    positions: 'connected',
    expirations: 'connected',
    history: 'connected',
    budget: {
      lines: 100,
      reserve: 5,
      locked: 10,
      core: 20,
      flow: 20,
      expiring: 15,
      premarket: 30,
      hold_minutes: 15,
      replacement_margin: 10,
    },
    totals: {
      candidates: rows.length,
      universe: 1640,
      daily_ready: 1242,
      selected: count('selected'),
      subscribed: 93,
      effective_capacity: 95,
      live: count('live'),
      ready: rows.filter((r) => r.ready).length,
      blocked: 0,
      protected_overflow: 0,
      expiring: count('expiring'),
      premarket: count('premarket'),
      alerts: events.length,
      trades: '478602',
      corrections: '12',
      invalid: '1',
      backfilled: 0,
      backfill_errors: 0,
    },
    offset,
    matched: page.length,
    rows: page.slice(offset, offset + limit),
    alerts: events.filter(match).slice(0, 100),
    changes: [
      { symbol: 'NVDA', joined: true, minute: 632, group: 'flow' as const },
      {
        symbol: 'DEMO200',
        joined: false,
        minute: 632,
        group: 'premarket' as const,
      },
      { symbol: 'SPX', joined: true, minute: 555, group: 'core' as const },
    ].filter(match),
    signals: signals.filter(match),
    review: {
      session: '2026-11-18',
      universe: 1640,
      complete: 940,
      partial: 218,
      unknown: 482,
      detected: 4,
      captured: 3,
      missed: 1,
      revised: 1,
      via_flow: 1,
      via_premarket: 1,
      outcomes: outcomes.filter(match),
    },
  };
}

export function replayAlerts(
  q: MarketRadarAlertsData['query'],
): RadarAlertPage {
  const day = q.session_date;
  const filtered = events.filter(
    (a) =>
      a.session === day &&
      (!q.symbol || q.symbol === a.symbol) &&
      (!q.kind || q.kind === a.kind) &&
      (!q.taker || q.taker === a.taker) &&
      (!q.expiry || q.expiry === a.expiry) &&
      (!q.min_premium ||
        compareUnsigned(
          a.cluster_premium ?? a.premium_estimate,
          q.min_premium,
        ) >= 0),
  );
  const start = q.before ? 100 : 0;
  return {
    access: theta,
    session: day,
    rows: filtered.slice(start, start + 100),
    next_cursor: filtered.length > start + 100 ? 'synthetic-page-two' : null,
    coverage:
      day === session
        ? {
            first_ms: 34_201_000,
            last_ms: now - 1200,
            connections: 2,
            interruptions: 1,
            late: 37,
          }
        : {
            first_ms: null,
            last_ms: null,
            connections: 0,
            interruptions: 0,
            late: 0,
          },
  };
}

export function replayOi(q: InterestQuery): RadarOiWindow {
  const error = checkInterest(q, true);
  if (error) throw new RangeError(error);
  const { current, prior } = replayOiDates(q);
  const available =
    events.some((e) => e.root === q.root && e.expiry === q.expiry) ||
    rows.some((r) =>
      r.series.some((s) => s.root === q.root && s.expiry === q.expiry),
    );
  const values: RadarOiContract[] = [];
  const center =
    q.root === 'SPX' || q.root === 'SPXW'
      ? 6100
      : q.root.startsWith('VIX')
        ? 24
        : q.root === 'SPY'
          ? 610
          : 100;
  for (let i = 0; available && i < 19; i++) {
    for (const right of ['C', 'P']) {
      const strike = String(center + (i - 9) * (center > 1000 ? 5 : 1));
      const base = BigInt(
        (i + 3) * (864 - i * 19) + (right === 'P' ? 505 : 232),
      );
      const delta = BigInt(
        (i % 4 === 1 ? 1 : -1) * (right === 'P' ? 1 : -1) * (81 + i * 29),
      );
      const count = (d: string) => {
        if (d === session && i === 18 && right === 'P') return undefined;
        if (d === session && i === 17 && right === 'C') return 0n;
        if (d === '2026-11-18' && i === 0 && right === 'C') return undefined;
        return d === '2026-11-17'
          ? base - delta
          : d === '2026-11-18'
            ? base
            : d === session
              ? base + delta
              : undefined;
      };
      const a = count(current);
      const b = count(prior);
      if (a != null || b != null)
        values.push({
          strike,
          right,
          current: a?.toString(),
          previous: b?.toString(),
          change: a != null && b != null ? String(a - b) : null,
        });
    }
  }
  function sum(right: string, key: 'current' | 'previous' | 'change') {
    const ns = values
      .filter((v) => v.right === right && v[key] != null)
      .map((v) => BigInt(v[key]!));
    return ns.length ? String(ns.reduce((a, b) => a + b, 0n)) : null;
  }
  const day = (published: string, k: 'current' | 'previous') => ({
    published,
    business_date:
      (
        {
          '2026-11-19': '2026-11-18',
          '2026-11-18': '2026-11-17',
          '2026-11-17': '2026-11-16',
        } as Record<string, string>
      )[published] ?? null,
    contracts: values.filter((v) => v[k] != null).length,
    calls: sum('C', k),
    puts: sum('P', k),
  });
  return {
    access: theta,
    root: q.root,
    expiry: q.expiry,
    current: day(current, 'current'),
    previous: day(prior, 'previous'),
    call_change: sum('C', 'change'),
    put_change: sum('P', 'change'),
    rows: values,
    truncated: false,
    matched: values.filter((r) => r.change != null).length,
  };
}
