import { Link, useSearchParams } from 'react-router-dom';
import { RadarPanel } from '../../features/radar/RadarPanel';
import {
  radarSearch,
  radarSelection,
  type RadarSelection,
} from '../../features/radar/model';
import { AdminProductAccess } from './AdminProductAccess';
import { routeRegistry, terminalHref } from './registry';

export default function RadarRoute({ replay }: { replay: boolean }) {
  const [params] = useSearchParams();
  const selection = radarSelection(params, replay);
  const base = new URLSearchParams(terminalHref('', params.toString()));
  if (replay) base.set('market', 'replay');
  const link = (next: RadarSelection) =>
    routeRegistry.radar.path + radarSearch(next, base.toString());
  function receipts(symbol?: string) {
    const dest = new URLSearchParams(base);
    if (symbol) dest.set('symbol', symbol);
    return (
      routeRegistry.optionInterest.path +
      (dest.size ? '?' + dest.toString() : '')
    );
  }
  const page = selection ? (
    <RadarPanel {...{ selection, replay, link, receipts }} />
  ) : (
    <section>
      <h1>市场雷达</h1>
      <p role="alert">查询条件无效，请核对标的、到期日或日期顺序。</p>
      <Link to={link({})}>重置查询</Link>
    </section>
  );
  return replay ? (
    page
  ) : (
    <AdminProductAccess product="restricted_market_data" title="市场雷达">
      {page}
    </AdminProductAccess>
  );
}
