import { lazy, Suspense, type ComponentProps } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DataState } from '../../components/TerminalStates';
import { BenchmarkStrip } from '../../features/market/BenchmarkStrip';
import { MarketTerminal } from '../../features/market/MarketTerminal';
import { AdminProductAccess } from './AdminProductAccess';
import { useAuthorizedMarket } from './MarketSession';
import { RouteSkeleton } from './RouteSkeleton';

const MarketReplay = lazy(() => import('./MarketReplay'));

export type MarketView = Pick<
  ComponentProps<typeof MarketTerminal>,
  'trading' | 'instrument' | 'clearInstrument'
>;

function LiveMarket(props: MarketView) {
  const adapter = useAuthorizedMarket();
  return (
    <>
      {!props.trading && <BenchmarkStrip read={adapter.benchmark} />}
      {adapter.web?.catalog === 'loading' ? (
        <DataState kind="loading" title="正在读取 web 行情目录" />
      ) : (
        <MarketTerminal adapter={adapter} {...props} />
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
  const [search, setSearch] = useSearchParams();
  const instrument = search.get('instrument') ?? undefined;
  function clearInstrument() {
    if (instrument === undefined) return;
    const next = new URLSearchParams(search);
    next.delete('instrument');
    setSearch(next, { replace: true, preventScrollReset: true });
  }
  const props = { trading, instrument, clearInstrument };
  if (replay)
    return (
      <Suspense fallback={<RouteSkeleton />}>
        <MarketReplay {...props} />
      </Suspense>
    );
  return (
    <AdminProductAccess
      title="行情权限"
      heading="h2"
      product="restricted_market_data"
    >
      <LiveMarket {...props} />
    </AdminProductAccess>
  );
}
