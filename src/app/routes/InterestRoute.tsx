import { useSearchParams } from 'react-router-dom';
import { isReplayInstrumentId } from '../../domain/market/watchlist';
import { InterestPanel } from '../../features/options/interest/InterestPanel';
import {
  dateProblem,
  type Selection,
} from '../../features/options/interest/model';
import { AdminProductAccess } from './AdminProductAccess';
import { routeRegistry, terminalHref } from './registry';

function parse(search: URLSearchParams): Selection | null {
  const id = search.get('underlying_con_id');
  const instrument = search.get('instrument');
  const symbol = search.get('symbol')?.toUpperCase();
  for (const key of [
    'symbol',
    'instrument',
    'underlying_con_id',
    'expiry',
    'session_date',
    'compare_date',
  ]) {
    if (search.getAll(key).length > 1) return null;
  }
  if ([id, instrument, symbol].filter((value) => value != null).length > 1)
    return null;
  if (
    id !== null &&
    (!/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2147483647)
  )
    return null;
  if (instrument !== null && !isReplayInstrumentId(instrument)) return null;
  const ticker = symbol ?? instrument?.replace(/\.[^.]+$/u, '');
  if (ticker != null && !/^[A-Z0-9.-]{1,32}$/u.test(ticker)) return null;
  return {
    underlying_con_id: id === null ? undefined : Number(id),
    symbol: ticker,
    expiry: search.get('expiry') ?? undefined,
    session_date: search.get('session_date') ?? undefined,
    compare_date: search.get('compare_date') ?? undefined,
  };
}

export default function InterestRoute({ replay }: { replay: boolean }) {
  const [search, setSearch] = useSearchParams();
  const query = parse(search);
  const base = new URLSearchParams(terminalHref('', search.toString()));
  if (replay) base.set('market', 'replay');
  const radar = new URLSearchParams(base);
  radar.set('view', 'oi');
  function select(next: Selection) {
    const params = new URLSearchParams(base);
    for (const [key, value] of Object.entries(next)) {
      if (value != null) params.set(key, String(value));
    }
    setSearch(params);
  }

  function heatmapHref(symbol?: string, day?: string) {
    const heatmap = new URLSearchParams(base);
    if (symbol) heatmap.set('root', symbol);
    if (day) heatmap.set('session_date', day);
    return (
      routeRegistry.optionHeatmap.path +
      (heatmap.size ? '?' + heatmap.toString() : '')
    );
  }
  const panel =
    query && !dateProblem(query) ? (
      <InterestPanel
        query={query}
        replay={replay}
        select={select}
        heatmapHref={heatmapHref}
        radarHref={routeRegistry.radar.path + '?' + radar.toString()}
      />
    ) : (
      <section>
        <h1>期权持仓量</h1>
        <p role="alert">
          {query
            ? dateProblem(query)
            : '标的参数无效，请使用单一标的或有效的底层 ConId。'}
        </p>
        <button type="button" className="refresh" onClick={() => select({})}>
          回到今日 0DTE
        </button>
      </section>
    );
  return replay ? (
    panel
  ) : (
    <AdminProductAccess title="期权持仓量" product="restricted_market_data">
      {panel}
    </AdminProductAccess>
  );
}
