import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { seriesIdentity } from '../domain/market/reference';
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
  lineageDigest,
  type CatalogFilterParams,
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

  const catalogQuery = useInfiniteQuery({
    queryKey: [
      'research',
      'web',
      'object-catalog',
      session?.generation,
      category,
      catalogFilters,
    ],
    initialPageParam: undefined as
      | {
          cursor: string;
          release: string | null;
          manifest: string | null;
          lineage: string | null;
        }
      | undefined,
    queryFn: async ({ signal, pageParam }) => {
      const page = await readResearchCatalog(
        {
          category,
          kind: catalogFilters.kind,
          instrument: catalogFilters.instrument,
          topic: catalogFilters.topic,
          quality_status: catalogFilters.qualityStatus,
          review_state: catalogFilters.reviewState,
          visibility_partition: catalogFilters.visibilityPartition,
          cursor: pageParam?.cursor,
        },
        signal,
      );
      if (
        pageParam &&
        (page.activeReleaseId !== pageParam.release ||
          page.manifestDigest !== pageParam.manifest ||
          page.lineageDigest !== pageParam.lineage)
      ) {
        throw new Error('研究目录发布集已变更，请重新读取目录。');
      }
      return page;
    },
    getNextPageParam: (page, _pages, _param, params) =>
      page.nextCursor && !params.some((p) => p?.cursor === page.nextCursor)
        ? {
            cursor: page.nextCursor,
            release: page.activeReleaseId,
            manifest: page.manifestDigest,
            lineage: page.lineageDigest,
          }
        : undefined,
    enabled: open,
    gcTime: 0,
    retry: false,
  });

  const pages = catalogQuery.isSuccess ? catalogQuery.data.pages : undefined;
  const first = pages?.[0];
  const mergedCatalogItems = pages?.flatMap((page) => page.items);
  const effectiveNextCursor = catalogQuery.hasNextPage
    ? (pages?.at(-1)?.nextCursor ?? null)
    : null;
  const activeRef =
    urlRef ?? localRef ?? mergedCatalogItems?.[0]?.objectRef ?? null;

  const lineageQuery = useQuery({
    queryKey: [
      'research',
      'web',
      'object-lineage',
      session?.generation,
      activeRef?.kind,
      activeRef?.id,
      activeRef?.version,
      activeRef && lineageDigest(activeRef.digest),
    ],
    queryFn: ({ signal }) => readResearchLineage(activeRef!, signal),
    enabled: open && activeRef !== null,
    gcTime: 0,
    retry: false,
  });

  const series =
    overlayRequest && marketEntitled && open
      ? seriesIdentity(overlayRequest.symbol)
      : undefined;
  const overlayQuery = useQuery({
    queryKey: [
      'options-web',
      'pit-overlay',
      session?.generation,
      open && marketEntitled,
      series?.listing_root,
      series?.underlying_id,
      series?.asset_class,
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
    enabled: !!series,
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
      data: first && {
        ...first,
        items: mergedCatalogItems ?? first.items,
        nextCursor: effectiveNextCursor,
      },
      filters: catalogFilters,
      onApplyFilters: setCatalogFilters,
      nextCursor: effectiveNextCursor,
      isLoadingMore: catalogQuery.isFetchingNextPage,
      onLoadMore: () =>
        void catalogQuery.fetchNextPage({ cancelRefetch: false }),
      retry: () => void catalogQuery.refetch(),
    },
    lineage: {
      isPending: activeRef !== null && lineageQuery.isPending,
      isError: lineageQuery.isError,
      denied: lineageStatus === 401 || lineageStatus === 403,
      notFound: lineageStatus === 404 || lineageStatus === 409,
      data: lineageQuery.isSuccess ? lineageQuery.data : undefined,
      retry: () => void lineageQuery.refetch(),
    },
    marketEntitled,
    overlayRequest,
    onRequestOverlay: setOverlayRequest,
    overlay: {
      isPending: overlayQuery.isFetching,
      isError: overlayQuery.isError,
      denied: overlayStatus === 401 || overlayStatus === 403,
      data: series && overlayQuery.isSuccess ? overlayQuery.data : undefined,
      retry: () => {
        if (series) void overlayQuery.refetch();
      },
    },
  };
}
