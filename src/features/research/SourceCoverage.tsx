import { ReadingTable } from '../../components/ReadingTable';
import { driveReasons } from '../../domain/research/driveTasks';
import {
  coverageStates,
  sourceNames,
  type SourceReading,
} from '../../domain/research/sourceCoverage';

const reasons: Record<string, string> = {
  ...driveReasons,
  verified: '已核验',
  missing: '尚待补齐',
  syncing: '等待归档或同步核验',
};

export function SourceCoverage({
  rows,
  ticketReasons,
}: {
  rows: readonly SourceReading[];
  ticketReasons?: Readonly<Record<string, string>>;
}) {
  const label = ticketReasons ? '行情来源进度' : '分源分区进度';
  return (
    <section aria-label={label} data-source-count={rows.length}>
      <ReadingTable
        label={label + '明细'}
        rows={rows}
        caption={label + ' · 仅列出可核验的来源'}
        columns={[
          { title: '数据源', read: (r) => sourceNames[r.source] },
          { title: '已核验', read: (r) => r.verified },
          { title: '所需', read: (r) => r.required },
          {
            title: ticketReasons ? '状态及说明' : '状态',
            read: (r) => (
              <>
                <span data-source-state={r.state}>
                  {coverageStates[r.state]}
                </span>
                {ticketReasons && r.code && (
                  <small>{ticketReasons[r.code]}</small>
                )}
              </>
            ),
          },
          ...(ticketReasons
            ? []
            : [
                {
                  title: '说明',
                  read: (r: SourceReading) =>
                    r.code ? reasons[r.code] : undefined,
                },
              ]),
        ]}
      />
    </section>
  );
}
