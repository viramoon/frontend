import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { isOptionRoot } from '../../domain/market/reference';
import { Coverage } from '../../features/minute-coverage/Coverage';
import {
  selection,
  dateLimits,
  lastSession,
  type Query,
} from '../../features/minute-coverage/model';
import { AdminProductAccess } from './AdminProductAccess';
import { cashSymbol } from './coverageLinks';
import { routeRegistry, terminalHref } from './registry';

export default function CoverageRoute({ replay }: { replay: boolean }) {
  const [params, setParams] = useSearchParams();
  const [liveDates, setLiveDates] = useState(() => dateLimits(false));
  useEffect(() => {
    if (replay) return;
    const check = () => {
      const next = dateLimits(false);
      setLiveDates((old) =>
        old.regular === next.regular && old.future === next.future ? old : next,
      );
    };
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
  const limits = replay ? dateLimits(true) : liveDates;
  const until = lastSession(limits, (params.get('symbol') ?? '').toUpperCase());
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
    // A futures window after 18:00 may extend one date beyond a stock
    // selected from the source's gap samples.
    const last = lastSession(limits, next.symbol);
    const bounded =
      next.end > last
        ? {
            ...next,
            start: next.start > last ? last : next.start,
            end: last,
            detail: next.detail > last ? last : next.detail,
          }
        : next;
    for (const [k, v] of Object.entries(bounded))
      if (v !== undefined) dest.set(k, v);
    if (!next.expiry) dest.set('symbol', cashSymbol(next.symbol));
    setParams(dest, { replace, preventScrollReset: true });
  }
  const page = query ? (
    <Coverage
      {...{ limits, query, change, replay }}
      heatmap={
        isOptionRoot(query.symbol) && query.detail >= '2012-01-01'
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
