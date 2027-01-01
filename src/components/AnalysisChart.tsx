import { useViewportTiers } from '../hooks/useViewportTiers';
import { useEffect, useRef, useState } from 'react';
import './analysis-chart.css';

export type AnalysisPoint = {
  label: string;
  value: string | null;
  horizon?: number;
};

export type AnalysisSeries = {
  name: string;
  points: readonly AnalysisPoint[];
};

export type AnalysisTone = 'accent' | 'warning' | 'positive';

export function AnalysisChartCredits() {
  const notices = `${import.meta.env.BASE_URL}third-party/`;
  return (
    <p className="analysis-chart-credits">
      Apache ECharts · <a href={`${notices}echarts/NOTICE`}>NOTICE</a> ·{' '}
      <a href={`${notices}echarts/LICENSE`}>Apache-2.0</a> ·{' '}
      <a href={`${notices}zrender/LICENSE`}>zrender 许可证</a> ·{' '}
      <a href={`${notices}tslib/CopyrightNotice.txt`}>tslib 声明</a>
    </p>
  );
}

export function AnalysisChart({
  title,
  points,
  unit,
  tone = 'accent',
  seriesName,
  overlays,
  linkGroup,
  area = false,
  chartType = 'line',
  zeroLine = false,
  validationStart,
}: {
  title: string;
  points: readonly AnalysisPoint[];
  unit?: string;
  tone?: AnalysisTone;
  seriesName?: string;
  overlays?: readonly AnalysisSeries[];
  linkGroup?: string;
  area?: boolean;
  chartType?: 'line' | 'bar';
  zeroLine?: boolean;
  validationStart?: string;
}) {
  const viewport = useViewportTiers();
  const host = useRef<HTMLDivElement>(null);
  const [failedPoints, setFailedPoints] = useState<readonly AnalysisPoint[]>();
  const failed = failedPoints === points;
  const hasValues =
    points.some(({ value }) => value !== null) ||
    Boolean(
      overlays?.some((series) =>
        series.points.some(({ value }) => value !== null),
      ),
    );

  useEffect(() => {
    const node = host.current;
    if (!node?.clientWidth || !hasValues) return;

    let disposed = false;
    let destroy = () => {};
    void import('./analysisChartRenderer')
      .then(({ renderAnalysisChart }) => {
        if (!disposed)
          destroy = renderAnalysisChart(node, {
            points,
            unit,
            tone,
            seriesName,
            overlays,
            linkGroup,
            area,
            chartType,
            zeroLine,
            validationStart,
          });
      })
      .catch(() => {
        if (!disposed) setFailedPoints(points);
      });
    return () => {
      disposed = true;
      destroy();
    };
  }, [
    points,
    unit,
    tone,
    seriesName,
    overlays,
    linkGroup,
    area,
    chartType,
    zeroLine,
    validationStart,
    hasValues,
    viewport['data-viewport-tier'],
  ]);

  return (
    <figure
      {...viewport}
      className="analysis-chart"
      data-point-count={points.length}
      data-series-count={1 + (overlays?.length ?? 0)}
    >
      <figcaption>
        {title}
        {unit && <span>{unit}</span>}
      </figcaption>
      {hasValues && !failed ? (
        <div
          className="analysis-chart-plot"
          ref={host}
          role="img"
          aria-label={title}
        />
      ) : (
        <p className="job-note">
          {failed ? '图形暂时无法显示，请查看下方读数。' : '暂无可绘制的数据。'}
        </p>
      )}
    </figure>
  );
}
