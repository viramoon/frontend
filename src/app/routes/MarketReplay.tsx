import { replayBenchmark } from '../../domain/market/benchmarkData';
import { BenchmarkStrip } from '../../features/market/BenchmarkStrip';
import { MarketTerminal } from '../../features/market/MarketTerminal';
import {
  binanceReplayAdapter,
  fixtureAdapter,
} from '../../features/market/fixtureAdapter';
import type { MarketView } from './MarketRoutes';

export default function MarketReplay(props: MarketView) {
  return (
    <>
      {!props.trading && !props.renderPanels && (
        <BenchmarkStrip
          read={(symbol) => replayBenchmark(fixtureAdapter, symbol)}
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
