import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { hasAdminProduct } from '../../api/adminWeb';
import { OperationError } from '../../domain/operations';
import type { MarketInstrument } from '../../domain/market/marketData';
import { useAuthorizedMarket } from './MarketSession';
import { routeRegistry } from './registry';
import './instrument-search.css';

type Choose = (id: string) => void;
const product = 'restricted_market_data';

export function InstrumentSearch({ replay }: { replay: boolean }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const location = useLocation();
  const navigate = useNavigate();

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

  const choose: Choose = (id) => {
    const current = new URLSearchParams(location.search);
    const query = new URLSearchParams({ instrument: id });
    if (replay) query.set('market', 'replay');
    if (current.get('research') === 'replay') query.set('research', 'replay');
    close(false);
    void navigate(`${routeRegistry.dashboard.path}?${query}#market-chart`);
  };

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
            {replay ? (
              <ReplayItems choose={choose} />
            ) : (
              <ProtectedItems choose={choose} />
            )}
          </div>
        </dialog>
      )}
    </>
  );
}

function ReplayItems({ choose }: { choose: Choose }) {
  const replay = useQuery({
    queryKey: ['market', 'symbol-search', 'replay'],
    networkMode: 'always',
    queryFn: async () =>
      (await import('../../features/market/fixtureAdapter')).fixtureAdapter
        .instruments,
  });
  if (replay.isError) return <p role="alert">合成标的目录暂不可用。</p>;
  if (!replay.data) return <p role="status">正在读取合成标的目录…</p>;
  return (
    <SearchItems
      instruments={replay.data.filter(({ kind }) => kind !== 'diagnostic')}
      choose={choose}
    />
  );
}

function ProtectedItems({ choose }: { choose: Choose }) {
  const access = useQuery({
    queryKey: ['u4-access', product],
    queryFn: ({ signal }) => hasAdminProduct(product, signal),
    staleTime: 0,
    refetchInterval: 30_000,
  });
  if (access.isPending) return <p role="status">正在核对行情权限…</p>;
  if (access.isError)
    return (
      <p role="alert">
        {access.error instanceof OperationError &&
        access.error.code === 'forbidden'
          ? '当前会话无权搜索行情标的。'
          : '行情权限暂时无法核对。'}
      </p>
    );
  if (!access.data) return <p>当前会话无权搜索行情标的。</p>;
  return <LiveItems choose={choose} />;
}

function LiveItems({ choose }: { choose: Choose }) {
  const adapter = useAuthorizedMarket();
  const state = adapter.web?.catalog;
  if (state === 'loading') return <p role="status">正在读取已授权行情目录…</p>;
  if (state === 'denied') return <p role="alert">当前会话无权搜索行情标的。</p>;
  if (state !== 'ready') return <p role="alert">已授权行情目录暂不可用。</p>;
  return (
    <SearchItems
      instruments={adapter.searchInstruments ?? []}
      choose={choose}
    />
  );
}

function SearchItems({
  instruments,
  choose,
}: {
  instruments: readonly MarketInstrument[];
  choose: Choose;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const normalized = query.trim().toLowerCase();
  const results = instruments
    .filter(({ id, name, product }) =>
      `${id} ${name} ${product}`.toLowerCase().includes(normalized),
    )
    .sort(
      (a, b) =>
        Number(b.id.toLowerCase().startsWith(normalized)) -
        Number(a.id.toLowerCase().startsWith(normalized)),
    )
    .slice(0, 30);
  const selected = Math.min(active, results.length - 1);
  const optionId = (index: number) => `${id}-${index}`;
  useEffect(() => input.current?.focus(), []);

  return (
    <>
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-label="标的代码、名称或类别"
        aria-expanded={results.length > 0}
        aria-controls={id}
        aria-autocomplete="list"
        aria-activedescendant={selected >= 0 ? optionId(selected) : undefined}
        placeholder="标的代码、名称或类别"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          if (!results.length || event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            choose(results[selected].id);
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            const next = (selected + step + results.length) % results.length;
            setActive(next);
            document
              .getElementById(optionId(next))
              ?.scrollIntoView?.({ block: 'nearest' });
          }
        }}
      />
      <ul
        id={id}
        role="listbox"
        aria-label="已授权行情标的"
        hidden={!results.length}
      >
        {results.map((entry, index) => (
          <li
            key={entry.id}
            id={optionId(index)}
            role="option"
            aria-selected={selected === index}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(entry.id)}
          >
            <strong>{entry.id}</strong>
            <span>
              {entry.name} · {entry.product}
            </span>
          </li>
        ))}
      </ul>
      {!results.length && (
        <p role="status">
          {instruments.length ? '没有匹配的行情标的。' : '暂无已授权行情标的。'}
        </p>
      )}
    </>
  );
}
