import { sessionDate } from '../sessionDate';

export const sourceNames = {
  databento: 'Databento',
  thetadata: 'ThetaData',
  ibkr_reference: 'IBKR 参考数据',
  drive_macro: 'Drive 宏观数据',
};
export const coverageStates = {
  ready: '已就绪',
  partial: '部分核验',
  pending: '等待中',
  blocked: '受阻',
  unknown: '状态未知',
};

export type SourceReading = {
  source: keyof typeof sourceNames;
  required: number;
  verified: number;
  state: keyof typeof coverageStates;
  code?: string;
};

function validRow(value: unknown): value is SourceReading {
  return (
    !!value &&
    typeof value === 'object' &&
    'source' in value &&
    typeof value.source === 'string' &&
    Object.hasOwn(sourceNames, value.source) &&
    'state' in value &&
    typeof value.state === 'string' &&
    Object.hasOwn(coverageStates, value.state) &&
    'required' in value &&
    typeof value.required === 'number' &&
    Number.isSafeInteger(value.required) &&
    value.required >= 0 &&
    value.required <= 100000 &&
    'verified' in value &&
    typeof value.verified === 'number' &&
    Number.isSafeInteger(value.verified) &&
    value.verified >= 0 &&
    value.verified <= value.required &&
    (!('code' in value) || typeof value.code === 'string')
  );
}

const driveBlocks = new Set([
  'permission',
  'not_entitled',
  'denied',
  'parameters',
  'oversized',
  'contract',
  'invalid',
  'unlisted',
  'outside_lifecycle',
  'retry_exhausted',
  'unreported',
  'unconfigured',
  'resources',
  'offline',
  'failed',
  'timeout',
  'partial_symbols',
]);

function validPartition({ state, required, verified, code }: SourceReading) {
  switch (state) {
    case 'ready':
      return (
        required > 0 &&
        verified === required &&
        (code === undefined || code === 'verified')
      );
    case 'pending':
      return (
        required > 0 &&
        verified === 0 &&
        (code === undefined || code === 'missing')
      );
    case 'partial':
      return (
        required > 0 &&
        (code === 'partial_symbols' ||
          (verified > 0 &&
            verified < required &&
            (code === undefined || code === 'syncing')))
      );
    case 'blocked':
      return (
        (required === 0 || verified < required) &&
        (code === undefined || driveBlocks.has(code))
      );
    case 'unknown':
      return code === undefined;
  }
}

// Only explicitly reported sources are attributable. The verified and
// outstanding subtotals may independently cover less than the whole manifest.
export function driveSources(
  rows: unknown,
  verified: number,
  required: number,
) {
  if (rows === undefined) return undefined;
  if (!Array.isArray(rows) || rows.length > 4) return null;
  const found = new Set<string>();
  const result: SourceReading[] = [];
  let ready = 0,
    missing = 0;
  for (const row of rows) {
    if (!validRow(row) || found.has(row.source) || !validPartition(row))
      return null;
    found.add(row.source);
    ready += row.verified;
    missing += row.required - row.verified;
    result.push(row);
  }
  return ready <= verified && missing <= required - verified ? result : null;
}

type Ticket = {
  verified: number;
  required: number;
  code: string;
  state: string;
  coverage_unit?: string;
  frequency?: string;
  start_date?: string;
  end_date?: string;
  instrument_count?: number;
  source_coverage?: unknown;
};

const marketBlocks = new Set([
  'catalog_missing',
  'unlisted',
  'identity_conflict',
  'outside_lifecycle',
  'ambiguous_source',
  'basis_conflict',
  'insufficient_granularity',
  'permission',
  'unconfigured',
  'contract',
  'as_of',
  'partial_coverage',
  'no_observations',
  'invalid',
  'expired',
  'limit',
  'cancelled',
  'retry_exhausted',
  'not_entitled',
]);

export function transferState(code: string) {
  if (code === 'verified') return 'ready';
  if (['missing', 'deferred', 'syncing'].includes(code)) return 'pending';
  if (marketBlocks.has(code)) return 'blocked';
  return undefined;
}

function scopeState(state: string, verified: number, required: number) {
  return state === 'pending' && verified > 0 && verified < required
    ? 'partial'
    : state;
}

// Market feedback accounts for every partition. Drive manifests may be partial
// and continue to use the separate validation above.
function marketRows(ticket: Ticket, rows: unknown[], count: number) {
  if (
    rows.length < 1 ||
    rows.length > Math.min(3, count) ||
    (ticket.frequency === 'mixed' && ticket.required < 2)
  )
    return null;
  const seen = new Set<string>();
  const sources: SourceReading[] = [];
  const waiting: string[] = [],
    blocked: string[] = [];
  let required = 0,
    verified = 0;
  for (const row of rows) {
    if (
      !validRow(row) ||
      row.required === 0 ||
      !row.code ||
      row.source === 'drive_macro' ||
      seen.has(row.source) ||
      (ticket.frequency === 'event' && row.source !== 'thetadata')
    )
      return null;
    const state = transferState(row.code);
    if (
      !state ||
      row.state !== scopeState(state, row.verified, row.required) ||
      (state === 'ready' && row.verified !== row.required)
    )
      return null;
    if (state === 'pending') waiting.push(row.code);
    if (state === 'blocked') blocked.push(row.code);
    seen.add(row.source);
    verified += row.verified;
    required += row.required;
    sources.push(row);
  }
  const reason = waiting.sort()[0] ?? blocked.sort()[0] ?? 'verified';
  return verified === ticket.verified &&
    required === ticket.required &&
    reason === ticket.code
    ? sources
    : null;
}

export function transferSource(ticket: Ticket) {
  const {
    verified,
    required,
    state,
    code,
    frequency,
    start_date: start,
    end_date: end,
    instrument_count: count,
    source_coverage: rows,
    coverage_unit: unit,
  } = ticket;
  if ([frequency, start, end, count, rows, unit].every((v) => v === undefined))
    return undefined;
  if (
    (frequency !== '1d' &&
      frequency !== '1m' &&
      frequency !== 'mixed' &&
      frequency !== 'event') ||
    typeof start !== 'string' ||
    !sessionDate(start) ||
    typeof end !== 'string' ||
    !sessionDate(end) ||
    start > end ||
    typeof count !== 'number' ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > Math.min(500, required) ||
    !Array.isArray(rows)
  )
    return null;
  if (unit === 'partition') {
    const reported = marketRows(ticket, rows, count);
    return reported && { start, end, frequency, count, rows: reported, unit };
  }
  if (
    unit !== undefined ||
    count !== 1 ||
    rows.length !== 1 ||
    (frequency !== '1d' && frequency !== '1m')
  )
    return null;
  const row: unknown = rows[0];
  if (
    !validRow(row) ||
    row.verified !== verified ||
    row.required !== required ||
    row.state !== scopeState(state, verified, required) ||
    (row.code !== undefined && row.code !== code)
  )
    return null;
  return { start, end, frequency, count, rows: [row], unit };
}
