import { useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  isInstrumentId,
  isReplayInstrumentId,
} from '../domain/market/watchlist';
import { SymbolActionsContext } from './symbolActions';
import './symbol-badge.css';

export function SymbolBadge({
  instrument,
  label = instrument,
  replay,
  contractId,
}: {
  instrument: string;
  label?: string;
  replay?: boolean;
  contractId?: number;
}) {
  const actions = useContext(SymbolActionsContext);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number }>();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!position) return;
    menu.current?.querySelector('button')?.focus();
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

  if (!actions || !(replay ? isReplayInstrumentId : isInstrumentId)(instrument))
    return <code>{label}</code>;
  const { href, addToWatchlist } = actions;
  const hint = { replay, contractId };

  function open() {
    const bounds = trigger.current?.getBoundingClientRect();
    if (!bounds) return;
    setMessage('');
    setPosition({
      left: Math.max(8, Math.min(bounds.left, window.innerWidth - 218)),
      top: Math.max(8, Math.min(bounds.bottom + 4, window.innerHeight - 262)),
    });
  }

  async function save() {
    if (pending) return;
    setPending(true);
    setMessage('');
    try {
      await addToWatchlist([instrument]);
      setMessage('已加入默认自选。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '暂时无法更新自选。');
    } finally {
      setPending(false);
    }
  }

  return (
    <span
      className="symbol-badge"
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        open();
      }}
    >
      <Link
        to={href('chart', instrument, hint)}
        onClick={(event) => event.stopPropagation()}
      >
        {label}
      </Link>
      <button
        ref={trigger}
        type="button"
        aria-label={`${label} 快捷操作`}
        aria-expanded={!!position}
        aria-controls={position ? id : undefined}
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
            className="symbol-menu"
            style={position}
            aria-label={`${label} 快捷操作`}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              disabled={pending}
              onClick={() => void save()}
            >
              加入默认自选
            </button>
            {(
              [
                ['flow', '查看期权流水'],
                ['exposure', '查看 GEX 敞口'],
                ['interest', '查看 0DTE 持仓量'],
                ['backtest', '准备回测'],
              ] as const
            ).map(([destination, text]) => (
              <Link
                key={destination}
                to={href(destination, instrument, hint)}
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
