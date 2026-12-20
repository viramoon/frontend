// Hand-authored demo windows. No provider response or real contract is embedded.
import type {
  CoverageBar,
  CoverageDay,
  MinuteCoverage,
} from '../../api/generated/types.gen';
import { type Query, replayDay, shift } from './model';

function syntheticBar(minute: number, asset: string): CoverageBar {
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
  const asset = q.expiry
    ? 'option'
    : q.symbol.startsWith('VX-')
      ? 'future'
      : ['SPX', 'VIX', 'NDX', 'RUT', 'XSP', 'VVIX'].includes(q.symbol)
        ? 'index'
        : 'equity';
  const days: CoverageDay[] = [];
  const bars: CoverageBar[] = [];
  const morning = ['VIX', 'VIXW', 'SPX', 'NDX', 'RUT'].includes(q.symbol);
  for (let d = q.start; d <= q.end; d = shift(d, 1)) {
    const day: CoverageDay = {
      session_date: d,
      start_minute: 570,
      minutes: '',
      state: 'closed',
    };
    days.push(day);
    if ([0, 6].includes(new Date(d).getUTCDay()) || d === '2025-11-27')
      continue;
    if (
      (q.expiry && (d > q.expiry || (morning && d === q.expiry))) ||
      (asset === 'future' && d.replaceAll('-', '') >= q.symbol.slice(3))
    ) {
      day.state = 'outside';
      continue;
    }
    const current = d === replayDay;
    const n = Number(d.slice(-2));
    const length = d === '2025-11-28' ? 210 : 390;
    const codes = Array<string>(length).fill(
      current && asset === 'option' ? 'p' : 'b',
    );
    day.state = current ? 'pending' : 'complete';
    if (current) {
      codes.fill('n', 29, 35);
      codes.fill('r', 116, 123);
      codes.fill('w', 246, 257);
      codes.fill('f', 257);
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
    day.minutes = codes.join('');
    if (q.detail === d)
      codes.forEach((c, i) => {
        if (c === 'b' || c === 'p')
          bars.push(syntheticBar(day.start_minute + i, asset));
      });
  }
  return {
    access: {
      source: q.expiry ? 'thetadata' : 'ibkr',
      product: q.expiry ? 'options' : 'underlying',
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
