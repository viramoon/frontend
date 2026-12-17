import { expect, it } from 'vitest';
import { WebRequestError } from '../api';
import type {
  InterestContract,
  InterestDay,
  InterestPoint,
} from '../api/generated/types.gen';
import { chartModel } from '../features/options/interest/chart';
import { replayInterest } from '../features/options/interest/fixture';
import {
  aligned,
  dateProblem,
  eastern,
  formatCount,
  matchedRate,
  ratio,
  total,
  valueAt,
} from '../features/options/interest/model';
import { refreshPolicy } from '../features/options/interest/refresh';
import {
  movement,
  strikeId,
  strikes,
} from '../features/options/interest/strikes';

function point(
  minute: number,
  count: string | null,
  observed = 1,
): InterestPoint {
  return {
    minute,
    calls: count,
    puts: null,
    observed_at: '2025-03-10T13:30:01Z',
    observed_contracts: observed,
  };
}
function candidate(
  strike: string,
  con_id: number,
  current: string | null,
  previous?: string,
): InterestContract {
  const mark = (value: string) => ({
    observed_at: '2025-03-10T13:30:01Z',
    value,
  });
  return {
    con_id,
    strike,
    multiplier: '100',
    right: 'call',
    current: current == null ? null : mark(current),
    previous: previous ? mark(previous) : null,
  };
}

it('keeps zero, absent sides, signed changes and one-contract differences above 2^53 distinct', () => {
  const n = '9007199254740993';
  expect(total(point(570, null))).toBeNull();
  expect(total(point(570, '0'))).toBe(0n);
  expect(total({ calls: n, puts: n })).toBe(18014398509481986n);
  expect(formatCount(n)).toBe('9,007,199,254,740,993');
  expect(formatCount(1n, true)).toBe('+1');
  expect(movement(candidate('100', 1, n, '9007199254740992'))).toBe(1n);
  expect(movement(candidate('100', 1, null, '0'))).toBeNull();
  const rows = [n, '9007199254740994'].map((count, i) => ({
    minute: 570 + 5 * i,
    current: point(570 + 5 * i, count),
    previous: undefined,
  }));
  const chart = chartModel(rows, 'total', false, 5)!;
  expect(chart.axis.y(9007199254740993n)).toBeGreaterThan(
    chart.axis.y(9007199254740994n),
  );
  expect(chart.paths[1].line).not.toContain('NaN');
  expect(valueAt(rows[0].current, 'puts')).toBeNull();
});

it('uses only actual overlapping buckets for change cursors, breaks on gaps and coverage changes', () => {
  const first = {
    ...point(570, '8'),
    change: { calls: '-3', puts: null, matched_contracts: 1 },
  };
  const rows = [
    { minute: 570, current: first, previous: point(570, '11') },
    { minute: 575, current: point(575, '8'), previous: undefined },
    { minute: 580, current: point(580, '15', 2), previous: undefined },
    { minute: 590, current: point(590, '17', 2), previous: undefined },
  ];
  const change = chartModel(rows, 'change', false, 5)!;
  expect(change.cursors.map((p) => p.minute)).toEqual([570]);
  expect(change.low).toBe(-3n);
  expect(change.axis.ticks).toContain(0n);
  expect(chartModel(rows, 'puts', false, 5)).toBeNull();
  const chart = chartModel(rows, 'total', true, 5)!;
  expect(chart.cursors.map((p) => p.side)).toEqual([
    'previous',
    'current',
    'current',
    'current',
    'current',
  ]);
  expect(chart.paths[1].line.match(/L/g)).toHaveLength(1);
  expect(chart.paths[1].line.match(/M/g)).toHaveLength(3);
  expect(chartModel(rows.slice(0, 1), 'total', false, 5)?.cursors[0].pos).toBe(
    0.5,
  );
});

it('stable strike identity survives scale changes, ties, zero and a newly discovered fractional strike', () => {
  const initial = [candidate('10', 1, '0'), candidate('100', 2, '5')];
  const old = strikes(initial);
  const chosen = old.ordered[1].id;
  const updated = strikes([
    ...initial,
    candidate('10.5', 3, '8'),
    candidate('100.000', 4, '3'),
  ]);
  expect(strikeId('00100.00')).toBe(chosen);
  expect(
    updated.ordered
      .filter((row) => row.id === chosen)
      .map((row) => row.contract.con_id),
  ).toEqual([2, 4]);
  expect(updated.bands.map((row) => row.call)).toEqual([0n, 8n, 8n]);
  expect(updated.put).toEqual([]);
  expect(updated.call).toEqual(['10.5', '100']);
  expect(strikes([candidate('99', 1, '0')]).call).toEqual([]);
});

