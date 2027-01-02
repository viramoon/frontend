import {
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Link, useInRouterContext, useLocation } from 'react-router-dom';
import {
  buildSymbolDestinationHref,
  type SymbolDestination,
} from '../domain/market/symbolNavigation';
import {
  extractTickerRoot,
  isInstrumentId,
  isNavigableSymbol,
  isReplayInstrumentId,
  resolveCanonicalInstrument,
} from '../domain/market/watchlist';
import { futureExpiry, marketStatistic } from '../domain/market/reference';
import { formatUserFacingError } from '../domain/userFacingErrors';
import { SymbolActionsContext } from './symbolActions';
import './symbol-badge.css';

const symbolMenuActions: readonly [
  destination: SymbolDestination,
  text: string,
  ariaLabel?: string,
][] = [
  ['chart', 'K 线主面板'],
  ['trading', '交易盯盘'],
  ['radar', '市场雷达'],
  ['coverage', '分钟空洞图'],
  ['flow', '期权流水'],
  ['exposure', 'GEX 敞口'],
  ['heatmap', '期权热力图'],
  ['interest', '0DTE 持仓对比'],
  ['backtest', '配置策略回测', '准备回测'],
  ['review', '写入复盘日志'],
];

export type SymbolBadgeProps = {
  instrument: string;
  label?: string;
  replay?: boolean;
  contractId?: number;
  menuOnly?: boolean;
  primaryHref?: string;
  primaryTitle?: string;
  onPrimaryClick?: () => void;
};

export function SymbolBadge(props: SymbolBadgeProps) {
  const inRouter = useInRouterContext();
  if (!inRouter) {
    return props.menuOnly ? null : (
      <code>{props.label ?? props.instrument}</code>
    );
  }
  return <RouterSymbolBadge {...props} />;
}

function RouterSymbolBadge({
  instrument,
  label = instrument,
  replay,
  contractId,
  menuOnly = false,
  primaryHref,
  primaryTitle,
  onPrimaryClick,
}: SymbolBadgeProps) {
  const actions = useContext(SymbolActionsContext);
  const location = useLocation();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number }>();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!position) return;
    const firstItem = menu.current?.querySelector<HTMLElement>(
      'button:not(:disabled), a[href]',
    );
    firstItem?.focus();
    const close = () => setPosition(undefined);
    const dismiss = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !menu.current?.contains(event.target) &&
        !trigger.current?.contains(event.target)
      )
        close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close();
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [position]);

  const effectiveReplay = Boolean(
    replay || new URLSearchParams(location.search).get('market') === 'replay',
  );
  if (!isNavigableSymbol(instrument, effectiveReplay)) {
    return menuOnly ? null : <code>{label}</code>;
  }

  const root = extractTickerRoot(instrument);
  const reference = futureExpiry(root) || marketStatistic(root);
  const bareReference = reference && !isInstrumentId(instrument);
  const destinations = reference
    ? symbolMenuActions.filter(
        ([destination]) =>
          !['flow', 'interest', 'heatmap', 'exposure'].includes(destination) &&
          (!bareReference ||
            ['radar', 'coverage', 'review'].includes(destination)),
      )
    : symbolMenuActions;
  const hint = { replay: effectiveReplay, contractId };
  const href = (destination: SymbolDestination) =>
    actions
      ? actions.href(destination, instrument, hint)
      : buildSymbolDestinationHref(
          destination,
          instrument,
          location.search,
          hint,
        );

  const resolvedWatchlistId = resolveCanonicalInstrument(
    instrument,
    effectiveReplay,
  );
  const canWatchlist =
    actions !== null &&
    (effectiveReplay
      ? isReplayInstrumentId(resolvedWatchlistId)
      : isInstrumentId(resolvedWatchlistId));

  function open() {
    const bounds = trigger.current?.getBoundingClientRect();
    if (!bounds) return;
    setMessage('');
    setPosition({
      left: Math.max(8, Math.min(bounds.left, window.innerWidth - 236)),
      top: Math.max(8, Math.min(bounds.bottom + 4, window.innerHeight - 380)),
    });
  }

  async function save() {
    if (pending || !actions || !canWatchlist) return;
    setPending(true);
    setMessage('');
    try {
      const notice = await actions.addToWatchlist([resolvedWatchlistId]);
      setMessage(notice || '已加入默认自选。');
    } catch (error) {
      setMessage(
        formatUserFacingError(error, {
          fallback: '暂时无法更新自选，请稍后重试。',
        }),
      );
    } finally {
      setPending(false);
    }
  }

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return;
    }
    const items = Array.from(
      menu.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href]',
      ) ?? [],
    );
    if (!items.length) return;
    event.preventDefault();
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'Home') {
      items[0]?.focus();
    } else if (event.key === 'End') {
      items[items.length - 1]?.focus();
    } else if (event.key === 'ArrowDown') {
      const next = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
      items[next]?.focus();
    } else {
      const prev =
        currentIndex <= 0
          ? items.length - 1
          : (currentIndex - 1) % items.length;
      items[prev]?.focus();
    }
  }

  return (
    <span
      className={
        menuOnly ? 'symbol-badge symbol-badge--menu-only' : 'symbol-badge'
      }
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        open();
      }}
    >
      {!menuOnly &&
        (onPrimaryClick ? (
          <button
            type="button"
            className="symbol-badge-primary"
            title={primaryTitle}
            onClick={(event) => {
              event.stopPropagation();
              onPrimaryClick();
            }}
          >
            {label}
          </button>
        ) : (
          <Link
            to={primaryHref ?? href(bareReference ? 'coverage' : 'chart')}
            title={primaryTitle}
            onClick={(event) => event.stopPropagation()}
          >
            {label}
          </Link>
        ))}
      <button
        ref={trigger}
        type="button"
        className="symbol-badge-trigger"
        aria-label={`${label} 快捷操作`}
        aria-expanded={!!position}
        aria-controls={position ? id : undefined}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            event.stopPropagation();
            if (!position) open();
            else {
              menu.current
                ?.querySelector<HTMLElement>('button:not(:disabled), a[href]')
                ?.focus();
            }
          }
        }}
        onClick={(event) => {
          event.stopPropagation();
          if (position) setPosition(undefined);
          else open();
        }}
      >
        <span aria-hidden="true">⋯</span>
      </button>
      {position &&
        createPortal(
          <div
            ref={menu}
            id={id}
            role="group"
            className="symbol-menu"
            style={position}
            aria-label={`${label} 快捷操作`}
            onKeyDown={handleMenuKeyDown}
            onClick={(event) => event.stopPropagation()}
          >
            {actions && !bareReference && (
              <button
                type="button"
                disabled={pending || !canWatchlist}
                title={
                  canWatchlist
                    ? undefined
                    : '该裸代码缺少场所映射，暂无法直接加入自选'
                }
                onClick={() => void save()}
              >
                加入默认自选
              </button>
            )}
            {destinations.map(([destination, text, ariaLabel]) => (
              <Link
                key={destination}
                to={href(destination)}
                aria-label={ariaLabel}
                onClick={() => setPosition(undefined)}
              >
                {text}
              </Link>
            ))}
            {message && <span role="status">{message}</span>}
          </div>,
          document.body,
        )}
    </span>
  );
}
