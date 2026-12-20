import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Coverage } from '../../features/minute-coverage/Coverage';
import {
  selection,
  today,
  type Query,
} from '../../features/minute-coverage/model';
import { AdminProductAccess } from './AdminProductAccess';
import { cashSymbol } from './coverageLinks';
import { routeRegistry, terminalHref } from './registry';

export default function CoverageRoute({ replay }: { replay: boolean }) {
  const [params, setParams] = useSearchParams();
  const [liveDate, setLiveDate] = useState(() => today(false));
  useEffect(() => {
    if (replay) return;
    const check = () => setLiveDate(today(false));
    check();
    const handle = window.setInterval(check, 30_000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(handle);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [replay]);
  const until = replay ? today(true) : liveDate;
  const selected = selection(params, until);
  const query =
    selected && !selected.expiry
      ? { ...selected, symbol: cashSymbol(selected.symbol) }
      : selected;
  const base = new URLSearchParams(terminalHref('', params.toString()));
  if (replay) base.set('market', 'replay');
  function link(path: string, fields: Record<string, string>) {
    const dest = new URLSearchParams(base);
    for (const [k, v] of Object.entries(fields)) dest.set(k, v);
    return path + (dest.size ? '?' + dest.toString() : '');
  }
  function change(next: Query, replace = false) {
    const dest = new URLSearchParams(base);
    for (const [k, v] of Object.entries(next))
      if (v !== undefined) dest.set(k, v);
    if (!next.expiry) dest.set('symbol', cashSymbol(next.symbol));
    setParams(dest, { replace, preventScrollReset: true });
  }
  const page = query ? (
    <Coverage
      {...{ until, query, change, replay }}
      heatmap={
        !query.symbol.startsWith('VX-') && query.detail >= '2012-01-01'
          ? link(routeRegistry.optionHeatmap.path, {
              root: query.symbol,
              session_date: query.detail,
            })
          : undefined
      }
      radar={link(routeRegistry.radar.path, {
        symbol: cashSymbol(query.symbol),
      })}
      underlying={
        query.expiry
          ? link(routeRegistry.coverage.path, {
              symbol: cashSymbol(query.symbol),
              start: query.start,
              end: query.end,
              detail: query.detail,
            })
          : undefined
      }
    />
  ) : (
    <section>
      <h1>分钟覆盖</h1>
      <p role="alert">
        请核对标的、合约和日期，区间最多 93
        天。期权需同时提供到期日、行权价与方向。
      </p>
      <Link to={link(routeRegistry.coverage.path, {})}>重置查询</Link>
    </section>
  );
  return replay ? (
    page
  ) : (
    <AdminProductAccess product="restricted_market_data" title="分钟覆盖">
      {page}
    </AdminProductAccess>
  );
}
