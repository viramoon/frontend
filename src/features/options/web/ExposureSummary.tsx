import type { ExposureReport } from '../../../api/generated/types.gen';
import { displayDataTime } from '../../../components/TerminalStates';
import { exposureScenarioLabels } from './ExposureFilters';
import { unknownReading } from './ReadComponents';

export function ExposureSummary({
  report,
  partial,
}: {
  report: ExposureReport;
  partial: boolean;
}) {
  return (
    <p className="gamma-summary">
      {report.underlying_id} · 估值时点{' '}
      <time dateTime={report.as_of}>{displayDataTime(report.as_of)}</time> ·
      交易日 {report.session_date} · {partial ? '局部覆盖' : '完整覆盖'}
    </p>
  );
}

export function ExposureModelSummary({ report }: { report: ExposureReport }) {
  return (
    <>
      {report.gamma_grid && (
        <details>
          <summary>查看情景网格口径</summary>
          <p>
            {report.gamma_grid.model} ·{' '}
            {displayDataTime(report.gamma_grid.as_of)} · 年化利率{' '}
            {report.gamma_grid.annual_risk_free_rate} · 年化股息率{' '}
            {report.gamma_grid.annual_dividend_yield}
          </p>
          <p>评估现货点 {report.gamma_grid.spots.join('、')}</p>
        </details>
      )}
      <p className="gamma-summary">
        模型 {report.model_version}
        {report.model_version === 'gex-v1-ibkr-model-gamma-10dp' &&
          '（模型 Gamma 取十位小数）'}{' '}
        · 假设 {exposureScenarioLabels[report.scenario]} · 实测现货{' '}
        {report.spot?.value ?? unknownReading}
        {report.spot?.observed_at &&
          ` @ ${displayDataTime(report.spot.observed_at)}`}
      </p>
      {report.timing && (
        <p className="gamma-summary">
          时效与偏度阈值：现货上限 {report.timing.max_spot_age_seconds}s · Gamma
          上限 {report.timing.max_gamma_age_seconds}s · 现货-Gamma 偏度上限{' '}
          {report.timing.max_spot_gamma_skew_seconds}s
        </p>
      )}
    </>
  );
}
