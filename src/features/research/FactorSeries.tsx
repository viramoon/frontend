import { useId, useMemo } from 'react';
import { SeriesReadings } from '../../components/ResearchReadings';
import type { FactorReport } from '../../domain/research/adapter';
import { factorSeries } from '../../domain/research/factorSeries';

export function FactorSeries({
  window,
  label,
}: {
  window: FactorReport['windows'][number];
  label: string;
}) {
  const groupId = useId();
  const series = useMemo(() => factorSeries(window), [window]);
  if (series === undefined) return null;
  if (series === null) return <p role="alert">无法核验该阶段的因子序列。</p>;
  const linkGroup = `factor-series-${groupId}`;
  const hasBothCharts =
    series.ic.rows.length > 0 && series.equity.rows.length > 0;
  return (
    <section
      aria-label={label + '因子序列'}
      data-series-truncated={window.seriesTruncated}
      className="factor-series-section"
    >
      {window.seriesTruncated && (
        <p role="status">
          本阶段至少一条序列有截断。每个期限或分组仅保留最近 1500 个有效观测。
        </p>
      )}
      {hasBothCharts && (
        <div className="factor-series-link-hint" aria-hidden="true">
          <span className="factor-series-link-dot" />
          <span>滚动 IC ↔ 分组净值 双图十字准星已联动</span>
        </div>
      )}
      <div className="factor-series-grid">
        {(['ic', 'equity'] as const).map((kind) => {
          const { rows, axes } = series[kind];
          if (!rows.length) return null;
          return (
            <SeriesReadings<(typeof rows)[number]>
              key={kind}
              title={label + (kind === 'ic' ? '滚动 IC' : '分组净值')}
              rows={rows}
              linkGroup={linkGroup}
              zeroLine={kind === 'ic'}
              axis={{ title: '日期', read: (row) => row.date }}
              series={axes.map(([axis, count]) => ({
                title:
                  (kind === 'ic' ? axis + ' 会话' : 'Q' + axis) +
                  ' · ' +
                  count +
                  ' 个观测',
                read: (row) => row.values[axis],
              }))}
            />
          );
        })}
      </div>
    </section>
  );
}
