import type { ExposureView } from '../../../api/generated/types.gen';
import { DataState, displayDataTime } from '../../../components/TerminalStates';
import { GammaExpiryTable, GammaStrikePlot } from '../GammaDistribution';
import { unknownReading } from './ReadComponents';

export function ExposureReadings({
  view,
  concentration,
  spot,
  sessionDate,
}: {
  view: ExposureView;
  concentration: boolean;
  spot?: string | null;
  sessionDate: string;
}) {
  const { coverage, totals, walls, flip } = view;
  const wall = (value: ExposureView['walls']['largest_absolute']) =>
    value ? `${value.strike}（${value.exposure}）` : unknownReading;
  return (
    <>
      <p className="gamma-summary">
        绝对集中度 {totals.absolute ?? unknownReading} · 净 GEX{' '}
        {totals.gex ?? unknownReading}
        （USD delta / 1%）
      </p>
      {coverage.valid_contracts === 0 && (
        <DataState kind="empty" title="所选范围暂无有效敞口输入" />
      )}
      {view.by_strike.length > 0 && (
        <GammaStrikePlot
          title="按行权价敞口"
          concentration={concentration}
          showAbsolute
          references={{
            spot,
            walls: {
              absolute: walls.largest_absolute?.strike,
              positive: walls.largest_positive?.strike,
              negative: walls.most_negative?.strike,
            },
            flips:
              flip.status === 'crossings'
                ? flip.crossings.map(({ lower_spot, upper_spot }) => ({
                    lower: lower_spot,
                    upper: upper_spot,
                  }))
                : [],
          }}
          buckets={view.by_strike.map(({ strike, totals }) => ({
            label: strike,
            exposure: totals.gex ?? null,
            absolute: totals.absolute,
            plotValue: (concentration ? totals.absolute : totals.gex) ?? null,
          }))}
        />
      )}
      {view.by_expiry.length > 0 && (
        <GammaExpiryTable
          title="按到期日敞口"
          showAbsolute
          buckets={view.by_expiry.map(({ expiry, totals }) => ({
            label: expiry === sessionDate ? `${expiry} · 0DTE` : expiry,
            exposure: totals.gex ?? null,
            absolute: totals.absolute,
            plotValue: (concentration ? totals.absolute : totals.gex) ?? null,
          }))}
        />
      )}
      <p>
        绝对集中 wall {wall(walls.largest_absolute)} · 最大正 wall{' '}
        {wall(walls.largest_positive)} · 最大负 wall {wall(walls.most_negative)}
      </p>
      <p>
        Gamma flip ·{' '}
        {flip.status === 'crossings'
          ? flip.crossings
              .map(
                ({ lower_spot, upper_spot }) => `${lower_spot}–${upper_spot}`,
              )
              .join('、')
          : flip.status === 'no_flip'
            ? '网格内无过零点'
            : `未评估（${flip.reason}）`}
      </p>
      <p>
        {coverage.partial ? '局部覆盖' : '完整覆盖'} · 有效合约{' '}
        {coverage.valid_contracts} / {coverage.candidate_contracts} ·{' '}
        {coverage.universe_complete ? '合约集合完整' : '合约集合未齐'}
      </p>
      {coverage.candidate_contracts > 0 && (
        <div
          className="option-cov-meter"
          data-partial={coverage.partial ? 'true' : undefined}
          aria-hidden="true"
        >
          <span
            style={{
              width: `${Math.max(
                0,
                Math.min(
                  100,
                  Math.round(
                    (coverage.valid_contracts * 100) /
                      coverage.candidate_contracts,
                  ),
                ),
              )}%`,
            }}
          />
        </div>
      )}
      <p>
        OI 基准日 {coverage.open_interest_dates.join('、') || '日期未证实'} ·
        日期未证实合约 {coverage.unconfirmed_open_interest_dates} · 有效 OI /
        全部 OI {coverage.eligible_open_interest} /{' '}
        {coverage.total_open_interest ?? unknownReading}
      </p>
      <p>
        实测覆盖 {displayDataTime(coverage.observed.earliest)} 至{' '}
        {displayDataTime(coverage.observed.latest)}
      </p>
      {coverage.open_interest_observed && (
        <p>
          OI 观察 {displayDataTime(coverage.open_interest_observed.earliest)} 至{' '}
          {displayDataTime(coverage.open_interest_observed.latest)}
        </p>
      )}
      {coverage.gamma_observed && (
        <p>
          Gamma 观察 {displayDataTime(coverage.gamma_observed.earliest)} 至{' '}
          {displayDataTime(coverage.gamma_observed.latest)}
          {coverage.max_oi_gamma_skew
            ? ` · OI/Gamma 最大时间偏度 ${coverage.max_oi_gamma_skew.secs}s ${coverage.max_oi_gamma_skew.nanos}ns`
            : ''}
        </p>
      )}
      {!coverage.gamma_observed && coverage.max_oi_gamma_skew && (
        <p>
          OI/Gamma 最大时间偏度 {coverage.max_oi_gamma_skew.secs}s{' '}
          {coverage.max_oi_gamma_skew.nanos}ns
        </p>
      )}
      <p>
        缺失 Gamma {coverage.exclusions.missing_gamma} · 缺失 OI{' '}
        {coverage.exclusions.missing_open_interest} · 陈旧 Gamma{' '}
        {coverage.exclusions.stale_gamma} · 陈旧现货{' '}
        {coverage.exclusions.stale_spot} · 时间偏差{' '}
        {coverage.exclusions.spot_gamma_skew}
      </p>
    </>
  );
}
