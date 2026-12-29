export type ChartBar = {
  time: string;
  end?: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
  provisional?: boolean;
};

export function sameChartBar(a: ChartBar, b: ChartBar) {
  return (
    a === b ||
    (a.time === b.time &&
      a.open === b.open &&
      a.high === b.high &&
      a.low === b.low &&
      a.close === b.close &&
      a.volume === b.volume &&
      a.end === b.end &&
      a.provisional === b.provisional)
  );
}

export type IndicatorPoint =
  | { status: 'ready'; values: readonly (string | null)[] }
  | { status: 'warmup' | 'undefined' };

export type ChartIndicator = {
  id: string;
  label: string;
  pane: number;
  lines: readonly {
    label: string;
    color: string;
    histogram?: boolean;
    displacement?: number;
  }[];
  /** Undisplaced points indexed by source bar, retained for paging. */
  rawPoints?: readonly IndicatorPoint[];
  points: readonly IndicatorPoint[];
};

export type ChartComparison = {
  label: string;
  currency: string;
  bars: readonly ChartBar[];
};

export type ChartPriceLevel = {
  label: string;
  price: string;
  tone: 'neutral' | 'up' | 'down';
};

export type ChartMarker = {
  id: string;
  time: string;
  barTime: string;
  label: string;
  side?: 'buy' | 'sell';
  price?: string;
  quantity?: string;
  highlighted?: boolean;
};

export type ChartTimeEvent = {
  id: string;
  time: string;
  label: string;
  pending?: boolean;
};
