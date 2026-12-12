import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, matchPath, useLocation } from 'react-router-dom';

import { navigationGroups, routeRegistry, terminalHref } from './registry';

export function TerminalNavigation({ actions }: { actions?: ReactNode }) {
  const location = useLocation();
  const [open, setOpen] = useState<{
    id: string;
    pinned: boolean;
    locationKey: string;
  } | null>(null);
  const nav = useRef<HTMLElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const active = open?.locationKey === location.key ? open : null;

  useEffect(() => {
    // History navigation can change the page without clicking any menu link.
    setOpen(null);
    if (drawer.current?.open) drawer.current.close();
  }, [location.key]);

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

  function renderLinks(
    links: (typeof navigationGroups)[number]['links'],
    mobile = false,
  ) {
    return links.map(({ path, label, end }) => (
      <NavLink
        key={path}
        to={terminalHref(path, location.search)}
        end={end}
        className={({ isActive }) =>
          isActive ? 'nav-link current' : 'nav-link'
        }
        onClick={() => {
          if (mobile) drawer.current?.close();
          setOpen(null);
        }}
      >
        {label}
      </NavLink>
    ));
  }

  return (
    <header className="masthead">
      <div className="masthead-inner">
        <Link
          to={terminalHref(routeRegistry.dashboard.path, location.search)}
          className="brand"
          aria-label="Fertile 工作台首页"
        >
          <span className="brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span lang="en">Fertile</span>
        </Link>
        <nav aria-label="主导航" className="navigation" ref={nav}>
          {navigationGroups.map(({ id, label, links }) => {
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
                >
                  {label}
                  <span className="nav-arrow" aria-hidden="true" />
                </button>
                <div
                  className="nav-group-links"
                  id={`navigation-${id}`}
                  hidden={!expanded}
                >
                  {expanded && renderLinks(links)}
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
            drawer.current?.showModal();
            setDrawerOpen(true);
          }}
        >
          <span className="nav-menu-icon" aria-hidden="true" />
          菜单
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
          <nav aria-label="主导航">
            {drawerOpen &&
              navigationGroups.map(({ id, label, links }) => (
                <section
                  className="nav-drawer-group"
                  key={id}
                  aria-labelledby={`drawer-${id}`}
                >
                  <h3 id={`drawer-${id}`}>{label}</h3>
                  {renderLinks(links, true)}
                </section>
              ))}
          </nav>
        </div>
      </dialog>
    </header>
  );
}
