import { compareDecimals } from '../decimal';
import { readingDecimal, validLossCurve, type EpochLoss } from './readings';

export type ModelEvidence = {
  inputs: readonly string[];
  outputs: readonly { name: string; unit: string }[];
  validation_loss: string;
  loss_curve?: readonly EpochLoss[];
  feature_importance?: readonly { feature: string; importance: string }[];
  calibration_bins?: readonly {
    output: string;
    count: number;
    predicted: string;
    observed: string;
  }[];
};

function calibrated(output: string, value: string) {
  if (!readingDecimal(value)) return false;
  switch (output) {
    case 'volatility':
      return compareDecimals(value, '0') !== -1;
    case 'drawdown':
      return (
        compareDecimals(value, '0') !== -1 && compareDecimals(value, '1') !== 1
      );
    case 'forecast_return':
      return compareDecimals(value, '-1') !== -1;
    default:
      return true;
  }
}

export function validModelEvidence(model: ModelEvidence) {
  const {
    loss_curve: loss,
    feature_importance: features,
    calibration_bins: bins,
  } = model;
  if (loss !== undefined) {
    if (
      !validLossCurve(loss) ||
      !loss.length ||
      loss.some((point) => point.validation_loss === null)
    )
      return false;
    const last = loss.at(-1)?.validation_loss;
    if (last !== undefined && last !== model.validation_loss) return false;
  }
  if (features !== undefined) {
    if (!Array.isArray(features) || !features.length || features.length > 32)
      return false;
    const seen = new Set<string>();
    for (const point of features) {
      if (
        !point ||
        !model.inputs.includes(point.feature) ||
        seen.has(point.feature) ||
        !readingDecimal(point.importance)
      )
        return false;
      seen.add(point.feature);
    }
  }
  if (bins === undefined) return true;
  if (!Array.isArray(bins) || !bins.length || bins.length > 80) return false;
  const prior = new Map<string, { count: number; predicted: string }>();
  for (const point of bins) {
    if (
      !point ||
      !model.outputs.some((o) => o.name === point.output) ||
      !Number.isSafeInteger(point.count) ||
      point.count < 1 ||
      point.count > 500_000 ||
      !calibrated(point.output, point.predicted) ||
      !calibrated(point.output, point.observed)
    )
      return false;
    const last = prior.get(point.output);
    const count = (last?.count ?? 0) + point.count;
    if (
      count > 500_000 ||
      (last && compareDecimals(last.predicted, point.predicted) !== -1)
    )
      return false;
    prior.set(point.output, { count, predicted: point.predicted });
  }
  return true;
}
