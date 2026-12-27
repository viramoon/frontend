// Hand-authored synthetic account values, independent of any broker or production snapshot.
import type { AccountReplay } from './AccountWorkspace';
import { decimalDivide, fixedDecimal, fixedText } from '../../domain/decimal';
import type {
  AccountDay,
  AccountEvent,
  AccountStats,
  AccountSummary,
  PortfolioSnapshot,
} from '../../api/generated/types.gen';

export const portfolioFixtureSeed = 'account-portfolio-synthetic-v1';

export const portfolioFixture: PortfolioSnapshot = {
  as_of: '2026-11-19T21:00:00Z',
  session_date: '2026-11-19',
  currency: 'USD',
  equity: '200000.000000000000000001',
  balances: {
    cash: '100000.000000000000000001',
    margin_used: '6250.0000',
    margin_available: '93750.0000',
  },
  daily_pnl: { realized: '120.0100', unrealized: '-50.606000000000000001' },
  cumulative_pnl: { realized: '951.0500', unrealized: '2250.0000' },
  equity_history: [
    { at: '2026-11-16T21:00:00Z', equity: '195000.000000' },
    {
      at: '2026-11-17T21:00:00Z',
      equity: '197700.125000',
      daily_pnl: { realized: '17.0000', unrealized: '2600.0000' },
    },
    {
      at: '2026-11-18T21:00:00Z',
      equity: '196600.500000',
      daily_pnl: { realized: '0.0000', unrealized: '-1100.0000' },
    },
    {
      at: '2026-11-19T21:00:00Z',
      equity: '200000.000000000000000001',
      daily_pnl: { realized: '120.0100', unrealized: '-50.606000000000000001' },
    },
  ],
  positions: [
    {
      instrument_id: 'SIM-STOCK',
      asset_class: 'stock',
      sector: '科技',
      quantity: '1000',
      quote_currency: 'USD',
      average_cost: '48.75000',
      mark_price: '50.00000',
      market_value: '50000.00000',
      weight_pct: '25.000',
      realized_pnl: '250.0300',
      unrealized_pnl: '1250.0000',
    },
    {
      instrument_id: 'SIM-ETF',
      asset_class: 'etf',
      sector: '跨行业',
      quantity: '500',
      quote_currency: 'USD',
      average_cost: '71.00000',
      mark_price: '70.00000',
      market_value: '35000.00000',
      weight_pct: '17.500',
      realized_pnl: '501.0200',
      unrealized_pnl: '-500.0000',
    },
    {
      instrument_id: 'SIM-CRYPTO',
      asset_class: 'crypto',
      quantity: '0.40000000',
      quote_currency: 'USD',
      average_cost: '47500.00000',
      mark_price: '50000.00000',
      market_value: '20000.00000',
      weight_pct: '10.000',
      realized_pnl: '0.0000',
      unrealized_pnl: '1000.0000',
    },
    {
      instrument_id: 'SIM-OPTION',
      asset_class: 'option',
      sector: '科技',
      quantity: '-10',
      quote_currency: 'USD',
      average_cost: '5.50000',
      mark_price: '5.00000',
      market_value: '-5000.00000',
      weight_pct: '-2.500',
      realized_pnl: '200.0000',
      unrealized_pnl: '500.0000',
      greeks: {
        delta: '0.4200',
        gamma: '0.028000',
        theta: '-0.09100',
        vega: '0.19400',
        rho: '0.05200',
      },
    },
  ],
  exposure: {
    asset_classes: [
      {
        asset_class: 'stock',
        market_value: '50000.00000',
        weight_pct: '25.000',
      },
      { asset_class: 'etf', market_value: '35000.00000', weight_pct: '17.500' },
      {
        asset_class: 'crypto',
        market_value: '20000.00000',
        weight_pct: '10.000',
      },
      {
        asset_class: 'option',
        market_value: '-5000.00000',
        weight_pct: '-2.500',
      },
    ],
    sectors: [
      { sector: '科技', market_value: '45000.00000', weight_pct: '22.500' },
      { sector: '跨行业', market_value: '35000.00000', weight_pct: '17.500' },
      { market_value: '20000.00000', weight_pct: '10.000' },
    ],
  },
};

