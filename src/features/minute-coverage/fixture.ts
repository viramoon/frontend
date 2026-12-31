// Hand-authored demo windows. No provider response or real contract is embedded.
import type {
  CoverageBar,
  CoverageDay,
  MinuteCoverage,
} from '../../api/generated/types.gen';
import {
  futureExpiry,
  historicalIndex,
  morningSeries,
} from '../../domain/market/reference';
import { type Query, replayDay, shift } from './model';

function syntheticBar(
  minute: number,
  asset: string,
  symbol: string,
): CoverageBar {
  if (symbol === 'TICK-NYSE' || symbol === 'TICK-NASD') {
    const value = String((minute % 5) - 2);
    return {
      minute,
      open: value,
      high: '2',
      low: '-2',
      close: value,
      volume: null,
      trades: null,
    };
  }
  const digits = asset === 'option' ? '2' : '128';
  const price = (p: number) => digits + '.' + String(p).padStart(2, '0');
  const base = 20 + ((minute * 13) % 45);
  return {
    minute,
    open: price(base),
    high: price(base + 7),
    low: price(base - 3),
    close: price(base + 2),
    volume: asset === 'index' ? null : String(72 + (minute % 17)),
    trades: asset === 'option' ? '9' : null,
  };
}

export function sample(q: Query): MinuteCoverage {
  const expiry = futureExpiry(q.symbol);
  const asset = q.expiry
    ? 'option'
    : expiry
      ? 'future'
      : historicalIndex(q.symbol)
        ? 'index'
        : 'equity';
  const days: CoverageDay[] = [];
  const bars: CoverageBar[] = [];
  const morning = morningSeries(q.symbol);
  for (let d = q.start; d <= q.end; d = shift(d, 1)) {
    const day: CoverageDay = {
      session_date: d,
      start_minute: asset === 'future' ? 0 : 570,
      minutes: '',
      state: 'closed',
    };
    days.push(day);
    if (
      [0, 6].includes(new Date(d).getUTCDay()) ||
      (asset !== 'future' && d === '2025-11-27')
    )
      continue;
    if (
      (q.expiry && (d > q.expiry || (morning && d === q.expiry))) ||
      (expiry && d >= expiry)
    ) {
      day.state = 'outside';
      continue;
    }
    const current = d === replayDay;
    const n = Number(d.slice(-2));
    const length =
      asset === 'future'
        ? (['2025-11-27', '2025-11-28'].includes(d) ? 19 : 23) * 60
        : d === '2025-11-28'
          ? 210
          : 390;
    const codes = Array<string>(length).fill(
      current && asset === 'option' ? 'p' : 'b',
    );
    day.state = current ? 'pending' : 'complete';
    if (current) {
      codes.fill('n', 29, 35);
      codes.fill('r', 116, 123);
      codes.fill(q.product === 'mini' ? 'r' : 'w', 246, 257);
      codes.fill('f', asset === 'future' ? 1247 : 257);
      day.state = 'retry';
      day.reason = 'pacing';
    } else if (n % 11 === 0) {
      day.state = 'blocked';
      day.reason = 'not_entitled';
      codes.fill('x', 147);
    } else if (n % 5 === 0) {
      day.state = 'unplanned';
      codes.fill('u');
    } else if (n % 4 !== 0) {
      day.state = asset === 'option' ? 'checked' : 'retry';
      day.reason = 'partial';
      const start = 35 + n * 5;
      codes.fill('n', start, start + 8 + n);
      codes.fill('n', 295, 301);
    }
    if (asset === 'option' && day.state !== 'unplanned') {
      for (let m = 5; m < codes.length; m += 23) {
        if (codes[m] === 'b' || codes[m] === 'p')
          codes[m] = current ? 'q' : 'z';
      }
    }
    if (q.product === 'mini' && day.state !== 'unplanned') {
      day.receipt = {
        attempt_count: 0,
        archive_replicas_verified: false,
        research_snapshot_published: false,
        due_ms: current ? Date.parse(replayDay + 'T19:00:00Z') : null,
        failure_cause: day.reason ?? null,
        settled_sparse: false,
      };
    }
    day.minutes = codes.join('');
    if (q.detail === d)
      codes.forEach((c, i) => {
        if (c === 'b' || c === 'p')
          bars.push(syntheticBar(day.start_minute + i, asset, q.symbol));
      });
  }
  return {
    access: {
      source: q.expiry
        ? 'thetadata'
        : q.product === 'mini'
          ? 'databento'
          : 'ibkr',
      product: q.expiry
        ? 'options'
        : q.product === 'mini'
          ? 'equs.mini'
          : 'underlying',
      license: 'synthetic',
      display_live: true,
      derive_non_display: true,
      record_local: true,
      backup_personal_drive: false,
    },
    as_of: replayDay + 'T18:47:15Z',
    asset,
    days,
    bars,
    detail: q.detail,
    symbol: q.symbol,
    expiry: q.expiry,
    strike: q.strike,
    right: q.right,
  };
}
