import { useQuery } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAdminProduct } from '../../hooks/useAdminProduct';
import { OperationError } from '../../domain/operations';
import type { MarketInstrument } from '../../domain/market/marketData';
import { isOptionRoot, validMarketRoot } from '../../domain/market/reference';
import { useSearchMarket } from './MarketSession';
import { navigationGroups, routeRegistry, terminalHref } from './registry';
import { instrumentHref } from './symbolNavigation';
import './instrument-search.css';

type Choose = (
  destination:
    | 'chart'
    | 'flow'
    | 'interest'
    | 'screen'
    | 'radar'
    | 'heatmap'
    | 'gaps',
  instrument?: string,
) => void;
const product = 'restricted_market_data';
/** Text commands surfaced as chips; a trailing space invites a symbol. */
const quickCommands = [
  { command: 'screen', label: '因子排行' },
  { command: 'radar ', label: '市场雷达' },
  { command: 'gaps ', label: '分钟覆盖' },
  { command: 'heatmap ', label: '期权热力图' },
  { command: 'oi ', label: '0DTE 持仓量' },
] as const;

type QuickRoute = {
  path: string;
  label: string;
  domain: string;
  keywords: string;
  liveOnly?: boolean;
};

const workspaceQuickRoutes: readonly QuickRoute[] = [
  ...navigationGroups.flatMap((group) =>
    group.links
      .filter((link) => !link.path.startsWith('/blog'))
      .map((link) => ({
        path: link.path,
        label: link.label,
        domain: group.label,
        keywords:
          `${group.label} ${link.label} ${link.hint} ${link.path}`.toLowerCase(),
      })),
  ),
  {
    path: '/strategies?library=lab',
    label: '策略实验室',
    domain: '量化研究与回测',
    keywords: '策略实验室 strategy lab 调参 研究轮次 反馈 执行',
    liveOnly: true,
  },
  {
    path: '/strategies?library=studies',
    label: '研究计划与算力',
    domain: '量化研究与回测',
    keywords: '分布式研究计划 study plans colab drive v4 算力',
    liveOnly: true,
  },
];

export function InstrumentSearch({ replay }: { replay: boolean }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    setOpen(false);
  }, [location.key]);

  const show = useCallback(() => {
    opener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : trigger.current;
    setOpen(true);
  }, []);

  function close(restoreFocus = true) {
    dialog.current?.close();
    setOpen(false);
    if (restoreFocus) (opener.current ?? trigger.current)?.focus();
  }

  useEffect(() => {
    const node = dialog.current;
    if (open && node && !node.open) {
      node.showModal();
      node.querySelector('input')?.focus();
    }
    function shortcut(event: KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        event.key.toLowerCase() === 'k' &&
        !event.isComposing
      ) {
        event.preventDefault();
        if (!open && !event.repeat) show();
      }
    }
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [open, show]);

  const choose: Choose = (destination, instrument) => {
    close(false);
    if (
      destination === 'radar' ||
      destination === 'heatmap' ||
      destination === 'gaps'
    ) {
      const heatmap = destination === 'heatmap';
      const params = new URLSearchParams(terminalHref('', location.search));
      if (replay) params.set('market', 'replay');
      if (instrument) params.set(heatmap ? 'root' : 'symbol', instrument);
      void navigate(
        (heatmap
          ? routeRegistry.optionHeatmap.path
          : destination === 'gaps'
            ? routeRegistry.coverage.path
            : routeRegistry.radar.path) +
          (params.size ? '?' + params.toString() : ''),
      );
    } else if (destination === 'screen') {
      const params = new URLSearchParams(terminalHref('', location.search));
      params.set('view', 'screener');
      if (replay) {
        params.set('market', 'replay');
        params.set('research', 'replay');
      }
      void navigate(`${routeRegistry.factors.path}?${params}`);
    } else if (instrument) {
      void navigate(
        instrumentHref(destination, instrument, location.search, { replay }),
      );
    }
  };

  function chooseRoute(path: string) {
    close(false);
    void navigate(terminalHref(path, location.search));
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="instrument-search-trigger"
        onClick={show}
        aria-label="搜索标的"
        aria-haspopup="dialog"
        aria-keyshortcuts="Meta+K Control+K"
      >
        <span className="instrument-search-icon" aria-hidden="true" />
        <span className="instrument-search-label">搜索标的</span>{' '}
        <kbd aria-hidden="true">⌘/Ctrl K</kbd>
      </button>
      {open && (
        <dialog
          ref={dialog}
          className="instrument-search"
          aria-labelledby="instrument-search-title"
          onCancel={(event) => {
            event.preventDefault();
            close();
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) close();
          }}
        >
          <div className="instrument-search-body">
            <header>
              <h2 id="instrument-search-title">搜索行情标的</h2>
              <button type="button" onClick={() => close()}>
                关闭
              </button>
            </header>
            <SearchItems
              replay={replay}
              search={location.search}
              choose={choose}
              chooseRoute={chooseRoute}
            />
          </div>
        </dialog>
      )}
    </>
  );
}

