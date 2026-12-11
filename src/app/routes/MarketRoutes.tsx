import {
  lazy,
  Suspense,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import { createWebMarketAdapter } from '../../api/marketWeb';
import { DataState } from '../../components/TerminalStates';
import { BenchmarkStrip } from '../../features/market/BenchmarkStrip';
import { MarketTerminal } from '../../features/market/MarketTerminal';
import { AdminProductAccess } from './AdminProductAccess';
import { RouteSkeleton } from './RouteSkeleton';

const MarketReplay = lazy(() => import('./MarketReplay'));

function LiveMarket({ trading }: { trading?: boolean }) {
  const [adapter] = useState(createWebMarketAdapter);
  useSyncExternalStore(adapter.subscribe, adapter.revision);
  useEffect(() => adapter.start(), [adapter]);
  return (
    <>
      {!trading && <BenchmarkStrip read={adapter.benchmark} />}
      {adapter.web?.catalog === 'loading' ? (
        <DataState kind="loading" title="正在读取 web 行情目录" />
      ) : (
        <MarketTerminal adapter={adapter} trading={trading} />
      )}
    </>
  );
}

export function MarketRoute({
  replay,
  trading,
}: {
  replay: boolean;
  trading?: boolean;
}) {
  if (replay)
    return (
      <Suspense fallback={<RouteSkeleton />}>
        <MarketReplay trading={trading} />
      </Suspense>
    );
  return (
    <AdminProductAccess
      title="行情权限"
      heading="h2"
      product="restricted_market_data"
    >
      <LiveMarket trading={trading} />
    </AdminProductAccess>
  );
}
