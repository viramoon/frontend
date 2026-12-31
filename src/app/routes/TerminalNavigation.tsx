import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link, NavLink, matchPath, useLocation } from 'react-router-dom';

import { navigationGroups, routeRegistry, terminalHref } from './registry';

const drawerDomainPills = [
  { id: 'all', short: '全部' },
  { id: 'situation', short: '看盘' },
  { id: 'risk', short: '风控' },
  { id: 'research', short: '投研' },
  { id: 'operations', short: '运维' },
] as const;

export function TerminalNavigation({
  actions,
  wideLayout = false,
}: {
  actions?: ReactNode;
  wideLayout?: boolean;
}) {
  const location = useLocation();
  const [open, setOpen] = useState<{
    id: string;
    pinned: boolean;
    locationKey: string;
  } | null>(null);
  const nav = useRef<HTMLElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerDomain, setDrawerDomain] =
    useState<(typeof drawerDomainPills)[number]['id']>('all');
  const [drawerQuery, setDrawerQuery] = useState('');
  const active = open?.locationKey === location.key ? open : null;
  const hintPrefix = useId();

  const currentDomainId = useMemo(
    () =>
      navigationGroups.find(({ links }) =>
        links.some(({ path, end = false }) =>
          matchPath({ path, end }, location.pathname),
        ),
      )?.id,
    [location.pathname],
  );

  useEffect(() => {
    // History navigation can change the page without clicking any menu link.
    setOpen(null);
    if (drawer.current?.open) drawer.current.close();
  }, [location.key]);

  const pendingFocusGroup = useRef<string | null>(null);

  useEffect(() => {
    if (!active || pendingFocusGroup.current !== active.id) return;
    pendingFocusGroup.current = null;
    nav.current
      ?.querySelector<HTMLAnchorElement>(`#navigation-${active.id} a.nav-link`)
      ?.focus();
  }, [active]);

  useEffect(() => {
    if (!active) return;
    function outside(event: PointerEvent) {
      if (!nav.current?.contains(event.target as Node)) setOpen(null);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      nav.current
        ?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')
        ?.focus();
      setOpen(null);
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [active]);

  useEffect(() => {
    const desktop = window.matchMedia?.('(min-width: 1080px)');
    function resize() {
      setOpen(null);
      if (drawer.current?.open) drawer.current.close();
    }
    desktop?.addEventListener('change', resize);
    return () => desktop?.removeEventListener('change', resize);
  }, []);

  const filteredDrawerGroups = useMemo(() => {
    const needle = drawerQuery.trim().toLowerCase();
    return navigationGroups
      .filter(({ id }) => drawerDomain === 'all' || id === drawerDomain)
      .map((group) => {
        if (!needle) return group;
        const columns = group.columns
          .map((column) => ({
            ...column,
            links: column.links.filter(({ label, hint, path }) =>
              `${group.label} ${column.label} ${label} ${hint} ${path}`
                .toLowerCase()
                .includes(needle),
            ),
          }))
          .filter((column) => column.links.length > 0);
        return { ...group, columns };
      })
      .filter((group) => group.columns.length > 0);
  }, [drawerDomain, drawerQuery]);

  function renderLinks(
    links: (typeof navigationGroups)[number]['links'],
    mobile = false,
  ) {
    return links.map(({ path, label, hint, end }) => {
      const hintId = `${hintPrefix}${mobile ? 'drawer' : 'panel'}${path}`;
      return (
        <NavLink
          key={path}
          to={terminalHref(path, location.search)}
          end={end}
          aria-label={label}
          aria-describedby={hintId}
          className={({ isActive }) =>
            isActive ? 'nav-link current' : 'nav-link'
          }
          onClick={() => {
            if (mobile) drawer.current?.close();
            setOpen(null);
          }}
        >
          <span className="nav-link-label">{label}</span>
          <span className="nav-link-hint" id={hintId} aria-hidden="true">
            {hint}
          </span>
        </NavLink>
      );
    });
  }

  return (
    <header className="masthead">
      <div
        className="masthead-inner"
        data-wide-layout={wideLayout || undefined}
      >
        <Link
          to={terminalHref(routeRegistry.dashboard.path, location.search)}
          className="brand"
          aria-label="Fertile 工作台首页"
        >
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" focusable="false">
              <circle className="brand-orbit" cx="16" cy="16" r="13.5" />
              <path
                className="brand-moon"
                d="M19.6 7.2a9 9 0 1 0 5.2 12.6 7.2 7.2 0 1 1-5.2-12.6Z"
              />
              <path
                className="brand-axis"
                d="M16 2.5v4M16 25.5v4M2.5 16h4M25.5 16h4"
              />
            </svg>
          </span>
          <span className="brand-word" lang="en">
            Fertile
          </span>
        </Link>
        <nav aria-label="主导航" className="navigation" ref={nav}>
          {navigationGroups.map(({ id, label, links, columns }, groupIdx) => {
            const expanded = active?.id === id;
            const current = links.some(({ path, end = false }) =>
              matchPath({ path, end }, location.pathname),
            );
            return (
              <div
                className="nav-group"
                key={id}
                onPointerEnter={(event) => {
                  if (event.pointerType === 'mouse' && !active?.pinned) {
                    setOpen({ id, pinned: false, locationKey: location.key });
                  }
                }}
                onPointerLeave={(event) => {
                  if (
                    event.pointerType === 'mouse' &&
                    expanded &&
                    !active.pinned &&
                    !event.currentTarget.contains(document.activeElement)
                  ) {
                    setOpen(null);
                  }
                }}
                onBlur={(event) => {
                  if (
                    expanded &&
                    !event.currentTarget.contains(event.relatedTarget)
                  ) {
                    setOpen(null);
                  }
                }}
              >
                <button
                  type="button"
                  className={
                    current ? 'nav-group-button current' : 'nav-group-button'
                  }
                  aria-controls={`navigation-${id}`}
                  aria-expanded={expanded}
                  onClick={() =>
                    setOpen(
                      expanded && active.pinned
                        ? null
                        : {
                            id,
                            pinned: true,
                            locationKey: location.key,
                          },
                    )
                  }
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowDown') {
                      event.preventDefault();
                      if (expanded) {
                        nav.current
                          ?.querySelector<HTMLAnchorElement>(
                            `#navigation-${id} a.nav-link`,
                          )
                          ?.focus();
                      } else {
                        pendingFocusGroup.current = id;
                        setOpen({
                          id,
                          pinned: true,
                          locationKey: location.key,
                        });
                      }
                    } else if (
                      event.key === 'ArrowRight' ||
                      event.key === 'ArrowLeft'
                    ) {
                      event.preventDefault();
                      const delta = event.key === 'ArrowRight' ? 1 : -1;
                      const nextIdx =
                        (groupIdx + delta + navigationGroups.length) %
                        navigationGroups.length;
                      const nextGroup = navigationGroups[nextIdx];
                      const buttons =
                        nav.current?.querySelectorAll<HTMLButtonElement>(
                          '.nav-group-button',
                        );
                      if (active) {
                        setOpen({
                          id: nextGroup.id,
                          pinned: active.pinned,
                          locationKey: location.key,
                        });
                      }
                      buttons?.[nextIdx]?.focus();
                    }
                  }}
                >
                  {label}
                  <span className="nav-arrow" aria-hidden="true" />
                </button>
                <div
                  className="nav-group-links nav-panel"
                  id={`navigation-${id}`}
                  hidden={!expanded}
                  onKeyDown={(event) => {
                    if (
                      event.key !== 'ArrowDown' &&
                      event.key !== 'ArrowUp' &&
                      event.key !== 'Home' &&
                      event.key !== 'End'
                    ) {
                      return;
                    }
                    const items = [
                      ...event.currentTarget.querySelectorAll<HTMLAnchorElement>(
                        'a.nav-link',
                      ),
                    ];
                    if (!items.length) return;
                    event.preventDefault();
                    const cur = items.indexOf(
                      document.activeElement as HTMLAnchorElement,
                    );
                    const next =
                      event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? items.length - 1
                          : event.key === 'ArrowDown'
                            ? (cur + 1) % items.length
                            : (cur - 1 + items.length) % items.length;
                    items[next]?.focus();
                  }}
                >
                  {expanded &&
                    columns.map((column) => (
                      <div
                        className="nav-column"
                        role="group"
                        key={column.id}
                        aria-labelledby={`navigation-${id}-${column.id}`}
                      >
                        <p
                          className="nav-column-title"
                          id={`navigation-${id}-${column.id}`}
                        >
                          {column.label}
                        </p>
                        {renderLinks(column.links)}
                      </div>
                    ))}
                </div>
              </div>
            );
          })}
        </nav>
        {actions}
        <button
          className="nav-menu-toggle"
          type="button"
          aria-controls="navigation-drawer"
          aria-haspopup="dialog"
          aria-label="打开导航菜单"
          onClick={() => {
            setDrawerDomain('all');
            setDrawerQuery('');
            drawer.current?.showModal();
            setDrawerOpen(true);
          }}
        >
          <span className="nav-menu-icon" aria-hidden="true" />
          <span className="nav-menu-text">菜单</span>
        </button>
      </div>
      <dialog
        className="nav-drawer"
        id="navigation-drawer"
        aria-labelledby="navigation-title"
        ref={drawer}
        onClose={(event) => {
          if (!event.currentTarget.open) setDrawerOpen(false);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) drawer.current?.close();
        }}
      >
        <div className="nav-drawer-content">
          <div className="nav-drawer-heading">
            <h2 id="navigation-title">导航菜单</h2>
            <button type="button" onClick={() => drawer.current?.close()}>
              关闭
            </button>
          </div>
          {drawerOpen && (
            <div className="nav-drawer-tools">
              <input
                type="search"
                className="nav-drawer-search"
                aria-label="筛选导航页面"
                placeholder="检索工作台、研究或运维页面…"
                value={drawerQuery}
                onChange={(event) => setDrawerQuery(event.target.value)}
              />
              <div
                className="nav-drawer-pills"
                role="group"
                aria-label="导航业务域快速筛选"
              >
                {drawerDomainPills.map((pill) => {
                  const selected = drawerDomain === pill.id;
                  const isCurrentDomain =
                    pill.id !== 'all' && currentDomainId === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      className="nav-drawer-pill"
                      aria-pressed={selected}
                      data-current-domain={isCurrentDomain ? 'true' : undefined}
                      onClick={() => setDrawerDomain(pill.id)}
                    >
                      {pill.short}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <nav aria-label="主导航">
            {drawerOpen &&
              (filteredDrawerGroups.length > 0 ? (
                filteredDrawerGroups.map(({ id, label, columns }) => (
                  <section
                    className="nav-drawer-group"
                    key={id}
                    aria-labelledby={`drawer-${id}`}
                  >
                    <h3 id={`drawer-${id}`}>
                      {label}
                      {currentDomainId === id && (
                        <span className="nav-drawer-current-tag">当前域</span>
                      )}
                    </h3>
                    {columns.map((column) => (
                      <div
                        className="nav-drawer-column"
                        role="group"
                        key={column.id}
                        aria-labelledby={`drawer-${id}-${column.id}`}
                      >
                        <p
                          className="nav-column-title"
                          id={`drawer-${id}-${column.id}`}
                        >
                          {column.label}
                        </p>
                        {renderLinks(column.links, true)}
                      </div>
                    ))}
                  </section>
                ))
              ) : (
                <p className="nav-drawer-empty" role="status">
                  没有匹配的导航页面。
                </p>
              ))}
          </nav>
        </div>
      </dialog>
    </header>
  );
}
