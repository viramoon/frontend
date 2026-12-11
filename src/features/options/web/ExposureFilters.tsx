import type { DealerScenario } from '../../../api/generated/types.gen';

export type ExposureSlice = 'all' | 'zero_dte' | 'later';

export const exposureScenarioLabels: Record<DealerScenario, string> = {
  absolute: '绝对 gamma 集中度',
  dealer_short: '客户净买 · 做市商净卖',
  dealer_long: '客户净卖 · 做市商净买',
  call_long_put_short: 'Call 正 / Put 负假设',
};

export function ExposureFilters({
  instrument,
  scenario,
  slice,
  onInstrumentSubmit,
  onScenarioChange,
  onSliceChange,
}: {
  instrument: string;
  scenario: DealerScenario;
  slice: ExposureSlice;
  onInstrumentSubmit: (instrument: string) => void;
  onScenarioChange: (scenario: DealerScenario) => void;
  onSliceChange: (slice: ExposureSlice) => void;
}) {
  return (
    <form
      className="option-filters"
      onSubmit={(event) => {
        event.preventDefault();
        const id = String(
          new FormData(event.currentTarget).get('instrument'),
        ).trim();
        onInstrumentSubmit(id);
      }}
    >
      <label className="option-field">
        标的 Instrument ID
        <input name="instrument" defaultValue={instrument} required />
      </label>
      <div className="backtest-actions">
        <button className="refresh" type="submit">
          读取敞口
        </button>
      </div>
      <label className="option-field">
        敞口假设
        <select
          value={scenario}
          onChange={(event) =>
            onScenarioChange(event.target.value as DealerScenario)
          }
        >
          {Object.entries(exposureScenarioLabels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="option-field">
        到期范围
        <select
          value={slice}
          onChange={(event) =>
            onSliceChange(event.target.value as ExposureSlice)
          }
        >
          <option value="all">全部</option>
          <option value="zero_dte">0DTE</option>
          <option value="later">后续到期</option>
        </select>
      </label>
    </form>
  );
}
