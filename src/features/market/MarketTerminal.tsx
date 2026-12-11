import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { MarketChart } from '../../components/MarketChart';
import { DataClassLabel } from '../../components/PanelDataClass';
import type { ChartTimeEvent } from '../../domain/market/chart';
import type { DetailDateRange } from '../../domain/market/detailRange';
import { DataBadges, DataState } from '../../components/TerminalStates';
import { useMarketDepth, WebSubscriptionBudget } from './MarketDepth';
import { Change, MarketQuotes, TradePrints, Unavailable } from './MarketQuotes';
import { MarketTick } from './MarketTick';
import { useBacktestMarkers, usePublishedHistory } from './marketChartOptions';
import {
  cryptoMarkets,
  hasReading,
  periods,
  watchlistGroups,
  type CryptoMarket,
  type MarketDataAdapter,
  type MarketInstrument,
  type MarketReading,
  type WatchlistGroup,
  type WatchlistGroupRead,
} from '../../domain/market/marketData';
import {
  readPreferences,
  writePreferences,
  type MarketPreferences,
} from './marketPreferences';
import './market.css';

const drawerLabels = { watchlist: '自选与搜索', quote: '报价与深度' };
type Drawer = keyof typeof drawerLabels;

function Watchlist({
  instruments,
  prefs,
  query,
  saveDisabled,
  group,
  readQuote,
  onQueryChange,
  onSelect,
  onPreferencesChange,
}: {
  instruments: readonly MarketInstrument[];
  prefs: MarketPreferences;
  query: string;
  saveDisabled: boolean;
  group:
    | {
        id: WatchlistGroup;
        status?: WatchlistGroupRead['state'];
        change: (id: WatchlistGroup) => void;
        retry: () => void;
        message?: string;
      }
    | undefined;
  readQuote: (instrument: MarketInstrument) => MarketReading;
  onQueryChange: (query: string) => void;
  onSelect: (id: string) => void;
  onPreferencesChange: (changes: Partial<MarketPreferences>) => void;
}) {
  const searchId = useId();
  const search = query.trim().toLowerCase();
  const matches = instruments.filter(
    ({ id, name, product }) =>
      (!prefs.onlySaved || prefs.saved.includes(id)) &&
      `${id} ${name} ${product}`.toLowerCase().includes(search),
  );
  const isSaved = prefs.saved.includes(prefs.selected);
  const full = prefs.saved.length >= 64 && !isSaved;
  const editable = instruments.some(
    ({ id, kind }) => id === prefs.selected && kind !== 'diagnostic',
  );
  return (
    <div className="market-watchlist-content">
      <h2>自选</h2>
      <DataClassLabel kind="price-volume" />
      {group && (
        <label className="market-field-label market-watchlist-group">
          自选分组
          <select
            value={group.id}
            onChange={(event) =>
              group.change(event.currentTarget.value as WatchlistGroup)
            }
          >
            {watchlistGroups.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label htmlFor={searchId} className="market-field-label">
        搜索自选标的
      </label>
      <input
        id={searchId}
        type="search"
        placeholder="代码、名称或类别"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
      />
      <div className="market-watchlist-actions">
        <label className="market-field-label">
          <input
            type="checkbox"
            checked={prefs.onlySaved}
            onChange={(event) =>
              onPreferencesChange({ onlySaved: event.target.checked })
            }
          />
          仅看已保存
        </label>
        {editable && (
          <button
            type="button"
            className="market-control"
            disabled={saveDisabled || full}
            onClick={() =>
              onPreferencesChange({
                saved: isSaved
                  ? prefs.saved.filter((id) => id !== prefs.selected)
                  : [...prefs.saved, prefs.selected],
              })
            }
          >
            {group && group.id !== 'default'
              ? isSaved
                ? '移出当前组'
                : '加入当前组'
              : isSaved
                ? '移出自选'
                : '保存到自选'}
          </button>
        )}
      </div>
      {full && <p className="market-quote-label">每组最多保存 64 个标的。</p>}
      {group?.message && <p role="status">{group.message}</p>}
      {group?.status === 'loading' ? (
        <DataState kind="loading" title="正在读取自选分组" />
      ) : group?.status === 'denied' ? (
        <DataState kind="denied" title="当前会话无权读取该分组" />
      ) : group?.status === 'unavailable' ? (
        <>
          <p role="status">自选分组暂不可用。</p>
          <button
            type="button"
            className="market-control"
            onClick={group.retry}
          >
            重读自选分组
          </button>
        </>
      ) : matches.length === 0 ? (
        <DataState
          kind="empty"
          title={
            group &&
            group.id !== 'default' &&
            prefs.onlySaved &&
            !prefs.saved.length
              ? '此分组暂无已保存标的'
              : '没有匹配的标的'
          }
        />
      ) : (
        <ul className="market-instruments">
          {matches.map((instrument) => {
            const { id, product } = instrument;
            const reading = readQuote(instrument);
            return (
              <li key={id}>
                <button
                  type="button"
                  aria-pressed={id === prefs.selected}
                  onClick={() => onSelect(id)}
                >
                  <span className="market-instrument-name">
                    <strong>{id === 'SPY.ARCA' ? 'SPY · Arca' : id}</strong>
                    <span>{product}</span>
                  </span>
                  <span className="market-instrument-price">
                    {hasReading(reading) ? (
                      <>
                        <span>
                          {reading.quote?.price ??
                            (reading.quote ? '已观测报价' : '暂无报价')}
                        </span>
                        {reading.availability === 'stale' ? (
                          <span className="market-stale-label">陈旧</span>
                        ) : (
                          reading.quote && <Change quote={reading.quote} />
                        )}
                      </>
                    ) : (
                      <span>
                        {
                          {
                            denied: '无权',
                            empty: '无数据',
                            loading: '加载中',
                            unavailable: '暂不可用',
                            disabled_by_profile: '配置已关闭',
                            region_restricted: '区域限制',
                          }[reading.availability]
                        }
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function MarketTerminal({
  adapter: defaultAdapter,
  binanceDemoAdapter,
  trading = false,
  instrument,
  clearInstrument,
  calendarEvents,
}: {
  adapter: MarketDataAdapter;
  binanceDemoAdapter?: MarketDataAdapter;
  trading?: boolean;
  instrument?: string;
  clearInstrument?: () => void;
  calendarEvents?: (instrument: string) => readonly ChartTimeEvent[];
}) {
  const [binanceDemo, setBinanceDemo] = useState(false);
  const adapter =
    binanceDemo && binanceDemoAdapter ? binanceDemoAdapter : defaultAdapter;
  useSyncExternalStore(adapter.subscribe, adapter.revision);
  const [localPrefs, setPreferences] = useState(() =>
    readPreferences(adapter.instruments),
  );
  const [indicatorId, setIndicatorId] = useState('');
  const [technical, showTechnical] = useState(false);
  const [compare, showComparison] = useState(false);
  const [jobInput, setJobInput] = useState('');
  const [jobId, setJobId] = useState('');
  const [query, setQuery] = useState('');
  const [groupId, setGroupId] = useState<WatchlistGroup>('default');
  const [detailRange, setDetailRange] = useState<DetailDateRange>({
    start: '',
    end: '',
  });
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const chartPanel = useRef<HTMLElement>(null);
  const dialogId = useId();
  const detailsId = useId();
  const web = adapter.web;
  const named = groupId === 'default' ? undefined : groupId;
  const namedReading = web && named ? web.group?.(named) : undefined;
  const saved = web
    ? named
      ? namedReading?.state === 'ready'
        ? namedReading.instruments
        : undefined
      : web.saved
    : named
      ? (localPrefs.replayGroups[named] ?? [])
      : localPrefs.saved;
  const prefs = {
    ...localPrefs,
    selected: instrument ?? localPrefs.selected,
    saved: [...(saved ?? [])],
  };

  const selected =
    instrument !== undefined
      ? (
          adapter.searchInstruments ??
          adapter.instruments.filter(({ kind }) => kind !== 'diagnostic')
        ).find(({ id }) => id === instrument)
      : (adapter.instruments.find(({ id }) => id === prefs.selected) ??
        adapter.instruments[0]);
  const requestId = selected?.id ?? '';
  const cryptoMarket =
    selected?.kind === 'crypto' ? prefs.cryptoMarket : 'hyperliquid-perp';
  const request = { id: requestId, cryptoMarket };
  const reading = adapter.read(request);
  const quoted = hasReading(reading) ? reading : undefined;
  const quote = quoted?.quote;
  const compactPrice = quote?.price ?? quote?.bid?.price ?? quote?.ask?.price;
  const compactQuoteLabel =
    quote?.price !== undefined ? '最新报价' : quote?.bid ? '最优买' : '最优卖';
  const compactQuoteFreshness =
    quoted?.availability === 'stale'
      ? ' · 陈旧'
      : quoted?.freshnessUnknown
        ? ' · 时效未知'
        : '';
  const unavailable = hasReading(reading) ? undefined : reading.availability;
  const primaryHistory =
    quoted && !trading ? adapter.history(request, prefs.period) : undefined;
  const published = usePublishedHistory(
    adapter,
    requestId,
    cryptoMarket,
    prefs.period,
    !trading && !!quoted && technical,
    true,
  );
  const history = published?.history ?? primaryHistory;
  const benchmark = adapter.instruments.find(
    ({ id }) => id === 'SPY.ARCA' && id !== requestId,
  );
  const benchmarkEnabled = !trading && compare && !!quoted && !!benchmark;
  const benchmarkResult = usePublishedHistory(
    adapter,
    benchmark?.id ?? '',
    'hyperliquid-perp',
    prefs.period,
    benchmarkEnabled,
    false,
  );
  const reference = benchmarkEnabled
    ? adapter.publishedHistory
      ? benchmarkResult?.history
      : adapter.history(
          { id: 'SPY.ARCA', cryptoMarket: 'hyperliquid-perp' },
          prefs.period,
        )
    : undefined;
  const comparisonBars = useMemo(() => {
    if (!reference || !history?.bars.length) return [];
    const start = Date.parse(history.bars[0].time);
    const end = Date.parse(history.bars.at(-1)!.time);
    return reference.bars.filter(({ time }) => {
      const position = Date.parse(time);
      return start <= position && position <= end;
    });
  }, [history?.bars, reference]);
  const backtest = useBacktestMarkers(
    jobId,
    quoted?.instrument ?? '',
    quoted?.currency ?? '',
    history?.bars,
    prefs.period,
    !trading && !!web && !!quoted,
  );
  const book = selected?.kind === 'l1-only' ? undefined : quoted?.book;
  const depth = useMarketDepth(book?.availableFrom ? book : undefined);
  const replayBudget = adapter.replayBudget;
  const pinnedDepth = replayBudget?.pinnedDepth ?? 0;
  const pinned = prefs.pinned.slice(0, pinnedDepth);
  const eligible = selected?.kind === 'nasdaq' ? selected.id : undefined;
  const follow =
    eligible &&
    !pinned.includes(eligible) &&
    (replayBudget?.followingDepth ?? 0) > 0
      ? eligible
      : null;
  const timeZone =
    prefs.timeZone === 'market' ? (selected?.timeZone ?? 'UTC') : 'UTC';
  const indicator = history?.indicators.find(({ id }) => id === indicatorId);
  const selectedIndicators =
    technical && (!web || history?.projected) ? history?.indicators : undefined;

  const period = trading ? null : prefs.period;
  useEffect(() => {
    if (!requestId) return;
    return adapter.watch?.(
      { id: requestId, cryptoMarket },
      {
        period,
        pinned: prefs.pinned.slice(0, pinnedDepth),
        follow,
        detailRange,
      },
    );
  }, [
    adapter,
    requestId,
    cryptoMarket,
    period,
    prefs.pinned,
    pinnedDepth,
    follow,
    detailRange,
  ]);
  const hasInstruments = adapter.instruments.length > 0;
  useEffect(() => {
    if (hasInstruments) writePreferences(localPrefs);
  }, [hasInstruments, localPrefs]);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, [drawer]);

  useEffect(() => {
    if (instrument !== undefined && requestId === instrument && !trading)
      chartPanel.current?.focus();
  }, [instrument, requestId, trading]);

  function closeDrawer() {
    if (dialogRef.current?.open) dialogRef.current.close();
    setDrawer(null);
    opener.current?.focus();
  }

  function updatePreferences(changes: Partial<MarketPreferences>) {
    if (web && changes.saved) {
      void web.save(changes.saved, groupId);
      return;
    }
    if (named && changes.saved) {
      const items = changes.saved;
      setPreferences((previous) => ({
        ...previous,
        replayGroups: { ...previous.replayGroups, [named]: items },
      }));
      return;
    }
    setPreferences((previous) => ({ ...previous, ...changes }));
  }

  function changeGroup(id: WatchlistGroup) {
    setGroupId(id);
    setQuery('');
    if (id !== 'default') {
      updatePreferences({ onlySaved: true });
      void web?.readGroup?.(id);
    }
  }

  if (!selected) {
    const emptyCatalog =
      instrument === undefined ? (
        <DataState kind="empty" title="暂无标的" />
      ) : (
        <>
          <DataState kind="empty" title="当前行情目录无此已授权标的" />
          <button
            type="button"
            className="market-control"
            onClick={clearInstrument}
          >
            返回行情工作台
          </button>
        </>
      );
    if (!web) return emptyCatalog;
    return (
      <section aria-label="行情终端" className="market-terminal">
        {web.catalog === 'ready' ? (
          emptyCatalog
        ) : (
          <Unavailable kind={web.catalog} />
        )}
        {web.catalog === 'unavailable' && (
          <button
            type="button"
            className="market-control"
            onClick={web.refresh}
          >
            重新读取行情
          </button>
        )}
        {web.catalog !== 'denied' && (
          <section className="market-depth" aria-label="订阅额度">
            <h3>订阅额度</h3>
            <WebSubscriptionBudget
              quota={web.quota}
              brokerBudget={web.brokerBudget}
            />
          </section>
        )}
      </section>
    );
  }

  const watchlist = (
    <Watchlist
      instruments={adapter.instruments}
      prefs={prefs}
      query={query}
      saveDisabled={!!web && (saved === undefined || web.busy)}
      group={
        !web || (web.group && web.readGroup)
          ? {
              id: groupId,
              status: namedReading?.state,
              change: changeGroup,
              retry: () => {
                if (named) void web?.readGroup?.(named);
              },
              message: named ? web?.groupMessage?.(named) : undefined,
            }
          : undefined
      }
      readQuote={({ id, kind }) =>
        adapter.read({
          id,
          cryptoMarket:
            kind === 'crypto' ? prefs.cryptoMarket : 'hyperliquid-perp',
        })
      }
      onQueryChange={setQuery}
      onSelect={(id) => {
        updatePreferences({ selected: id });
        clearInstrument?.();
        if (drawer) closeDrawer();
      }}
      onPreferencesChange={updatePreferences}
    />
  );
  const quoteDetails = (
    <MarketQuotes
      instrument={selected}
      reading={reading}
      depth={depth}
      detailRange={detailRange}
      timeZone={timeZone}
      replayTime={adapter.fixture?.replayTime}
      trading={trading}
      web={web}
      replayBudget={
        replayBudget && {
          budget: replayBudget,
          pinned,
          follow,
          eligible,
          togglePin: () => {
            if (!eligible) return;
            setPreferences((previous) => {
              const current = previous.pinned;
              if (current.includes(eligible)) {
                return {
                  ...previous,
                  pinned: current.filter((id) => id !== eligible),
                };
              }
              if (current.length >= pinnedDepth) return previous;
              return { ...previous, pinned: [...current, eligible] };
            });
          },
        }
      }
    />
  );

  return (
    <section
      aria-label="行情终端"
      className="market-terminal"
      data-fixture-seed={adapter.fixture?.seed}
    >
      <div className="market-columns">
        <aside aria-label="自选列表" className="market-panel market-sidebar">
          {watchlist}
        </aside>
        <div className="market-centre">
          <section
            aria-label={trading ? '市场选择' : '主 K 线与成交量'}
            className="market-panel"
            id={trading ? undefined : 'market-chart'}
            tabIndex={trading ? undefined : -1}
            ref={chartPanel}
          >
            <header className="market-chart-header">
              <div className="market-chart-heading">
                <div className="market-chart-instrument">
                  <h2>{selected.id}</h2>
                  {quoted && compactPrice !== undefined && (
                    <p className="market-compact-quote">
                      <span>
                        {compactQuoteLabel}
                        {compactQuoteFreshness}
                      </span>{' '}
                      <MarketTick
                        key={`${quoted.instrument}/${quoted.venue}/${quoted.product}/${compactQuoteLabel}`}
                        className="market-compact-price"
                        flash={quoted.availability === 'ready'}
                        value={compactPrice}
                      />{' '}
                      {quoted.currency}
                    </p>
                  )}
                </div>
                <div className="market-mobile-actions">
                  {(['watchlist', 'quote'] as const).map((panel) => (
                    <button
                      key={panel}
                      type="button"
                      aria-haspopup="dialog"
                      aria-expanded={drawer === panel}
                      aria-controls={drawer === panel ? dialogId : undefined}
                      onClick={(event) => {
                        opener.current = event.currentTarget;
                        setDrawer(panel);
                      }}
                    >
                      {drawerLabels[panel]}
                    </button>
                  ))}
                </div>
                <div className="market-chart-source">
                  <DataBadges
                    fixture={!!adapter.fixture || quoted?.fixture}
                    replay={quoted?.replay}
                    delay={quoted?.delay}
                  />
                  <button
                    type="button"
                    className="market-control market-details-toggle"
                    aria-expanded={showDetails}
                    aria-controls={detailsId}
                    onClick={() => setShowDetails((previous) => !previous)}
                  >
                    筛选/详情
                  </button>
                </div>
              </div>
              <div
                id={detailsId}
                className="market-chart-details"
                data-expanded={showDetails}
              >
                <div className="market-chart-toolbar">
                  <p className="market-instrument-description">
                    {selected.name} · {selected.product}
                  </p>
                  {!trading && <DataClassLabel kind="price-volume" />}
                  <label className="market-field-label">
                    时间显示
                    <select
                      value={prefs.timeZone}
                      onChange={(event) =>
                        updatePreferences({
                          timeZone:
                            event.target.value === 'market' ? 'market' : 'UTC',
                        })
                      }
                    >
                      <option value="UTC">UTC</option>
                      <option value="market">
                        市场时区（{selected.timeZone}）
                      </option>
                    </select>
                  </label>
                  {selected.kind === 'crypto' && !web && (
                    <>
                      <label className="market-field-label">
                        加密场所与产品
                        <select
                          value={prefs.cryptoMarket}
                          onChange={(event) =>
                            updatePreferences({
                              cryptoMarket: event.target.value as CryptoMarket,
                            })
                          }
                        >
                          {cryptoMarkets.map(({ id, venue, product }) => (
                            <option key={id} value={id}>
                              {venue} · {product}
                            </option>
                          ))}
                        </select>
                      </label>
                      {binanceDemoAdapter &&
                        prefs.cryptoMarket !== 'hyperliquid-perp' && (
                          <label className="market-field-label">
                            <input
                              type="checkbox"
                              checked={binanceDemo}
                              onChange={(event) =>
                                setBinanceDemo(event.target.checked)
                              }
                            />
                            启用 Binance 合成回放
                          </label>
                        )}
                    </>
                  )}
                  {!trading && (
                    <label className="market-field-label">
                      指标
                      <select
                        value={indicator?.id ?? ''}
                        disabled={!history?.indicators.length}
                        onChange={(event) => setIndicatorId(event.target.value)}
                      >
                        <option value="">无</option>
                        {history?.indicators.map(({ id, label }) => (
                          <option key={id} value={id}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                {selected.kind !== 'l1-only' &&
                  (book?.availableFrom ||
                    (trading && quoted?.tradesAvailableFrom)) && (
                    <fieldset className="market-detail-range">
                      <legend>
                        {trading
                          ? '盘口与逐笔日期筛选（UTC）'
                          : '盘口日期筛选（UTC）'}
                      </legend>
                      <label className="market-field-label">
                        起始日期
                        <input
                          type="date"
                          value={detailRange.start}
                          onChange={(event) =>
                            setDetailRange({
                              ...detailRange,
                              start: event.target.value,
                            })
                          }
                        />
                      </label>
                      <label className="market-field-label">
                        结束日期（不含）
                        <input
                          type="date"
                          value={detailRange.end}
                          onChange={(event) =>
                            setDetailRange({
                              ...detailRange,
                              end: event.target.value,
                            })
                          }
                        />
                      </label>
                    </fieldset>
                  )}
                {history && (
                  <div className="market-chart-provenances">
                    <p className="market-chart-provenance">
                      K 线来源 {history.source} · {history.adjustment} ·{' '}
                      {history.coverage}
                      {history.aggregation && (
                        <>
                          {' '}
                          · 由{' '}
                          {
                            periods.find(({ id }) => id === history.aggregation)
                              ?.short
                          }{' '}
                          聚合
                        </>
                      )}
                    </p>
                    {(indicator || selectedIndicators?.length) &&
                      adapter.fixture && (
                        <p className="market-chart-provenance">
                          指标值为合成示意
                        </p>
                      )}
                  </div>
                )}
              </div>
              {!trading && (
                <div className="market-chart-toolbar">
                  <div
                    role="group"
                    aria-label="K 线周期"
                    className="market-periods"
                    onKeyDown={(event) => {
                      const indices: Record<string, number> = {
                        ArrowLeft:
                          (periods.findIndex(({ id }) => id === prefs.period) +
                            periods.length -
                            1) %
                          periods.length,
                        ArrowRight:
                          (periods.findIndex(({ id }) => id === prefs.period) +
                            1) %
                          periods.length,
                        Home: 0,
                        End: periods.length - 1,
                      };
                      const index = indices[event.key];
                      if (index === undefined) return;
                      event.preventDefault();
                      const buttons =
                        event.currentTarget.querySelectorAll('button');
                      buttons[index]?.focus();
                      updatePreferences({ period: periods[index].id });
                    }}
                  >
                    {periods.map(({ id, label, short }) => (
                      <button
                        type="button"
                        key={id}
                        aria-pressed={prefs.period === id}
                        disabled={
                          reading.availability === 'denied' ||
                          reading.availability === 'empty'
                        }
                        aria-label={label}
                        onClick={() => updatePreferences({ period: id })}
                      >
                        {short}
                      </button>
                    ))}
                  </div>
                  <details className="market-chart-tools">
                    <summary>叠加与标记</summary>
                    <label className="market-field-label">
                      <input
                        type="checkbox"
                        checked={technical}
                        onChange={(event) =>
                          showTechnical(event.target.checked)
                        }
                      />
                      均线、布林带、VWAP、RSI 与 MACD
                    </label>
                    <label className="market-field-label">
                      <input
                        type="checkbox"
                        checked={compare && !!benchmark}
                        disabled={!benchmark}
                        onChange={(event) =>
                          showComparison(event.target.checked)
                        }
                      />
                      基准 SPY（左轴）
                    </label>
                    {web && (
                      <form
                        className="market-chart-job"
                        onSubmit={(event) => {
                          event.preventDefault();
                          setJobId(jobInput.trim());
                        }}
                      >
                        <label className="market-field-label">
                          已有回测作业 ID
                          <input
                            value={jobInput}
                            onChange={(event) =>
                              setJobInput(event.target.value)
                            }
                          />
                        </label>
                        <button
                          type="submit"
                          className="market-control"
                          disabled={!jobInput.trim()}
                        >
                          读取成交
                        </button>
                        {jobId && (
                          <button
                            type="button"
                            className="market-control"
                            onClick={() => setJobId('')}
                          >
                            清除标记
                          </button>
                        )}
                      </form>
                    )}
                  </details>
                </div>
              )}
            </header>
            {!trading && (
              <div className="market-chart-body">
                {reading.availability === 'stale' && (
                  <DataState
                    kind="stale"
                    title="行情陈旧"
                    detail="展示上次记录的报价与 K 线。"
                  />
                )}
                {quoted ? (
                  history ? (
                    <>
                      {technical && web && !selectedIndicators?.length && (
                        <p className="market-chart-provenance" role="status">
                          {published
                            ? '该来源或周期暂无已发布技术指标'
                            : '正在读取技术指标…'}
                        </p>
                      )}
                      {benchmarkEnabled && (
                        <p className="market-chart-provenance">
                          {reference && comparisonBars.length > 0
                            ? `SPY 基准 · ${reference.source} · ${reference.adjustment}`
                            : '该周期暂无可比较的 SPY 报价'}
                        </p>
                      )}
                      {backtest.status && (
                        <p className="market-chart-provenance" role="status">
                          {backtest.status}
                        </p>
                      )}
                      <MarketChart
                        key={`${quoted.instrument}/${prefs.period}`}
                        bars={history.bars}
                        instrument={selected.id}
                        currency={quoted.currency}
                        quantityUnit={selected.quantityUnit}
                        timeZone={timeZone}
                        indicator={indicator}
                        indicators={selectedIndicators}
                        comparison={
                          comparisonBars.length > 0
                            ? {
                                label: 'SPY',
                                currency: benchmark?.currency ?? 'USD',
                                bars: comparisonBars,
                              }
                            : undefined
                        }
                        markers={backtest.markers}
                        events={calendarEvents?.(quoted.instrument)}
                      />
                    </>
                  ) : (
                    <DataState
                      kind="empty"
                      title="暂无 K 线"
                      detail="该周期暂无来源数据或可核验的完整聚合区间。"
                    />
                  )
                ) : (
                  <Unavailable kind={unavailable ?? 'empty'} fixture={!web} />
                )}
              </div>
            )}
            {trading && !quoted && (
              <div className="market-chart-body">
                <Unavailable kind={unavailable ?? 'empty'} fixture={!web} />
              </div>
            )}
          </section>
          {trading && selected.kind !== 'l1-only' && (
            <TradePrints
              reading={reading}
              instrument={selected}
              timeZone={timeZone}
              detailRange={detailRange}
            />
          )}
        </div>
        <aside aria-label="报价与来源" className="market-panel market-sidebar">
          {quoteDetails}
        </aside>
      </div>
      {drawer && (
        <dialog
          id={dialogId}
          ref={dialogRef}
          className="market-drawer"
          data-side={drawer === 'watchlist' ? 'left' : 'right'}
          aria-label={drawerLabels[drawer]}
          onCancel={(event) => {
            event.preventDefault();
            closeDrawer();
          }}
        >
          <div className="market-drawer-actions">
            <button type="button" onClick={closeDrawer}>
              关闭抽屉
            </button>
          </div>
          {drawer === 'watchlist' ? watchlist : quoteDetails}
        </dialog>
      )}
    </section>
  );
}
