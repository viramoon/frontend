import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { privateOptions } from '../../../api/adminWeb';
import { optionsExposure } from '../../../api/generated/sdk.gen';
import type { DealerScenario } from '../../../api/generated/types.gen';
import { DataClassLabel } from '../../../components/PanelDataClass';
import { InterestLink } from '../InterestLink';
import { ExposureFilters, type ExposureSlice } from './ExposureFilters';
import { ExposureReadings } from './ExposureReadings';
import { ExposureModelSummary, ExposureSummary } from './ExposureSummary';
import { ReadState, Source } from './ReadComponents';

export function Exposure({
  initialInstrument = 'SPY.ARCA',
  contractScope,
}: { initialInstrument?: string; contractScope?: string } = {}) {
  const [instrument, setInstrument] = useState(initialInstrument);
  const [scenario, setScenario] = useState<DealerScenario>('absolute');
  const [slice, setSlice] = useState<ExposureSlice>('all');
  const read = useQuery({
    queryKey: ['options-web', 'exposure', instrument, scenario, contractScope],
    gcTime: 0,
    queryFn: async ({ signal }) =>
      (
        await optionsExposure({
          ...privateOptions,
          signal,
          query: { underlying_id: instrument, scenario },
        })
      ).data,
  });
  const data = read.isError ? undefined : read.data;
  const report = data?.report;
  return (
    <section
      className="option-panel gamma-panel"
      aria-labelledby="live-option-exposure"
    >
      <div className="option-section-heading">
        <h2 id="live-option-exposure">Gamma 敞口</h2>
        <InterestLink instrument={instrument} />
      </div>
      {report && (
        <ExposureSummary
          report={report}
          partial={report[slice].coverage.partial}
        />
      )}
      <DataClassLabel kind="price-volume" />
      <ExposureFilters
        instrument={instrument}
        scenario={scenario}
        slice={slice}
        onInstrumentSubmit={(id) => {
          if (id && id === instrument) void read.refetch();
          else if (id) setInstrument(id);
        }}
        onScenarioChange={setScenario}
        onSliceChange={setSlice}
      />
      <ReadState read={read} title="敞口" />
      {data && report && (
        <>
          <ExposureReadings
            view={report[slice]}
            concentration={report.scenario === 'absolute'}
            spot={report.spot?.value}
            sessionDate={report.session_date}
          />
          <ExposureModelSummary report={report} />
          <Source access={data.access} at={report.as_of} />
        </>
      )}
    </section>
  );
}
