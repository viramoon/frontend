import { canonicalJson } from '../domain/research/studies';
import { privateOptions } from './adminWeb';
import { strategyLabStudyCurve } from './generated/sdk.gen';
import type {
  LabStudyCurve,
  StrategyLabStudyCurveData,
} from './generated/types.gen';
import {
  labDigest,
  originalPoints,
  samePoint,
  validEquityCurve,
  type CurveRound,
} from '../domain/research/labCurves';
import { sha256 } from './paperResearch';

export function evidenceDigest(value: unknown) {
  return sha256(new TextEncoder().encode(canonicalJson(value) + '\n'));
}

// Verify the untouched response before mapping any optional fields. A
// projection retains the archival identity and signs the displayed record
// separately, including the original digest.
export async function validRoundEvidence(round: CurveRound) {
  const { projection_digest: projection, ...displayed } = round;
  const { digest, ...original } = displayed;
  if (!labDigest(digest)) return false;
  for (const refs of [round.plan_digests, round.transfer_requests]) {
    if (
      refs !== undefined &&
      (!Array.isArray(refs) ||
        refs.length > 128 ||
        !refs.every(labDigest) ||
        new Set(refs).size !== refs.length)
    )
      return false;
  }
  if (projection !== undefined) {
    if (
      !labDigest(projection) ||
      projection === digest ||
      !round.trials.some(
        (trial) => trial.result.validation_start !== undefined,
      ) ||
      round.trials.some(
        (trial) =>
          trial.curve.some((p) => p.benchmark_return !== undefined) ||
          trial.result.equity_curve?.some(
            (p) => p.benchmark_return !== undefined,
          ),
      )
    )
      return false;
    return (
      (await evidenceDigest(displayed)) === projection &&
      (await evidenceDigest(original)) !== digest
    );
  }
  if (
    round.plan_digests === undefined &&
    round.transfer_requests === undefined &&
    !round.trials.some((trial) => trial.curve_digest !== undefined)
  )
    return true;
  return (await evidenceDigest(original)) === digest;
}

export type CurveSelection = {
  study: string;
  round: CurveRound;
  index: number;
};
export type CurveRequest = StrategyLabStudyCurveData['query'];
export type CurveEvidence = LabStudyCurve;
export type CurveReader = (
  request: CurveRequest,
  signal: AbortSignal,
) => Promise<CurveEvidence>;

export const readStudyCurve: CurveReader = async (query, signal) => {
  const lifetime = AbortSignal.any([signal, AbortSignal.timeout(20000)]);
  const { data } = await strategyLabStudyCurve({
    ...privateOptions,
    query,
    signal: lifetime,
    redirect: 'error',
  });
  lifetime.throwIfAborted();
  return data;
};

export function curveRequest({
  study,
  round,
  index,
}: CurveSelection): CurveRequest | null {
  const { number, digest, verdict, trials } = round;
  if (
    !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(study) ||
    !Number.isSafeInteger(number) ||
    number < 1 ||
    number > 999999 ||
    !labDigest(digest) ||
    !['retain', 'revise', 'reject', 'inconclusive'].includes(verdict) ||
    !Number.isSafeInteger(index) ||
    index < 0 ||
    index > 31 ||
    !labDigest(trials[index]?.curve_digest)
  )
    return null;
  return { study, number, digest, trial: index };
}

export class CurvePermissionChanged extends Error {}

export async function checkedCurve(
  selection: CurveSelection,
  evidence: CurveEvidence,
) {
  const request = curveRequest(selection);
  const { round, index } = selection;
  const preview = round.trials[index];
  if (
    !request ||
    !evidence ||
    evidence.schema !== 'strategy-curve.v1' ||
    evidence.study !== request.study ||
    evidence.number !== request.number ||
    evidence.digest !== request.digest ||
    evidence.trial !== request.trial ||
    evidence.label !== preview.label ||
    evidence.curve_digest !== preview.curve_digest ||
    evidence.original_points !== originalPoints(preview.result) ||
    evidence.validation_start !== round.data.validation_start ||
    evidence.validation_start_at !== round.data.validation_start_at ||
    !validEquityCurve(evidence.curve, preview.result, round.data)
  )
    throw new Error('Invalid curve identity or window');
  const { projection_digest: projection, ...displayed } = evidence;
  const { curve } = evidence;
  const hasBenchmark = curve.some(
    (point) => point.benchmark_return !== undefined,
  );
  if (
    (projection !== undefined &&
      (round.projection_digest === undefined || hasBenchmark)) ||
    (round.projection_digest !== undefined && hasBenchmark)
  )
    throw new CurvePermissionChanged();
  const curveDigest = await evidenceDigest(curve);
  if (projection !== undefined) {
    if (
      !labDigest(projection) ||
      curveDigest === evidence.curve_digest ||
      projection === evidence.digest ||
      projection === evidence.curve_digest ||
      (await evidenceDigest(displayed)) !== projection
    )
      throw new Error('Invalid curve projection');
  } else if (curveDigest !== evidence.curve_digest)
    throw new Error('Invalid curve digest');
  const points = new Map(curve.map((point) => [point.at ?? point.date, point]));
  if (
    !preview.curve.every((p) => {
      const shown = points.get(p.at ?? p.date);
      return shown && samePoint(p, shown);
    })
  )
    throw new Error('Curve does not contain the reviewed preview');
  return curve;
}
