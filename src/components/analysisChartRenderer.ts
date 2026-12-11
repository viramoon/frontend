import { LineChart, type LineSeriesOption } from 'echarts/charts';
import {
  GridComponent,
  TooltipComponent,
  type GridComponentOption,
  type TooltipComponentOption,
} from 'echarts/components';
import { init, use, type ComposeOption } from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import type { AnalysisPoint } from './AnalysisChart';

use([LineChart, GridComponent, TooltipComponent, SVGRenderer]);

const colors = {
  accent: '#e9bcdf',
  warning: '#f1c588',
  positive: '#a9e5d6',
};
const muted = '#beb5d2';
const line = '#44405b';
const mono = 'IBM Plex Mono, ui-monospace, monospace';
type AnalysisOption = ComposeOption<
  LineSeriesOption | GridComponentOption | TooltipComponentOption
>;

export function renderAnalysisChart(
  host: HTMLDivElement,
  points: readonly AnalysisPoint[],
  unit: string | undefined,
  tone: keyof typeof colors,
) {
  const numericHorizon = points.every(({ horizon }) => horizon !== undefined);
  // Only plot geometry uses floating point. The tooltip reads the original text.
  const coordinates = points.map(({ value }) => {
    if (value === null) return null;
    const coordinate = Number(value);
    return Number.isFinite(coordinate) ? coordinate : null;
  });
  const tickLabel = { color: muted, fontFamily: mono, hideOverlap: true };
  const axisLine = { lineStyle: { color: line } };
  const options: AnalysisOption = {
    animation: false,
    color: [colors[tone]],
    grid: { left: 10, right: 14, top: 18, bottom: 10, containLabel: true },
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
          data: points.map(({ label }) => label),
          boundaryGap: false,
          axisLabel: { ...tickLabel, showMinLabel: true, showMaxLabel: true },
          axisLine,
        },
    yAxis: {
      type: 'value',
      scale: true,
      splitNumber: 4,
      axisLabel: tickLabel,
      splitLine: { lineStyle: { color: line } },
    },
    tooltip: {
      trigger: 'axis',
      renderMode: 'richText',
      confine: true,
      backgroundColor: '#111022',
      borderColor: colors[tone],
      textStyle: { color: '#f0edf9', fontFamily: mono },
      formatter: (params) => {
        const index = (Array.isArray(params) ? params[0] : params)?.dataIndex;
        const point = points[index];
        return point
          ? `${point.label}\n${point.value === null ? '不可用' : [point.value, unit].filter(Boolean).join(' ')}`
          : '';
      },
    },
    series: [
      {
        type: 'line',
        data: numericHorizon
          ? points.map(({ horizon }, index) => [horizon!, coordinates[index]])
          : coordinates,
        showSymbol: coordinates.filter((value) => value !== null).length <= 12,
        connectNulls: false,
        symbolSize: 6,
        lineStyle: { width: 2 },
      },
    ],
  };

  const chart = init(host, undefined, { renderer: 'svg' });
  let observer: ResizeObserver | undefined;
  try {
    chart.setOption(options);
    observer = new ResizeObserver(() => chart.resize());
    observer.observe(host);
  } catch (error) {
    observer?.disconnect();
    chart.dispose();
    throw error;
  }
  return () => {
    observer?.disconnect();
    chart.dispose();
  };
}
