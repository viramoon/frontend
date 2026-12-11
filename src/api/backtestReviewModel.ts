import type {
  ReviewBlocked,
  ReviewFill,
  ReviewSignal,
} from '../domain/backtestReview';
import type { ChartBar } from '../domain/market/chart';

type WireSignal = {
  signal_session?: string | null;
  signal_at?: string | null;
  signal_close_price?: string | null;
  target_quantity?: string | null;
  requested_quantity?: string | null;
  filled_quantity?: string | null;
  reason?: string | null;
  indicators?: Record<string, string | null> | null;
  factor_rank?: string | null;
};

type WireSnapshot = WireSignal & {
  close_price?: string | null;
  execution_price?: string | null;
  commission?: string | null;
  slippage_cost?: string | null;
  target_weight?: string | null;
  claims?: readonly (WireSignal & { recipe: string })[] | null;
};

function reviewSignal(signal: WireSignal): ReviewSignal {
  return {
    signalSession: signal.signal_session ?? null,
    signalAt: signal.signal_at ?? null,
    signalClosePrice: signal.signal_close_price ?? null,
    targetQuantity: signal.target_quantity ?? null,
    requestedQuantity: signal.requested_quantity ?? null,
    filledQuantity: signal.filled_quantity ?? null,
    reason: signal.reason ?? null,
    indicators: signal.indicators ?? null,
    factorRank: signal.factor_rank ?? null,
  };
}

export function reviewFill(
  row: {
    sequence?: number | string;
    order_id?: string | null;
    instrument_id: string;
    execution_session: string;
    executed_at?: string | null;
    side: string;
    quantity: string;
    price: string;
    commission?: string | null;
    slippage_cost?: string | null;
    decision?: WireSnapshot | null;
  },
  index = 0,
): ReviewFill {
  const { decision } = row;
  if (row.side !== 'buy' && row.side !== 'sell') {
    throw new Error(`Unrecognized review fill side: ${row.side}`);
  }
  return {
    id: String(row.sequence ?? index),
    orderId: row.order_id ?? null,
    instrument: row.instrument_id,
    session: row.execution_session,
    executedAt: row.executed_at ?? null,
    side: row.side,
    quantity: row.quantity,
    price: row.price,
    fee: row.commission ?? null,
    slippage: row.slippage_cost ?? null,
    snapshot: decision
      ? {
          ...reviewSignal(decision),
          closePrice: decision.close_price ?? null,
          executionPrice: decision.execution_price ?? null,
          commission: decision.commission ?? null,
          slippageCost: decision.slippage_cost ?? null,
          targetWeight: decision.target_weight ?? null,
          claims: (decision.claims ?? []).map((claim) => ({
            ...reviewSignal(claim),
            recipe: claim.recipe,
          })),
        }
      : null,
  };
}

export function reviewBlocked(
  row: {
    sequence?: number | string;
    instrument_id: string;
    signal_session?: string | null;
    execution_session?: string | null;
    reason: string;
    status: string;
    requested_quantity?: string | null;
    filled_quantity?: string | null;
    available_volume?: string | null;
    cash_shortfall?: string | null;
  },
  index = 0,
): ReviewBlocked {
  if (row.status !== 'blocked' && row.status !== 'reduced') {
    throw new Error(`Unrecognized blocked order status: ${row.status}`);
  }
  return {
    id: String(row.sequence ?? index),
    instrument: row.instrument_id,
    signalSession: row.signal_session ?? null,
    session: row.execution_session ?? null,
    reason: row.reason,
    status: row.status,
    requestedQuantity: row.requested_quantity ?? null,
    filledQuantity: row.filled_quantity ?? null,
    availableVolume: row.available_volume ?? null,
    cashShortfall: row.cash_shortfall ?? null,
  };
}

export function reviewBar(row: Omit<ChartBar, 'time'> & { session: string }) {
  return { ...row, time: `${row.session}T00:00:00Z` };
}
