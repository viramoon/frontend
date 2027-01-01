import { useState, type FormEvent } from 'react';
import { isOptionRoot } from '../../domain/market/reference';
import { useSnapshotExpired } from '../../hooks/useSnapshotExpired';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  marketReadSignal,
  privateOptions,
  requestStatus,
} from '../../api/adminWeb';
import { marketRadar } from '../../api/generated/sdk.gen';
import { CausalLineageBar } from '../../components/CausalLineageBar';
import { DataBadges } from '../../components/TerminalStates';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import { ReadState } from './Common';
import { Snapshot } from './Snapshot';
import { Scanner } from './Scanner';
import { Candidates } from './Candidates';
import { Tape } from './Tape';
import { Signals, Review } from './Events';
import { Interest } from './Interest';
import {
  pageSize,
  seed,
  validRoot,
  views,
  type View,
  type RadarSelection,
  type RadarLink,
  type RadarQuery,
} from './model';
import './radar.css';
import './scanner.css';

function terminalHref(path: string, search: string) {
  const [pathname, query] = path.split('?', 2);
  const replay = new URLSearchParams(query);
  for (const [key, value] of extractReplayParams(search)) {
    replay.set(key, value);
  }
  return replay.size ? `${pathname}?${replay}` : path;
}

type Props = {
  selection: RadarSelection;
  link: RadarLink;
  replay: boolean;
  receipts: (symbol?: string) => string;
  heatmap?: (root?: string) => string;
  coverage?: string;
};

export function RadarPanel(props: Props) {
  const { selection, link, replay, receipts } = props;
  const { search } = useLocation();
  const view = selection.view ?? 'pool';
  // No private response, cursor or quote is stored in browser history.
  const [auto, setAuto] = useState(true);
  const [paging, setPaging] = useState({ key: '', history: [] as string[] });
  return (
    <section
      className="rd"
      aria-labelledby="radar-title"
      data-fixture-seed={replay ? seed : undefined}
    >
      <header className="rd-between">
        <div className="rd-inline">
          <svg
            className="rd-mark"
            aria-hidden="true"
            viewBox="0 0 36 36"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <circle cx="18" cy="18" r="15" />
            <circle cx="18" cy="18" r="9" opacity=".65" />
            <path d="M18 18 30 9M3 18h30M18 3v30" opacity=".55" />
            <path d="M18 18 30 9" />
            <g fill="currentColor">
              <circle cx="18" cy="18" r="1.7" />
              <circle cx="25" cy="13" r="2" />
              <circle cx="11" cy="23" r="1.2" />
            </g>
          </svg>
          <h1 id="radar-title">市场雷达</h1>
          {replay && <DataBadges fixture replay />}
        </div>
        <div className="rd-inline">
          {props.coverage && (
            <Link className="rd-back" to={props.coverage}>
              分钟覆盖 ↗
            </Link>
          )}
          {props.heatmap && (
            <Link
              className="rd-back"
              to={props.heatmap(selection.interest?.root ?? selection.symbol)}
            >
              期权热力图 ↗
            </Link>
          )}
          {replay ? (
            (!selection.symbol || isOptionRoot(selection.symbol)) && (
              <Link className="rd-back" to={receipts(selection.symbol)}>
                IBKR 持仓量时间轴 ↗
              </Link>
            )
          ) : (
            <Link className="rd-back" to={link({ scope: 'expiring' })}>
              聚焦 0DTE ↗
            </Link>
          )}
        </div>
      </header>
      <CausalLineageBar
        ariaLabel="数据采集供给链"
        chainName="数据采集供给链"
        upstream={{
          stageLabel: '上游输入 / 来源',
          title: 'IBKR 行情线 · ThetaData 逐笔',
          to: terminalHref('/settings/integrations', search),
          links: [
            { label: '系统源水位 ↗', to: terminalHref('/system', search) },
          ],
        }}
        focus={{
          stageLabel: '当前聚焦对象',
          title: `市场雷达 · ${views[view]}`,
          detail: selection.symbol ?? selection.interest?.root ?? '全池观测',
        }}
        downstream={{
          stageLabel: '下游消费 / 去向',
          title: '分钟空洞与期权微观分析',
          to: props.coverage ?? terminalHref('/market/coverage', search),
          links: [
            { label: '活动告警 ↗', to: terminalHref('/alerts', search) },
            ...(props.heatmap
              ? [
                  {
                    label: '期权热力图 ↗',
                    to: props.heatmap(
                      selection.interest?.root ?? selection.symbol,
                    ),
                  },
                ]
              : []),
          ],
        }}
      />
      <nav
        className="rd-tabs"
        aria-label="市场雷达视图"
        onKeyDown={(event) => {
          const tabs = Array.from(
            event.currentTarget.querySelectorAll<HTMLAnchorElement>('a'),
          );
          if (!tabs.length) return;
          const current = tabs.findIndex(
            (tab) => tab === event.currentTarget.ownerDocument.activeElement,
          );
          if (current < 0) return;
          const nextIndex: Record<string, number> = {
            ArrowLeft: (current + tabs.length - 1) % tabs.length,
            ArrowRight: (current + 1) % tabs.length,
            Home: 0,
            End: tabs.length - 1,
          };
          const target = nextIndex[event.key];
          if (target === undefined) return;
          event.preventDefault();
          tabs[target]?.focus();
        }}
      >
        {(Object.keys(views) as View[]).map((v) => (
          <Link
            key={v}
            to={link(
              v === view
                ? selection
                : {
                    view: v,
                    symbol:
                      v === 'oi' ||
                      (v === 'tape' &&
                        selection.symbol &&
                        !isOptionRoot(selection.symbol))
                        ? undefined
                        : selection.symbol,
                  },
            )}
            aria-current={v === view ? 'page' : undefined}
          >
            {views[v]}
          </Link>
        ))}
      </nav>
      {view === 'oi' ? (
        <Interest replay={replay} link={link} query={selection.interest} />
      ) : (
        <Monitor
          {...props}
          auto={auto}
          setAuto={setAuto}
          paging={paging}
          setPaging={setPaging}
        />
      )}
    </section>
  );
}

