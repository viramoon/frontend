import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { MarketChart } from '../../components/MarketChart';
import { useSymbolActions } from '../../components/symbolActions';
import { DataClassLabel } from '../../components/PanelDataClass';
import type { ChartTimeEvent } from '../../domain/market/chart';
import {
  chartStudySelection,
  countChartStudies,
  maxChartStudies,
  type ChartStudy,
} from '../../domain/market/chartStudies';
import type { DetailDateRange } from '../../domain/market/detailRange';
import {
  DataBadges,
  DataState,
  displayDataTime,
} from '../../components/TerminalStates';
import { useMarketDepth, WebSubscriptionBudget } from './MarketDepth';
import { MarketQuotes, TradePrints, Unavailable } from './MarketQuotes';
import { MarketWatchlist } from './MarketWatchlist';
import { MarketTick } from './MarketTick';
import { gexStatusLabel, useGexLevels } from './useGexLevels';
import {
  useEarlierHistory,
  useBacktestMarkers,
  usePublishedHistory,
} from './marketChartOptions';
import { ChartStudyTools } from './ChartStudyTools';
import {
  cryptoMarkets,
  hasReading,
  periods as allPeriods,
  projectedPeriods,
  watchlistGroups,
  type CryptoMarket,
  type MarketDataAdapter,
  type WatchlistGroup,
} from '../../domain/market/marketData';
import {
  readPreferences,
  writePreferences,
  type MarketPreferences,
} from './marketPreferences';
import './market.css';

const drawerLabels = { watchlist: '自选与搜索', quote: '报价与深度' };
type Drawer = keyof typeof drawerLabels;

export type MarketPanels = {
  watchlist?: ReactNode;
  centre: ReactNode;
  quotes: ReactNode;
};

