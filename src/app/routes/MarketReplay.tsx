import { replayBenchmark } from '../../domain/market/benchmarkData';
import { BenchmarkStrip } from '../../features/market/BenchmarkStrip';
import { MarketTerminal } from '../../features/market/MarketTerminal';
import {
  binanceReplayAdapter,
  fixtureAdapter,
} from '../../features/market/fixtureAdapter';

export default function MarketReplay({ trading }: { trading?: boolean }) {
  return (
    <>
      {!trading && (
        <BenchmarkStrip
          read={(symbol) => replayBenchmark(fixtureAdapter, symbol)}
        />
      )}
      <MarketTerminal
        adapter={fixtureAdapter}
        binanceDemoAdapter={binanceReplayAdapter}
        trading={trading}
      />
    </>
  );
}
