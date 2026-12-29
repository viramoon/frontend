import { setObjectRef, type ObjectRefView } from './lineage';
// Monetary inputs, ratios and model coefficients stay decimal strings throughout.
export type LabConfig = {
  mode: 'linear' | 'sequential' | 'neural';
  weights: string[];
  threshold: string;
  gates: string[];
  neural: {
    weights: string[][];
    bias: string[];
    output: string[];
    output_bias: string;
    activation: 'tanh' | 'relu';
  };
  sizing: 'fixed_amount' | 'fixed_percent' | 'kelly' | 'half_kelly';
  amount: string;
  percent: string;
  stop_loss: string;
  initial_cash: string;
  cost_bps: string;
};
export type LabEntry = {
  object_ref?: ObjectRefView;
  id: string;
  version: string;
  title: string;
  summary: string;
};
export type LabDocument = LabEntry & { body?: string; url?: string };
export type LabFactor = LabEntry & { formula: string; gate_only?: boolean };
type Saved = { run_id: string; config: LabConfig };
export type LabStrategy = LabEntry & {
  factor_ids: string[];
  config: LabConfig;
  best: (Saved & { validation_sharpe: string | null }) | null;
  active: Saved | null;
  ready: boolean;
};
export type LabCatalog = {
  schema: 'strategy-lab.v1';
  scope?: string | null;
  documents: LabDocument[];
  factors: LabFactor[];
  strategies: LabStrategy[];
  links: { from: string; to: string; relation: string; anchor?: string }[];
  dataset: {
    id: string;
    version: string;
    rows: number;
    annual_periods: number;
    start: string;
    end: string;
  } | null;
  can_activate: boolean;
};
type Metric = string | null;
export type LabPoint = {
  date: string;
  at?: string;
  total_return: string;
  drawdown: string;
  benchmark_return?: string;
};

export type LabRun = Saved & {
  equity_curve?: readonly LabPoint[];
  validation_start?: string;
  strategy_id: string;
  version: string;
  training_periods?: number;
  validation_periods?: number;
  validation_metrics?: LabRun['metrics'];
  metrics: {
    sharpe: Metric;
    annual_return: Metric;
    max_drawdown: Metric;
    p95_drawdown: Metric;
    total_return: Metric;
    trades: number;
  };
  factors: {
    id: string;
    p95_drawdown: Metric;
    cutpoints?: string[];
    quintiles: { bucket: number; count: number; mean_return: Metric }[];
  }[];
  validation_sharpe: Metric;
};
export type LabKind = 'strategy' | 'document' | 'factor';
export function labRef(kind: LabKind, item: Pick<LabEntry, 'id' | 'version'>) {
  return kind + ':' + item.id + '@' + item.version;
}
export function labHref(ref: string, object?: ObjectRefView) {
  const params = new URLSearchParams({ library: 'lab', object: ref });
  if (object) setObjectRef(params, object);
  return '/strategies?' + params;
}
export function executionHref(ref?: string) {
  return (ref ? labHref(ref) : '/strategies?library=lab') + '&view=execution';
}
export const labModes = {
  linear: '线性加权',
  sequential: '顺序筛选',
  neural: '神经网络',
};
export const labSizes = {
  fixed_amount: '固定金额',
  fixed_percent: '固定比例',
  kelly: '凯利公式',
  half_kelly: '半凯利',
};
const scale = 10n ** 16n;
export function decimalInput(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,16})?$/.test(value)
  );
}
function units(value: string) {
  const [whole, part = ''] = value.replace(/^-/, '').split('.');
  return (
    BigInt(whole + part.padEnd(16, '0')) * (value.startsWith('-') ? -1n : 1n)
  );
}
function vector(values: string[], n: number) {
  return (
    Array.isArray(values) && values.length === n && values.every(decimalInput)
  );
}
export function configError(c: LabConfig, n: number) {
  const net = c.neural;
  if (
    !Object.hasOwn(labModes, c.mode) ||
    !Object.hasOwn(labSizes, c.sizing) ||
    !['tanh', 'relu'].includes(net.activation)
  )
    return '请选择支持的组合、仓位与激活函数。';
  if (
    !vector(c.weights, n) ||
    !vector(c.gates, n) ||
    !decimalInput(c.threshold)
  )
    return '请核对每个因子权重、门槛和入场阈值。';
  const size = net.weights.length;
  if (
    !Array.isArray(net.weights) ||
    size < 1 ||
    size > 64 ||
    !net.weights.every((row) => vector(row, n)) ||
    !vector(net.bias, size) ||
    !vector(net.output, size) ||
    !decimalInput(net.output_bias)
  )
    return '请核对隐藏层的权重、偏置与输出系数。';
  if (
    ![c.amount, c.percent, c.stop_loss, c.initial_cash, c.cost_bps].every(
      decimalInput,
    )
  )
    return '资金、仓位与风控参数须填写十进制数。';
  if (units(c.initial_cash) <= 0n || units(c.amount) <= 0n)
    return '初始资金和固定金额都须大于零。';
  if (units(c.percent) <= 0n || units(c.percent) > scale)
    return '仓位比例须大于 0 且不超过 1。';
  if (units(c.stop_loss) < 0n || units(c.stop_loss) >= scale)
    return '止损比例须在 0 到 1 之间，不含 1。';
  if (units(c.cost_bps) < 0n || units(c.cost_bps) > 1000n * scale)
    return '单边成本须在 0 至 1000 个基点之间。';
}
// Convert decimal strings directly into display units. Never round inputs for POST.
export function metricText(value: Metric, percent = true) {
  return displayUnits(value, percent ? 10000n : 100n, percent ? '%' : '');
}