function Lookup({
  link,
  selection,
}: {
  link: RadarLink;
  selection: RadarSelection;
}) {
  const [invalid, setInvalid] = useState(false);
  const navigate = useNavigate();
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const symbol = String(new FormData(e.currentTarget).get('symbol') ?? '')
      .trim()
      .toUpperCase();
    if (
      symbol &&
      !(selection.view === 'tape' ? isOptionRoot(symbol) : validRoot(symbol))
    ) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    void navigate(
      link({ ...selection, symbol: symbol || undefined, offset: 0 }),
    );
  }
  return (
    <form className="rd-search rd-inline" onSubmit={submit} role="search">
      <input
        name="symbol"
        aria-label="精确查询底层标的"
        type="search"
        defaultValue={selection.symbol}
        autoComplete="off"
        placeholder="底层标的 · 如 SPX"
        maxLength={24}
        aria-invalid={invalid}
        onChange={() => setInvalid(false)}
      />
      <button type="submit">查询</button>
      {selection.symbol && (
        <Link to={link({ ...selection, symbol: undefined, offset: 0 })}>
          清除 {selection.symbol} ×
        </Link>
      )}
      {invalid && <small role="alert">请用字母开头的底层代码</small>}
    </form>
  );
}

type Paging = { key: string; history: string[] };
function Monitor({
  link,
  selection,
  replay,
  receipts,
  auto,
  setAuto,
  paging,
  setPaging,
}: Props & {
  auto: boolean;
  setAuto: (value: boolean) => void;
  paging: Paging;
  setPaging: (next: Paging) => void;
}) {
  const location = useLocation();
  const client = useQueryClient();
  const { view, scope, symbol, offset } = selection;
  const query: RadarQuery = {
    symbol,
    scope: scope ?? 'all',
    offset: offset ?? 0,
    limit: pageSize,
    ...(view === 'scan' && {
      focus: selection.focus ?? 'scanned',
      board: selection.board,
    }),
  };
  const active = (q: { state: { error: unknown } }) =>
    !replay &&
    auto &&
    ![400, 401, 403, 429].includes(requestStatus(q.state.error) ?? 0);
  const read = useQuery({
    queryKey: ['options-web', 'radar', replay ? 'replay' : 'live', query],
    queryFn: async ({ signal }) =>
      replay
        ? (await import('./fixture')).replayRadar(query)
        : (
            await marketRadar({
              ...privateOptions,
              query,
              signal: marketReadSignal(signal),
            })
          ).data,
    networkMode: replay ? 'always' : 'online',
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: active,
    refetchOnReconnect: active,
    refetchInterval: (q) =>
      active(q) ? (q.state.error ? 30_000 : 5_000) : false,
  });
  const page = read.isError || read.isPaused ? undefined : read.data;
  const expired = useSnapshotExpired(
    !replay && page ? read.dataUpdatedAt : undefined,
    20_000,
  );
  const ledgerKey =
    location.key + '/' + (selection.filters?.session_date ?? page?.session);
  const denied = [401, 403].includes(requestStatus(read.error) ?? 0);
  return (
    <>
      <div className="rd-between">
        <Lookup key={symbol ?? ''} link={link} selection={selection} />
        {!replay && !denied && (
          <div className="rd-inline">
            <label className="rd-check">
              <input
                type="checkbox"
                checked={auto}
                onChange={(e) => setAuto(e.target.checked)}
              />
              每 5 秒刷新
            </label>
            <button
              type="button"
              onClick={() => {
                void read.refetch();
                if (view === 'tape')
                  void client.refetchQueries({
                    queryKey: ['options-web', 'radar-alerts', 'live'],
                    type: 'active',
                  });
              }}
              disabled={read.isFetching}
            >
              刷新
            </button>
          </div>
        )}
      </div>
      {page ? (
        <>
          {!replay && (!auto || expired) && (
            <p role="status" className="rd-caution">
              {expired ? '快照已超过 20 秒。' : '自动刷新已暂停。'}
              以下状态以快照时刻为准。
            </p>
          )}
          <Snapshot
            page={page}
            link={link}
            compact={!!view && view !== 'pool'}
          />
          {view === 'scan' && (
            <Scanner selection={selection} page={page} link={link} />
          )}
          {view === 'tape' ? (
            <Tape
              key={ledgerKey}
              filters={selection.filters ?? { session_date: page.session }}
              history={paging.key === ledgerKey ? paging.history : []}
              setHistory={(history) => setPaging({ key: ledgerKey, history })}
              page={page}
              link={link}
              symbol={symbol}
              auto={auto}
              replay={replay}
            />
          ) : view === 'signals' ? (
            <Signals page={page} link={link} />
          ) : view === 'review' ? (
            <Review page={page} link={link} />
          ) : (
            <Candidates selection={selection} page={page} link={link} />
          )}
          {!replay &&
            (!symbol || isOptionRoot(symbol)) &&
            (page.ib === 'disabled' ? (
              <Link className="rd-back" to={receipts(symbol)}>
                IBKR 持仓量接收时间轴 ↗
              </Link>
            ) : (
              <small>
                IBKR 行情线正由雷达管理。日内 OI 接收轨迹需独立的 OPRA
                采集模式。
              </small>
            ))}
          <footer className="rd-foot">
            <span>
              所有时刻均为美东时间 · 汇总覆盖全池，标的查询只筛选明细。
            </span>
            <span>
              {page.access.map((p) => p.source + '/' + p.product).join(' · ')}
            </span>
          </footer>
        </>
      ) : (
        <ReadState error={read.error} offline={read.isPaused} />
      )}
    </>
  );
}
