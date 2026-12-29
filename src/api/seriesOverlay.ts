import { sessionDate } from '../domain/sessionDate';
import {
  compareDecimals,
  decimalAdd,
  fixedDecimal,
  fixedText,
} from '../domain/decimal';
import type { seriesIdentity } from '../domain/market/reference';
import type {
  OptionOverlayResponse,
  ProductPolicy,
} from './generated/types.gen';

type Series = NonNullable<ReturnType<typeof seriesIdentity>>;

function check(value: unknown): asserts value {
  if (!value) throw new Error('Inconsistent series response');
}

function grant(p: ProductPolicy, source: string, product: string) {
  check(
    typeof p.license === 'string' &&
      p.license.length > 0 &&
      p.source === source &&
      p.product === product &&
      p.display_live === true &&
      p.record_local === true &&
      p.derive_non_display === true &&
      p.backup_personal_drive === false,
  );
}

// Original private v1 archives declared the licensed source and product,
// sometimes without the individual policy flags. Any explicit denial wins.
function archiveGrant(p: ProductPolicy, source: string, product: string) {
  check(
    p.source === source &&
      p.product === product &&
      typeof p.license === 'string' &&
      p.license.length > 0 &&
      (!('display_live' in p) || p.display_live === true) &&
      (!('record_local' in p) || p.record_local === true) &&
      (!('derive_non_display' in p) || p.derive_non_display === true) &&
      (!('backup_personal_drive' in p) || p.backup_personal_drive === false),
  );
}

function count(s?: string | null) {
  check(typeof s === 'string' && /^\d{1,38}$/u.test(s));
  return BigInt(s);
}

function exact(text?: string | null) {
  check(typeof text === 'string' && text.length <= 64);
  const n = fixedDecimal(text);
  check(n && n.units >= 0n);
  return n;
}

function amount(
  total: bigint,
  missing: bigint,
  known?: string | null,
  reason?: string | null,
) {
  check(total >= missing);
  if (missing === total) check(known == null);
  else exact(known);
  check(
    missing === 0n
      ? reason == null
      : reason === 'missing_prints' || reason === 'unknown_multiplier',
  );
}

