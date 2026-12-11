import { sessionDate } from './sessionDate';
import {
  decimalAdd,
  decimalDivide,
  decimalMultiply,
  decimalNegate,
  decimalSubtract,
  fixedDecimal,
  fixedText,
  type FixedDecimal,
  zeroDecimal,
} from './decimal';
import type { ChartBar } from './market/chart';

export type ReviewSignal = {
  signalSession: string | null;
  signalAt: string | null;
  signalClosePrice: string | null;
  targetQuantity: string | null;
  requestedQuantity: string | null;
  filledQuantity: string | null;
  reason: string | null;
  indicators: Record<string, string | null> | null;
  factorRank: string | null;
};

export type DecisionSnapshot = ReviewSignal & {
  closePrice: string | null;
  executionPrice: string | null;
  commission: string | null;
  slippageCost: string | null;
  targetWeight: string | null;
  claims: readonly (ReviewSignal & { recipe: string })[];
};

export type ReviewFill = {
  id: string;
  instrument: string;
  session: string;
  side: 'buy' | 'sell';
  quantity: string;
  price: string;
  fee: string | null;
  slippage: string | null;
  orderId?: string | null;
  executedAt?: string | null;
  snapshot?: DecisionSnapshot | null;
};

export type ReviewBlocked = {
  id: string;
  instrument: string;
  signalSession: string | null;
  session: string | null;
  reason: string;
  status: 'blocked' | 'reduced';
  requestedQuantity: string | null;
  filledQuantity: string | null;
  availableVolume: string | null;
  cashShortfall: string | null;
};

export type ReviewMarketState =
  | { kind: 'ready'; bars: readonly ChartBar[]; source?: string }
  | {
      kind:
        | 'idle'
        | 'loading'
        | 'offline'
        | 'denied'
        | 'legacy'
        | 'source_denied'
        | 'missing'
        | 'error';
      reason?: string;
    };

export type ReviewTrade = {
  id: string;
  instrument: string;
  direction: 'long' | 'short';
  entry: ReviewFill;
  exit: ReviewFill;
  quantity: string;
  holdingDays: number;
  pnl: string | null;
  pnlPercent: string | null;
  fee: string | null;
  slippage: string | null;
  totalCost: string | null;
};

type Lot = {
  fill: ReviewFill;
  quantity: FixedDecimal;
  used: FixedDecimal;
  remaining: FixedDecimal;
};

const dayMs = 86_400_000;

function holdingDays(entry: string, exit: string) {
  return (Date.parse(exit) - Date.parse(entry)) / dayMs;
}

function allocateCost(value: string | null, lot: Lot, nextUsed: FixedDecimal) {
  const cost = value === null ? null : fixedDecimal(value);
  if (!cost) return null;
  const places = Math.max(cost.places, 18);
  // Taking the difference of cumulative allocations preserves the fill's total.
  const allocated = (used: FixedDecimal) =>
    decimalDivide(decimalMultiply(cost, used), lot.quantity, places);
  const before = allocated(lot.used);
  const after = allocated(nextUsed);
  return before && after && decimalSubtract(after, before);
}

function tradeCost(
  entry: Lot,
  exit: Lot,
  amount: FixedDecimal,
  key: 'fee' | 'slippage',
) {
  const opening = allocateCost(
    entry.fill[key],
    entry,
    decimalAdd(entry.used, amount),
  );
  const closing = allocateCost(
    exit.fill[key],
    exit,
    decimalAdd(exit.used, amount),
  );
  return opening && closing ? decimalAdd(opening, closing) : null;
}

function percent(numerator: FixedDecimal, denominator: FixedDecimal) {
  const ratio = decimalDivide(numerator, denominator, 8, 2);
  return ratio && fixedText(ratio, true);
}

function closeTrade(entry: Lot, exit: Lot, amount: FixedDecimal): ReviewTrade {
  const direction = entry.fill.side === 'buy' ? 'long' : 'short';
  const fee = tradeCost(entry, exit, amount, 'fee');
  const slippage = tradeCost(entry, exit, amount, 'slippage');
  const entryPrice = fixedDecimal(entry.fill.price);
  const exitPrice = fixedDecimal(exit.fill.price);
  const change =
    entryPrice && exitPrice && decimalSubtract(exitPrice, entryPrice);
  const gross =
    change &&
    decimalMultiply(
      direction === 'long' ? change : decimalNegate(change),
      amount,
    );
  const net = gross && fee && decimalSubtract(gross, fee);
  return {
    id: JSON.stringify([entry.fill.id, exit.fill.id]),
    instrument: entry.fill.instrument,
    direction,
    entry: entry.fill,
    exit: exit.fill,
    quantity: fixedText(amount, true),
    holdingDays: holdingDays(entry.fill.session, exit.fill.session),
    pnl: net && fixedText(net, true),
    pnlPercent:
      net && entryPrice && percent(net, decimalMultiply(entryPrice, amount)),
    fee: fee && fixedText(fee, true),
    slippage: slippage && fixedText(slippage, true),
    totalCost: fee && slippage && fixedText(decimalAdd(fee, slippage), true),
  };
}