function SearchItems({
  replay,
  search,
  choose,
  chooseRoute,
}: {
  replay: boolean;
  search: string;
  choose: Choose;
  chooseRoute: (path: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [routeActive, setRouteActive] = useState(0);
  const [routeNavigated, setRouteNavigated] = useState(false);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const routeGrid = useRef<HTMLDivElement>(null);
  const normalized = query.trim().toLowerCase();
  const screen = normalized === 'screen';
  const command = /^(radar|heatmap|gaps)(?:\s|$)/u.exec(normalized)?.[1];
  const symbol = command
    ? normalized.slice(command.length).trim().toUpperCase()
    : '';
  const direct = screen || !!command;
  const invalid =
    symbol !== '' &&
    !(command === 'heatmap' ? isOptionRoot(symbol) : validMarketRoot(symbol));
  const flow = /^flow(?:\s|$)/u.test(normalized);
  const interest = /^(?:oi|0dte)(?:\s|$)/u.test(normalized);
  const term =
    flow || interest
      ? normalized.replace(/^(?:flow|oi|0dte)\s*/u, '')
      : normalized;
  const researchReplay =
    new URLSearchParams(search).get('research') === 'replay';
  const matchedRoutes = useMemo(() => {
    const routes = workspaceQuickRoutes.filter(
      (route) => !(route.liveOnly && (replay || researchReplay)),
    );
    if (!normalized || direct || flow || interest) return routes.slice(0, 10);
    return routes
      .filter((route) => route.keywords.includes(normalized))
      .slice(0, 10);
  }, [direct, flow, interest, normalized, replay, researchReplay]);

  const fixture = useQuery({
    queryKey: ['market', 'symbol-search', 'replay'],
    enabled: replay && !direct,
    networkMode: 'always',
    queryFn: async () =>
      (
        await import('../../features/market/fixtureAdapter')
      ).fixtureAdapter.instruments.filter(({ kind }) => kind !== 'diagnostic'),
  });
  const access = useAdminProduct(product, !replay && !direct);
  const adapter = useSearchMarket(
    !direct && !replay && access.isSuccess && access.data === true,
  );
  const catalog = adapter?.web?.catalog;
  const instruments: readonly MarketInstrument[] = direct
    ? []
    : replay
      ? fixture.isSuccess
        ? fixture.data
        : []
      : catalog === 'ready'
        ? (adapter?.searchInstruments ?? [])
        : [];
  const results = instruments
    .filter(({ id, name, product }) =>
      `${id} ${name} ${product}`.toLowerCase().includes(term),
    )
    .sort(
      (a, b) =>
        Number(b.id.toLowerCase().startsWith(term)) -
        Number(a.id.toLowerCase().startsWith(term)),
    )
    .slice(0, 30);
  const count = invalid ? 0 : direct ? 1 : results.length;
  const showList = direct || (replay ? fixture.isSuccess : catalog === 'ready');
  const selected = Math.min(active, count - 1);
  const selectedRoute =
    matchedRoutes.length > 0
      ? Math.min(routeActive, matchedRoutes.length - 1)
      : -1;
  const routeHighlightActive =
    count === 0 && !invalid && (Boolean(normalized) || routeNavigated);
  const optionId = (index: number) => `${id}-${index}`;
  let status: string | undefined;
  let failed = false;
  if (invalid) status = `请在 ${command} 后输入单个有效标的代码。`;
  if (!direct) {
    if (replay && fixture.isError) {
      status = '合成标的目录暂不可用。';
      failed = true;
    } else if (replay && fixture.isPending) status = '正在读取合成标的目录…';
    else if (!replay) {
      if (access.offline) status = '网络离线，等待重新核对行情权限。';
      else if (access.isPending) status = '正在核对行情权限…';
      else if (access.isError) {
        status =
          access.error instanceof OperationError &&
          access.error.code === 'forbidden'
            ? '当前会话无权搜索行情标的。'
            : '行情权限暂时无法核对。';
        failed = true;
      } else if (!access.data || catalog === 'denied')
        status = '当前会话无权搜索行情标的。';
      else if (catalog === 'loading' || !catalog)
        status = '正在读取已授权行情目录…';
      else if (catalog !== 'ready') {
        status = '已授权行情目录暂不可用。';
        failed = true;
      }
    }
    if (!status && !results.length)
      status = instruments.length
        ? '没有匹配的行情标的。'
        : '暂无已授权行情标的。';
  }
  useEffect(() => input.current?.focus(), []);

  function select(index: number) {
    if (command && !invalid)
      choose(
        command === 'radar' ? 'radar' : command === 'gaps' ? 'gaps' : 'heatmap',
        symbol,
      );
    else if (screen) choose('screen');
    else if (results[index])
      choose(
        flow ? 'flow' : interest ? 'interest' : 'chart',
        results[index].id,
      );
  }

  return (
    <>
      <input
        ref={input}
        type="search"
        role={showList ? 'combobox' : undefined}
        aria-label={showList ? '标的代码、名称或类别' : '命令'}
        aria-expanded={showList ? count > 0 : undefined}
        aria-controls={showList ? id : undefined}
        aria-autocomplete={showList ? 'list' : undefined}
        aria-activedescendant={selected >= 0 ? optionId(selected) : undefined}
        placeholder={
          showList
            ? '标的代码、名称、类别或工作台页面…'
            : '输入 screen 打开排行，或筛选下方工作台页面…'
        }
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
          setRouteActive(0);
          setRouteNavigated(false);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (!count) {
            if (
              (event.key === 'ArrowDown' || event.key === 'ArrowUp') &&
              !invalid &&
              matchedRoutes.length > 0
            ) {
              event.preventDefault();
              const step = event.key === 'ArrowDown' ? 1 : -1;
              const next = !routeHighlightActive
                ? event.key === 'ArrowDown'
                  ? 0
                  : matchedRoutes.length - 1
                : (selectedRoute + step + matchedRoutes.length) %
                  matchedRoutes.length;
              setRouteActive(next);
              setRouteNavigated(true);
              routeGrid.current
                ?.querySelectorAll<HTMLElement>('.instrument-route-chip')
                ?.[next]?.scrollIntoView?.({ block: 'nearest' });
              return;
            }
            if (
              event.key === 'Enter' &&
              routeHighlightActive &&
              selectedRoute >= 0
            ) {
              event.preventDefault();
              chooseRoute(matchedRoutes[selectedRoute].path);
            }
            return;
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            select(selected);
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            const next = (selected + step + count) % count;
            setActive(next);
            document
              .getElementById(optionId(next))
              ?.scrollIntoView?.({ block: 'nearest' });
          }
        }}
      />
      <div
        className="instrument-quick-commands"
        role="group"
        aria-label="快捷命令"
      >
        {quickCommands.map(({ command, label }) => (
          <button
            key={command}
            type="button"
            aria-label={`快捷命令 ${label}`}
            aria-pressed={normalized.split(/\s/u)[0] === command.trim()}
            onClick={() => {
              setQuery(command);
              setActive(0);
              setRouteActive(0);
              setRouteNavigated(false);
              input.current?.focus();
            }}
          >
            <code aria-hidden="true">{command.trim()}</code>
            <span aria-hidden="true">{label}</span>
          </button>
        ))}
      </div>
      <p className="instrument-command-hint">
        输入 <kbd>oi SPY</kbd> 查看 0DTE 持仓量，<kbd>flow SPY</kbd>{' '}
        查看期权流水，<kbd>heatmap SPY</kbd> 查看期权热力图，
        <kbd>gaps SPY</kbd> 查分钟覆盖，<kbd>radar</kbd> 打开市场雷达，或{' '}
        <kbd>screen</kbd> 打开因子排行。
      </p>
      <ul id={id} role="listbox" aria-label="已授权行情标的" hidden={!count}>
        {direct && !invalid ? (
          <li
            id={optionId(0)}
            role="option"
            aria-selected="true"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => select(0)}
          >
            <strong>
              {command
                ? (command === 'radar'
                    ? '市场雷达'
                    : command === 'gaps'
                      ? '分钟覆盖'
                      : '期权热力图') + (symbol ? ' · ' + symbol : '')
                : '因子筛选与排行'}
            </strong>
          </li>
        ) : (
          results.map((entry, index) => (
            <li
              key={entry.id}
              id={optionId(index)}
              role="option"
              aria-selected={selected === index}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(index)}
            >
              <strong>{entry.id}</strong>
              <span>
                {flow ? '期权流水 · ' : interest ? '0DTE 持仓量 · ' : ''}
                {entry.name} · {entry.product}
              </span>
            </li>
          ))
        )}
      </ul>
      {status && <p role={failed ? 'alert' : 'status'}>{status}</p>}
      {matchedRoutes.length > 0 && (
        <nav className="instrument-route-jumps" aria-label="工作台页面速达">
          <p className="instrument-route-heading">
            <span>工作台与运维速达</span>
            {routeHighlightActive ? (
              <small>↑/↓ 选择 · 按 Enter 直达高亮页</small>
            ) : (
              count === 0 && <small>按 ↓ 键选择页面</small>
            )}
          </p>
          <div className="instrument-route-grid" ref={routeGrid}>
            {matchedRoutes.map((route, idx) => (
              <Link
                key={route.path}
                to={terminalHref(route.path, search)}
                className="instrument-route-chip"
                data-route-active={
                  routeHighlightActive && idx === selectedRoute
                    ? 'true'
                    : undefined
                }
                onClick={(event) => {
                  event.preventDefault();
                  chooseRoute(route.path);
                }}
              >
                <strong>{route.label}</strong>
                <span>{route.domain}</span>
              </Link>
            ))}
          </div>
        </nav>
      )}
    </>
  );
}
