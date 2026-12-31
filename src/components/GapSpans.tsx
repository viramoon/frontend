import { useState } from 'react';
import {
  gapReasonLabels,
  validGapSpans,
  type GapSpan,
} from '../domain/gapSpans';
import { ReadingTable } from './ReadingTable';
import './gap-spans.css';

type GapReason = keyof typeof gapReasonLabels;

const reasonOrder: readonly GapReason[] = [
  'market_closed',
  'settled_sparse',
  'pending_backfill',
  'not_subscribed',
];

const shortLegend: Record<GapReason, string> = {
  market_closed: '休市',
  settled_sparse: '稀疏',
  pending_backfill: '待补',
  not_subscribed: '未订',
};

function spanWeight(span: GapSpan): number {
  const start = Date.parse(span.start);
  const end = Date.parse(span.end);
  if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
    return end - start;
  }
  return 1;
}

export function GapSpans({
  spans,
  limit = 4096,
  asOf,
}: {
  spans?: readonly GapSpan[];
  limit?: number;
  asOf?: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
  if (!spans?.length) return null;
  if (!validGapSpans(spans, limit, asOf))
    return <p role="alert">无法核验缺口区间或原因。</p>;
  const counts: Record<GapReason, number> = {
    market_closed: 0,
    settled_sparse: 0,
    pending_backfill: 0,
    not_subscribed: 0,
  };
  const weights = spans.map((span) => {
    counts[span.reason] += 1;
    return spanWeight(span);
  });
  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || spans.length;
  const visibleSpans = spans.slice(0, 120);
  const overflowCount = spans.length - visibleSpans.length;
  const safePinned =
    pinnedIdx !== null && pinnedIdx < visibleSpans.length ? pinnedIdx : null;
  const safeHovered =
    hoveredIdx !== null && hoveredIdx < visibleSpans.length ? hoveredIdx : null;
  const activeIdx = safePinned ?? safeHovered;
  const activeSpan = activeIdx !== null ? visibleSpans[activeIdx] : undefined;

  return (
    <div className="gap-spans-block">
      <div className="gap-spans-ribbon" aria-hidden="true">
        <div className="gap-spans-head">
          <strong className="gap-spans-title">缺口时长构成</strong>
          {overflowCount > 0 && (
            <span className="gap-spans-overflow">
              +{overflowCount} 段见下表
            </span>
          )}
        </div>
        <div className="gap-spans-legend">
          {reasonOrder.map((reason) =>
            counts[reason] > 0 ? (
              <span
                key={reason}
                className="gap-spans-pill"
                data-gap-reason={reason}
                title={gapReasonLabels[reason]}
              >
                <i className="gap-spans-dot" />
                {shortLegend[reason]} · {counts[reason]} 段
              </span>
            ) : null,
          )}
        </div>
        <div
          className="gap-spans-track"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {visibleSpans.map((span, idx) => (
            <span
              key={`${span.start}-${idx}`}
              className="gap-spans-seg"
              data-gap-reason={span.reason}
              data-active={activeIdx === idx ? 'true' : undefined}
              style={{ flexGrow: Math.max(1, weights[idx]) / totalWeight }}
              onMouseEnter={() => setHoveredIdx(idx)}
              onClick={() =>
                setPinnedIdx((prev) => (prev === idx ? null : idx))
              }
              title={`${span.start} → ${span.end} · ${gapReasonLabels[span.reason]}`}
            />
          ))}
        </div>
        <div
          className="gap-spans-readout"
          data-pinned={safePinned !== null ? 'true' : undefined}
        >
          {activeSpan
            ? `${activeSpan.start} → ${activeSpan.end} · ${gapReasonLabels[activeSpan.reason]}${safePinned !== null ? '（已固定，再次点选释放）' : ''}`
            : `共 ${spans.length} 段缺口 · 悬停或点选色带段定位区间`}
        </div>
      </div>
      <ReadingTable
        label="缺口区间"
        caption="缺口区间按 UTC 计，含起点、不含终点"
        rows={spans}
        columns={[
          {
            title: '起点',
            read: (row) => <time dateTime={row.start}>{row.start}</time>,
          },
          {
            title: '终点',
            read: (row) => <time dateTime={row.end}>{row.end}</time>,
          },
          {
            title: '原因',
            read: (row) => (
              <span data-gap-reason={row.reason}>
                {gapReasonLabels[row.reason]}
              </span>
            ),
          },
        ]}
      />
    </div>
  );
}
