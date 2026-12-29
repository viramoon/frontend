import { compareDecimals } from '../domain/decimal';
import {
  findFactorVersion,
  type FactorLeaderboardItem,
  type FactorScreenerSnapshot,
  type FactorUniverseRanks,
  type ResearchAdapter,
} from '../domain/research/adapter';
import { pinnedObject, sameObjectRef } from '../domain/research/lineage';
import {
  histogramBin,
  histogramCount,
  researchDecimal,
} from '../domain/research/readings';
import { WebRequestError } from './index';
import { privateOptions } from './adminWeb';
import { factorScreener } from './generated/sdk.gen';
import type {
  FactorScreenerItem,
  FactorUniverseScreener,
} from './generated/types.gen';

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid factor screener snapshot');
}

function visible(item: FactorScreenerItem) {
  const { access } = item;
  const expiry = access?.expires_at_ns;
  return (
    item.review_state !== 'revoked' &&
    access?.display_allowed === true &&
    !access.revoked &&
    (expiry == null ||
      (Number.isInteger(expiry) &&
        BigInt(expiry) > BigInt(Date.now()) * 1000000n))
  );
}

const validUniverse = (id: string) => /^[a-z0-9][a-z0-9_.-]{0,63}$/.test(id);
const validStudy = (value: string) => /^(?:sha256:)?[a-f0-9]{64}$/.test(value);

async function pages(
  signal: AbortSignal,
  scope?: { factor_id: string; version: string; universe: string },
) {
  const lifetime = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
  const items: FactorScreenerItem[] = [];
  const cursors = new Set<string>();
  const identities = new Set<string>();
  let after: string | undefined;
  let asOf: string | undefined;
  let freshness: FactorScreenerSnapshot['freshness'] = 'unknown';
  do {
    const { data } = await factorScreener({
      ...privateOptions,
      signal: lifetime,
      query: { ...scope, after, limit: 100 },
    });
    lifetime.throwIfAborted();
    check(
      Array.isArray(data.items) &&
        data.items.length <= 100 &&
        (data.schema_version == null || data.schema_version === 1),
    );
    if (!after) {
      asOf = data.as_of ?? undefined;
      freshness = data.freshness;
    } else
      check((data.as_of ?? undefined) === asOf && data.freshness === freshness);
    for (const item of data.items) {
      const ref = item.object_ref;
      check(
        pinnedObject(ref) &&
          ['factor_definition', 'factor_panel'].includes(ref.kind),
      );
      const identity = [ref.kind, ref.id, ref.version].join('@');
      check(!identities.has(identity));
      identities.add(identity);
      if (scope)
        check(ref.id === scope.factor_id && ref.version === scope.version);
      if (data.schema_version === 1 || item.access || scope) {
        if (!visible(item))
          throw new WebRequestError(403, '当前许可不允许查看截面。');
        check(
          validStudy(item.study_digest) &&
            [item.rank_ic, item.icir, item.net_return, item.turnover].every(
              researchDecimal,
            ) &&
            [
              item.gross_return,
              item.max_pairwise_corr,
              item.coverage_ratio,
            ].every((v) => v == null || researchDecimal(v)),
        );
      }
      check(item.review_state !== 'revoked');
      items.push(item);
    }
    after = data.next_cursor ?? undefined;
    if (after !== undefined) {
      check(
        typeof after === 'string' &&
          after.length > 0 &&
          data.items.length &&
          !cursors.has(after),
      );
      cursors.add(after);
    }
  } while (after !== undefined);
  return { items, asOf, freshness };
}

function universeView(universe: FactorUniverseScreener): FactorUniverseRanks {
  check(
    validUniverse(universe.id) &&
      Array.isArray(universe.rows) &&
      universe.rows.length <= 512,
  );
  const bins = universe.histogram_bins;
  if (bins !== undefined)
    check(Array.isArray(bins) && (!bins.length || histogramCount(bins)));
  const remaining = bins?.map((bin) => bin.count);
  const instruments = new Set<string>();
  for (const row of universe.rows) {
    check(
      typeof row.instrument === 'string' &&
        /^[A-Z][A-Z0-9._-]{0,31}$/.test(row.instrument) &&
        !/(?:[.-]$|\.\.|^D?U[0-9]+$)/.test(row.instrument) &&
        !instruments.has(row.instrument),
    );
    instruments.add(row.instrument);
    check(
      [
        row.value,
        row.percentile,
        row.traded_value,
        row.return_5d_percent,
        row.return_20d_percent,
      ].every((v) => v == null || researchDecimal(v)),
    );
    if (row.percentile != null)
      check(
        compareDecimals(row.percentile, '0') !== -1 &&
          compareDecimals(row.percentile, '100') !== 1,
      );
    if (row.traded_value != null)
      check(compareDecimals(row.traded_value, '0') !== -1);
    if (row.value != null && bins?.length && remaining) {
      const index = histogramBin(bins, row.value);
      check(index >= 0 && remaining[index] > 0);
      remaining[index]--;
    }
  }
  return {
    histogramBins: bins?.length ? bins : undefined,
    id: universe.id,
    label: universe.label,
    tradedValueCurrency: universe.traded_value_currency ?? null,
    rows: universe.rows.map((row) => ({
      rank: row.rank,
      instrument: row.instrument,
      value: row.value ?? null,
      percentile: row.percentile ?? null,
      return5dPercent: row.return_5d_percent ?? null,
      return20dPercent: row.return_20d_percent ?? null,
      tradedValue: row.traded_value ?? null,
      freshness: row.freshness,
    })),
  };
}

