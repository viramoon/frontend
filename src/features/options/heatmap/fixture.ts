// Hand-designed synthetic observations. Fixed in-memory examples only.
import type {
  OptionCell,
  OptionSession,
  OptionMinute,
  OptionPrint,
  OptionPrintPage,
  OptionHeatmap,
  OptionReconciliation,
  PairComparison,
  QuoteMatch,
} from '../../../api/generated/types.gen';
import { fixedText } from '../../../domain/decimal';
import {
  closest,
  multiply,
  sum,
  pairs,
  weekday,
  shift,
  type MatrixQuery,
  type PrintQuery,
  type AuditQuery,
} from './model';

const access = {
  source: 'thetadata',
  product: 'options',
  license: 'synthetic',
  display_live: true,
  record_local: true,
  derive_non_display: true,
  backup_personal_drive: false,
};
const base = (root: string) =>
  ({
    SPY: 610,
    SPXW: 6100,
    SPX: 6100,
    QQQ: 525,
    VIX: 23,
    VIXW: 23,
    NDX: 21300,
  })[root] ?? 185;
const tick = (root: string) => (base(root) > 1000 ? 5 : 1);
function ns(day: string) {
  return String(BigInt(Date.parse(day + 'T15:45:00-05:00')) * 1000000n);
}
const am = (root: string) =>
  ['SPX', 'NDX', 'VIX', 'VIXW', 'RUT'].includes(root);
const fixed = (n: number, places = 0) =>
  fixedText({ units: BigInt(n), places }, true);
function fraction(n: number, d: number) {
  return d ? fixed(Math.round((n * 100000000) / d), 8) : null;
}
function comparison(pair: string, i: number): PairComparison {
  const other = 42650 + i * 71;
  const matched = other - (i === 4 ? 3420 : 74 + i * 3);
  const quoted = matched - 204;
  const signed = quoted - 2681;
  const agreed = signed - (pair.includes('strict') ? 1128 : 85);
  const same = quoted - (pair.includes('strict') ? 1494 : 51);
  const cash = 9354800 + i * 173;
  const sameCash = cash - (pair.includes('strict') ? 331946 : 47087);
  return {
    pair,
    base: matched + 5,
    other,
    matched,
    conflicts: 0,
    quoted,
    same_quote: same,
    signed,
    agreed,
    premium: String(cash),
    agreed_premium: String(sameCash),
    coverage: fraction(matched, other),
    agreement: fraction(agreed, signed),
    weighted: fraction(sameCash, cash),
    max_weight: '0.0482',
    effective: '2158.41',
    signed_rate: fraction(signed, matched),
    quote_rate: fraction(same, quoted),
  };
}
function session(
  root: string,
  day: string,
  i = 0,
  summary = false,
): OptionSession {
  const b = base(root),
    previous = weekday(day, -1),
    active = !am(root);
  const curve =
    summary || !active
      ? []
      : Array.from({ length: 21 }, (_, j) => ({
          spot: fixed(b * (90 + j), 2),
          net: String((j - 9) * Math.max(4, 110 - (j - 11) ** 2) * 81500),
        }));
  return {
    session_date: day,
    prior_date: previous,
    business_date: previous,
    pending: false,
    generated_ns: ns(day),
    multiplier: 100,
    interruptions: i === 4 ? 1 : 0,
    source_conflicts: 0,
    stream_open: false,
    stream_invalid: 0,
    released: false,
    rejected: 0,
    contracts: 1152,
    eligible: 1091,
    positive_oi: 1008,
    modelled: active ? 987 : 0,
    spot: fixed(b * 100 + 12, 2),
    valuation_ms: 56700000,
    curve,
    crossings: curve.length
      ? [{ lower_spot: curve[9].spot, upper_spot: curve[9].spot }]
      : [],
    trades: 42730 + i * 71,
    live: 42581 + i * 68,
    recovered: 149 + i * 3,
    missing: 221,
    corrections: 6,
    conflicts: 0,
    same_ms: 1589,
    unstable: 815,
    signed: 38245 + i * 71,
    unusual: 62,
    sources: ['oi', 'minute', 'ordered', 'strict', 'inclusive'].map((kind) => ({
      kind,
      total: kind === 'oi' ? 1 : 39,
      ready: kind === 'oi' ? 1 : 39,
      empty: 0,
      failed: 0,
      paused: 0,
      latest: ns(day),
    })),
    comparisons: Object.keys(pairs).map((k) => comparison(k, i)),
  };
}

