import type { Version } from '../domain/research/adapter';
import { WebRequestError } from './index';
import {
  matchesRevision,
  paperDocumentBytes,
  type PaperLibrary,
  type PaperPreview,
  type PaperRequest,
  type PaperRevision,
  type PaperVote,
} from '../domain/research/paper';
import {
  adminMutationHeaders,
  adminWriteSignal,
  hasAdminProduct,
  privateOptions,
} from './adminWeb';
import {
  paperStrategyVersion,
  paperStrategyVersions,
  registerPaperStrategy,
  validatePaperStrategy,
} from './generated/sdk.gen';
import type {
  PaperStrategyPreview,
  PaperStrategyVersion,
} from './generated/types.gen';

import {
  ensure,
  record,
  sha256,
  readResearch,
  templateInfo,
} from './paperResearch';

function positive(value: unknown, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= max
  );
}

function revision(v: PaperStrategyVersion): PaperRevision {
  ensure(
    typeof v.id === 'string' &&
      v.id.length <= 96 &&
      /^[a-z][a-z0-9_-]{0,62}(\.[a-z][a-z0-9_-]{0,62}){0,7}$/.test(v.id),
  );
  ensure(
    typeof v.version === 'string' &&
      /^(?:0|[1-9]\d{0,9})(?:\.(?:0|[1-9]\d{0,9})){2}$/.test(v.version),
  );
  ensure(
    typeof v.content_sha256 === 'string' &&
      /^[a-f0-9]{64}$/.test(v.content_sha256),
  );
  ensure(
    typeof v.title === 'string' &&
      // Match Rust's char::is_whitespace and is_control. JS trim() also
      // strips U+FEFF, which would invalidate an entire otherwise valid list.
      /\P{White_Space}/u.test(v.title) &&
      !/\p{Cc}/u.test(v.title) &&
      Array.from(v.title).length <= 128,
  );
  ensure(v.asset === 'stock' || v.asset === 'etf');
  const template =
    v.instrument_id == null
      ? templateInfo(v.spec_sha256, v.reference_count, v.backtest_count)
      : undefined;
  if (!template)
    ensure(
      typeof v.instrument_id === 'string' &&
        v.spec_sha256 == null &&
        v.reference_count == null &&
        v.backtest_count == null,
    );
  ensure(
    positive(v.factor_count, 24) &&
      positive(v.sleeve_count, 8) &&
      positive(v.warmup_bars, 242) &&
      positive(v.max_shares, 1000),
  );
  ensure(
    typeof v.max_position_usd === 'string' &&
      /^\d{1,10}(\.\d{1,2})?$/.test(v.max_position_usd),
  );
  ensure(
    v.verified_at_ms == null || positive(v.verified_at_ms, 8640000000000000),
  );
  return {
    id: v.id,
    version: v.version,
    contentSha256: v.content_sha256,
    title: v.title,
    instrument: v.instrument_id ?? null,
    ...(template ? { template } : {}),
    asset: v.asset,
    factors: v.factor_count,
    sleeves: v.sleeve_count,
    warmup: v.warmup_bars,
    maxShares: v.max_shares,
    maxPositionUsd: v.max_position_usd,
    verifiedAt: v.verified_at_ms ?? null,
  };
}

function vote(raw: unknown, factors: Record<string, unknown>): PaperVote {
  const { at_least: atLeast, rules } = record(raw);
  ensure(
    Array.isArray(rules) &&
      rules.length <= 12 &&
      positive(atLeast, rules.length),
  );
  return {
    atLeast,
    rules: rules.map((rule: unknown): PaperVote['rules'][number] => {
      const { factor, op, threshold } = record(rule);
      ensure(typeof factor === 'string' && Object.hasOwn(factors, factor));
      const { use: method, bars, input } = record(factors[factor]);
      ensure(typeof method === 'string' && positive(bars, 240));
      ensure(
        op === 'gt' ||
          op === 'gte' ||
          op === 'lt' ||
          op === 'lte' ||
          op === 'cross_up' ||
          op === 'cross_down',
      );
      ensure(
        typeof threshold === 'string' &&
          /^-?\d{1,10}(\.\d{1,8})?$/.test(threshold),
      );
      return {
        factor,
        op,
        threshold,
        method,
        bars,
        ...(typeof input === 'string' ? { input } : {}),
      };
    }),
  };
}