export const readFactorScreener: NonNullable<
  ResearchAdapter['factorScreener']
> = async (selection, signal) => {
  let ranking;
  try {
    ranking = await pages(signal);
  } catch (error) {
    if (error instanceof WebRequestError && error.status === 404) return null;
    throw error;
  }
  const { items, asOf, freshness } = ranking;
  // A definition and its separately published panel can share the same rank,
  // name and version. A catalog selection addresses the definition first.
  const ranked = [...items].sort((left, right) => left.rank - right.rank);
  const exact = (kind: string) =>
    selection &&
    findFactorVersion(
      ranked.filter((item) => item.object_ref.kind === kind),
      selection,
      (item) => item.object_ref,
    );
  // The screener can be published independently. Never substitute another
  // item when the caller asked for a version or a specific ObjectRef.
  const matched = !selection
    ? ranked.find((item) => visible(item) && validStudy(item.study_digest))
    : 'kind' in selection
      ? ranked.find(
          (item) => visible(item) && sameObjectRef(item.object_ref, selection),
        )
      : (exact('factor_definition') ?? exact('factor_panel'));
  if (!matched) return null;
  const leaderboard: FactorLeaderboardItem[] = ranked.map((item) => ({
    rank: item.rank,
    title: item.title,
    objectRef: {
      kind: item.object_ref.kind,
      id: item.object_ref.id,
      version: item.object_ref.version,
      digest: item.object_ref.digest,
    },
    reviewState: item.review_state,
    tradable: item.tradable,
    studyDigest: item.study_digest,
    rankIc: item.rank_ic,
    icir: item.icir,
    netReturn: item.net_return,
    grossReturn: item.gross_return ?? null,
    turnover: item.turnover,
    maxPairwiseCorr: item.max_pairwise_corr ?? null,
    coverageRatio: item.coverage_ratio ?? null,
    datasetWindow: {
      asOf: item.dataset_window.as_of,
      barFrequency: item.dataset_window.bar_frequency,
      start: item.dataset_window.start,
      end: item.dataset_window.end,
      datasetRef: item.dataset_window.dataset_ref
        ? {
            kind: item.dataset_window.dataset_ref.kind,
            id: item.dataset_window.dataset_ref.id,
            version: item.dataset_window.dataset_ref.version,
            digest: item.dataset_window.dataset_ref.digest,
          }
        : null,
    },
    applicabilityBounds: {
      assetScope: item.applicability_bounds.asset_scope,
      horizonBars: item.applicability_bounds.horizon_bars,
      universeId: item.applicability_bounds.universe_id,
      minLiquidityNotional:
        item.applicability_bounds.min_liquidity_notional ?? null,
      maxCapacityNotional:
        item.applicability_bounds.max_capacity_notional ?? null,
      regimeNotes: item.applicability_bounds.regime_notes ?? [],
    },
  }));
  const universes = (matched.universes ?? []).map(universeView);
  check(
    universes.length <= 16 &&
      new Set(universes.map((u) => u.id)).size === universes.length,
  );
  const stamp = asOf ?? matched.dataset_window.as_of ?? '';
  return {
    asOf: stamp,
    freshness,
    universes,
    leaderboard,
    publication:
      visible(matched) && stamp && validStudy(matched.study_digest)
        ? {
            objectRef: matched.object_ref,
            studyDigest: matched.study_digest,
            asOf: stamp,
          }
        : undefined,
  };
};

export const readFactorUniverse: NonNullable<
  ResearchAdapter['factorUniverse']
> = async ({ objectRef, studyDigest, asOf }, universe, signal) => {
  check(
    pinnedObject(objectRef) &&
      ['factor_definition', 'factor_panel'].includes(objectRef.kind) &&
      validUniverse(universe.id) &&
      validStudy(studyDigest) &&
      asOf,
  );
  const result = await pages(signal, {
    factor_id: objectRef.id,
    version: objectRef.version,
    universe: universe.id,
  });
  if (!result.items.length) return null;
  const item = result.items.find((row) =>
    sameObjectRef(row.object_ref, objectRef),
  );
  check(
    item &&
      item.study_digest === studyDigest &&
      (result.asOf ?? item.dataset_window.as_of) === asOf,
  );
  if (!item.universes?.length) return null;
  check(item.universes.length === 1);
  const selected = universeView(item.universes[0]);
  check(
    selected.id === universe.id &&
      selected.label === universe.label &&
      selected.tradedValueCurrency === universe.tradedValueCurrency,
  );
  return selected;
};
