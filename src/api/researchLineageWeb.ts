import {
  marketRadarOptionOverlay,
  researchCapacity,
  researchCatalog,
  researchLibrarySummary,
  researchLineage,
} from './generated/sdk.gen';
import type {
  ResearchArtifactMetadata,
  ResearchCatalogItem,
  ResearchLogicalCategory,
  ResearchObjectRef,
} from './generated/types.gen';
import { adminWriteSignal, marketReadSignal, privateOptions } from './adminWeb';
import type {
  ArtifactMetadataView,
  CatalogItemView,
  LibrarySummaryView,
  LineageSnapshotView,
  ObjectRefView,
  OptionOverlayView,
  ResearchCapacityView,
} from '../domain/research/lineage';

import { seriesIdentity } from '../domain/market/reference';
import { assertOverlay } from './seriesOverlay';
import { lineageDigest } from '../domain/research/lineage';

function readSignal(signal?: AbortSignal) {
  const parts = [adminWriteSignal(), AbortSignal.timeout(15_000)];
  if (signal) parts.push(signal);
  return AbortSignal.any(parts);
}

function mapObjectRef(ref: ResearchObjectRef): ObjectRefView {
  return {
    kind: ref.kind,
    id: ref.id,
    version: ref.version,
    digest: ref.digest,
  };
}

function mapMetadata(
  meta?: ResearchArtifactMetadata | null,
): ArtifactMetadataView | null {
  if (!meta) return null;
  return {
    title: meta.title ?? null,
    hypothesis: meta.hypothesis ?? null,
    formulaDag: meta.formula_dag_summary
      ? {
          expression: meta.formula_dag_summary.expression,
          operators: meta.formula_dag_summary.operators ?? [],
          lookbackBars: meta.formula_dag_summary.lookback_bars,
          nodeCount: meta.formula_dag_summary.node_count,
          dagDigest: meta.formula_dag_summary.dag_digest ?? null,
        }
      : null,
    parameters: meta.parameters ?? {},
    sourceReference: meta.source_reference
      ? {
          sourceKind: meta.source_reference.source_kind,
          sourceRef: meta.source_reference.source_ref,
          section: meta.source_reference.section ?? null,
          tab: meta.source_reference.tab ?? null,
          cellRange: meta.source_reference.cell_range ?? null,
          revision: meta.source_reference.revision ?? null,
        }
      : null,
    sampleInterval: meta.sample_interval
      ? {
          startNs: meta.sample_interval.start_ns,
          endNs: meta.sample_interval.end_ns,
          frequency: meta.sample_interval.frequency,
          barCount: meta.sample_interval.bar_count ?? null,
          calendar: meta.sample_interval.calendar ?? null,
        }
      : null,
    dataGaps: (meta.data_gaps ?? []).map((gap) => ({
      gapClass: gap.gap_class,
      count: gap.count,
      affectedInstruments: gap.affected_instruments ?? [],
      note: gap.note ?? null,
    })),
    validationAndHoldout: meta.validation_and_holdout
      ? {
          validationPassed: meta.validation_and_holdout.validation_passed,
          verificationMode: meta.validation_and_holdout.verification_mode,
          primaryMetric: meta.validation_and_holdout.primary_metric ?? null,
          validationScore: meta.validation_and_holdout.validation_score ?? null,
          deflatedScore:
            meta.validation_and_holdout.multiple_testing_deflated_score ?? null,
          holdoutRevealed: meta.validation_and_holdout.holdout_revealed,
          holdoutRevealCount: meta.validation_and_holdout.holdout_reveal_count,
          holdoutRevealedAt:
            meta.validation_and_holdout.holdout_revealed_at ?? null,
          holdoutScore: meta.validation_and_holdout.holdout_score ?? null,
        }
      : null,
    correlationBlocks: meta.correlation_blocks
      ? {
          factorCount: meta.correlation_blocks.factor_count,
          method: meta.correlation_blocks.method,
          populatedTiles: meta.correlation_blocks.populated_tiles,
          tileSize: meta.correlation_blocks.tile_size,
          maxAbsCorr: meta.correlation_blocks.max_abs_corr ?? null,
          meanAbsCorr: meta.correlation_blocks.mean_abs_corr ?? null,
        }
      : null,
    combinationWeights: meta.combination_weights ?? {},
    applicabilityLimits: meta.applicability_limits ?? [],
  };
}