// The gateway has checked entitlement and timing. Bind the response again to
// the selected native series so a stale result cannot be relabeled on screen.
export function assertOverlay(
  data: OptionOverlayResponse,
  series: Series,
  query: { session_date: string; minute?: number; expiry?: string },
) {
  const root = series.listing_root;
  check(
    data.symbol === root &&
      data.session_date === query.session_date &&
      (query.minute === undefined || data.bar_minute === query.minute),
  );
  if (
    data.listing_root == null &&
    data.underlying_id == null &&
    data.asset_class == null &&
    data.reference_source == null
  ) {
    // Read-only v1 archive, labelled as such. Never upgrade its cash reference,
    // premium amounts or implied Greek spot to the new projection.
    archiveGrant(data.underlying_access, 'ibkr', 'underlying');
    archiveGrant(data.options_access, 'thetadata', 'options');
    check(
      series.asset_class !== 'unknown' &&
        root === series.underlying_id &&
        data.reference_available_ns == null &&
        data.activity_summary.priced_contracts == null &&
        data.activity_summary.unpriced_contracts == null &&
        data.activity_summary.known_premium == null &&
        data.chain.every(
          (v) =>
            v.listing_root == null &&
            v.contract_id == null &&
            v.spec_version == null &&
            v.known_premium == null &&
            v.unpriced_contracts == null,
        ),
    );
    return false;
  }
  check(
    data.listing_root === root &&
      data.underlying_id === series.underlying_id &&
      (data.asset_class === series.asset_class ||
        (series.asset_class === 'equity' &&
          (data.asset_class === 'stock' || data.asset_class === 'etf'))),
  );
  const stamp = new Date(data.bar_open_ns / 1_000_000);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(stamp)
      .map(({ type, value }) => [type, value]),
  );
  check(
    [parts.year, parts.month, parts.day].join('-') === query.session_date &&
      Number(parts.hour) * 60 + Number(parts.minute) === data.bar_minute &&
      data.bar_minute >= 570 &&
      data.bar_minute <= 959 &&
      Number.isInteger(data.bar_open_ns) &&
      data.bar_open_ns % 60_000_000_000 === 0 &&
      data.bar_close_ns - data.bar_open_ns === 60_000_000_000,
  );
  const index = series.asset_class === 'index';
  grant(
    data.underlying_access,
    index ? 'ibkr' : 'databento',
    index ? 'underlying' : 'equs.mini',
  );
  grant(data.options_access, 'thetadata', 'options');
  check(
    data.reference_source === (index ? 'ibkr.index' : 'databento.equs.mini'),
  );
  if (data.underlying_bar) {
    check(
      series.asset_class !== 'unknown' &&
        data.missing_reason == null &&
        data.reference_available_ns === data.bar_close_ns &&
        data.underlying_bar.minute === data.bar_minute &&
        compareDecimals(
          data.underlying_bar.close,
          data.skew_summary.reference_spot ?? '',
        ) === 0,
    );
  } else {
    check(
      data.reference_available_ns == null &&
        [
          data.skew_summary.reference_spot,
          data.skew_summary.atm_iv,
          data.skew_summary.put_25d_proxy_iv,
          data.skew_summary.call_25d_proxy_iv,
          data.skew_summary.put_call_iv_skew,
        ].every((value) => value == null) &&
        !data.term_structure?.length,
    );
    check(
      series.asset_class === 'unknown'
        ? data.missing_reason === 'unknown_underlying'
        : data.missing_reason === 'not_visible_at_cutoff' ||
            data.missing_reason === 'reference_unverified',
    );
  }
  const a = data.activity_summary;
  const total = count(a.total_volume);
  const missing = count(a.unpriced_contracts);
  check(
    count(a.priced_contracts) + missing === total &&
      count(a.call_volume) + count(a.put_volume) === total,
  );
  amount(total, missing, a.known_premium, a.amount_reason);
  check((a.call_premium != null && a.put_premium != null) === (missing === 0n));
  const known = a.known_premium ?? '0';
  for (const v of [a.call_premium, a.put_premium])
    if (v != null) {
      exact(v);
      check((compareDecimals(v, known) ?? 1) <= 0);
    }
  if (!missing)
    check(
      compareDecimals(
        fixedText(decimalAdd(exact(a.call_premium), exact(a.put_premium))),
        known,
      ) === 0,
    );
  else if (a.call_premium == null && a.put_premium == null)
    check(
      missing >= 2n && count(a.call_volume) > 0n && count(a.put_volume) > 0n,
    );
  else
    check(
      missing <= count(a.call_premium == null ? a.call_volume : a.put_volume),
    );
  function match(
    row: {
      listing_root?: string | null;
      contract_id?: string | null;
      expiry: string;
    },
    strike: string,
    right?: string,
  ) {
    const value = exact(strike);
    check(
      value.units > 0n &&
        value.places <= 28 &&
        sessionDate(row.expiry) &&
        row.expiry >= query.session_date,
    );
    const scale = 10n ** BigInt(value.places);
    const amount = value.units * 1000n;
    const side = right ?? row.contract_id?.slice(-1);
    check(
      (side === 'P' || side === 'C') &&
        amount % scale === 0n &&
        row.listing_root === root &&
        row.contract_id ===
          [root, row.expiry, amount / scale, side].join(':') &&
        (!query.expiry || row.expiry === query.expiry),
    );
  }
  const chain = new Set<string>();
  for (const row of data.chain) {
    match(row, row.strike, row.right);
    check(
      row.contract_id &&
        !chain.has(row.contract_id) &&
        (row.spec_version == null || /^[a-f0-9]{64}$/u.test(row.spec_version)),
    );
    chain.add(row.contract_id);
    amount(
      count(row.cumulative_volume),
      count(row.unpriced_contracts),
      row.known_premium,
      row.amount_reason,
    );
  }
  const points = new Map<string, string>();
  for (const row of data.smile_points ?? []) {
    match(row, row.strike, row.right);
    check(
      exact(row.iv).units > 0n &&
        row.contract_id &&
        !points.has(row.contract_id),
    );
    points.set(row.contract_id, row.iv);
  }
  let previous = '';
  for (const row of data.term_structure ?? []) {
    match(row, row.atm_strike);
    check(
      exact(row.atm_iv).units > 0n &&
        row.expiry > previous &&
        row.contract_id &&
        compareDecimals(points.get(row.contract_id) ?? '', row.atm_iv) === 0,
    );
    previous = row.expiry;
  }
  return true;
}
