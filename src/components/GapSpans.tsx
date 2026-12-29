import {
  gapReasonLabels,
  validGapSpans,
  type GapSpan,
} from '../domain/gapSpans';
import { ReadingTable } from './ReadingTable';

export function GapSpans({
  spans,
  limit = 4096,
  asOf,
}: {
  spans?: readonly GapSpan[];
  limit?: number;
  asOf?: string;
}) {
  if (!spans?.length) return null;
  if (!validGapSpans(spans, limit, asOf))
    return <p role="alert">无法核验缺口区间或原因。</p>;
  return (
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
  );
}
