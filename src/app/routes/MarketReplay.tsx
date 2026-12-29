import { useSearchParams } from 'react-router-dom';
import { replayBenchmark } from '../../domain/market/benchmarkData';
import { BenchmarkStrip } from '../../features/market/BenchmarkStrip';
import { MarketTerminal } from '../../features/market/MarketTerminal';
import {
  binanceReplayAdapter,
  fixtureAdapter,
} from '../../features/market/fixtureAdapter';
import type { MarketView } from './MarketRoutes';

export default function MarketReplay(props: MarketView) {
  const [search, setSearch] = useSearchParams();
  return (
    <>
      {!props.trading && !props.renderPanels && (
        <BenchmarkStrip
          read={(symbol) => replayBenchmark(fixtureAdapter, symbol)}
          activeInstrument={props.instrument}
          canSelectInstrument={(id) =>
            fixtureAdapter.instruments.some((inst) => inst.id === id)
          }
          onSelectInstrument={(id) => {
            const next = new URLSearchParams(search);
            next.set('instrument', id);
            setSearch(next, { preventScrollReset: true });
          }}
        />
      )}
      <MarketTerminal
        adapter={fixtureAdapter}
        binanceDemoAdapter={binanceReplayAdapter}
        {...props}
      />
    </>
  );
}
