import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { requestStatus } from '../api/adminWeb';
import type { ResearchLogicalCategory } from '../api/generated/types.gen';
import {
  readRadarOptionOverlay,
  readResearchCatalog,
  readResearchLineage,
} from '../api/researchLineageWeb';
import type { OverlayRequest } from '../components/ResearchLineageView';
import {
  parseObjectRefParams,
  type CatalogFilterParams,
  type CatalogItemView,
  type ObjectRefView,
  type ResearchPageTarget,
} from '../domain/research/lineage';
import { useAdminProduct, useAdminSession } from './useAdminProduct';

export function useResearchLineage({
  currentPage,
  category,
  enabled = true,
}: {
  currentPage: ResearchPageTarget;
  category?: ResearchLogicalCategory;
  enabled?: boolean;
}) {
  const [search, setSearch] = useSearchParams();
  const urlRef = parseObjectRefParams(search);
  const [manualOpen, setManualOpen] = useState(false);
  const [localRef, setLocalRef] = useState<ObjectRefView | null>(null);
  const [overlayRequest, setOverlayRequest] = useState<OverlayRequest | null>(
    null,
  );
  const [catalogFilters, setCatalogFilters] = useState<CatalogFilterParams>({});
  const [extraCatalog, setExtraCatalog] = useState<{
    key: string;
    items: readonly CatalogItemView[];
    nextCursor: string | null;
  } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const open = enabled && (manualOpen || urlRef !== null);
  const session = useAdminSession();
  const checkMarket = useAdminProduct(
    'restricted_market_data',
    open && session?.products === undefined,
  );
  const marketEntitled =
    session?.products !== undefined
      ? session.products.includes('restricted_market_data')
      : Boolean(checkMarket.data);

  const filterKey = JSON.stringify([
    category ?? 'all',
    catalogFilters.kind ?? '',
    catalogFilters.instrument ?? '',
    catalogFilters.qualityStatus ?? '',
    catalogFilters.reviewState ?? '',
  ]);

  const catalogQuery = useQuery({
    queryKey: ['research', 'web', 'object-catalog', filterKey],
    queryFn: ({ signal }) =>
      readResearchCatalog(
        {
          ...(category ? { category } : {}),
          kind: catalogFilters.kind,
          instrument: catalogFilters.instrument,
          quality_status: catalogFilters.qualityStatus,
          review_state: catalogFilters.reviewState,
        },
        signal,
      ),
    enabled: open,
    gcTime: 0,
    retry: false,
  });

  const mergedCatalogItems = catalogQuery.data
    ? extraCatalog?.key === filterKey
      ? [...catalogQuery.data.items, ...extraCatalog.items]
      : catalogQuery.data.items
    : undefined;
  const effectiveNextCursor = catalogQuery.data
    ? extraCatalog?.key === filterKey
      ? extraCatalog.nextCursor
      : (catalogQuery.data.nextCursor ?? null)
    : null;

  const activeRef =
    urlRef ?? localRef ?? mergedCatalogItems?.[0]?.objectRef ?? null;

  const lineageQuery = useQuery({
    queryKey: [
      'research',
      'web',
      'object-lineage',
      activeRef?.kind,
      activeRef?.id,
      activeRef?.version,
      activeRef?.digest,
    ],
    queryFn: ({ signal }) => readResearchLineage(activeRef!, signal),
    enabled: open && activeRef !== null,
    gcTime: 0,
    retry: false,
  });

  const overlayQuery = useQuery({
    queryKey: [
      'options-web',
      'pit-overlay',
      overlayRequest?.symbol,
      overlayRequest?.sessionDate,
      overlayRequest?.minute,
      overlayRequest?.expiry,
    ],
    queryFn: ({ signal }) =>
      readRadarOptionOverlay(
        {
          symbol: overlayRequest!.symbol,
          session_date: overlayRequest!.sessionDate,
          minute: overlayRequest!.minute,
          expiry: overlayRequest!.expiry,
        },
        signal,
      ),
    enabled: open && marketEntitled && overlayRequest !== null,
    gcTime: 0,
    retry: false,
  });

  function selectRef(next: ObjectRefView) {
    setLocalRef(next);
    setOverlayRequest(null);
    const params = new URLSearchParams(search);
    params.set('ref_kind', next.kind);
    params.set('ref_id', next.id);
    params.set('ref_version', next.version);
    if (next.digest) params.set('ref_digest', next.digest);
    else params.delete('ref_digest');
    setSearch(params, { replace: true });
  }

  function toggle(next: boolean) {
    setManualOpen(next);
    if (!next && urlRef) {
      const params = new URLSearchParams(search);
      params.delete('ref_kind');
      params.delete('ref_id');
      params.delete('ref_version');
      params.delete('ref_digest');
      setSearch(params, { replace: true });
    }
  }

  function applyFilters(next: CatalogFilterParams) {
    setExtraCatalog(null);
    setCatalogFilters(next);
  }

  async function loadMoreCatalog() {
    if (!effectiveNextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await readResearchCatalog({
        ...(category ? { category } : {}),
        kind: catalogFilters.kind,
        instrument: catalogFilters.instrument,
        quality_status: catalogFilters.qualityStatus,
        review_state: catalogFilters.reviewState,
        cursor: effectiveNextCursor,
      });
      setExtraCatalog((prev) => ({
        key: filterKey,
        items:
          prev?.key === filterKey ? [...prev.items, ...page.items] : page.items,
        nextCursor: page.nextCursor ?? null,
      }));
    } finally {
      setLoadingMore(false);
    }
  }

  const catalogStatus = requestStatus(catalogQuery.error);
  const lineageStatus = requestStatus(lineageQuery.error);
  const overlayStatus = requestStatus(overlayQuery.error);

  return {
    open,
    onToggle: toggle,
    currentPage,
    selectedRef: activeRef,
    onSelectRef: selectRef,
    catalog: {
      isPending: catalogQuery.isPending,
      isError: catalogQuery.isError,
      denied: catalogStatus === 401 || catalogStatus === 403,
      data: catalogQuery.data
        ? {
            ...catalogQuery.data,
            items: mergedCatalogItems ?? catalogQuery.data.items,
            nextCursor: effectiveNextCursor,
          }
        : undefined,
      filters: catalogFilters,
      onApplyFilters: applyFilters,
      nextCursor: effectiveNextCursor,
      isLoadingMore: loadingMore,
      onLoadMore: () => void loadMoreCatalog(),
      retry: () => {
        setExtraCatalog(null);
        void catalogQuery.refetch();
      },
    },
    lineage: {
      isPending: activeRef !== null && lineageQuery.isPending,
      isError: lineageQuery.isError,
      denied: lineageStatus === 401 || lineageStatus === 403,
      notFound: lineageStatus === 404 || lineageStatus === 409,
      data: lineageQuery.data,
      retry: () => void lineageQuery.refetch(),
    },
    marketEntitled,
    overlayRequest,
    onRequestOverlay: setOverlayRequest,
    overlay: {
      isPending: overlayQuery.isFetching,
      isError: overlayQuery.isError,
      denied: overlayStatus === 401 || overlayStatus === 403,
      data: overlayQuery.data,
      retry: () => void overlayQuery.refetch(),
    },
  };
}