function sample(
  root: string,
  day: string,
  expiry: string,
  strike: string,
  right: string,
  j: number,
  older = 0,
): OptionCell {
  const b = base(root),
    k = (Number(strike) - b) / tick(root),
    seed =
      Math.abs(k * 31 + j * 37 + older * 11 + (right === 'C' ? 1 : 17)) % 53;
  const center = (right === 'C' ? 1 : -1) * ((j % 4) + 2);
  const liquidity = Math.max(2, 60 - Math.abs(k - center) * 5);
  const open = (age: number) => {
    const v = Math.abs(k * 31 + j * 37 + (right === 'C' ? 1 : 17)) % 53;
    const drift = ((age * ((v % 5) + 1) + v) % 13) * liquidity;
    return liquidity * (v + 3) * (j % 3 === 1 ? 3 : 1) * 7 + v * 8 + drift;
  };
  const oi = open(older);
  const change = oi - open(older + 1);
  const volume = Math.max(
    2,
    ((liquidity ** 2 * (seed + 12) * 3) / (j + 5)) | 0,
  );
  const unknown = Math.floor(volume / 10);
  const size = volume - unknown;
  const bought = Math.floor((size * (seed + 5)) / 67);
  const sold = size - bought;
  const rate = 125 + j * 36 + seed;
  const dealer = String(sold - bought);
  const spot = fixed(b * 100 + 12, 2);
  const gamma = fixed((100 + j) * (12 - Math.min(11, Math.abs(k))), 5);
  const money = multiply(gamma, spot, spot);
  const missing = older === 0 && j === 4 && k === -3 && right === 'C';
  return {
    expiry,
    strike,
    right,
    last_trade: am(root) ? weekday(expiry, -1) : expiry,
    oi: missing ? null : String(oi),
    previous: String(oi - change),
    change: missing ? null : String(change),
    volume: String(volume),
    tape_volume: String(volume),
    premium: String(volume * rate),
    buy: String(bought * rate),
    sell: String(sold * rate),
    dealer,
    unknown: String(unknown),
    gamma,
    iv: fixed(196 + seed + j * 9, 3),
    spot,
    spot_ms: 56699960,
    greek_ms: 56700000,
    greek_source: 'minute',
    greek_ns: ns(day),
    publication_ms: missing ? null : 23400000,
    oi_ns: missing ? null : ns(day),
    gex: missing ? null : multiply(money, String(oi)),
    flow_gex: multiply(money, dealer),
  };
}
export function matrixSample(q: MatrixQuery): OptionHeatmap {
  const { root, session_date: day } = q;
  const b = base(root),
    t = tick(root),
    n = Math.min(b - 1, 24);
  const all = Array.from({ length: 2 * n + 1 }, (_, i) =>
    String(b + (n - i) * t),
  );
  const dates = [0, 1, 4, 8, 15, 29, 43, 64, 92, 126, 183, 365]
    .map((n) => shift(day, n + (am(root) ? 1 : 0)))
    .filter((d) => !q.zero_dte || (am(root) ? weekday(d, -1) : d) === day);
  const expiry_offset = Math.min(q.expiry_offset ?? 0, dates.length);
  const expiries = dates.slice(expiry_offset, expiry_offset + 8);
  const row = q.center ? all.indexOf(closest(all, q.center)) : n;
  const strike_offset = Math.min(
    q.strike_offset ??
      Math.max(0, Math.min((row < 0 ? all.length : row) - 10, all.length - 21)),
    all.length,
  );
  const strikes = all.slice(strike_offset, strike_offset + 21);
  const cells = strikes.flatMap((s) =>
    expiries.flatMap((date, j) =>
      ['C', 'P'].map((side) =>
        sample(root, day, date, s, side, j + expiry_offset),
      ),
    ),
  );
  return {
    access,
    root,
    session_date: day,
    report: session(root, day),
    pending: false,
    expiry_offset,
    expiry_count: dates.length,
    strike_count: all.length,
    strike_offset,
    strikes,
    expiries,
    cells,
  };
}

