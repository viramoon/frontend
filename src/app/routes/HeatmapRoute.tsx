import { Link, useSearchParams } from 'react-router-dom';
import { Heatmap } from '../../features/options/heatmap/Heatmap';
import {
  selection,
  type Selection,
} from '../../features/options/heatmap/model';
import { AdminProductAccess } from './AdminProductAccess';
import { routeRegistry, terminalHref } from './registry';

export default function HeatmapRoute({ replay }: { replay: boolean }) {
  const [search, setSearch] = useSearchParams();
  const base = new URLSearchParams(terminalHref('', search.toString()));
  if (replay) base.set('market', 'replay');
  const selected = selection(search, replay);
  function select(s: Selection) {
    const next = new URLSearchParams(base);
    next.set('root', s.root);
    next.set('session_date', s.day);
    if (s.view !== 'chain') next.set('view', s.view);
    setSearch(next);
  }
  function interest(root: string, day: string, expiry?: string) {
    const next = new URLSearchParams(base);
    next.set('session_date', day);
    if (expiry) {
      next.set('view', 'oi');
      next.set('root', root);
      next.set('expiry', expiry);
      return routeRegistry.radar.path + '?' + next.toString();
    }
    const underlyings: Record<string, string> = {
      SPXW: 'SPX',
      SPXPM: 'SPX',
      SPXQ: 'SPX',
      NDXP: 'NDX',
      VIXW: 'VIX',
      RUTW: 'RUT',
    };
    next.set('symbol', underlyings[root] ?? root);
    return routeRegistry.optionInterest.path + '?' + next.toString();
  }
  const page = selected ? (
    <Heatmap
      {...{ selected, replay, select, interest }}
      radarHref={terminalHref(routeRegistry.radar.path, base.toString())}
    />
  ) : (
    <section>
      <h1>期权热力图</h1>
      <p role="alert">请核对期权根、交易日和视图。日期须在可查询范围内。</p>
      <Link
        to={terminalHref(routeRegistry.optionHeatmap.path, base.toString())}
      >
        重置查询
      </Link>
    </section>
  );
  return replay ? (
    page
  ) : (
    <AdminProductAccess product="restricted_market_data" title="期权热力图">
      {page}
    </AdminProductAccess>
  );
}
