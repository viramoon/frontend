import { Link, useLocation } from 'react-router-dom';
import { useAdminSession } from '../../hooks/useAdminProduct';
import { navigationDomain, routeRegistry, terminalHref } from './registry';

type Item = {
  label: string;
  /** Query shown as a quiet chip so hidden sub-workbenches become explicit. */
  query: string;
  href?: string;
  current: boolean;
  /** Why an entry is unavailable in the present mode. */
  unavailable?: string;
};

function withParams(path: string, search: URLSearchParams) {
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

function strategyItems(search: URLSearchParams, replay: boolean): Item[] {
  const library = search.get('library');
  const base = new URLSearchParams(terminalHref('', search.toString()));
  const href = (value?: string) => {
    const next = new URLSearchParams(base);
    if (value) next.set('library', value);
    return withParams(routeRegistry.strategies.path, next);
  };
  const notice = '合成回放不提供 · 需实时管理员会话';
  return [
    {
      label: '日线策略编译',
      query: '/strategies',
      href: href(),
      current:
        replay ||
        (library !== 'studies' && library !== 'paper' && library !== 'lab'),
    },
    {
      label: '分布式研究计划',
      query: '?library=studies',
      href: replay ? undefined : href('studies'),
      current: !replay && library === 'studies',
      unavailable: replay ? notice : undefined,
    },
    {
      label: '分钟策略库',
      query: '?library=paper',
      href: replay ? undefined : href('paper'),
      current: !replay && library === 'paper',
      unavailable: replay ? notice : undefined,
    },
  ];
}

function factorItems(search: URLSearchParams): Item[] {
  const screening = search.get('view') === 'screener';
  const evaluation = new URLSearchParams(search);
  evaluation.delete('view');
  const screener = new URLSearchParams(search);
  screener.set('view', 'screener');
  return [
    {
      label: '因子定义与审核评估',
      query: '/factors',
      href: withParams(routeRegistry.factors.path, evaluation),
      current: !screening,
    },
    {
      label: '横截面综合筛选排行',
      query: '?view=screener',
      href: withParams(routeRegistry.factors.path, screener),
      current: screening,
    },
  ];
}

function backtestItems(search: URLSearchParams): Item[] {
  const configured =
    !search.has('job') &&
    (search.has('run') || search.get('view') === 'strategy');
  const base = new URLSearchParams(terminalHref('', search.toString()));
  const strategy = new URLSearchParams(base);
  strategy.set('view', 'strategy');
  const instrument = search.get('instrument');
  if (instrument) strategy.set('instrument', instrument);
  return [
    {
      label: '配置策略回测',
      query: '?view=strategy',
      href: withParams(routeRegistry.backtests.path, strategy),
      current: configured,
    },
    {
      label: '公开历史均线演示',
      query: '/backtests',
      href: withParams(routeRegistry.backtests.path, base),
      current: !configured,
    },
  ];
}

function portfolioItems(search: URLSearchParams): Item[] {
  const replay = search.get('portfolio') === 'replay';
  const subaccounts =
    search.get('portfolio') === 'subaccounts' ||
    search.get('view') === 'subaccounts';
  const account = search.get('account');
  const href = (tab: 'accounts' | 'subaccounts') => {
    const next = new URLSearchParams(terminalHref('', search.toString()));
    if (replay) next.set('view', tab);
    else next.set('portfolio', tab);
    if (account && !replay) next.set('account', account);
    return withParams(routeRegistry.portfolio.path, next);
  };
  return [
    {
      label: '账户总览与账本',
      query: replay ? '?view=accounts' : '?portfolio=accounts',
      href: href('accounts'),
      current: !subaccounts,
    },
    {
      label: '子账户分配与委托管控',
      query: replay ? '?view=subaccounts' : '?portfolio=subaccounts',
      href: href('subaccounts'),
      current: subaccounts,
    },
  ];
}

function riskItems(search: URLSearchParams): Item[] {
  const replay = search.get('portfolio') === 'replay';
  const unavailable = replay ? '需要正式账户' : undefined;
  const preorder =
    search.get('view') === 'preorder' || search.get('subaccounts') === '1';
  const base = new URLSearchParams(terminalHref('', search.toString()));
  const account = search.get('account');
  if (account) base.set('account', account);
  const preorderSearch = new URLSearchParams(base);
  preorderSearch.set('view', 'preorder');
  return [
    {
      label: '希腊值敞口与回撤',
      query: '/portfolio/risk',
      href: replay
        ? undefined
        : withParams(routeRegistry.portfolioRisk.path, base),
      unavailable,
      current: !preorder,
    },
    {
      label: '父子双层事前风控审计',
      query: '?view=preorder',
      href: replay
        ? undefined
        : withParams(routeRegistry.portfolioRisk.path, preorderSearch),
      unavailable,
      current: preorder,
    },
  ];
}

/**
 * L3 page context bar: exposes the sub-workbenches that previously lived only
 * in query parameters. It sits at the top of <main>, below the 52/56px header.
 */
export function ContextSubBar({ researchReplay }: { researchReplay: boolean }) {
  const { pathname, search: query } = useLocation();
  const search = new URLSearchParams(query);
  const rawPath = pathname.replace(/\/$/, '').toLowerCase();
  const path = rawPath.startsWith(routeRegistry.strategies.path + '/')
    ? routeRegistry.strategies.path
    : rawPath;
  const session = useAdminSession();
  const items =
    path === routeRegistry.strategies.path
      ? strategyItems(search, researchReplay)
      : path === routeRegistry.factors.path
        ? factorItems(search)
        : path === routeRegistry.backtests.path
          ? backtestItems(search)
          : path === routeRegistry.portfolio.path
            ? portfolioItems(search)
            : path === routeRegistry.portfolioRisk.path
              ? riskItems(search)
              : undefined;
  const context = navigationDomain(path);
  if (!items || !context) return null;
  if (
    !researchReplay &&
    session?.products?.includes('strategy_research') &&
    [
      routeRegistry.strategies.path,
      routeRegistry.factors.path,
      routeRegistry.backtests.path,
    ].some((route) => path === route)
  ) {
    items.push({
      label: '策略实验室',
      query: '?library=lab',
      href: terminalHref('/strategies?library=lab', search.toString()),
      current:
        path === routeRegistry.strategies.path &&
        search.get('library') === 'lab',
    });
  }
  return (
    <nav className="context-bar" aria-label="页内子工作台">
      <p className="context-trail">
        <span className="context-domain">{context.domain}</span>
        <span className="context-separator" aria-hidden="true">
          ›
        </span>
        <span className="context-page">{context.label}</span>
      </p>
      <ul
        className="context-items"
        onKeyDown={(event) => {
          if (
            event.key !== 'ArrowRight' &&
            event.key !== 'ArrowLeft' &&
            event.key !== 'Home' &&
            event.key !== 'End'
          ) {
            return;
          }
          const links = Array.from(
            event.currentTarget.querySelectorAll<HTMLAnchorElement>(
              'a.context-item[href]',
            ),
          );
          if (links.length < 2) return;
          const idx = links.indexOf(
            document.activeElement as HTMLAnchorElement,
          );
          if (idx < 0) return;
          event.preventDefault();
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? links.length - 1
                : event.key === 'ArrowRight'
                  ? (idx + 1) % links.length
                  : (idx - 1 + links.length) % links.length;
          links[next]?.focus();
        }}
      >
        {items.map((item) => (
          <li key={item.label}>
            {item.href ? (
              <Link
                className="context-item"
                to={item.href}
                aria-label={item.label}
                aria-current={item.current ? 'page' : undefined}
              >
                <span>{item.label}</span>
                <code aria-hidden="true">{item.query}</code>
              </Link>
            ) : (
              <span
                className="context-item unavailable"
                aria-disabled="true"
                title={item.unavailable}
              >
                <span>{item.label}</span>
                <small>{item.unavailable}</small>
              </span>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