function mapCatalogItem(item: ResearchCatalogItem): CatalogItemView {
  const { envelope } = item;
  return {
    objectRef: mapObjectRef(envelope.object_ref),
    category: envelope.category,
    canonicalUri: envelope.canonical_uri,
    source: envelope.source,
    createdAtNs: envelope.created_at_ns,
    asOfNs: envelope.as_of_ns,
    windowStartNs: envelope.window_start_ns ?? null,
    windowEndNs: envelope.window_end_ns ?? null,
    qualityStatus: envelope.quality_status,
    reviewState: envelope.review_state,
    visibilityPartition: envelope.visibility_partition,
    instruments: envelope.instruments,
    topics: envelope.topics,
    license: {
      licenseId: envelope.license.license_id,
      deriveAllowed: envelope.license.derive_allowed,
      displayAllowed: envelope.license.display_allowed,
      crossDevice: envelope.license.cross_device,
      hostedColab: envelope.license.hosted_colab,
      expiresAtNs: envelope.license.expires_at_ns ?? null,
      revoked: envelope.license.revoked ?? false,
      revokedReason: envelope.license.revoked_reason ?? null,
    },
    dependencies: item.dependencies.map(mapObjectRef),
    outputs: item.outputs.map(mapObjectRef),
    consumers: item.consumers.map(mapObjectRef),
    legacyAliases: item.legacy_aliases,
    metadata: mapMetadata(item.metadata),
  };
}

export async function readResearchCapacity(
  signal?: AbortSignal,
): Promise<ResearchCapacityView> {
  const { data } = await researchCapacity({
    ...privateOptions,
    signal: readSignal(signal),
  });
  return {
    state: data.state,
    observedAt: data.observed_at ?? null,
    dispatcher: {
      status: data.dispatcher.status,
      activeColabSessions: data.dispatcher.active_colab_sessions,
      maxColabSessions: data.dispatcher.max_colab_sessions,
      remainingDailyCu: data.dispatcher.remaining_daily_cu ?? null,
      lowCuAlert: data.dispatcher.low_cu_alert,
      availableTiers: data.dispatcher.available_tiers,
      lastOrphanReapAt: data.dispatcher.last_orphan_reap_at ?? null,
      reapedOrphans: data.dispatcher.reaped_orphans,
      onlineResearchNodes: data.dispatcher.online_research_nodes,
    },
    nodes: data.nodes.map((node) => ({
      nodeId: node.node_id,
      state: node.state,
      gpuTier: node.gpu_tier,
      gpuModel: node.gpu_model ?? null,
      vramMb: node.vram_mb,
      freeVramMb: node.free_vram_mb ?? null,
      cudaVersion: node.cuda_version ?? null,
      verificationMode: node.verification_mode,
      verifiedAt: node.verified_at,
      expiresAt: node.expires_at ?? null,
    })),
  };
}

export async function readResearchCatalog(
  query: {
    category?: ResearchLogicalCategory;
    kind?: string;
    id?: string;
    instrument?: string;
    topic?: string;
    quality_status?: string;
    review_state?: string;
    visibility_partition?: string;
    cursor?: string;
    limit?: number;
  } = {},
  signal?: AbortSignal,
) {
  const cleanQuery: NonNullable<
    Parameters<typeof researchCatalog>[0]
  >['query'] = {
    limit: query.limit ?? 50,
    ...(query.category ? { category: query.category } : {}),
    ...(query.kind?.trim() ? { kind: query.kind.trim() } : {}),
    ...(query.id?.trim() ? { id: query.id.trim() } : {}),
    ...(query.instrument?.trim()
      ? { instrument: query.instrument.trim() }
      : {}),
    ...(query.topic?.trim() ? { topic: query.topic.trim() } : {}),
    ...(query.quality_status?.trim()
      ? { quality_status: query.quality_status.trim() }
      : {}),
    ...(query.review_state?.trim()
      ? { review_state: query.review_state.trim() }
      : {}),
    ...(query.visibility_partition?.trim()
      ? { visibility_partition: query.visibility_partition.trim() }
      : {}),
    ...(query.cursor ? { cursor: query.cursor } : {}),
  };
  const { data } = await researchCatalog({
    ...privateOptions,
    query: cleanQuery,
    signal: readSignal(signal),
  });
  return {
    schemaVersion: data.schema_version,
    activeReleaseId: data.active_release_id ?? null,
    manifestDigest: data.manifest_digest ?? null,
    lineageDigest: data.lineage_digest ?? null,
    nextCursor: data.next_cursor ?? null,
    total: data.total,
    items: data.items.map(mapCatalogItem),
  };
}

