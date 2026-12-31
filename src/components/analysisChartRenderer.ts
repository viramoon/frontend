import {
  BarChart,
  LineChart,
  type BarSeriesOption,
  type LineSeriesOption,
} from 'echarts/charts';
import {
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  TooltipComponent,
  type GridComponentOption,
  type LegendComponentOption,
  type MarkAreaComponentOption,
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
import {
  formatAxisDecimal,
  formatHumanDecimal,
  type HumanDecimalKind,
} from '../domain/decimal';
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
  MarkAreaComponent,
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
  | MarkAreaComponentOption
  | MarkLineComponentOption
  | TooltipComponentOption
>;
const linkedCharts = new Map<string, number>();

function inferKind(unit?: string): HumanDecimalKind {
  if (!unit) return 'stat';
  if (unit === '%') return 'percent';
  if (unit === 'bp' || unit === 'bps') return 'bps';
  if (/^[A-Z]{3}$/.test(unit.trim())) return 'currency';
  return 'stat';
}

function tooltipValue(raw: string, unit?: string): string {
  const kind = inferKind(unit);
  const formatted = formatHumanDecimal(raw, {
    kind,
    places: kind === 'stat' ? 4 : 2,
    unit: kind === 'currency' ? unit : undefined,
  });
  const plainRaw = [raw, unit].filter(Boolean).join(' ');
  return formatted !== plainRaw && formatted !== raw
    ? `${formatted}  (原值 ${raw})`
    : formatted;
}

const intermediateQuantileColors = [
  '#8da2c6',
  '#d6b56e',
  '#8ad4e6',
  '#a9b8f0',
  '#7cc7b8',
];

function parseQuantileBucket(name?: string): number | null {
  if (!name) return null;
  const match = /^Q(\d+)\b/.exec(name);
  return match ? Number(match[1]) : null;
}

function quantileStyle(name: string | undefined, maxBucket: number) {
  const bucket = parseQuantileBucket(name);
  if (bucket === null || bucket < 1) return undefined;
  if (maxBucket >= 2 && bucket === maxBucket) {
    return { color: '#5fd4b3', width: 2.4 };
  }
  if (bucket === 1) {
    return { color: '#e87d88', width: 2.2 };
  }
  const paletteIdx = (bucket - 2) % intermediateQuantileColors.length;
  return {
    color: intermediateQuantileColors[paletteIdx],
    width: bucket === maxBucket - 1 ? 1.7 : 1.5,
  };
}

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
  const maxQuantile = Math.max(
    0,
    ...series.map(({ name }) => parseQuantileBucket(name) ?? 0),
  );
  const hasValidation =
    !numericHorizon &&
    Boolean(validationStart) &&
    labels.includes(validationStart!);
  const doc = host.ownerDocument;
  const rootPx =
    Number.parseFloat(
      doc.defaultView?.getComputedStyle(doc.documentElement).fontSize ?? '16',
    ) || 16;
  const remScale = Math.min(Math.max(rootPx / 16, 0.875), 1.5);
  const scalePx = (px: number) => Math.round(px * remScale * 10) / 10;
  const scaleFont = (px: number) => Math.round(px * remScale);
  host.dataset.remScale = String(Math.round(remScale * 1000) / 1000);

  const tickLabel = {
    color: muted,
    fontFamily: mono,
    fontSize: scaleFont(11),
    hideOverlap: true,
  };
  const axisLine = { lineStyle: { color: line, width: scalePx(1) } };
  const marks = [
    ...(zeroLine
      ? [
          {
            yAxis: 0,
            lineStyle: {
              color: '#4c6185',
              type: 'dashed' as const,
              width: scalePx(1),
            },
          },
        ]
      : []),
    ...(hasValidation
      ? [
          {
            xAxis: validationStart!,
            lineStyle: {
              color: '#d6b56e',
              type: 'dashed' as const,
              width: scalePx(1.5),
            },
          },
        ]
      : []),
  ];
  const referenceLines = marks.length
    ? {
        silent: true,
        symbol: 'none',
        label: { show: false },
        lineStyle: {
          color: '#4c6185',
          type: 'dashed' as const,
          width: scalePx(1),
        },
        data: marks,
      }
    : undefined;
  const validationCorridor: MarkAreaComponentOption | undefined = hasValidation
    ? {
        silent: true,
        itemStyle: {
          color: 'rgba(214, 181, 110, 0.065)',
        },
        data: [[{ xAxis: validationStart! }, { xAxis: labels.at(-1)! }]],
      }
    : undefined;
  const options: AnalysisOption = {
    animation: false,
    color: [colors[tone], ...overlayColors],
    grid: {
      left: Math.round(10 * remScale),
      right: Math.round(14 * remScale),
      top: Math.round((overlays.length ? 38 : 18) * remScale),
      bottom: Math.round(10 * remScale),
      containLabel: true,
    },
    legend: overlays.length
      ? {
          type: 'scroll',
          textStyle: { color: muted, fontSize: scaleFont(12) },
          pageTextStyle: { color: muted, fontSize: scaleFont(11) },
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
      axisLabel: {
        ...tickLabel,
        formatter: (value: number) => formatAxisDecimal(value, unit),
      },
      splitLine: { lineStyle: { color: line, width: scalePx(1) } },
    },
    tooltip: {
      trigger: 'axis',
      renderMode: 'richText',
      confine: true,
      backgroundColor: '#0f1829',
      borderColor: colors[tone],
      textStyle: {
        color: '#eaf1fb',
        fontFamily: mono,
        fontSize: scaleFont(12),
      },
      formatter: (params) => {
        const index = (Array.isArray(params) ? params[0] : params)?.dataIndex;
        if (index === undefined || labels[index] === undefined) return '';
        const readings = series.map(({ name, values }) => {
          const value = values[index];
          const reading = value === null ? '不可用' : tooltipValue(value, unit);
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
          barMaxWidth: Math.round(28 * remScale),
          data: coordinates,
          markLine: index === 0 ? referenceLines : undefined,
          markArea: index === 0 ? validationCorridor : undefined,
        };
      }
      const qStyle = quantileStyle(name, maxQuantile);
      return {
        name,
        type: 'line',
        data: numericHorizon
          ? points.map(({ horizon }, index) => [horizon!, coordinates[index]])
          : coordinates,
        showSymbol: coordinates.filter((value) => value !== null).length <= 12,
        connectNulls: false,
        symbolSize: scalePx(6),
        itemStyle: qStyle ? { color: qStyle.color } : undefined,
        lineStyle: {
          width: scalePx(qStyle ? qStyle.width : 2),
          color: qStyle?.color,
          type: index > overlayColors.length ? 'dashed' : 'solid',
        },
        areaStyle: area ? { opacity: 0.18 } : undefined,
        markLine: index === 0 ? referenceLines : undefined,
        markArea: index === 0 ? validationCorridor : undefined,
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