function consume(lot: Lot, amount: FixedDecimal) {
  lot.used = decimalAdd(lot.used, amount);
  lot.remaining = decimalSubtract(lot.remaining, amount);
}

export function pairReviewFills(fills: readonly ReviewFill[]): ReviewTrade[] {
  const trades: ReviewTrade[] = [];
  const positions = new Map<string, { lots: Lot[]; head: number }>();
  const ordered = [...fills].sort((left, right) =>
    left.session.localeCompare(right.session),
  );
  for (const fill of ordered) {
    const quantity = fixedDecimal(fill.quantity);
    if (!quantity || quantity.units <= 0n || !sessionDate(fill.session))
      continue;
    const incoming = { fill, quantity, used: zeroDecimal, remaining: quantity };
    const fifo = positions.get(fill.instrument) ?? { lots: [], head: 0 };
    while (incoming.remaining.units > 0n && fifo.head < fifo.lots.length) {
      const open = fifo.lots[fifo.head];
      if (open.fill.side === fill.side) break;
      const matched =
        decimalSubtract(open.remaining, incoming.remaining).units <= 0n
          ? open.remaining
          : incoming.remaining;
      trades.push(closeTrade(open, incoming, matched));
      consume(open, matched);
      consume(incoming, matched);
      if (open.remaining.units === 0n) fifo.head += 1;
    }
    if (fifo.head === fifo.lots.length) {
      fifo.lots = [];
      fifo.head = 0;
    }
    if (incoming.remaining.units > 0n) fifo.lots.push(incoming);
    positions.set(fill.instrument, fifo);
  }
  return trades;
}

export type TradeExcursion = { mae: string | null; mfe: string | null };

type ExcursionBar = Pick<ChartBar, 'time'> & {
  high: string | null;
  low: string | null;
};

function lowerBound<T>(
  rows: readonly T[],
  day: string,
  date: (row: T) => string,
) {
  let left = 0;
  let right = rows.length;
  while (left < right) {
    const middle = Math.floor((left + right) / 2);
    if (date(rows[middle]) < day) left = middle + 1;
    else right = middle;
  }
  return left;
}

const barSession = (bar: ExcursionBar) => bar.time.slice(0, 10);

/** Bars and expected sessions follow the ascending date order of the review API. */
export function tradeExcursions(
  trade: ReviewTrade,
  bars: readonly ExcursionBar[],
  sessions: readonly string[] = [],
): TradeExcursion {
  const unavailable = { mae: null, mfe: null };
  const price = fixedDecimal(trade.entry.price);
  if (!price || price.units <= 0n) return unavailable;
  const first = trade.entry.session;
  const last = trade.exit.session;
  if (first >= last) return unavailable;
  const included = new Set<string>();
  let adverse = zeroDecimal;
  let favorable = zeroDecimal;
  for (let i = lowerBound(bars, first, barSession); i < bars.length; i += 1) {
    const bar = bars[i];
    const session = barSession(bar);
    if (session > last) break;
    // The daily simulation enters at the close of the first session.
    if (session === first) continue;
    const high = bar.high === null ? null : fixedDecimal(bar.high);
    const low = bar.low === null ? null : fixedDecimal(bar.low);
    if (!high || !low || decimalSubtract(high, low).units < 0n) {
      return unavailable;
    }
    included.add(session);
    const [worst, best] =
      trade.direction === 'long'
        ? [decimalSubtract(low, price), decimalSubtract(high, price)]
        : [decimalSubtract(price, high), decimalSubtract(price, low)];
    if (decimalSubtract(worst, adverse).units < 0n) adverse = worst;
    if (decimalSubtract(best, favorable).units > 0n) favorable = best;
  }
  if (!included.has(last)) return unavailable;
  const start = lowerBound(sessions, first, (session) => session);
  for (let i = start; i < sessions.length && sessions[i] <= last; i += 1) {
    if (sessions[i] !== first && !included.has(sessions[i])) return unavailable;
  }
  return { mae: percent(adverse, price), mfe: percent(favorable, price) };
}
