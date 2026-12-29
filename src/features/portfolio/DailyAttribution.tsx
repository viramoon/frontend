import { useInfiniteQuery } from '@tanstack/react-query';
import { readSubaccountEntityDetail } from '../../api/subaccountsWeb';
import { OperationError } from '../../domain/operations';
import { useAdminSession } from '../../hooks/useAdminProduct';
import { useMemo, useState } from 'react';
import { ReadingTable } from '../../components/ReadingTable';
import {
  validDailyAttribution,
  type AttributionDay,
} from '../../domain/dailyAttribution';
import {
  BUCKET_LABELS,
  BUCKET_ORDER,
  EXTERNAL_UNASSIGNED_KEY,
  UNKNOWN_REASON_LABELS,
  type DomainAttributionBucket,
  type ViewingTargetSpec,
} from '../../domain/subaccountAttribution';
import { useViewportTiers } from '../../hooks/useViewportTiers';

function Bucket({ bucket }: { bucket: DomainAttributionBucket }) {
  const signal = bucket.venue_bucket === 'signal_hypothetical';
  return (
    <div
      data-bucket={bucket.venue_bucket}
      data-status={bucket.completeness_status}
    >
      {!bucket.event_count ? (
        '无事件'
      ) : (
        <>
          <div>
            {bucket.event_count} 个事件 · {bucket.filled_event_count} 次成交 ·{' '}
            {bucket.total_filled_shares_abs} 股
          </div>
          {signal ? (
            <div>假设信号，不计入已实现</div>
          ) : (
            <>
              <div>已实现净收益 {bucket.net_realized_pnl ?? '未知'}</div>
              <div>已知手续费 {bucket.known_fees ?? '未知'}</div>
              <div>
                {bucket.counts_toward_realized_pnl
                  ? '计入已实现'
                  : '不计入已实现'}
              </div>
            </>
          )}
          {bucket.unknown_reasons.length > 0 && (
            <div>
              {bucket.unknown_reasons
                .map((code) => UNKNOWN_REASON_LABELS[code] ?? code)
                .join('、')}
            </div>
          )}
        </>
      )}
    </div>
  );
}

type DailyDetail = {
  entity: { account_id: string; currency: string };
  daily_attribution_series?: readonly AttributionDay[];
  daily_attribution_next_cursor?: string | null;
};

export function DailyAttribution({
  detail,
  target,
}: {
  detail: DailyDetail;
  target: ViewingTargetSpec;
}) {
  const viewport = useViewportTiers();
  const days = detail.daily_attribution_series;
  const { entityId, subAccountId, fromDate, toDate, strategyVersion, symbol } =
    target;
  const valid = useMemo(() => days && validDailyAttribution(days), [days]);
  if (!days || detail.entity.account_id !== entityId) return null;
  if (!valid) return <p role="alert">无法核验逐日归因记录。</p>;
  if (strategyVersion || symbol || subAccountId === EXTERNAL_UNASSIGNED_KEY)
    return <p role="status">逐日归因仅支持按账户、子账户与 UTC 日期查看。</p>;
  const visible = days.filter(
    (day) =>
      (!subAccountId || day.sub_account_id === subAccountId) &&
      (!fromDate || day.date >= fromDate) &&
      (!toDate || day.date <= toDate),
  );
  return (
    <section
      {...viewport}
      aria-label="逐日五桶归因"
      data-bucket-count={BUCKET_ORDER.length}
      data-observation-count={visible.length}
    >
      <h4>逐日五桶归因</h4>
      <p>
        按观察对象 A 的 UTC 日期与子账户列出实际事件，金额以{' '}
        {detail.entity.currency} 计。未实现盈亏缺少逐日凭证，保持未知。
      </p>
      {detail.daily_attribution_next_cursor && (
        <p role="status">当前仅列出已读取的事件，尚有更早记录。</p>
      )}
      <ReadingTable<AttributionDay>
        key={JSON.stringify([entityId, subAccountId, fromDate, toDate])}
        label="逐日归因明细"
        rows={visible}
        columns={[
          { title: '日期（UTC）', read: (day) => day.date },
          { title: '子账户', read: (day) => day.sub_account_id ?? '未指定' },
          ...BUCKET_ORDER.map((key) => ({
            title: BUCKET_LABELS[key],
            read: (day: AttributionDay) => (
              <Bucket bucket={day.attribution[key]} />
            ),
          })),
        ]}
      />
    </section>
  );
}