export function basisPointsText(value: Metric) {
  return displayUnits(value, 1000000n, ' bp');
}

function displayUnits(value: Metric, multiplier: bigint, suffix: string) {
  if (value === null) return '—';
  const [whole, part = ''] = value.replace(/^-/, '').split('.');
  const denominator = 10n ** BigInt(part.length);
  const numerator = BigInt(whole + part) * multiplier;
  const rounded = (numerator + denominator / 2n) / denominator;
  const sign = value.startsWith('-') && numerator > 0n ? '−' : '';
  if (numerator > 0n && rounded === 0n)
    return (sign ? '>−0.01' : '<0.01') + suffix;
  return (
    sign +
    (String(rounded / 100n) + '.' + String(rounded % 100n).padStart(2, '0')) +
    suffix
  );
}
function magnitudes(values: Metric[]) {
  const fractions = values.map((v) => v?.replace(/^-/, '').split('.') ?? ['0']);
  const places = Math.max(...fractions.map(([, p = '']) => p.length));
  return fractions.map(([w, p = '']) => BigInt(w + p.padEnd(places, '0')));
}
export function orderedCuts(cuts: string[]) {
  const signed = magnitudes(cuts).map((n, i) =>
    cuts[i].startsWith('-') ? -n : n,
  );
  return signed.every((v, i) => i === 0 || signed[i - 1] <= v);
}
export function barWidths(values: Metric[]) {
  const scaled = magnitudes(values);
  const peak = scaled.reduce((a, b) => (a > b ? a : b), 1n);
  return scaled.map((v) => String((v * 100n) / peak) + '%');
}

export function positiveScore(value: Metric) {
  return !!value && !value.startsWith('-') && /[1-9]/.test(value);
}

export function labMetricDelta(
  prior: Metric | number | undefined,
  current: Metric | number | undefined,
  kind: 'percent' | 'ratio' | 'int',
  lowerIsBetter = false,
): { text: string; tone: 'good' | 'down' | 'flat' } | null {
  if (prior == null || current == null) return null;
  if (kind === 'int') {
    const a = BigInt(prior);
    const b = BigInt(current);
    const diff = b - a;
    if (diff === 0n) return { text: '0 笔', tone: 'flat' };
    const sign = diff > 0n ? 1 : -1;
    const good = lowerIsBetter ? sign < 0 : sign > 0;
    return {
      text: `${diff > 0n ? '+' : '−'}${diff < 0n ? String(-diff) : String(diff)} 笔`,
      tone: good ? 'good' : 'down',
    };
  }
  const priorStr = String(prior).trim();
  const currStr = String(current).trim();
  if (
    !/^-?\d+(?:\.\d+)?$/.test(priorStr) ||
    !/^-?\d+(?:\.\d+)?$/.test(currStr)
  ) {
    return null;
  }
  const [aSigned] = [priorStr, currStr];
  const scaled = magnitudes([priorStr, currStr]);
  const aVal = aSigned.startsWith('-') ? -scaled[0] : scaled[0];
  const bVal = currStr.startsWith('-') ? -scaled[1] : scaled[1];
  const rawDiff = bVal - aVal;
  if (rawDiff === 0n) {
    return {
      text: kind === 'percent' ? '0.00 pp' : '0.00',
      tone: 'flat',
    };
  }
  const places = Math.max(
    priorStr.replace(/^-/, '').split('.')[1]?.length ?? 0,
    currStr.replace(/^-/, '').split('.')[1]?.length ?? 0,
  );
  const absDiff = rawDiff < 0n ? -rawDiff : rawDiff;
  const digits = absDiff.toString().padStart(places + 1, '0');
  const absDecimal =
    places === 0
      ? digits
      : `${digits.slice(0, -places)}.${digits.slice(-places)}`;
  const formattedAbs = displayUnits(
    absDecimal,
    kind === 'percent' ? 10000n : 100n,
    kind === 'percent' ? ' pp' : '',
  );
  const prefix = rawDiff > 0n ? '+' : '−';
  const good = lowerIsBetter ? rawDiff < 0n : rawDiff > 0n;
  return {
    text: formattedAbs.startsWith('<')
      ? `${prefix}${formattedAbs}`
      : `${prefix}${formattedAbs}`,
    tone: good ? 'good' : 'down',
  };
}