function examplePrint(q: PrintQuery, i: number): OptionPrint {
  const ms = 56635132 - i * 26593,
    right = q.right ?? (i % 3 ? 'C' : 'P');
  const root = q.root;
  const price = 125 + (i % 18);
  const buy = i % 3 !== 1,
    unstable = i % 8 === 2,
    missing = i % 11 === 5;
  const size = String(q.unusual || i % 4 === 0 ? 1050 + i * 17 : 7 + i * 2);
  const book = (positive: boolean, t: number): QuoteMatch => ({
    price: fixed(price, 2),
    size,
    available_ns: ns(q.session_date),
    quote_ms: t,
    bid: fixed(price - (positive ? 4 : 0), 2),
    ask: fixed(price + (positive ? 0 : 4), 2),
    bid_size: '180',
    ask_size: '140',
    bid_exchange: 5,
    ask_exchange: 4,
    bid_condition: 50,
    ask_condition: 50,
    dealer: (positive ? '-' : '') + size,
    side: positive ? 'buy' : 'sell',
  });
  const live = missing
    ? null
    : {
        ...book(buy, ms),
        stream_start_ns: ns(q.session_date),
        trade_order: String(92000 - 3 * i),
        quote_order: String(91999 - 3 * i),
      };
  return {
    expiry: q.expiry ?? shift(q.session_date, (i % 3) + (am(root) ? 1 : 0)),
    strike: q.strike ?? String(base(root) + ((i % 13) - 6) * tick(root)),
    right,
    ms,
    sequence: String(9100000000000034n - BigInt(i)),
    exchange: 4 + (i % 3),
    condition: 18,
    unusual: !!q.unusual || i % 4 === 0,
    quality: unstable ? 'unstable' : 'ordered',
    live,
    ordered: book(buy, ms),
    strict: book(unstable ? !buy : buy, ms - 14),
    inclusive: book(buy, ms),
  };
}
export function printsSample(q: PrintQuery): OptionPrintPage {
  const { root, session_date: day, expiry, strike, right } = q;
  const offset = q.before ? 50 : 0;
  const rows = Array.from({ length: offset ? 12 : 50 }, (_, i) =>
    examplePrint(q, i + offset),
  );
  const detail = expiry && strike && right && !offset;
  const history = detail
    ? Array.from({ length: 23 }, (_, i) => {
        let date = day;
        for (let x = i; x < 22; x++) date = weekday(date, -1);
        const j = [0, 1, 4, 8, 15, 29, 43, 64, 92, 126, 183, 365].indexOf(
          Math.round((Date.parse(expiry) - Date.parse(day)) / 86400000) -
            (am(root) ? 1 : 0),
        );
        return {
          session_date: date,
          pending: false,
          cell: sample(
            root,
            date,
            expiry,
            strike,
            right,
            Math.max(0, j),
            22 - i,
          ),
        };
      })
    : [];
  const minutes: OptionMinute[] = detail
    ? Array.from({ length: 376 }, (_, i) => {
        const m = i + 570;
        const buy = ((i * 13) % 41) ** 2 * 53,
          sell = ((i * 7) % 36) ** 2 * 57;
        return {
          minute: m,
          flow: {
            volume: String(540 + i),
            buy: String(buy),
            sell: String(sell),
            premium: String(buy + sell + 2120),
            unknown: '17',
            dealer: String(i % 2 ? i : -i),
          },
          greeks: {
            ms: m * 60000,
            spot_ms: m * 60000 - 50,
            available_ns: ns(day),
            spot: fixed(
              base(root) * 100 - 164 + Math.floor(i / 2) + (i % 17),
              2,
            ),
            iv: fixed(212 + (i % 15), 3),
            gamma: fixed(226 + (i % 12), 4),
          },
        };
      })
    : [];
  const observed = history.length
    ? {
        first: history[0].session_date,
        last: day,
        days: history.length,
        flow_days: history.length,
        pending_days: 0,
        volume: sum(history.map((h) => h.cell.tape_volume)),
        unknown: sum(history.map((h) => h.cell.unknown)),
        dealer: sum(history.map((h) => h.cell.dealer)),
      }
    : null;
  return {
    access,
    root,
    session_date: day,
    expiry,
    strike,
    right,
    unusual: !!q.unusual,
    pending: false,
    observed,
    rows,
    minutes,
    history,
    before: q.before,
    next_cursor: offset ? null : 'example-next-page',
  };
}
export function auditSample(q: AuditQuery): OptionReconciliation {
  const sessions: OptionSession[] = [];
  for (let day = q.end; day >= q.start; day = weekday(day, -1))
    sessions.push(session(q.root, day, sessions.length, true));
  return { access, ...q, sessions };
}
