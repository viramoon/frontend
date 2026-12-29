import {
  BarChart,
  LineChart,
  type BarSeriesOption,
  type LineSeriesOption,
} from 'echarts/charts';
import {
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
  type GridComponentOption,
  type LegendComponentOption,
  type MarkLineComponentOption,
  type TooltipComponentOption,
} from 'echarts/components';
import {
  connect,
  disconnect,
  init,
  use,
  type ComposeOption,
} from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import type {
  AnalysisPoint,
  AnalysisSeries,
  AnalysisTone,
} from './AnalysisChart';

use([
  LineChart,
  BarChart,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
  SVGRenderer,
]);

const colors = {
  accent: '#8ad4e6',
  warning: '#e7bc74',
  positive: '#5fd4b3',
};
const overlayColors = ['#5fd4b3', '#8ad4e6', '#d6b56e', '#e87d88', '#a9b8f0'];
const muted = '#94a7c4';
const line = '#22324d';
const mono = 'IBM Plex Mono, ui-monospace, monospace';
type AnalysisOption = ComposeOption<
  | LineSeriesOption
  | BarSeriesOption
  | GridComponentOption
  | LegendComponentOption
  | MarkLineComponentOption
  | TooltipComponentOption
>;
const linkedCharts = new Map<string, number>();

function link(chart: ReturnType<typeof init>, group: string) {
  chart.group = group;
  const instances = linkedCharts.get(group) ?? 0;
  if (instances === 0) connect(group);
  linkedCharts.set(group, instances + 1);
  return () => {
    const remaining = (linkedCharts.get(group) ?? 1) - 1;
    if (remaining > 0) {
      linkedCharts.set(group, remaining);
    } else {
      linkedCharts.delete(group);
      disconnect(group);
    }
  };
}

export function renderAnalysisChart(
  host: HTMLDivElement,
  {
    points,
    unit,
    tone,
    seriesName,
    overlays = [],
    linkGroup,
    area,
    chartType = 'line',
    zeroLine = false,
    validationStart,
  }: {
    points: readonly AnalysisPoint[];
    unit?: string;
    tone: AnalysisTone;
    seriesName?: string;
    overlays?: readonly AnalysisSeries[];
    linkGroup?: string;
    area: boolean;
    chartType?: 'line' | 'bar';
    zeroLine?: boolean;
    validationStart?: string;
  },
) {
  const numericHorizon =
    chartType === 'line' &&
    overlays.length === 0 &&
    points.every(({ horizon }) => horizon !== undefined);
  const labels = points.map(({ label }) => label);
  const series = [
    { name: seriesName, values: points.map(({ value }) => value) },
  ];
  for (const overlay of overlays) {
    const values = new Map(
      overlay.points.map(({ label, value }) => [label, value]),
    );
    series.push({
      name: overlay.name,
      values: labels.map((label) => values.get(label) ?? null),
    });
  }
  const tickLabel = { color: muted, fontFamily: mono, hideOverlap: true };
  const axisLine = { lineStyle: { color: line } };
  const marks = [
    ...(zeroLine ? [{ yAxis: 0 }] : []),
    ...(!numericHorizon && validationStart && labels.includes(validationStart)
      ? [{ xAxis: validationStart }]
      : []),
  ];
  const referenceLines = marks.length
    ? {
        silent: true,
        symbol: 'none',
        label: { show: false },
        lineStyle: { color: '#4c6185', type: 'dashed' as const, width: 1 },
        data: marks,
      }
    : undefined;
  const options: AnalysisOption = {
    animation: false,
    color: [colors[tone], ...overlayColors],
    grid: {
      left: 10,
      right: 14,
      top: overlays.length ? 38 : 18,
      bottom: 10,
      containLabel: true,
    },
    legend: overlays.length
      ? {
          type: 'scroll',
          textStyle: { color: muted },
          pageTextStyle: { color: muted },
        }
      : undefined,
    xAxis: numericHorizon
      ? {
          type: 'value',
          min: 0,
          minInterval: 1,
          splitNumber: 4,
          axisLabel: { ...tickLabel, formatter: '{value} 会话' },
          axisLine,
          splitLine: { show: false },
        }
      : {
          type: 'category',
          data: labels,
          boundaryGap: chartType === 'bar',
          axisLabel: { ...tickLabel, showMinLabel: true, showMaxLabel: true },
          axisLine,
        },
    yAxis: {
      type: 'value',
      scale: !zeroLine,
      splitNumber: 4,
      axisLabel: tickLabel,
      splitLine: { lineStyle: { color: line } },
    },
    tooltip: {
      trigger: 'axis',
      renderMode: 'richText',
      confine: true,
      backgroundColor: '#0f1829',
      borderColor: colors[tone],
      textStyle: { color: '#eaf1fb', fontFamily: mono },
      formatter: (params) => {
        const index = (Array.isArray(params) ? params[0] : params)?.dataIndex;
        if (index === undefined || labels[index] === undefined) return '';
        const readings = series.map(({ name, values }) => {
          const value = values[index];
          const reading =
            value === null ? '不可用' : [value, unit].filter(Boolean).join(' ');
          return name ? `${name}  ${reading}` : reading;
        });
        return [labels[index], ...readings].join('\n');
      },
    },
    series: series.map(({ name, values }, index) => {
      // Only plot geometry uses floating point. The tooltip reads the original text.
      const coordinates = values.map((value) => {
        if (value === null) return null;
        const coordinate = Number(value);
        return Number.isFinite(coordinate) ? coordinate : null;
      });
      if (chartType === 'bar') {
        return {
          name,
          type: 'bar',
          barMaxWidth: 28,
          data: coordinates,
          markLine: index === 0 ? referenceLines : undefined,
        };
      }
      return {
        name,
        type: 'line',
        data: numericHorizon
          ? points.map(({ horizon }, index) => [horizon!, coordinates[index]])
          : coordinates,
        showSymbol: coordinates.filter((value) => value !== null).length <= 12,
        connectNulls: false,
        symbolSize: 6,
        lineStyle: {
          width: 2,
          type: index > overlayColors.length ? 'dashed' : 'solid',
        },
        areaStyle: area ? { opacity: 0.18 } : undefined,
        markLine: index === 0 ? referenceLines : undefined,
      };
    }),
  };

  const chart = init(host, undefined, { renderer: 'svg' });
  let observer: ResizeObserver | undefined;
  const unlink = linkGroup && link(chart, linkGroup);
  try {
    chart.setOption(options);
    observer = new ResizeObserver(() => chart.resize());
    observer.observe(host);
  } catch (error) {
    observer?.disconnect();
    chart.dispose();
    if (unlink) unlink();
    throw error;
  }
  return () => {
    observer?.disconnect();
    chart.dispose();
    if (unlink) unlink();
  };
}