export function sameValue(a: string | undefined, b: string | undefined) {
  if (a === b) return true;
  if (!decimalInput(a) || !decimalInput(b)) return false;
  return units(a) === units(b);
}
export function parameterChanges(
  base: LabConfig,
  current: LabConfig,
  factors: string[],
) {
  const changes: { name: string; before: string; after: string }[] = [];
  function field(name: string, a?: string, b?: string) {
    if (!sameValue(a, b))
      changes.push({ name, before: a ?? '—', after: b ?? '—' });
  }
  field('组合方式', labModes[base.mode], labModes[current.mode]);
  field('入场阈值', base.threshold, current.threshold);
  field('仓位方式', labSizes[base.sizing], labSizes[current.sizing]);
  field('固定金额', base.amount, current.amount);
  field('仓位比例', base.percent, current.percent);
  field('初始资金', base.initial_cash, current.initial_cash);
  field('止损比例', base.stop_loss, current.stop_loss);
  field('单边成本（bp）', base.cost_bps, current.cost_bps);
  factors.forEach((f, i) => {
    field(f + ' 权重', base.weights[i], current.weights[i]);
    field(f + ' 门槛', base.gates[i], current.gates[i]);
  });
  const a = base.neural,
    b = current.neural;
  field('激活函数', a.activation, b.activation);
  field('输出偏置', a.output_bias, b.output_bias);
  field('隐层节点数', String(a.weights.length), String(b.weights.length));
  for (let i = 0; i < Math.max(a.weights.length, b.weights.length); i++) {
    const title = '节点 ' + (i + 1) + ' · ';
    field(title + '偏置', a.bias[i], b.bias[i]);
    field(title + '输出权重', a.output[i], b.output[i]);
    factors.forEach((f, j) =>
      field(title + f, a.weights[i]?.[j], b.weights[i]?.[j]),
    );
  }
  return changes;
}

// SVG coordinates only. Use one signed integer scale for returns and another
// for drawdown. The zero line and the selected readings use the same range.
export function pathPlot(values: string[], width = values.length) {
  const signed = magnitudes(values).map((n, i) => {
    if (!values[i]) return null;
    return values[i].startsWith('-') ? -n : n;
  });
  const lo = signed.reduce<bigint>((a, b) => (b !== null && b < a ? b : a), 0n);
  const hi = signed.reduce<bigint>((a, b) => (b !== null && b > a ? b : a), 0n);
  const coordinate = (milli: bigint) =>
    String(milli / 1000n) + '.' + String(milli % 1000n).padStart(3, '0');
  const y = (n: bigint) => {
    if (hi === lo) return '60';
    return coordinate(8000n + ((hi - n) * 104000n) / (hi - lo));
  };
  const points = signed.map((n, i) => ({
    x:
      width <= 1
        ? '300'
        : coordinate(8000n + (BigInt(i % width) * 584000n) / BigInt(width - 1)),
    y: n === null ? undefined : y(n),
  }));
  return {
    zero: y(0n),
    points,
    lower: values[signed.indexOf(lo)] ?? '0',
    upper: values[signed.indexOf(hi)] ?? '0',
  };
}
