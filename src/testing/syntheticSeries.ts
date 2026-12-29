// Deterministic synthetic data shared by the API, DOM and offline browser tests.
export const query = {
  symbol: 'SPXW',
  session_date: '2025-11-28',
  minute: 575,
};
export function access(source: string, product: string) {
  return {
    source,
    product,
    license: 'synthetic',
    record_local: true,
    display_live: true,
    derive_non_display: true,
    backup_personal_drive: false,
  };
}

export function sample(root = 'SPXW') {
  const index = root === 'SPXW';
  const unknown = root === 'QQQ1';
  const expiries = ['2025-12-19', '2026-01-16'];
  const bar = Date.parse('2025-11-28T14:35:00Z') * 1_000_000;
  const points = expiries.map((expiry, i) => ({
    expiry,
    listing_root: root,
    contract_id: [root, expiry, 410000, i ? 'P' : 'C'].join(':'),
    strike: '410.000',
    right: i ? 'P' : 'C',
    iv: i ? '0.172' : '0.185',
  }));
  return {
    symbol: root,
    listing_root: root,
    underlying_id: index ? 'SPX' : root,
    asset_class: index ? 'index' : unknown ? 'unknown' : 'etf',
    underlying_access: index
      ? access('ibkr', 'underlying')
      : access('databento', 'equs.mini'),
    options_access: access('thetadata', 'options'),
    reference_source: index ? 'ibkr.index' : 'databento.equs.mini',
    session_date: query.session_date,
    bar_minute: query.minute,
    bar_open_ns: bar,
    bar_close_ns: bar + 60e9,
    reference_available_ns: unknown ? null : bar + 60e9,
    missing_reason: unknown ? 'unknown_underlying' : null,
    underlying_bar: unknown
      ? null
      : {
          minute: query.minute,
          open: '410.0',
          high: '411',
          low: '409',
          close: '410.8',
          gap_class: 'none',
        },
    skew_summary: {
      reference_spot: unknown ? null : '410.80',
      atm_iv: unknown ? null : '0.185',
    },
    activity_summary: {
      visible_contracts: 1,
      call_volume: '2',
      put_volume: '0',
      total_volume: '2',
      priced_contracts: '0',
      unpriced_contracts: '2',
      amount_reason: 'unknown_multiplier',
      known_premium: null,
      call_premium: null,
      put_premium: '0',
      visible_put_oi: '0',
      visible_call_oi: '0',
      total_visible_oi: '0',
      excluded_future_quotes: 0,
      excluded_future_oi: 0,
      net_signed_volume: '2',
    },
    chain: [
      {
        ...points[0],
        cumulative_volume: '2',
        trade_count: 1,
        unpriced_contracts: '2',
        known_premium: null,
        amount_reason: 'unknown_multiplier',
        last_trade_price: '1.25',
      },
    ],
    term_structure: unknown
      ? []
      : points.map((p) => ({
          expiry: p.expiry,
          listing_root: root,
          contract_id: p.contract_id,
          atm_strike: p.strike,
          atm_iv: p.iv,
        })),
    smile_points: points,
  };
}
