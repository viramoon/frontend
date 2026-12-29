import { useMemo } from 'react';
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
