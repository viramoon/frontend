import type { ChartIndicator, IndicatorPoint } from './chart';

export type StudyParameterRule =
  | { type: 'period'; min: number; max: number }
  | { type: 'text_literal'; value: string };

export type StudyParameters = Readonly<Record<string, number | string>>;

export type StudyDefinition = {
  id: string;
  label: string;
  description: string;
  parameters: readonly { name: string; rule: StudyParameterRule }[];
  defaults: StudyParameters;
  pane: 'price' | 'volume' | 'separate';
  outputs: readonly string[];
  warmup?: string;
  price_basis?: string;
  unit?: string;
  inputs?: readonly string[];
  decimal_places?: number;
  rounding?: string;
  missing_bar?: string;
  reset?: string | null;
  seed?: string | null;
  ddof?: number | null;
};

export type ChartStudy = Pick<ChartIndicator, 'id' | 'label' | 'pane'> & {
  use: string;
  params: StudyParameters;
  lines: readonly {
    field: string;
    label: string;
    color: string;
    histogram?: boolean;
    displacement?: number;
  }[];
};

export type ChartStudyRequest = boolean | readonly ChartStudy[];
export const maxChartStudies = 16;

export const chartPresets = [
  {
    id: 'sma20',
    use: 'indicator.sma@1.0.0',
    params: { period: 20 },
    label: 'SMA (20)',
    pane: 0,
    lines: [{ field: 'value', label: 'SMA 20', color: '#d6b56e' }],
  },
  {
    id: 'sma50',
    use: 'indicator.sma@1.0.0',
    params: { period: 50 },
    label: 'SMA (50)',
    pane: 0,
    lines: [{ field: 'value', label: 'SMA 50', color: '#a9b8f0' }],
  },
  {
    id: 'ema20',
    use: 'indicator.ema@1.0.0',
    params: { period: 20 },
    label: 'EMA (20)',
    pane: 0,
    lines: [{ field: 'value', label: 'EMA 20', color: '--chart-line-primary' }],
  },
  {
    id: 'bollinger20',
    use: 'indicator.bollinger@1.0.0',
    params: { period: 20 },
    label: '布林带 (20)',
    pane: 0,
    lines: [
      { field: 'upper', label: '上轨', color: '#7fb4d8' },
      { field: 'middle', label: '中轨', color: '#5b7fa6' },
      { field: 'lower', label: '下轨', color: '#7fb4d8' },
    ],
  },
  {
    id: 'vwap',
    use: 'indicator.vwap@1.0.0',
    params: {},
    label: 'VWAP',
    pane: 0,
    lines: [{ field: 'value', label: 'VWAP', color: '#8ad4e6' }],
  },
  {
    id: 'rsi14',
    use: 'indicator.rsi_wilder@1.0.0',
    params: { period: 14, field: 'close' },
    label: 'Wilder RSI (14)',
    pane: 2,
    lines: [{ field: 'value', label: 'RSI', color: '#d6b56e' }],
  },
  {
    id: 'macd',
    use: 'indicator.macd@1.0.0',
    params: { fast_period: 12, slow_period: 26, signal_period: 9 },
    label: 'MACD (12, 26, 9)',
    pane: 3,
    lines: [
      { field: 'macd', label: 'MACD', color: '#8ad4e6' },
      { field: 'signal', label: '信号线', color: '--chart-line-primary' },
      { field: 'histogram', label: '柱值', color: '#5fd4b3', histogram: true },
    ],
  },
] as const satisfies readonly ChartStudy[];

const studyColors = [
  '--chart-line-primary',
  '#a9b8f0',
  '#d6b56e',
  '#5fd4b3',
  '#8ad4e6',
] as const;

const outputLabels: Readonly<Record<string, string>> = {
  upper: '上轨',
  middle: '中轨',
  lower: '下轨',
  signal: '信号线',
  histogram: '柱值',
  trend: '趋势',
  plus_di: '+DI',
  minus_di: '−DI',
  k: '%K',
  d: '%D',
  j: '%J',
  tenkan: '转换线',
  kijun: '基准线',
  senkou_a: '先行 A',
  senkou_b: '先行 B',
  chikou: '迟行线',
};

const ichimokuOffsets: Readonly<Record<string, number>> = {
  senkou_a: 26,
  senkou_b: 26,
  chikou: -26,
};

export function chartStudyKey(use: string, params: StudyParameters): string {
  return JSON.stringify([use, Object.entries(params).sort()]);
}

export function customChartStudy(
  definition: StudyDefinition,
  params: StudyParameters,
  index: number,
): ChartStudy {
  const periods = definition.parameters.flatMap(({ name, rule }) =>
    rule.type === 'period' ? [params[name]] : [],
  );
  return {
    id: chartStudyKey(definition.id, params),
    use: definition.id,
    params,
    label: periods.length
      ? `${definition.label} (${periods.join(', ')})`
      : definition.label,
    pane:
      definition.pane === 'price'
        ? 0
        : definition.pane === 'volume'
          ? 1
          : index + 4,
    lines: definition.outputs.map((field, column) => ({
      field,
      label:
        field === 'value' ? definition.label : (outputLabels[field] ?? field),
      color: studyColors[(index + column) % studyColors.length],
      histogram: field === 'histogram',
      displacement:
        definition.id === 'indicator.ichimoku@1.0.0'
          ? ichimokuOffsets[field]
          : undefined,
    })),
  };
}

export function chartStudySelection(
  presets: boolean,
  custom: readonly ChartStudy[],
): ChartStudyRequest {
  if (!custom.length) return presets;
  const selected = custom.map((study, index) =>
    study.pane >= 4 ? { ...study, pane: index + 4 } : study,
  );
  if (!presets) return selected;
  const keys = new Set(
    chartPresets.map(({ use, params }) => chartStudyKey(use, params)),
  );
  return [...chartPresets, ...selected.filter(({ id }) => !keys.has(id))];
}

export function countChartStudies(request: ChartStudyRequest): number {
  return request === true ? chartPresets.length : request ? request.length : 0;
}

export function alignChartStudyPoints(
  points: readonly IndicatorPoint[],
  lines: ChartIndicator['lines'],
  provisionalIndex?: number | ReadonlySet<number>,
): readonly IndicatorPoint[] {
  if (!lines.some(({ displacement }) => displacement)) return points;

  return points.map((_, index) => {
    const sources = lines.map(({ displacement = 0 }) => {
      const origin = index - displacement;
      // A prior candle must not show a Chikou value from an unfinished candle.
      if (
        displacement !== 0 &&
        (typeof provisionalIndex === 'number'
          ? origin === provisionalIndex
          : provisionalIndex?.has(origin))
      )
        return undefined;
      return points[origin];
    });
    const values = sources.map((source, column) =>
      source?.status === 'ready' ? (source.values[column] ?? null) : null,
    );
    if (values.some((value) => value !== null))
      return { status: 'ready', values };
    return {
      status: sources.some((source) => source?.status === 'warmup')
        ? 'warmup'
        : 'undefined',
    };
  });
}