// Validate the digest over the exact UTF-8 response, never a browser reserialization.
async function preview(data: PaperStrategyPreview): Promise<PaperPreview> {
  const rev = revision(data.strategy);
  const { canonical } = data;
  ensure(typeof canonical === 'string');
  const bytes = new TextEncoder().encode(canonical);
  ensure(bytes.length > 0 && bytes.length <= paperDocumentBytes);
  ensure((await sha256(bytes)) === rev.contentSha256);
  const doc = record(JSON.parse(canonical));
  const meta = record(doc.metadata);
  const spec = record(doc.spec);
  const risk = record(spec.risk);
  ensure(doc.kind === 'PaperStrategy');
  ensure(
    meta.id === rev.id &&
      meta.version === rev.version &&
      meta.title === rev.title,
  );
  const research = await readResearch(
    doc,
    canonical,
    rev,
    data.supported_index_roots,
  );
  ensure(
    risk.max_shares === rev.maxShares &&
      risk.max_position_usd === rev.maxPositionUsd,
  );
  ensure(
    positive(risk.max_entries_per_session, 390) &&
      positive(risk.max_drawdown_bps, 10000) &&
      positive(risk.flatten_before_close, 60) &&
      (risk.open_delay_bars === 0 || positive(risk.open_delay_bars, 389)) &&
      typeof risk.min_volume === 'string' &&
      /^\d{1,10}(\.\d{1,8})?$/.test(risk.min_volume) &&
      positive(risk.max_range_bps, 10000) &&
      positive(risk.max_gap_bps, 10000),
  );
  const factors = record(spec.factors);
  ensure(Object.keys(factors).length === rev.factors);
  ensure(Array.isArray(spec.sleeves) && spec.sleeves.length === rev.sleeves);
  const legs = spec.sleeves.map((raw: unknown) => {
    const {
      id,
      shares,
      entry,
      exit,
      stop_bps: stopBps,
      trail_bps: trailBps,
      take_bps: takeBps,
      max_hold_bars: hold,
      cooldown_bars: cooldown,
    } = record(raw);
    ensure(
      typeof id === 'string' &&
        positive(shares, 1000) &&
        positive(stopBps, 10000) &&
        positive(trailBps, 10000) &&
        positive(takeBps, 10000) &&
        positive(hold, 390) &&
        (cooldown === 0 || positive(cooldown, 390)),
    );
    return {
      id,
      shares,
      entry: vote(entry, factors),
      exit: vote(exit, factors),
      stopBps,
      trailBps,
      takeBps,
      hold,
      cooldown,
    };
  });
  // Each window needs the prior close. A crossing also needs the prior value.
  const rules = legs.flatMap(({ entry, exit }) => [
    ...entry.rules,
    ...exit.rules,
  ]);
  const crosses = rules.some(
    ({ op }) => op === 'cross_up' || op === 'cross_down',
  );
  ensure(new Set(rules.map(({ factor }) => factor)).size === rev.factors);
  ensure(
    rev.warmup ===
      Math.max(...rules.map(({ bars }) => bars)) + (crosses ? 2 : 1),
  );
  return {
    revision: rev,
    ...(research ? { research } : {}),
    canonical,
    sessionEntries: risk.max_entries_per_session,
    drawdownBps: risk.max_drawdown_bps,
    flattenMinutes: risk.flatten_before_close,
    openDelay: risk.open_delay_bars,
    minVolume: risk.min_volume,
    rangeBps: risk.max_range_bps,
    gapBps: risk.max_gap_bps,
    legs,
  };
}

function readOptions({ signal, onDenied }: PaperRequest) {
  const lifetime = AbortSignal.any([
    signal,
    adminWriteSignal(),
    AbortSignal.timeout(10000),
  ]);
  // A capability recheck may unmount this view while the SDK is reading
  // the error body. Report denial to the active view as soon as headers arrive.
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const response = await privateOptions.fetch(input, init);
    if (
      !lifetime.aborted &&
      (response.status === 401 || response.status === 403)
    )
      onDenied();
    return response;
  };
  return { ...privateOptions, signal: lifetime, fetch };
}

async function writeOptions(request: PaperRequest) {
  const options = readOptions(request);
  const headers = await adminMutationHeaders(
    'strategy_research',
    options.signal,
  );
  options.signal.throwIfAborted();
  return { ...options, headers };
}

export const paperStrategiesWeb: PaperLibrary = {
  async list(request) {
    const { data } = await paperStrategyVersions(readOptions(request));
    ensure(Array.isArray(data.items) && data.items.length <= 512);
    const rows = data.items.map(revision);
    ensure(
      new Set(rows.map((row) => row.id + '@' + row.version)).size ===
        rows.length,
    );
    return rows;
  },
  async read({ id, version }: Version, request, onReadStart) {
    // Another tab can replace an HttpOnly cookie while a write is in flight.
    // Recheck the session before sending the old document's identifier.
    const options = readOptions(request);
    const authorized = await hasAdminProduct(
      'strategy_research',
      options.signal,
    );
    options.signal.throwIfAborted();
    if (!authorized) throw new WebRequestError(403, 'Forbidden');
    onReadStart?.();
    const { data } = await paperStrategyVersion({
      ...options,
      path: { id, version },
    });
    const view = await preview(data);
    ensure(view.revision.id === id && view.revision.version === version);
    return view;
  },
  async validate(input, request) {
    const { data } = await validatePaperStrategy({
      ...(await writeOptions(request)),
      body: input,
    });
    return preview(data);
  },
  async register(view, request) {
    // A failed session or CSRF check never sent the document.
    const options = await writeOptions(request);
    try {
      const { data } = await registerPaperStrategy({
        ...options,
        body: { format: 'json', content: view.canonical },
      });
      const saved = revision(data);
      ensure(matchesRevision(view.revision, saved));
      return saved;
    } catch (reason) {
      request.signal.throwIfAborted();
      // A truncated success response can be wrapped as an HTTP 2xx error.
      // Only a definite refusal rules out a committed write.
      if (
        reason instanceof WebRequestError &&
        reason.status !== undefined &&
        reason.status >= 400 &&
        reason.status < 500 &&
        (reason.code === 'paper_library_full' ||
          ![408, 409].includes(reason.status))
      )
        throw reason;
      return null;
    }
  },
};
