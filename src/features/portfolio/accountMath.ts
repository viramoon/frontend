import type { AccountDay, AccountSummary } from '../../api/generated/types.gen';
import {
  decimalAdd,
  decimalDivide,
  decimalSubtract,
  compareDecimals,
  fixedDecimal,
  fixedText,
  zeroDecimal,
  type FixedDecimal,
} from '../../domain/decimal';

export type MoneyValue = string | null | undefined;
export const dayMs = 86_400_000;
export const dateOf = (at: number) => new Date(at).toISOString().slice(0, 10);

export function accountScope(a: AccountSummary) {
  return JSON.stringify([
    a.id,
    a.view_id,
    a.source,
    a.mode,
    a.account_type,
    a.currency,
  ]);
}

export function total(values: MoneyValue[]) {
  if (!values.length) return null;
  let result = zeroDecimal;
  for (const v of values) {
    const n = fixedDecimal(v ?? '');
    if (!n) return null;
    result = decimalAdd(result, n);
  }
  return fixedText(result, true);
}

export function cohorts(accounts: AccountSummary[]) {
  const sets = new Map<string, AccountSummary[]>();
  for (const row of accounts) {
    const key = row.mode + '/' + row.currency;
    const group = sets.get(key) ?? [];
    group.push(row);
    sets.set(key, group);
  }
  return Array.from(sets, ([key, rows]) => {
    const available = rows.filter(
      (row) => row.state === 'ready' && row.equity != null,
    );
    return {
      key,
      rows,
      ready: available.length,
      equity: total(available.map((row) => row.equity)),
      realized: total(available.map((row) => row.realized)),
      unrealized: total(available.map((row) => row.unrealized)),
    };
  });
}

/** UI precision only. Keep the original next to the compact representation. */
export function compact(value: string, places = 2) {
  const n = fixedDecimal(value);
  if (!n) return '—';
  if (n.places <= places) return fixedText(n, true);
  const rounded = decimalDivide(n, { units: 1n, places: 0 }, places);
  return rounded && rounded.units !== 0n ? fixedText(rounded, true) : value;
}

export function signed(value: MoneyValue, places = 2) {
  if (value == null) return '—';
  const v = compact(value, places);
  return compareDecimals(value, '0') === 1 ? '+' + v : v;
}

/** A rolling cash-adjusted P&L and peak drop, starting at the selected opening
 * equity. If a flow interval is unverified we cannot compare across it. */
export function drawdowns(history: AccountDay[]) {
  const base = fixedDecimal(history[0]?.equity ?? '');
  let peak = base;
  let change: FixedDecimal | null =
    base && base.units > 0n ? zeroDecimal : null;
  let worst: string | null = null;
  const rows = history.map((row, i) => {
    const delta = fixedDecimal(row.pnl ?? '');
    if (i > 0)
      change = change && delta && !row.gap ? decimalAdd(change, delta) : null;
    let drawdown = null;
    if (peak && base && change) {
      const adjusted = decimalAdd(base, change);
      if (decimalSubtract(adjusted, peak).units > 0n) peak = adjusted;
      const ratio = decimalDivide(decimalSubtract(adjusted, peak), peak, 6, 2);
      if (ratio) {
        drawdown = fixedText(ratio, true);
        if (worst === null || compareDecimals(drawdown, worst) === -1)
          worst = drawdown;
      }
    }
    return {
      ...row,
      adjusted: change ? fixedText(change, true) : null,
      drawdown,
    };
  });
  const complete = rows.length > 1 && rows.at(-1)?.drawdown != null;
  return { rows, worst: complete ? worst : null, complete };
}

export function svgPoints(series: MoneyValue[]) {
  const values = series.map((v) => fixedDecimal(v ?? ''));
  let min: FixedDecimal | undefined;
  let max: FixedDecimal | undefined;
  for (const value of values)
    if (value) {
      if (!min || decimalSubtract(value, min).units < 0n) min = value;
      if (!max || decimalSubtract(value, max).units > 0n) max = value;
    }
  const span = max && min ? decimalSubtract(max, min) : null;
  return {
    low: min ? fixedText(min, true) : null,
    high: max ? fixedText(max, true) : null,
    points: values.map((v, index) => {
      if (!span || !v || !min) return null;
      const ratio = decimalDivide(decimalSubtract(v, min), span, 5);
      // The sole numerical conversion is a normalized drawing coordinate.
      return {
        x: series.length === 1 ? 500 : (index / (series.length - 1)) * 1000,
        y: ratio ? 96 - Number(ratio.units) * 0.00092 : 50,
      };
    }),
  };
}

export function calendarDays(month: string) {
  const start = Date.parse(month + '-01T00:00:00Z');
  const date = new Date(start);
  const days = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const blanks = (date.getUTCDay() + 6) % 7;
  return Array.from({ length: days + blanks }, (_, i) =>
    i < blanks ? null : dateOf(start + (i - blanks) * dayMs),
  );
}

export function duration(opened: number | null | undefined, closed: number) {
  if (opened == null || opened > closed) return '未知';
  const seconds = Math.floor((closed - opened) / 1000);
  if (seconds < 60) return seconds + ' 秒';
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return mins + ' 分钟';
  const hours = Math.floor(mins / 60);
  return hours < 24
    ? hours + ' 小时 ' + (mins % 60) + ' 分'
    : Math.floor(hours / 24) + ' 天 ' + (hours % 24) + ' 小时';
}