export async function readResearchLineage(
  ref: ObjectRefView,
  signal?: AbortSignal,
): Promise<LineageSnapshotView> {
  const { data } = await researchLineage({
    ...privateOptions,
    query: {
      kind: ref.kind,
      id: ref.id,
      version: ref.version,
      ...(ref.digest ? { digest: lineageDigest(ref.digest) } : {}),
      transitive: true,
      limit: 50,
    },
    signal: readSignal(signal),
  });
  return {
    schemaVersion: data.schema_version,
    lineageDigest: data.lineage_digest ?? null,
    root: mapCatalogItem(data.root),
    forwardDependencies: data.forward_dependencies.map((neighbor) => ({
      objectRef: mapObjectRef(neighbor.object_ref),
      relation: neighbor.relation,
      distance: neighbor.distance,
      taintedLicense: neighbor.tainted_license,
      category: neighbor.envelope?.category ?? null,
      reviewState: neighbor.envelope?.review_state ?? null,
      qualityStatus: neighbor.envelope?.quality_status ?? null,
      title: neighbor.metadata?.title ?? null,
    })),
    reverseConsumers: data.reverse_consumers.map((neighbor) => ({
      objectRef: mapObjectRef(neighbor.object_ref),
      relation: neighbor.relation,
      distance: neighbor.distance,
      taintedLicense: neighbor.tainted_license,
      category: neighbor.envelope?.category ?? null,
      reviewState: neighbor.envelope?.review_state ?? null,
      qualityStatus: neighbor.envelope?.quality_status ?? null,
      title: neighbor.metadata?.title ?? null,
    })),
    edges: data.edges.map((edge) => ({
      edgeType: edge.edge_type,
      from: mapObjectRef(edge.from),
      to: mapObjectRef(edge.to),
    })),
    totalEdges: data.total_edges,
    integrity: {
      danglingRefsCount: data.integrity.dangling_refs_count,
      hasCycles: data.integrity.has_cycles,
      holdoutLeakDetected: data.integrity.holdout_leak_detected,
      licenseTainted: data.integrity.license_tainted,
    },
  };
}

export async function readResearchLibrarySummary(
  query: {
    kind?: 'strategy' | 'kol';
    study_ready?: boolean;
    q?: string;
  } = {},
  signal?: AbortSignal,
): Promise<LibrarySummaryView> {
  const { data } = await researchLibrarySummary({
    ...privateOptions,
    query,
    signal: readSignal(signal),
  });
  return {
    version: data.version,
    asOf: data.as_of,
    publishedAt: data.published_at,
    validUntil: data.valid_until ?? null,
    staleReason: data.stale_reason ?? null,
    documentCount: data.document_count,
    tableCount: data.table_count,
    cardCount: data.card_count,
    sourceCount: data.source_count,
    documents: data.documents.map((doc) => ({
      id: doc.id,
      kind: doc.kind,
      title: doc.title,
      sectionCount: doc.section_count,
      sourceUrl: doc.source_url,
    })),
    tables: data.tables.map((table) => ({
      id: table.id,
      kind: table.kind,
      title: table.title,
      rowCount: table.row_count,
      columns: table.columns,
      description: table.description,
      sourceUrl: table.source_url,
    })),
    cards: (data.cards ?? []).map((card) => ({
      researchId: card.research_id,
      version: card.version,
      template: card.template,
      hypothesis: card.hypothesis,
      cardDigest: card.card_digest,
      studyReady: Boolean(card.study_ready),
      documents: card.documents,
      tables: card.tables,
    })),
    sources: (data.sources ?? []).map((source) => ({
      entryId: source.entry_id,
      locator: source.locator,
      revision: source.revision,
      digest: source.digest,
      role: source.role,
    })),
  };
}