export function MarketTerminal({
  adapter: defaultAdapter,
  binanceDemoAdapter,
  trading = false,
  instrument,
  clearInstrument,
  calendarEvents,
  coverage,
  renderPanels,
  initialBacktestJob,
  initialTradingChart = false,
}: {
  adapter: MarketDataAdapter;
  binanceDemoAdapter?: MarketDataAdapter;
  trading?: boolean;
  instrument?: string;
  clearInstrument?: () => void;
  calendarEvents?: (instrument: string) => readonly ChartTimeEvent[];
  coverage?: (id: string) => ReactNode;
  renderPanels?: (panels: MarketPanels) => ReactNode;
  initialBacktestJob?: string;
  initialTradingChart?: boolean;
}) {
  const [binanceDemo, setBinanceDemo] = useState(false);
  const [showTradingChart, setShowTradingChart] = useState(initialTradingChart);
  const [desktopMetaOpen, setDesktopMetaOpen] = useState(true);
  const chartActive = !trading || showTradingChart;
  const adapter =
    binanceDemo && binanceDemoAdapter ? binanceDemoAdapter : defaultAdapter;
  useSyncExternalStore(adapter.subscribe, adapter.revision);
  const [localPrefs, setPreferences] = useState(() =>
    readPreferences(adapter.instruments),
  );
  const [indicatorId, setIndicatorId] = useState('');
  const [technical, showTechnical] = useState(false);
  const [customStudies, setCustomStudies] = useState<readonly ChartStudy[]>([]);
  const studyRequest = useMemo(
    () =>
      chartStudySelection(
        technical,
        adapter.readIndicatorCatalog ? customStudies : [],
      ),
    [adapter, technical, customStudies],
  );
  const studiesEnabled = countChartStudies(studyRequest) > 0;
  const presetsFit =
    technical ||
    !adapter.readIndicatorCatalog ||
    countChartStudies(chartStudySelection(true, customStudies)) <=
      maxChartStudies;
  const [compare, showComparison] = useState(false);
  const [gexEnabled, showGex] = useState(false);
  const [jobInput, setJobInput] = useState(initialBacktestJob ?? '');
  const [jobId, setJobId] = useState(initialBacktestJob ?? '');
  const [query, setQuery] = useState('');
  const [groupId, setGroupId] = useState<WatchlistGroup>('default');
  const { strategyGroups, replayList, writeReplayList } = useSymbolActions();
  const [detailRange, setDetailRange] = useState<DetailDateRange>({
    start: '',
    end: '',
  });
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const chartPanel = useRef<HTMLElement>(null);
  const chartToolsRef = useRef<HTMLDetailsElement>(null);
  const chartToolsSummaryRef = useRef<HTMLElement>(null);
  const dialogId = useId();
  const detailsId = useId();
  const web = adapter.web;
  const periods = web ? projectedPeriods : allPeriods;
  const groupOptions = [...watchlistGroups, ...strategyGroups];
  const named = groupId === 'default' ? undefined : groupId;
  const namedReading = web && named ? web.group?.(named) : undefined;
  const saved = web
    ? named
      ? namedReading?.state === 'ready'
        ? namedReading.instruments
        : undefined
      : web.saved
    : (replayList?.(groupId) ??
      (named ? (localPrefs.replayGroups[named] ?? []) : localPrefs.saved));
  const prefs = {
    ...localPrefs,
    period:
      web && localPrefs.period === '1w' ? ('1d' as const) : localPrefs.period,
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
    chartActive && (quoted || (web && reading.availability === 'loading'))
      ? adapter.history(request, prefs.period)
      : undefined;
  const chartInstrument =
    quoted ??
    (primaryHistory && selected
      ? { instrument: selected.id, currency: selected.currency }
      : undefined);
  const [adjustment, setAdjustment] = useState('raw');
  const publishedEnabled =
    chartActive && !!quoted && (studiesEnabled || adjustment !== 'raw');
  const published = usePublishedHistory(
    adapter,
    requestId,
    cryptoMarket,
    prefs.period,
    publishedEnabled,
    studyRequest,
    adjustment,
  );
  const { history, loadingOlder, olderFailed, loadOlder } = useEarlierHistory(
    adapter,
    requestId,
    cryptoMarket,
    prefs.period,
    adjustment,
    studyRequest,
    published?.history ?? (adjustment === 'raw' ? primaryHistory : undefined),
  );
  const calendarInstrument =
    chartActive && history ? chartInstrument?.instrument : undefined;
  const timelineEvents = useMemo(
    () =>
      calendarInstrument ? calendarEvents?.(calendarInstrument) : undefined,
    [calendarEvents, calendarInstrument],
  );
  const gexControl = chartActive && !renderPanels;
  const gexInstrument =
    gexControl &&
    gexEnabled &&
    web?.catalog === 'ready' &&
    !adapter.fixture &&
    quoted?.instrument === requestId &&
    !!history?.bars.length &&
    selected?.currency === 'USD' &&
    (selected.kind === 'nasdaq' || selected.kind === 'l1-only')
      ? requestId
      : undefined;
  const gex = useGexLevels(gexInstrument);
  const benchmark = adapter.instruments.find(
    ({ id }) => id === 'SPY.ARCA' && id !== requestId,
  );
  const benchmarkEnabled = chartActive && compare && !!quoted && !!benchmark;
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
    chartInstrument?.instrument ?? '',
    chartInstrument?.currency ?? '',
    history?.bars,
    prefs.period,
    chartActive && !!web && !!chartInstrument,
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
    studiesEnabled && (!web || history?.projected)
      ? history?.indicators
      : undefined;

  const period = chartActive ? prefs.period : null;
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
    if (hasInstruments)
      writePreferences(localPrefs, !!web || !!writeReplayList);
  }, [hasInstruments, localPrefs, web, writeReplayList]);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, [drawer]);

  useEffect(() => {
    if (instrument !== undefined && requestId === instrument && chartActive)
      chartPanel.current?.focus();
  }, [instrument, requestId, chartActive]);

  useEffect(() => {
    if (!chartActive) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      const tools = chartToolsRef.current;
      if (!tools?.open) return;
      if (tools.ownerDocument.querySelector('dialog[open]')) return;
      event.preventDefault();
      tools.open = false;
      chartToolsSummaryRef.current?.focus();
    }
    function onPointerDown(event: PointerEvent) {
      const tools = chartToolsRef.current;
      if (!tools?.open) return;
      if (
        tools.ownerDocument.defaultView?.matchMedia?.('(max-width: 640px)')
          .matches
      )
        return;
      if (event.target instanceof Node && tools.contains(event.target)) return;
      tools.open = false;
    }
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [chartActive]);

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
    if (writeReplayList && changes.saved) {
      try {
        writeReplayList(groupId, changes.saved);
        return;
      } catch {
        // Keep watchlist changes usable for this view if storage is unavailable.
      }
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
    const catalog = web ? (
      <>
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
              readSubscriptionCoverage={web.readSubscriptionCoverage}
              readLatestProjectedEvent={web.readLatestProjectedEvent}
            />
          </section>
        )}
      </>
    ) : (
      emptyCatalog
    );
    if (renderPanels)
      return (
        <section
          aria-label="行情终端"
          className="market-terminal market-terminal-arranged"
        >
          {renderPanels({
            centre: catalog,
            quotes: <DataState kind="empty" title="暂无订单簿快照" />,
          })}
        </section>
      );
    if (!web) return catalog;
    return (
      <section aria-label="行情终端" className="market-terminal">
        {catalog}
      </section>
    );
  }

  const watchlist = (
    <MarketWatchlist
      instruments={adapter.instruments}
      prefs={prefs}
      query={query}
      saveDisabled={!!web && (saved === undefined || web.busy)}
      group={
        !web || (web.group && web.readGroup)
          ? {
              id: groupId,
              options: groupOptions,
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
      readRadar={({ id, kind }) =>
        adapter.watchlistRadar?.({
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

  const centre = (
    <div className="market-centre">
      <section
        aria-label={chartActive ? '主 K 线与成交量' : '市场选择'}
        className="market-panel"
        id={chartActive ? 'market-chart' : undefined}
        tabIndex={chartActive ? -1 : undefined}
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
              {chartActive &&
                selected.currency === 'USD' &&
                (selected.kind === 'nasdaq' || selected.kind === 'l1-only') &&
                coverage?.(selected.id)}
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
              {trading && (
                <div
                  className="market-trading-layout-toggle"
                  role="group"
                  aria-label="交易看盘布局"
                >
                  <button
                    type="button"
                    className="market-control"
                    aria-pressed={!showTradingChart}
                    onClick={() => setShowTradingChart(false)}
                  >
                    纯盘口逐笔
                  </button>
                  <button
                    type="button"
                    className="market-control"
                    aria-pressed={showTradingChart}
                    onClick={() => setShowTradingChart(true)}
                  >
                    K 线+盘口+逐笔
                  </button>
                </div>
              )}
              <DataBadges
                fixture={!!adapter.fixture || quoted?.fixture}
                replay={quoted?.replay || history?.delayTier === 'replay'}
                delay={
                  quoted?.delay ??
                  (history?.delayTier === 'delayed' ? '延迟' : undefined)
                }
              />
              <button
                type="button"
                className="market-control market-desktop-meta-toggle"
                aria-expanded={desktopMetaOpen}
                aria-controls={detailsId}
                onClick={() => setDesktopMetaOpen((prev) => !prev)}
              >
                {desktopMetaOpen ? '收起元数据' : '展开元数据'}
              </button>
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
            data-desktop-collapsed={!desktopMetaOpen || undefined}
          >
            <div className="market-chart-toolbar">
              <p className="market-instrument-description">
                {selected.name} · {selected.product}
              </p>
              {chartActive && <DataClassLabel kind="price-volume" />}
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
              {chartActive && (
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
                  {history.delayTier ? ` · 时效等级 ${history.delayTier}` : ''}
                  {history.chartCoverage
                    ? ` · 闭合柱 ${history.chartCoverage.returnedClosedBars}/${history.chartCoverage.closedBars}${history.chartCoverage.returnedProvisional ? ' · 含未闭合预览' : ''} (${history.chartCoverage.historyComplete ? '发布历史完整' : '发布历史不完整'})`
                    : ''}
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
                {loadOlder && (!publishedEnabled || published?.history) && (
                  <button
                    type="button"
                    className="quiet-button"
                    disabled={loadingOlder}
                    onClick={loadOlder}
                  >
                    {loadingOlder ? '正在加载更早历史…' : '向左加载更早历史'}
                  </button>
                )}
                {olderFailed && (
                  <p role="alert">更早历史暂不可用，保留当前窗口。</p>
                )}
                {(indicator || selectedIndicators?.length) &&
                  adapter.fixture && (
                    <p className="market-chart-provenance">指标值为合成示意</p>
                  )}
              </div>
            )}
          </div>
          {chartActive && (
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
                      (periods.findIndex(({ id }) => id === prefs.period) + 1) %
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
              <details ref={chartToolsRef} className="market-chart-tools">
                <summary ref={chartToolsSummaryRef}>叠加与标记</summary>
                <div className="market-chart-tools-popover">
                  {web && adapter.publishedHistory && (
                    <label className="market-field-label">
                      除权复权基准
                      <select
                        aria-label="除权复权基准"
                        value={adjustment}
                        onChange={(event) =>
                          setAdjustment(event.currentTarget.value)
                        }
                      >
                        <option value="raw">原始不复权 (raw)</option>
                        <option value="split">拆股复权 (split)</option>
                        <option value="total_return">
                          全收益复权 (total_return)
                        </option>
                      </select>
                    </label>
                  )}
                  <label className="market-field-label">
                    <input
                      type="checkbox"
                      checked={technical}
                      disabled={!presetsFit}
                      onChange={(event) => showTechnical(event.target.checked)}
                    />
                    均线、布林带、VWAP、RSI 与 MACD
                  </label>
                  {!presetsFit && (
                    <p role="status">移除部分自定义指标后可开启此组预设</p>
                  )}
                  {adapter.readIndicatorCatalog &&
                    (!web || web.catalog === 'ready') && (
                      <ChartStudyTools
                        readCatalog={adapter.readIndicatorCatalog}
                        presets={technical}
                        selected={customStudies}
                        onChange={setCustomStudies}
                        baseIndicators={web?.baseIndicators}
                      />
                    )}
                  <label className="market-field-label">
                    <input
                      type="checkbox"
                      checked={compare && !!benchmark}
                      disabled={!benchmark}
                      onChange={(event) => showComparison(event.target.checked)}
                    />
                    基准 SPY（左轴）
                  </label>
                  {gexControl && (
                    <label className="market-field-label">
                      <input
                        type="checkbox"
                        checked={gexEnabled}
                        onChange={(event) => showGex(event.target.checked)}
                      />
                      叠加 GEX 关键位
                    </label>
                  )}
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
                          onChange={(event) => setJobInput(event.target.value)}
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
                </div>
              </details>
            </div>
          )}
        </header>
        {chartActive && (
          <div className="market-chart-body">
            {gexControl && gexEnabled && (
              <p
                className="market-chart-provenance market-gex-status"
                role="status"
                data-state={gex?.status}
              >
                {gex
                  ? gexStatusLabel[gex.status]
                  : adapter.fixture
                    ? '显式行情回放暂无 GEX 关键位'
                    : '当前标的或周期暂无可叠加的 GEX 关键位'}
                {gex?.asOf && (
                  <>
                    {' '}
                    · 估值{' '}
                    <time dateTime={gex.asOf}>
                      {displayDataTime(gex.asOf, timeZone)}
                    </time>
                  </>
                )}
              </p>
            )}
            {reading.availability === 'stale' && (
              <DataState
                kind="stale"
                title="行情陈旧"
                detail="展示上次记录的报价与 K 线。"
              />
            )}
            {chartInstrument ? (
              history ? (
                <>
                  {!quoted && (
                    <p className="market-chart-provenance" role="status">
                      正在更新行情，暂时显示上次读取的 K 线。
                    </p>
                  )}
                  {studiesEnabled && web && !selectedIndicators?.length && (
                    <p className="market-chart-provenance" role="status">
                      {published?.loaded
                        ? '该来源或周期暂无已发布技术指标'
                        : '正在读取技术指标…'}
                    </p>
                  )}
                  {benchmarkEnabled && (
                    <p className="market-chart-provenance">
                      {benchmarkResult?.failed
                        ? '无法读取 SPY 基准'
                        : adapter.publishedHistory && !benchmarkResult?.loaded
                          ? '正在读取 SPY 基准…'
                          : reference && comparisonBars.length > 0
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
                    key={`${chartInstrument.instrument}/${prefs.period}`}
                    bars={history.bars}
                    instrument={selected.id}
                    currency={chartInstrument.currency}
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
                    events={timelineEvents}
                    priceLevels={
                      gex?.status === 'ready' ? gex.levels : undefined
                    }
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
        {!chartActive && !quoted && (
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
  );

  return (
    <section
      aria-label="行情终端"
      className={
        renderPanels
          ? 'market-terminal market-terminal-arranged'
          : 'market-terminal'
      }
      data-fixture-seed={adapter.fixture?.seed}
    >
      {renderPanels ? (
        renderPanels({ watchlist, centre, quotes: quoteDetails })
      ) : (
        <div className="market-columns">
          <aside aria-label="自选列表" className="market-panel market-sidebar">
            {watchlist}
          </aside>
          {centre}
          <aside
            aria-label="报价与来源"
            className="market-panel market-sidebar"
          >
            {quoteDetails}
          </aside>
        </div>
      )}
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