// All instruments, wallets and trades below are invented. Keep accounting in
// integer dollars here and use the same exact decimal display as the wire.
function percentage(numerator: bigint, denominator: bigint) {
  const ratio = decimalDivide(
    { units: numerator, places: 0 },
    { units: denominator, places: 0 },
    6,
    2,
  );
  return ratio ? fixedText(ratio, true) : null;
}
function demoStats(trades: AccountEvent[]): AccountStats[] {
  const groups = new Map<string, AccountEvent[]>();
  for (const t of trades) {
    const pct = fixedDecimal(t.return_pct!)!;
    const n = (pct.units * 100n) / 10n ** BigInt(pct.places);
    const band =
      n <= -500n
        ? 'negative_5'
        : n <= -100n
          ? 'negative_1'
          : n < 0
            ? 'small_loss'
            : n === 0n
              ? 'flat'
              : n < 100n
                ? 'small_gain'
                : n < 500n
                  ? 'positive_1'
                  : 'positive_5';
    const axes: Record<string, string> = {
      all: 'all',
      symbol: t.symbol!,
      asset: t.asset!,
      strategy: t.strategy!,
      sector: t.sector!,
      band,
    };
    for (const [dimension, key] of Object.entries(axes)) {
      const id = dimension + '/' + key;
      const arr = groups.get(id) ?? [];
      arr.push(t);
      groups.set(id, arr);
    }
  }
  return Array.from(groups, ([key, group]) => {
    const [dimension, name] = key.split('/');
    const amounts = group.map((t) => BigInt(t.net!));
    const wins = amounts.filter((n) => n > 0).length;
    const losses = amounts.filter((n) => n < 0).length;
    const gain = amounts.reduce((sum, n) => (n > 0 ? sum + n : sum), 0n);
    const loss = amounts.reduce((sum, n) => (n < 0 ? sum - n : sum), 0n);
    const count = BigInt(amounts.length);
    const ratio = decimalDivide(
      { units: gain * BigInt(losses), places: 0 },
      { units: loss * BigInt(wins), places: 0 },
      6,
    );
    const mean = (field: 'mfe' | 'mae') =>
      fixedText(
        decimalDivide(
          {
            units: group.reduce((s, t) => s + BigInt(t[field]!), 0n),
            places: 0,
          },
          { units: count, places: 0 },
          4,
        )!,
        true,
      );
    return {
      dimension,
      name,
      currency: 'USD',
      trades: group.length,
      known: group.length,
      wins,
      losses,
      gain: String(gain),
      loss: String(loss),
      min_net: String(amounts.reduce((a, b) => (a < b ? a : b))),
      max_net: String(amounts.reduce((a, b) => (a > b ? a : b))),
      known_net: String(gain - loss),
      funding: '0',
      fees: String(count * 2n),
      gross: String(gain - loss + count * 2n),
      samples: group.length,
      avg_mfe: mean('mfe'),
      avg_mae: mean('mae'),
      payoff: ratio ? fixedText(ratio, true) : null,
      win_pct: percentage(BigInt(wins), count),
    };
  });
}

