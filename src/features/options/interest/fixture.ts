// Deterministic synthetic receipts. Only loaded on explicit market replay.
import type {
  InterestChange,
  InterestContract,
  InterestDay,
  InterestPoint,
  InterestWindow,
} from '../../../api/generated/types.gen';
import { optionsFixtureAdapter } from '../optionsFixture';
import type { ExposureReading } from '../optionsData';
import { decimalKeys } from '../decimal';
import {
  clock,
  compare,
  dateProblem,
  type GammaReading,
  type InterestReading,
  type Selection,
} from './model';

const instruments = ['SPY.ARCA', 'AAPL.XNAS', 'QQQ.XNAS'];
const underlyings = instruments.map((instrument_id, i) => ({
  instrument_id,
  con_id: 900_001 + i,
  symbol: instrument_id.split('.')[0],
}));
const dates = ['2026-11-17', '2026-11-18', '2026-11-19'];
const today = dates[2];
type Ready = Extract<ExposureReading, { kind: 'ready' }>;
type Contract = Ready['contracts'][number] & { con_id: number };

function levels(contracts: Contract[], day: number, minute: number) {
  return contracts.map(({ oi, right }) => {
    if (oi === null || oi === '0') return oi;
    // A few discrete corrections, including flat runs and a genuine zero.
    const shift =
      right === 'call'
        ? [-27n, 28n, 0n][day] + (minute < 595 ? -12n : 0n)
        : [35n, -48n, 0n][day] + (minute < (day === 2 ? 610 : 600) ? 19n : 0n);
    return (BigInt(oi) + shift).toString();
  });
}

function change(
  current?: InterestPoint,
  prior?: InterestPoint,
): InterestChange | null {
  if (!current || !prior) return null;
  const difference = (side: 'calls' | 'puts') =>
    current[side] == null || prior[side] == null
      ? null
      : (BigInt(current[side]) - BigInt(prior[side])).toString();
  return {
    calls: difference('calls'),
    puts: difference('puts'),
    matched_contracts: current.observed_contracts,
  };
}

function session(
  date: string,
  contracts: Contract[],
  businessDate?: string | null,
): InterestDay {
  const points: InterestPoint[] = [];
  const day = dates.indexOf(date);
  if (day >= 0 && contracts.length) {
    for (let minute = 570; minute <= 635; minute += 5) {
      if ((day === 2 && minute === 605) || (day === 1 && minute === 585))
        continue;
      const values = levels(contracts, day, minute);
      const sum = (right: 'call' | 'put') => {
        const valid = values.filter(
          (v, i): v is string => v != null && contracts[i].right === right,
        );
        return valid.length
          ? valid.reduce((acc, value) => acc + BigInt(value), 0n).toString()
          : null;
      };
      // These fixed dates are Eastern standard time (UTC−5).
      points.push({
        minute,
        observed_at: date + 'T' + clock(minute + 302) + ':00Z',
        observed_contracts: values.filter((v) => v != null).length,
        calls: sum('call'),
        puts: sum('put'),
      });
    }
  }
  return {
    session_date: date,
    business_date: points.length && date === today ? businessDate : null,
    candidate_contracts: day >= 0 ? contracts.length : 0,
    discovery_complete: Boolean(contracts.length && day >= 0),
    truncated: false,
    points,
  };
}

function gamma(view: Ready, contracts: Contract[]): GammaReading {
  const absolute = view.scenarios.absolute;
  const eligible = contracts.filter(
    (c) => c.oi !== null && c.gamma !== null && c.iv !== null,
  );
  const strikes = absolute.byStrike.filter((row) => row.zeroDte != null);
  const keys = decimalKeys(strikes.map((row) => row.zeroDte!));
  const largest = strikes
    .map((row, i) => ({ row, key: keys[i] }))
    .sort((a, b) => compare(b.key, a.key))[0];
  return {
    spot: view.spot,
    spotAt: view.asOf,
    asOf: view.asOf,
    model: view.modelVersion,
    absolute: absolute.byExpiry.find((row) => row.expiry === today)?.exposure,
    wall: largest?.row.strike,
    valid: eligible.length,
    candidates: contracts.length,
    partial: eligible.length !== contracts.length,
  };
}

export async function replayInterest(
  query: Selection,
  signal: AbortSignal,
): Promise<InterestReading> {
  const error = dateProblem(query, today);
  if (error) throw new Error(error);
  const selected = underlyings.find((row) =>
    query.underlying_con_id !== undefined
      ? row.con_id === query.underlying_con_id
      : row.symbol === (query.symbol ?? 'SPY'),
  );
  const reading = await optionsFixtureAdapter.read(
    selected?.symbol ?? '',
    signal,
  );
  const view = reading.exposure.kind === 'ready' ? reading.exposure : null;
  const date =
    query.session_date ??
    (query.expiry && query.expiry < today ? query.expiry : today);
  const expiry = query.expiry ?? date;
  const all = (view?.contracts ?? []).map((c, i) => ({
    ...c,
    con_id: (selected?.con_id ?? 0) * 10 + i + 1,
  }));
  const rows = all.filter((c) => c.expiry === expiry);
  const available = rows.length ? dates : [];
  const earlier =
    query.compare_date ?? available.filter((d) => d < date).at(-1);
  const previous = earlier ? session(earlier, rows) : null;
  const current = session(date, rows, view?.oiDate);
  for (const point of current.points) {
    point.change = change(
      point,
      previous?.points.find((v) => v.minute === point.minute),
    );
  }
  const marks = (day?: InterestDay | null) => {
    const point = day?.points.at(-1);
    return day && point
      ? levels(rows, dates.indexOf(day.session_date), point.minute).map(
          (value) =>
            value == null ? null : { observed_at: point.observed_at, value },
        )
      : [];
  };
  const now = marks(current);
  const old = marks(previous);
  const contracts: InterestContract[] =
    now.length || old.length
      ? rows.map(({ strike, right, multiplier, con_id }, i) => ({
          strike,
          right,
          multiplier,
          con_id,
          current: now[i],
          previous: old[i],
        }))
      : [];
  const window: InterestWindow = {
    market_date: today,
    expiry,
    as_of: reading.asOf,
    started_at: '2026-11-17T13:00:00Z',
    retained_from: '2026-11-13',
    phase: 'online',
    bucket_minutes: 5,
    underlyings,
    underlying_con_id: selected?.con_id ?? query.underlying_con_id,
    available_expiries: [...new Set(all.map((c) => c.expiry))].sort(),
    available_dates: available,
    contracts,
    current,
    previous,
    latest_change: change(current.points.at(-1), previous?.points.at(-1)),
  };
  return {
    window,
    fixtureSeed: reading.fixtureSeed,
    fixtureGamma:
      view && date === today && expiry === today
        ? gamma(view, rows)
        : undefined,
  };
}
