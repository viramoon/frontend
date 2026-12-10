export type ChartBar = {
  time: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
  provisional?: boolean;
};

type IndicatorPoint =
  | { status: 'ready'; values: readonly string[] }
  | { status: 'warmup' | 'undefined' };

export type ChartIndicator = {
  id: string;
  label: string;
  pane: 0 | 2;
  lines: readonly { label: string; color: string; histogram?: boolean }[];
  points: readonly IndicatorPoint[];
};