function multiAccountExample(): AccountReplay {
  const history: AccountDay[] = [];
  const events: AccountEvent[] = [];
  const trades: AccountEvent[] = [];
  const opening = Date.UTC(2026, 10, 1, 21);
  let balance = 10000n;
  let realized = 0n;
  let sequence = 0;
  const uid = () => (++sequence).toString(16).padStart(32, '0');
  const marks = [
    0n,
    4n,
    6n,
    -1n,
    -2n,
    5n,
    2n,
    1n,
    -4n,
    7n,
    6n,
    -2n,
    5n,
    2n,
    4n,
    -5n,
    1n,
    2n,
    3n,
    -2n,
    7n,
    6n,
    3n,
    -1n,
    -2n,
    5n,
    4n,
    2n,
    -1n,
    8n,
  ];
  marks.forEach((move, i) => {
    const at = opening + i * 86400000;
    const delta = i === 0 ? 0n : move * 10n - 2n;
    const principal = i === 12 ? 5000n : 0n;
    const prior = balance;
    balance += delta + principal;
    realized += delta;
    history.push({
      at_ms: at,
      day: new Date(at).toISOString().slice(0, 10),
      gap: false,
      equity: String(balance),
      pnl: i ? String(delta) : null,
      realized: i ? String(delta) : null,
      unrealized: i ? '0' : null,
      external: i ? String(principal) : null,
      return_pct: i ? percentage(delta, prior) : null,
    });
    if (!i) return;
    const entry = at - 5 * 3600000;
    const exit = at - 600000;
    if (principal)
      events.push({
        kind: 'flow',
        currency: 'USD',
        event_id: uid(),
        at_ms: entry - 60000,
        amount: String(principal),
        action: 'deposit',
      });
    const leg = {
      symbol: i % 2 ? 'ALPHA.XNYS' : 'BETA.ARCA',
      asset: i % 2 ? 'stock' : 'etf',
      sector: i % 2 ? 'Technology' : 'Index',
      bucket: 'net',
      currency: 'USD',
      strategy: i % 3 ? 'trend' : 'reversion',
      fee_currency: 'USD',
      group_id: i <= 2 ? 'pair-01' : null,
    };
    const price = String(100n + move);
    const trade: AccountEvent = {
      ...leg,
      kind: 'trade',
      event_id: uid(),
      action: 'long',
      at_ms: exit,
      opened_ms: entry,
      amount: '1000',
      entry_price: '100',
      price,
      quantity: '10',
      gross: String(move * 10n),
      fee: '2',
      funding: '0',
      net: String(delta),
      observations: 146,
      mfe: String(move > 0 ? move * 10n + 10n : 10n),
      mae: String(move < 0 ? move * 10n - 5n : -5n),
      return_pct: percentage(delta, 1000n),
      slippage: '0.4',
      check: 'matched',
    };
    events.push(trade);
    trades.push(trade);
    for (const buy of [true, false]) {
      const fill = {
        ...leg,
        kind: 'fill',
        event_id: uid(),
        at_ms: buy ? entry : exit,
        price: buy ? '100' : price,
        fee: '1',
        action: buy ? 'buy' : 'sell',
        quantity: buy ? '10' : '-10',
        order_key: uid(),
        reference: buy ? '99.98' : String(100n + move) + '.02',
        slippage: '0.2',
        check: 'recorded',
      };
      if (!buy) trade.order_key = fill.order_key;
      events.push(
        { ...fill, amount: buy ? '1000' : String((100n + move) * 10n) },
        {
          ...fill,
          kind: 'order',
          event_id: fill.order_key,
          trace: uid(),
          status: 'Filled',
          check: 'confirmed',
          limit_price: buy ? '101' : String(99n + move),
          filled: '10',
        },
      );
    }
  });
  events.push({
    kind: 'group',
    event_id: uid(),
    action: 'group',
    at_ms: trades[1].at_ms,
    opened_ms: trades[0].opened_ms,
    currency: 'USD',
    strategy: 'trend',
    amount: '2000',
    fee: '4',
    fee_currency: 'USD',
    funding: '0',
    net: '96',
    gross: '100',
    return_pct: '4.8',
    group_id: 'pair-01',
    observations: 2,
    check: 'matched',
  });
  const at = history.at(-1)!.at_ms;
  const lastFill = {
    event_id: uid(),
    at_ms: at - 1000,
    symbol: 'ALPHA.XNYS',
    bucket: 'net',
    strategy: 'trend',
    sector: 'Technology',
    asset: 'stock',
    currency: 'USD',
    fee_currency: 'USD',
    fee: '0',
    price: '100',
    action: 'buy',
    quantity: '10',
    order_key: uid(),
    reference: '100',
    slippage: '0',
  };
  events.push(
    { ...lastFill, kind: 'fill', amount: '1000', check: 'recorded' },
    {
      ...lastFill,
      kind: 'order',
      event_id: lastFill.order_key,
      trace: uid(),
      status: 'Filled',
      check: 'confirmed',
      limit_price: '101',
      filled: '10',
    },
  );
  const base: AccountSummary = {
    id: 'trial-core',
    view_id: 'a'.repeat(32),
    source: 'ibkr',
    mode: 'paper',
    account_type: 'margin',
    currency: 'USD',
    state: 'ready',
    as_of_ms: at,
    from_ms: opening,
    period_start_ms: opening,
    equity: String(balance),
    cash: String(balance - 1000n),
    margin_used: '500',
    margin_available: String(balance - 500n),
    known_fees: String(trades.length * 2),
    funding: '0',
    period_pnl: String(realized),
    period_return_pct: percentage(realized, 10000n),
    realized: String(realized),
    unrealized: '0',
    positions: [
      {
        symbol: 'ALPHA.XNYS',
        currency: 'USD',
        asset: 'stock',
        bucket: 'net',
        sector: 'Technology',
        quantity: '10',
        expected: '10',
        multiplier: '1',
        cost: '100',
        mark: '100',
        value: '1000',
        weight_pct: percentage(1000n, balance),
        unrealized: '0',
      },
    ],
    exposures: [
      {
        axis: 'asset',
        name: 'stock',
        value: '1000',
        weight_pct: percentage(1000n, balance),
      },
      {
        axis: 'sector',
        name: 'Technology',
        value: '1000',
        weight_pct: percentage(1000n, balance),
      },
    ],
    statistics: demoStats(trades),
    history,
    fills: trades.length * 2 + 1,
    flows: 1,
    issues: [],
    differences: [],
    reconciliation: {
      orders: trades.length * 2 + 1,
      confirmed: trades.length * 2 + 1,
      position_differences: 0,
    },
  };
  const empty: AccountSummary = {
    id: 'spot-wallet',
    view_id: 'b'.repeat(32),
    source: 'binance_spot',
    mode: 'live',
    account_type: 'spot',
    currency: 'USDT',
    state: 'ready',
    as_of_ms: at,
    cash: '7200.018',
    equity: '7200.018',
    realized: '0',
    unrealized: '0',
    positions: [],
    exposures: [],
    statistics: [],
    history: [],
    fills: 0,
    flows: 0,
    issues: ['symbol_scope'],
    differences: [],
  };
  const accounts = [
    base,
    empty,
    {
      ...empty,
      id: 'perp-wallet',
      view_id: 'c'.repeat(32),
      source: 'hyperliquid',
      currency: 'USDC',
      account_type: 'perpetual',
      equity: '5120.4',
      cash: '5120.4',
      issues: ['bounded_history'],
    },
    {
      ...empty,
      id: 'trial-old',
      view_id: 'd'.repeat(32),
      source: 'ibkr',
      currency: 'USD',
      mode: 'paper',
      account_type: 'cash',
      state: 'stale',
      as_of_ms: opening,
      equity: '9000',
      cash: '9000',
      issues: ['cash_history'],
    },
  ];
  return {
    seed: 'account-dashboard-synthetic-v1',
    overview: { state: 'available', accounts, generated_ms: at + 1000 },
    events: { [base.id]: events },
  };
}

export const accountsReplay = multiAccountExample();