// The first entity page may contain other children. For a selected child,
// request a fresh child-scoped first page before following that child's cursors.
export function PagedDailyAttribution({
  detail,
  target,
  onDenied,
}: {
  detail: DailyDetail;
  target: ViewingTargetSpec;
  onDenied: () => void;
}) {
  const session = useAdminSession();
  const { entityId, subAccountId, symbol, strategyVersion } = target;
  // An event may refer to a historical alias absent from current bindings.
  // Keep that choice local to daily readings, never the execution target.
  const [historical, selectHistorical] = useState('');
  const child = subAccountId || historical || undefined;
  const initial = detail.daily_attribution_next_cursor;
  const blocked =
    !!session &&
    (session.offline ||
      session.failed ||
      session.signOut ||
      !session.products?.includes('portfolio'));
  const pages = useInfiniteQuery({
    queryKey: [
      'portfolio',
      'web',
      'daily-attribution',
      session?.generation,
      entityId,
      child,
      initial,
    ],
    initialPageParam: child ? undefined : (initial ?? undefined),
    queryFn: async ({ signal, pageParam }) => {
      try {
        const result = await readSubaccountEntityDetail(entityId, signal, {
          child,
          after: pageParam,
        });
        signal.throwIfAborted();
        if (result.entity.currency !== detail.entity.currency)
          throw new OperationError('invalid');
        return {
          days: result.daily_attribution_series ?? [],
          next: result.daily_attribution_next_cursor,
        };
      } catch (error) {
        if (
          !signal.aborted &&
          error instanceof OperationError &&
          error.code === 'forbidden'
        )
          onDenied();
        throw error;
      }
    },
    getNextPageParam: (page) => page.next ?? undefined,
    enabled: false,
    retry: false,
    gcTime: 0,
  });
  const loaded = pages.data?.pages;
  const rows = useMemo(() => {
    if (!loaded?.length) return detail.daily_attribution_series;
    const older = loaded
      .slice()
      .reverse()
      .flatMap((page) => page.days);
    return child
      ? older
      : [...older, ...(detail.daily_attribution_series ?? [])];
  }, [loaded, child, detail.daily_attribution_series]);
  const cursor = loaded?.length ? loaded.at(-1)?.next : initial;
  const aliases = useMemo(() => {
    const known = new Set<string>();
    for (const source of [detail.daily_attribution_series, rows])
      for (const day of source ?? [])
        if (day.sub_account_id) known.add(day.sub_account_id);
    if (historical) known.add(historical);
    return [...known].sort();
  }, [detail.daily_attribution_series, rows, historical]);
  if (
    blocked ||
    (pages.error instanceof OperationError && pages.error.code === 'forbidden')
  )
    return <p role="alert">当前许可无法查看逐日归因。</p>;
  if (
    symbol ||
    strategyVersion ||
    subAccountId === EXTERNAL_UNASSIGNED_KEY ||
    entityId !== detail.entity.account_id
  )
    return <DailyAttribution detail={detail} target={target} />;
  return (
    <>
      {!subAccountId && aliases.length > 0 && (
        <label>
          逐日归因子账户
          <select
            aria-label="逐日归因子账户"
            value={historical}
            onChange={(event) => selectHistorical(event.currentTarget.value)}
          >
            <option value="">全部已读子账户</option>
            {aliases.map((alias) => (
              <option key={alias} value={alias}>
                子账户 {alias}
              </option>
            ))}
          </select>
        </label>
      )}
      <DailyAttribution
        detail={{
          entity: detail.entity,
          daily_attribution_series: rows,
          daily_attribution_next_cursor: cursor,
        }}
        target={child ? { ...target, subAccountId: child } : target}
      />
      {pages.isError && <p role="alert">未能核对逐日归因，已保留此前读数。</p>}
      {cursor && (
        <button
          type="button"
          disabled={pages.isFetching}
          onClick={() => void pages.fetchNextPage({ cancelRefetch: false })}
        >
          {pages.isFetching
            ? '正在读取逐日归因…'
            : child && !loaded?.length
              ? '按当前子账户读取逐日归因'
              : '加载更早的逐日归因'}
        </button>
      )}
    </>
  );
}