export async function readRadarOptionOverlay(
  query: {
    symbol: string;
    session_date: string;
    minute?: number;
    expiry?: string;
    max_contracts?: number;
  },
  signal?: AbortSignal,
): Promise<OptionOverlayView> {
  if (
    query.minute !== undefined &&
    (!Number.isInteger(query.minute) ||
      query.minute < 570 ||
      query.minute > 959)
  ) {
    throw new Error('Invalid option overlay minute');
  }
  const series = seriesIdentity(query.symbol);
  if (!series) throw new Error('Invalid series');
  const { data } = await marketRadarOptionOverlay({
    ...privateOptions,
    query: { max_contracts: 25, ...query, ...series },
    signal: marketReadSignal(signal ?? AbortSignal.timeout(15_000)),
  });
  const current = assertOverlay(data, series, query);
  return {
    symbol: data.symbol,
    listingRoot: series.listing_root,
    underlyingId: current ? (data.underlying_id ?? null) : null,
    assetClass: current ? (data.asset_class ?? null) : null,
    referenceSource: current ? (data.reference_source ?? null) : null,
    referenceAvailableNs: current
      ? (data.reference_available_ns ?? null)
      : null,
    missingReason: current ? (data.missing_reason ?? null) : 'legacy_archive',
    terms: current
      ? (data.term_structure ?? []).map((v) => ({
          listingRoot: v.listing_root!,
          contractId: v.contract_id!,
          right: v.contract_id!.slice(-1),
          expiry: v.expiry,
          strike: v.atm_strike,
          iv: v.atm_iv,
        }))
      : [],
    smile: current
      ? (data.smile_points ?? []).map((v) => ({
          listingRoot: v.listing_root!,
          contractId: v.contract_id!,
          right: v.right,
          expiry: v.expiry,
          strike: v.strike,
          iv: v.iv,
        }))
      : [],
    sessionDate: data.session_date,
    barMinute: data.bar_minute,
    barOpenNs: data.bar_open_ns,
    barCloseNs: data.bar_close_ns,
    underlyingBar: data.underlying_bar
      ? {
          minute: data.underlying_bar.minute,
          open: data.underlying_bar.open,
          high: data.underlying_bar.high,
          low: data.underlying_bar.low,
          close: data.underlying_bar.close,
          volume: data.underlying_bar.volume ?? null,
          gapClass: data.underlying_bar.gap_class,
        }
      : null,
    activitySummary: {
      totalVolume: data.activity_summary.total_volume,
      callVolume: data.activity_summary.call_volume,
      putVolume: data.activity_summary.put_volume,
      callPremium: current
        ? (data.activity_summary.call_premium ?? null)
        : null,
      putPremium: current ? (data.activity_summary.put_premium ?? null) : null,
      priced: data.activity_summary.priced_contracts ?? null,
      unpriced: data.activity_summary.unpriced_contracts ?? null,
      knownPremium: data.activity_summary.known_premium ?? null,
      amountReason: data.activity_summary.amount_reason ?? null,
      netSignedVolume: data.activity_summary.net_signed_volume,
      putCallVolumeRatio: data.activity_summary.put_call_volume_ratio ?? null,
      totalVisibleOi: data.activity_summary.total_visible_oi,
      visibleCallOi: data.activity_summary.visible_call_oi,
      visiblePutOi: data.activity_summary.visible_put_oi,
      putCallOiRatio: data.activity_summary.put_call_oi_ratio ?? null,
      visibleContracts: data.activity_summary.visible_contracts,
      excludedFutureQuotes: data.activity_summary.excluded_future_quotes,
      excludedFutureOi: data.activity_summary.excluded_future_oi,
    },
    skewSummary: {
      referenceSpot:
        current && data.underlying_bar
          ? (data.skew_summary.reference_spot ?? null)
          : null,
      atmIv: data.skew_summary.atm_iv ?? null,
      put25dProxyIv: data.skew_summary.put_25d_proxy_iv ?? null,
      call25dProxyIv: data.skew_summary.call_25d_proxy_iv ?? null,
      putCallIvSkew: data.skew_summary.put_call_iv_skew ?? null,
    },
    chain: data.chain.map((row) => ({
      listingRoot: series.listing_root,
      contractId: row.contract_id ?? null,
      specVersion: row.spec_version ?? null,
      unpriced: row.unpriced_contracts ?? null,
      knownPremium: row.known_premium ?? null,
      amountReason: row.amount_reason ?? null,
      expiry: row.expiry,
      strike: row.strike,
      right: row.right,
      bid: row.bid ?? null,
      ask: row.ask ?? null,
      mid: row.mid ?? null,
      lastTradePrice: row.last_trade_price ?? null,
      cumulativeVolume: row.cumulative_volume,
      tradeCount: row.trade_count,
      visibleOi: row.visible_oi ?? null,
      iv: row.iv ?? null,
      gamma: row.gamma ?? null,
    })),
  };
}