it('withholds Put/Call when coverage, a side or the denominator is missing', () => {
  const current = { ...point(570, '3', 2), puts: '2' };
  const day: InterestDay = {
    session_date: '2025-03-10',
    candidate_contracts: 2,
    points: [current],
    truncated: false,
    discovery_complete: true,
  };
  expect(ratio(day)).toBe('0.667');
  expect(ratio({ ...day, truncated: true })).toBeNull();
  expect(ratio({ ...day, discovery_complete: false })).toBeNull();
  expect(ratio({ ...day, candidate_contracts: 3 })).toBeNull();
  expect(ratio({ ...day, points: [{ ...current, calls: '0' }] })).toBeNull();
  expect(ratio({ ...day, points: [{ ...current, puts: null }] })).toBeNull();
});

it('aligns Friday before daylight saving with Monday after it and validates calendar dates', () => {
  expect(eastern('2025-03-07T14:31:00Z')).toBe('09:31:00');
  expect(eastern('2025-03-10T13:31:00Z')).toBe('09:31:00');
  expect(eastern('2025-03-10T03:31:00Z', true)).toBe('2025-03-09 23:31:00');
  expect(dateProblem({ expiry: '2025-02-29' })).toBeTruthy();
  expect(dateProblem({ expiry: '2024-02-29' })).toBeNull();
  expect(
    dateProblem({ expiry: '2025-03-07', session_date: '2025-03-10' }),
  ).toBeTruthy();
  expect(
    dateProblem(
      { expiry: '2025-03-14', compare_date: '2025-03-10' },
      '2025-03-10',
    ),
  ).toBeTruthy();
});

it('blocks interval, reconnect and focus refresh together on pause, denial, invalid query or throttling', () => {
  for (const enabled of [true, false]) {
    const rule = refreshPolicy(enabled);
    for (const status of [200, 400, 401, 403, 429, 503]) {
      const query = {
        state: {
          error: status === 200 ? null : new WebRequestError(status, 'example'),
        },
      };
      const auto = enabled && [200, 503].includes(status);
      expect(rule.refetchOnWindowFocus(query)).toBe(auto);
      expect(rule.refetchOnReconnect(query)).toBe(auto);
      expect(rule.refetchInterval(query)).toBe(auto ? 30_000 : false);
    }
  }
});

it('keeps replay contracts, summary and matched timeline consistent and does not interpolate a missing bucket', async () => {
  const signal = new AbortController().signal;
  const { window, fixtureGamma } = await replayInterest(
    { symbol: 'SPY' },
    signal,
  );
  const rows = aligned(window);
  expect(rows).toHaveLength(14);
  expect(rows.find((row) => row.minute === 605)?.current).toBeUndefined();
  expect(rows.find((row) => row.minute === 585)?.current?.change).toBeNull();
  expect(total(rows.at(-1)?.current)).toBe(830n);
  expect(total(rows.at(-1)?.previous)).toBe(810n);
  expect(window.contracts.reduce((n, c) => n + movement(c)!, 0n)).toBe(
    total(window.latest_change),
  );
  expect(fixtureGamma?.valid).toBe(3);
  const later = await replayInterest(
    { symbol: 'SPY', expiry: '2026-11-27' },
    signal,
  );
  expect(later.fixtureGamma).toBeUndefined();
  expect(ratio(later.window.current)).toBeNull();
  const empty = await replayInterest({ symbol: 'QQQ' }, signal);
  expect(empty.window.current.points).toEqual([]);
  expect(empty.window.previous).toBeNull();
});

it('computes percentages on the matched set, excludes additions and never divides by zero', () => {
  const rate = (previous: string, current: string, delta: string) =>
    matchedRate({
      latest_change: { calls: delta, puts: null, matched_contracts: 1 },
      contracts: [
        candidate('10', 1, current, previous),
        candidate('100', 2, '999'),
        candidate('101', 3, null, '555'),
      ],
    });
  expect(rate('810', '830', '20')).toBe('+2.47%');
  expect(rate('100', '89', '-11')).toBe('-11%');
  expect(rate('0', '11', '11')).toBe('基数为零');
  expect(rate('9007199254740992', '9007199254740993', '1')).toBe('增幅 <0.01%');
  expect(rate('10', '10', '0')).toBe('0%');
  expect(rate('10', '11', '2')).toBeNull();
});
