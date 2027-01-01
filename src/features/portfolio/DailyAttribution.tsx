import { useInfiniteQuery } from '@tanstack/react-query';
import { readSubaccountEntityDetail } from '../../api/subaccountsWeb';
import { OperationError } from '../../domain/operations';
import { useAdminSession } from '../../hooks/useAdminProduct';
import { useMemo, useRef, useState } from 'react';
import { ReadingTable } from '../../components/ReadingTable';
import {
  validDailyAttribution,
  type AttributionDay,
} from '../../domain/dailyAttribution';
import {
  decimalAdd,
  decimalBarPercent,
  fixedDecimal,
  fixedText,
  formatCurrency,
  maxDecimalMagnitude,
} from '../../domain/decimal';
import {
  BUCKET_LABELS,
  BUCKET_ORDER,
  EXTERNAL_UNASSIGNED_KEY,
  UNKNOWN_REASON_LABELS,
  type DomainAttributionBucket,
  type ViewingTargetSpec,
} from '../../domain/subaccountAttribution';
import { useViewportTiers } from '../../hooks/useViewportTiers';

const REALIZED_BUCKETS = ['backtest', 'simulation', 'paper', 'live'] as const;

type RealizedBucketKey = (typeof REALIZED_BUCKETS)[number];

function parseUtcDayMs(dateText: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function DailyAttributionChart({
  days,
  currency,
  pinnedIdx,
  onTogglePin,
  onFocusHost,
}: {
  days: readonly AttributionDay[];
  currency: string;
  pinnedIdx: number | null;
  onTogglePin: (idx: number) => void;
  onFocusHost: () => void;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const { bars, maxStack } = useMemo(() => {
    const groupedByDate = new Map<string, AttributionDay[]>();
    for (const day of days) {
      const list = groupedByDate.get(day.date);
      if (list) list.push(day);
      else groupedByDate.set(day.date, [day]);
    }
    const entries = [...groupedByDate.entries()];
    const computed = entries.map(([date, group], idx) => {
      let posSum = fixedDecimal('0')!;
      let negSum = fixedDecimal('0')!;
      let feeSum = fixedDecimal('0')!;
      let hasFee = false;
      let hasUnknown = false;
      let signalCount = 0;
      const subIds = [
        ...new Set(
          group
            .map((d) => d.sub_account_id)
            .filter((v): v is string => Boolean(v)),
        ),
      ];
      const segments: {
        key: RealizedBucketKey;
        pnl: string;
        sign: -1 | 0 | 1;
      }[] = [];

      for (const key of REALIZED_BUCKETS) {
        let bucketSum = fixedDecimal('0')!;
        let bucketHasRealized = false;
        let singleRaw: string | null = null;
        let realizedCount = 0;
        for (const day of group) {
          const bucket = day.attribution[key];
          if (bucket.completeness_status === 'unknown') hasUnknown = true;
          if (
            bucket.counts_toward_realized_pnl &&
            bucket.net_realized_pnl != null
          ) {
            const dec = fixedDecimal(bucket.net_realized_pnl);
            if (dec) {
              bucketSum = decimalAdd(bucketSum, dec);
              bucketHasRealized = true;
              realizedCount += 1;
              singleRaw = bucket.net_realized_pnl;
            }
          }
          if (bucket.known_fees != null) {
            const fee = fixedDecimal(bucket.known_fees);
            if (fee) {
              feeSum = decimalAdd(feeSum, fee);
              if (fee.units !== 0n) hasFee = true;
            }
          }
        }
        if (bucketHasRealized) {
          const pnlText =
            realizedCount === 1 && singleRaw !== null
              ? singleRaw
              : fixedText(bucketSum, false);
          const sign: -1 | 0 | 1 =
            bucketSum.units === 0n ? 0 : bucketSum.units < 0n ? -1 : 1;
          segments.push({ key, pnl: pnlText, sign });
          if (sign > 0) posSum = decimalAdd(posSum, bucketSum);
          else if (sign < 0)
            negSum = decimalAdd(negSum, {
              ...bucketSum,
              units: -bucketSum.units,
            });
        }
      }

      for (const day of group) {
        signalCount += day.attribution.signal_hypothetical.event_count;
      }

      const prevDate = idx > 0 ? entries[idx - 1][0] : null;
      const prevMs = prevDate ? parseUtcDayMs(prevDate) : null;
      const currMs = parseUtcDayMs(date);
      const hasDateGap =
        prevMs !== null &&
        currMs !== null &&
        Math.abs(Math.round((currMs - prevMs) / 86_400_000)) > 1;

      return {
        date,
        subIds,
        rowCount: group.length,
        hasDateGap,
        segments,
        posText: fixedText(posSum, true),
        negText: fixedText(negSum, true),
        feeText: fixedText(feeSum, true),
        hasFee,
        hasUnknown,
        signalCount,
      };
    });
    const peak = maxDecimalMagnitude(
      computed.flatMap((b) => [b.posText, b.negText]),
    );
    return { bars: computed, maxStack: peak };
  }, [days]);

  if (!bars.length) return null;
  const activePin =
    pinnedIdx !== null && pinnedIdx < bars.length ? pinnedIdx : null;
  const activeIdx = activePin ?? hoveredIdx;
  const inspected = activeIdx !== null ? bars[activeIdx] : undefined;

  return (
    <div className="daily-attr-chart" aria-hidden="true">
      <div className="daily-attr-head">
        <div className="daily-attr-legend">
          <span className="daily-attr-tag" data-bucket="live">
            实盘 Live
          </span>
          <span className="daily-attr-tag" data-bucket="paper">
            模拟 Paper
          </span>
          <span className="daily-attr-tag" data-bucket="simulation">
            仿真 Sim
          </span>
          <span className="daily-attr-tag" data-bucket="backtest">
            回测 Backtest
          </span>
          <span className="daily-attr-tag" data-bucket="signal_hypothetical">
            虚点：假设信号（不计入已实现）
          </span>
          <span className="daily-attr-tag" data-bucket="unknown">
            虚框：含未知估值
          </span>
        </div>
        <div className="daily-attr-readout">
          {inspected ? (
            <>
              <span>
                {inspected.date.slice(5)}
                {inspected.subIds.length === 1
                  ? ` · ${inspected.subIds[0]}`
                  : inspected.subIds.length > 1
                    ? ` · ${inspected.subIds.length} 子账户合并`
                    : ''}
              </span>
              {inspected.segments.map((seg) => (
                <span
                  key={seg.key}
                  data-bucket={seg.key}
                  title={`原始已实现 ${seg.pnl} ${currency}`}
                >
                  {BUCKET_LABELS[seg.key]}{' '}
                  {formatCurrency(seg.pnl, currency, { signed: true })}
                </span>
              ))}
              {inspected.hasFee && (
                <span title={`原始费用 ${inspected.feeText} ${currency}`}>
                  费用 {formatCurrency(inspected.feeText, currency)}
                </span>
              )}
              {inspected.signalCount > 0 && (
                <span>假设信号 {inspected.signalCount} 笔</span>
              )}
              {activePin !== null && (
                <span className="daily-attr-pin-note">已锁定 · Esc 解锁</span>
              )}
            </>
          ) : (
            <span>
              悬停或点击日期柱查看已实现净损益（{currency}）与假设信号计数
            </span>
          )}
        </div>
      </div>
      <div className="daily-attr-plot" onMouseLeave={() => setHoveredIdx(null)}>
        {bars.map((item, idx) => {
          const posSegs = item.segments.filter((s) => s.sign > 0);
          const negSegs = item.segments.filter((s) => s.sign < 0);
          const posStackPct = decimalBarPercent(item.posText, maxStack);
          const negStackPct = decimalBarPercent(item.negText, maxStack);
          return (
            <div
              key={`${item.date}-${idx}`}
              className="daily-attr-col"
              data-unknown={item.hasUnknown || undefined}
              data-date-gap={item.hasDateGap || undefined}
              data-active={activeIdx === idx || undefined}
              data-pinned={activePin === idx || undefined}
              onMouseEnter={() => setHoveredIdx(idx)}
              onClick={() => {
                onTogglePin(idx);
                onFocusHost();
              }}
              title={`${item.date} · 币种 ${currency}`}
            >
              <div className="daily-attr-signal-lane">
                {item.signalCount > 0 && (
                  <span
                    className="daily-attr-signal-dot"
                    title={`假设信号 ${item.signalCount} 笔（不计入已实现）`}
                  >
                    {item.signalCount}
                  </span>
                )}
              </div>
              <div className="daily-attr-pos-half">
                {posSegs.length > 0 && (
                  <div
                    className="daily-attr-stack"
                    style={{ height: `${posStackPct}%` }}
                  >
                    {posSegs.map((seg) => (
                      <span
                        key={seg.key}
                        className="daily-attr-seg"
                        data-bucket={seg.key}
                        style={{
                          flexGrow: Math.max(
                            1,
                            Math.round(
                              decimalBarPercent(seg.pnl, item.posText) * 10,
                            ),
                          ),
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
              <div className="daily-attr-zero" />
              <div className="daily-attr-neg-half">
                {negSegs.length > 0 && (
                  <div
                    className="daily-attr-stack"
                    style={{ height: `${negStackPct}%` }}
                  >
                    {negSegs.map((seg) => (
                      <span
                        key={seg.key}
                        className="daily-attr-seg"
                        data-bucket={seg.key}
                        style={{
                          flexGrow: Math.max(
                            1,
                            Math.round(
                              decimalBarPercent(seg.pnl, item.negText) * 10,
                            ),
                          ),
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
              <span className="daily-attr-date">{item.date.slice(5)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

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
  const sectionRef = useRef<HTMLElement>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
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
      ref={sectionRef}
      aria-label="逐日五桶归因"
      className="daily-attr-section"
      tabIndex={-1}
      data-bucket-count={BUCKET_ORDER.length}
      data-observation-count={visible.length}
      data-pinned={pinnedIdx !== null ? 'true' : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && pinnedIdx !== null) {
          e.stopPropagation();
          setPinnedIdx(null);
        }
      }}
    >
      <h4>逐日五桶归因</h4>
      <p>
        按观察对象 A 的 UTC 日期与子账户列出实际事件，金额以{' '}
        {detail.entity.currency} 计。未实现盈亏缺少逐日凭证，保持未知。
      </p>
      {detail.daily_attribution_next_cursor && (
        <p role="status">当前仅列出已读取的事件，尚有更早记录。</p>
      )}
      <DailyAttributionChart
        days={visible}
        currency={detail.entity.currency}
        pinnedIdx={pinnedIdx}
        onTogglePin={(idx) =>
          setPinnedIdx((prev) => (prev === idx ? null : idx))
        }
        onFocusHost={() => {
          sectionRef.current?.focus({ preventScroll: true });
        }}
      />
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
