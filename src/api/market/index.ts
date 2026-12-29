import { supportsChartProjection } from '../../domain/market/marketData';
import type {
  Benchmark,
  BenchmarkReading,
} from '../../domain/market/benchmarkData';
import type {
  BookSource,
  MarketDataAdapter,
  MarketHistory,
  MarketInstrument,
  MarketReading,
  MarketRequest,
  NamedWatchlistGroup,
  WatchlistGroup,
  WatchlistGroupRead,
  WebMarketControls,
} from '../../domain/market/marketData';
import {
  applyBookEvent,
  waitingForBook,
  type BookState,
} from '../../domain/market/orderBook';
import type { WatchlistRadarSeries } from '../../domain/market/watchlistRadar';
import { localPreferenceNotice } from '../../domain/market/watchlist';
import { OperationError } from '../../domain/operations';
import {
  adminMutationHeaders,
  emitOperationalEvent,
  hasAdminProduct,
  recheckAdminSession,
} from '../adminWeb';
import {
  getMarketDepthFocus,
  getWatchlist,
  marketIndicators,
  marketInstruments,
  marketProducts,
  marketProjectedEvent,
  marketSubscriptionBudget,
  marketSubscriptionCoverage,
  marketSubscriptions,
  putWatchlist,
  setMarketDepthFocus,
} from '../generated/sdk.gen';
import type { InstrumentStatus, Watchlist } from '../generated/types.gen';
import { WebRequestError } from '../index';
import { readMarketBenchmarks } from '../marketBenchmarks';
import {
  readMarketChartIndicators,
  readProjectedMarketChart,
} from '../marketChartWeb';
import {
  marketTracks,
  selectionTracks,
  type ProductWindow,
  type Track,
} from '../marketWebModel';
import { openMarketStream } from '../marketWebStream';
import {
  projectionTrack,
  readChartHistory,
  refreshHistory,
  sameChartAccess,
} from './bars';
import { readPartitionCatalog } from './partitions';
import { readMarketSamples } from './recentRecords';
import { collectPages, http } from './request';
import { readSelection } from './selection';
import { readWindow } from './wal';
import { readMarketWatchlistRadar } from './watchlistRadar';

const path = { id: 'default' };
const product = 'restricted_market_data';

type WatchOptions = Parameters<NonNullable<MarketDataAdapter['watch']>>[1];

function unsupportedMessage(watchlist: Watchlist | undefined) {
  const count = watchlist?.unsupported_instrument_ids?.length ?? 0;
  return count > 0 ? `已保存，${count} 个标的不支持订阅。` : undefined;
}

export function createWebMarketAdapter(): MarketDataAdapter & {
  start(): () => void;
  benchmark(symbol: Benchmark): BenchmarkReading;
} {
  const listeners = new Set<() => void>();
  let revision = 0;
  let lifecycle: AbortController | undefined;
  let current: { request: MarketRequest; options: WatchOptions } | undefined;
  let reading: MarketReading = { availability: 'loading' };
  let key: string | undefined;
  let history: MarketHistory | undefined;
  let catalog: WebMarketControls['catalog'] = 'loading';
  let instruments: MarketInstrument[] = [];
  let approvedInstruments: MarketInstrument[] = [];
  let tracks: Track[] = [];
  const windows = new Map<string, ProductWindow>();
  const samples: Parameters<typeof readMarketSamples>[2] = new Map();
  let statuses = new Map<string, InstrumentStatus>();
  let benchmarks = new Map<Benchmark, BenchmarkReading>();
  let radar = new Map<string, WatchlistRadarSeries>();
  const watchlists = new Map<WatchlistGroup, Watchlist>();
  const groupStates = new Map<
    NamedWatchlistGroup,
    'loading' | 'denied' | 'unavailable'
  >();
  let focus: string | null | undefined;
  let focusWriteVersion = 0;
  let quota: WebMarketControls['quota'];
  let brokerBudget: WebMarketControls['brokerBudget'];
  let busy = false;
  let message: string | undefined;
  let messageGroup: WatchlistGroup | undefined;
  let indicators: ('close' | 'volume')[] = [];
  let baseIndicators: WebMarketControls['baseIndicators'];
  let work: AbortController | undefined;
  let catalogWork: AbortController | undefined;
  let stopStream: (() => void) | undefined;
  let stopEvents: (() => void) | undefined;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let poll: ReturnType<typeof setInterval> | undefined;

  function publish() {
    revision += 1;
    for (const listener of listeners) listener();
  }

  function clearSelection() {
    clearTimeout(refreshTimer);
    work?.abort();
    work = undefined;
    key = undefined;
    stopStream?.();
    stopStream = undefined;
    reading = { availability: 'loading' };
    history = undefined;
  }

  function endSession(state: 'loading' | 'denied') {
    lifecycle?.abort();
    clearInterval(poll);
    clearSelection();
    catalogWork?.abort();
    catalogWork = undefined;
    stopEvents?.();
    stopEvents = undefined;
    current = undefined;
    statuses.clear();
    indicators = [];
    busy = false;
    message = undefined;
    messageGroup = undefined;
    focusWriteVersion = 0;
    instruments = [];
    approvedInstruments = [];
    tracks = [];
    benchmarks.clear();
    radar.clear();
    windows.clear();
    samples.clear();
    watchlists.clear();
    groupStates.clear();
    focus = undefined;
    quota = undefined;
    brokerBudget = undefined;
    catalog = state;
    reading = { availability: state };
  }

  function revoke() {
    if (!lifecycle || lifecycle.signal.aborted) return;
    endSession('denied');
    publish();
  }

  function denied(error: unknown) {
    return (
      (error instanceof WebRequestError && error.status === 401) ||
      (error instanceof OperationError && error.code === 'forbidden')
    );
  }

  async function updateQuota(signal: AbortSignal) {
    try {
      const { data } = await marketSubscriptions(http(signal));
      if (signal.aborted || catalog === 'denied') return;
      quota = data.web;
      publish();
    } catch (error) {
      if (!signal.aborted && denied(error)) revoke();
    }
  }

  async function updateBrokerBudget(signal: AbortSignal) {
    try {
      const { data } = await marketSubscriptionBudget(http(signal));
      if (signal.aborted || catalog === 'denied') return;
      const counts = {
        total: data.account_lines,
        reserve: data.reserve_lines,
        stocks: data.stock_lines,
        hotOptions: data.hot_lines,
        rotating: data.rotation_lines,
      };
      brokerBudget = Object.values(counts).every(
        (count) => Number.isSafeInteger(count) && count >= 0,
      )
        ? {
            ...counts,
            phase: data.phase,
            discoveryComplete: data.discovery_complete,
            confirmedOptions: data.confirmed_options,
            observedOptions: data.observed_options,
            asOf: data.as_of,
          }
        : 'unavailable';
    } catch (error) {
      if (signal.aborted || catalog === 'denied') return;
      if (denied(error)) {
        revoke();
        return;
      }
      brokerBudget = 'unavailable';
    }
    publish();
  }

  async function refreshCatalog() {
    if (!lifecycle || lifecycle.signal.aborted || catalog === 'denied') return;
    catalogWork?.abort();
    const controller = new AbortController();
    catalogWork = controller;
    const signal = AbortSignal.any([lifecycle.signal, controller.signal]);
    const options = http(signal);
    const previousFocusWriteVersion = focusWriteVersion;
    void updateQuota(signal);
    void updateBrokerBudget(signal);
    try {
      const [policies, observed, saved, selectedFocus, indicatorsResult] =
        await Promise.all([
          collectPages((offset) =>
            marketProducts({ ...options, query: { offset, limit: 100 } }).then(
              ({ data }) => data,
            ),
          ),
          collectPages((offset) =>
            marketInstruments({
              ...options,
              query: { offset, limit: 128 },
            }).then(({ data }) => data),
          ),
          getWatchlist({ ...options, path }),
          getMarketDepthFocus(options),
          marketIndicators(options),
        ]);
      signal.throwIfAborted();
      const permitted = policies.filter(
        (item) => item.display_live && item.record_local,
      );
      const allowedKeys = new Set(
        permitted.map((item) => item.source + '/' + item.product),
      );
      for (const key of windows.keys()) {
        if (!allowedKeys.has(key)) windows.delete(key);
      }
      const discovered = await Promise.allSettled(
        permitted.map(async (item) => {
          const key = item.source + '/' + item.product;
          try {
            const projection = await readPartitionCatalog(item, signal);
            signal.throwIfAborted();
            windows.delete(key);
            return { kind: 'indexed' as const, projection };
          } catch (error) {
            if (!(error instanceof WebRequestError) || error.status !== 404)
              throw error;
          }
          const window = await readWindow(
            item,
            signal,
            windows.get(key),
            (verified) => windows.set(key, verified),
          );
          signal.throwIfAborted();
          windows.set(key, window);
          return { kind: 'legacy' as const, window };
        }),
      );
      if (signal.aborted) return;
      if (
        discovered.some(
          (item) => item.status === 'rejected' && denied(item.reason),
        )
      ) {
        revoke();
        return;
      }
      const available = discovered.flatMap((item) =>
        item.status === 'fulfilled' ? [item.value] : [],
      );
      const view = marketTracks(
        available.flatMap((item) =>
          item.kind === 'legacy' ? [item.window] : [],
        ),
      );
      for (const item of available) {
        if (item.kind !== 'indexed') continue;
        const projection = item.projection;
        for (const [id, instrument] of projection.instruments)
          if (!view.instruments.has(id)) view.instruments.set(id, instrument);
        view.tracks.push(...projection.tracks);
      }
      const approvedIds = new Set(
        view.tracks.map(({ partition }) => partition.instrument_id),
      );
      approvedInstruments = [...view.instruments.values()].filter(({ id }) =>
        approvedIds.has(id),
      );
      for (const item of observed) {
        if (
          !view.instruments.has(item.instrument) &&
          /^[A-Z0-9][A-Z0-9_.-]*\.[A-Z0-9][A-Z0-9_-]*$/.test(item.instrument)
        ) {
          view.instruments.set(item.instrument, {
            id: item.instrument,
            name: item.instrument,
            product: '采集器已观测',
            kind: item.instrument === 'SPY.ARCA' ? 'l1-only' : 'diagnostic',
            currency: 'USD',
            quantityUnit: '份',
            timeZone: 'UTC',
          });
        }
      }
      const retainedHistory =
        history &&
        current &&
        key === current.request.id &&
        sameChartAccess(key, tracks, view.tracks)
          ? history
          : undefined;
      instruments = [...view.instruments.values()];
      tracks = view.tracks;
      statuses = new Map(observed.map((item) => [item.instrument, item]));
      radar = readMarketWatchlistRadar(tracks, statuses);
      const incomplete = discovered.some((item) => item.status === 'rejected');
      benchmarks = readMarketBenchmarks(tracks, statuses, incomplete);
      acceptWatchlist('default', saved.data);
      // A catalog reply can predate a focus write and its readback.
      if (focusWriteVersion === previousFocusWriteVersion)
        focus = selectedFocus.data.instrument_id;
      indicators = indicatorsResult.data.items.map(({ id }) => id);
      baseIndicators = indicatorsResult.data.items.map((item) => ({
        id: item.id,
        sourceKind: item.source_kind,
      }));
      catalog =
        instruments.length ||
        !discovered.some((item) => item.status === 'rejected')
          ? 'ready'
          : 'unavailable';
      // Synchronize the selected view before notifying a catalog subscriber.
      // A removed instrument must not leave its previous live stream attached.
      if (current) {
        if (catalog === 'ready') void loadCurrent(retainedHistory);
        else clearSelection();
      }
      publish();
      if (tracks.some((track) => track.indexed)) {
        const watched = new Set(
          [...watchlists.values()].flatMap(
            ({ instrument_ids }) => instrument_ids,
          ),
        );
        const sampled = await readMarketSamples(
          tracks,
          watched,
          samples,
          signal,
        );
        if (signal.aborted) return;
        if (sampled.errors.some(denied)) {
          revoke();
          return;
        }
        radar = readMarketWatchlistRadar(sampled.tracks, statuses);
        benchmarks = readMarketBenchmarks(
          sampled.tracks,
          statuses,
          incomplete || sampled.errors.length > 0,
        );
        publish();
      } else samples.clear();
    } catch (error) {
      if (signal.aborted) return;
      if (denied(error)) revoke();
      else {
        catalog = 'unavailable';
        benchmarks.clear();
        radar.clear();
        clearSelection();
        instruments = [];
        approvedInstruments = [];
        publish();
      }
    }
  }

  async function loadCurrent(retainedHistory?: MarketHistory) {
    if (
      !current ||
      !lifecycle ||
      lifecycle.signal.aborted ||
      catalog !== 'ready'
    )
      return;
    const { request, options } = current;
    const instrument = instruments.find(({ id }) => id === request.id);
    clearSelection();
    if (!instrument) return;
    key = request.id;
    // Only a catalog refresh of this watch can retain history. Quotes, depth
    // and live subscriptions must always be rebuilt from the new catalog.
    history = retainedHistory;
    const controller = new AbortController();
    work = controller;
    const signal = AbortSignal.any([lifecycle.signal, controller.signal]);
    const range = options.detailRange ?? { start: '', end: '' };
    const live = !range.start && !range.end;
    const staleBook = live && statuses.get(request.id)?.stale;
    // Hide a previously current book before waiting for the next REST reads.
    if (staleBook) publish();
    const selected = selectionTracks(tracks, request.id, options.period);
    const view = await readSelection(
      instrument,
      statuses.get(request.id),
      selected,
      options.period,
      range,
      indicators,
      signal,
    ).catch((error: unknown) => {
      if (!signal.aborted && denied(error)) revoke();
      return undefined;
    });
    if (signal.aborted) return;
    if (!view?.source) {
      history = undefined;
      reading = { availability: view ? 'empty' : 'unavailable' };
      publish();
      return;
    }

    const { quoteValue, bookValue, tradesValue, barsValue, derivativeValue } =
      view;
    const approvedBook = view.bookDenied ? undefined : selected.book;
    const tradesAvailableFrom = view.tradesDenied
      ? undefined
      : selected.trade?.availableFrom;
    const streamTrack = approvedBook ?? selected.quote;
    let latestBook: BookState = staleBook
      ? { kind: 'waiting', reason: '盘口陈旧' }
      : bookValue?.event
        ? applyBookEvent(waitingForBook, bookValue.event)
        : waitingForBook;
    const receivers = new Set<(state: BookState) => void>();
    function receive(state: BookState) {
      latestBook = state;
      for (const listener of receivers) listener(state);
    }
    const book: BookSource | undefined = approvedBook?.availableFrom
      ? {
          instrument: request.id,
          venue: request.id.split('.').at(-1) ?? '',
          availableFrom: approvedBook.availableFrom,
          coverage: bookValue ? bookValue.coverage : undefined,
          timeliness: '已采集',
          subscribe(listener) {
            receivers.add(listener);
            listener(latestBook);
            return () => {
              receivers.delete(listener);
            };
          },
        }
      : undefined;
    const quote =
      quoteValue?.state === 'observed' && (quoteValue.bid || quoteValue.ask)
        ? { bid: quoteValue.bid, ask: quoteValue.ask }
        : undefined;
    history = refreshHistory(retainedHistory, barsValue);
    reading = {
      availability: view.status?.stale ? 'stale' : 'ready',
      freshnessUnknown: view.status === undefined,
      instrument: request.id,
      venue: request.id.split('.').at(-1) ?? '',
      currency: instrument.currency,
      product: view.source.partition.product,
      source: `${view.source.partition.source} · ${view.source.window.policy.license}`,
      asOf:
        quoteValue?.time ??
        (bookValue?.event?.kind === 'snapshot'
          ? bookValue.event.asOf
          : undefined) ??
        barsValue?.bars.at(-1)?.time ??
        tradesValue?.rows[0]?.time ??
        view.status?.last_bar_at ??
        view.source.window.observedAt,
      quote,
      book,
      trades: tradesValue?.rows,
      tradesAvailableFrom,
      tradesCoverage: tradesValue?.coverage,
      tradesUnavailable: view.tradesUnavailable,
      derivatives: derivativeValue,
    };
    if (
      !quote &&
      !book &&
      !history &&
      !tradesValue?.rows.length &&
      !tradesAvailableFrom &&
      !derivativeValue &&
      view.unavailable
    )
      reading = { availability: 'unavailable' };
    publish();

    if (!signal.aborted && streamTrack && live && !staleBook) {
      const streamsBook = approvedBook === streamTrack;
      const streamsQuote = selected.quote === streamTrack;
      function disconnect(reason: '连接中断' | '盘口失同步') {
        if (streamsBook) receive({ kind: 'waiting', reason });
        if (
          reading.availability !== 'ready' &&
          reading.availability !== 'stale'
        )
          return;
        reading = {
          ...reading,
          book,
          ...(streamsQuote && {
            availability: 'stale',
            streaming: false,
            quote: reason === '盘口失同步' ? undefined : reading.quote,
          }),
        };
        publish();
      }

      stopStream = openMarketStream({
        track: streamTrack,
        initial: streamsBook ? bookValue?.event : quoteValue?.event,
        onSubscribed() {
          if (
            reading.availability === 'ready' ||
            reading.availability === 'stale'
          ) {
            reading = {
              ...reading,
              streaming: streamsQuote,
              book:
                streamsBook && book && !reading.freshnessUnknown
                  ? { ...book, timeliness: '实时' }
                  : book,
            };
            publish();
          }
          void updateQuota(signal);
        },
        onBook({ state }) {
          if (streamsBook) receive(state);
          if (
            !streamsQuote ||
            (reading.availability !== 'ready' &&
              reading.availability !== 'stale')
          )
            return;
          reading = {
            ...reading,
            availability: 'ready',
            asOf: state.asOf,
            quote: {
              ...reading.quote,
              bid: state.bids[0],
              ask: state.asks[0],
            },
          };
          publish();
        },
        onUnavailable: () => disconnect('连接中断'),
        onDenied: revoke,
        onReset() {
          disconnect('盘口失同步');
          refreshTimer = setTimeout(() => void refreshCatalog(), 3000);
        },
      });
    }
  }

  async function write(
    action: (
      headers: Awaited<ReturnType<typeof adminMutationHeaders>>,
      signal: AbortSignal,
    ) => Promise<void>,
    readSaved: (signal: AbortSignal) => Promise<void>,
    refreshOnConflict: (signal: AbortSignal) => Promise<void> = refreshCatalog,
    groupId?: WatchlistGroup,
  ) {
    if (busy || !lifecycle || lifecycle.signal.aborted || catalog !== 'ready')
      return;
    const signal = lifecycle.signal;
    busy = true;
    message = undefined;
    messageGroup = groupId;
    publish();
    try {
      const headers = await adminMutationHeaders(product, signal);
      if (signal.aborted || catalog !== 'ready') return;
      await action(headers, signal);
    } catch (error) {
      if (!signal.aborted && denied(error)) revoke();
      else if (
        !signal.aborted &&
        error instanceof WebRequestError &&
        error.code === 'unsupported_depth_focus'
      ) {
        message = '此标的不支持深度焦点。';
        try {
          await readSaved(signal);
        } catch (readError) {
          if (!signal.aborted && denied(readError)) revoke();
        }
      } else if (
        !signal.aborted &&
        error instanceof WebRequestError &&
        error.status === 409
      ) {
        message = '自选已在其他页面更新，请核对后重试。';
        try {
          await refreshOnConflict(signal);
        } catch (readError) {
          if (!signal.aborted && denied(readError)) revoke();
          else if (!signal.aborted)
            message = '无法读取最新自选，请重新读取后再试。';
        }
      } else if (
        !signal.aborted &&
        error instanceof WebRequestError &&
        (error.code === 'subscription_demand_invalid' ||
          error.status === undefined ||
          error.status === 502 ||
          error.status === 503 ||
          error.status === 504)
      ) {
        message = '保存状态未能确认，请重新读取状态。';
        try {
          await readSaved(signal);
          if (!signal.aborted)
            message = '已重新读取保存状态，订阅需求未获确认。';
        } catch (readError) {
          if (!signal.aborted && denied(readError)) revoke();
        }
      } else if (!signal.aborted) message = '保存失败，请重新读取状态。';
    } finally {
      if (!signal.aborted) {
        busy = false;
        publish();
      }
    }
  }

  function acceptWatchlist(id: WatchlistGroup, data: Watchlist) {
    if (
      data.id !== id ||
      !Number.isSafeInteger(data.revision) ||
      data.revision < 0 ||
      !Array.isArray(data.instrument_ids)
    )
      throw new Error('Invalid watchlist');
    if (data.revision >= (watchlists.get(id)?.revision ?? 0))
      watchlists.set(id, data);
  }

  async function readWatchlist(id: WatchlistGroup, signal: AbortSignal) {
    const { data } = await getWatchlist({ ...http(signal), path: { id } });
    if (!signal.aborted && catalog !== 'denied') acceptWatchlist(id, data);
  }

  function group(id: NamedWatchlistGroup): WatchlistGroupRead {
    const state = groupStates.get(id);
    const saved = watchlists.get(id);
    if (state) return { state };
    return saved
      ? { state: 'ready', instruments: saved.instrument_ids }
      : { state: 'loading' };
  }

  async function readGroup(id: NamedWatchlistGroup) {
    const signal = lifecycle?.signal;
    if (
      !signal ||
      signal.aborted ||
      catalog !== 'ready' ||
      groupStates.get(id) === 'loading'
    )
      return;
    groupStates.set(id, 'loading');
    publish();
    try {
      await readWatchlist(id, signal);
      if (!signal.aborted && catalog === 'ready') groupStates.delete(id);
    } catch (error) {
      if (signal.aborted) return;
      if (denied(error)) revoke();
      else if (catalog === 'ready') {
        groupStates.set(
          id,
          error instanceof WebRequestError && error.status === 403
            ? 'denied'
            : 'unavailable',
        );
      }
    } finally {
      if (!signal.aborted) publish();
    }
  }

  const web: WebMarketControls = {
    get catalog() {
      return catalog;
    },
    get saved() {
      return watchlists.get('default')?.instrument_ids;
    },
    get focus() {
      return focus;
    },
    get quota() {
      return quota;
    },
    get brokerBudget() {
      return brokerBudget;
    },
    get baseIndicators() {
      return baseIndicators;
    },
    get busy() {
      return busy;
    },
    get message() {
      return message ?? unsupportedMessage(watchlists.get('default'));
    },
    group,
    readGroup,
    groupMessage: (id) =>
      (messageGroup === id ? message : undefined) ??
      unsupportedMessage(watchlists.get(id)),
    async readSubscriptionCoverage({ conId, start, end }, caller) {
      const signal = caller
        ? lifecycle
          ? AbortSignal.any([lifecycle.signal, caller])
          : caller
        : lifecycle?.signal;
      const options = signal ? http(signal) : http(AbortSignal.timeout(15_000));
      try {
        const { data } = await marketSubscriptionCoverage({
          ...options,
          query: { con_id: conId, start, end },
        });
        return {
          conId: data.con_id,
          license: data.access.license,
          lastObservedAt: data.last_observed_at ?? null,
          covered: data.covered,
          uncovered: data.uncovered,
          unknown: data.unknown,
        };
      } catch (error) {
        if (!options.signal.aborted && denied(error)) revoke();
        throw error;
      }
    },
    async readLatestProjectedEvent(
      { source, product: prod, channel, instrumentId, epoch, seq },
      caller,
    ) {
      const signal = caller
        ? lifecycle
          ? AbortSignal.any([lifecycle.signal, caller])
          : caller
        : lifecycle?.signal;
      const options = signal ? http(signal) : http(AbortSignal.timeout(15_000));
      try {
        const { data } = await marketProjectedEvent({
          ...options,
          query: {
            source,
            product: prod,
            channel,
            instrument_id: instrumentId,
            epoch,
            seq,
          },
        });
        return {
          asOf: data.as_of,
          projectedThrough: data.projected_through,
          license: data.access.license,
          epoch: data.record.event.epoch,
          seq: data.record.event.seq,
          eventKind: String(data.record.event.kind),
          instrumentId: data.record.event.instrument_id,
          channel: data.record.event.channel,
        };
      } catch (error) {
        if (!options.signal.aborted && denied(error)) revoke();
        throw error;
      }
    },
    save(instrument_ids, id = 'default') {
      // A concurrent catalog refresh can complete while mutation headers load.
      const revision = watchlists.get(id)?.revision;
      const instruments = [...instrument_ids];
      const readSaved = (signal: AbortSignal) => readWatchlist(id, signal);
      return write(
        async (headers, signal) => {
          if (revision === undefined)
            throw new Error('Watchlist revision unavailable');
          const { data, response } = await putWatchlist({
            ...http(signal),
            headers,
            path: { id },
            body: { revision, instrument_ids: instruments },
          });
          if (!signal.aborted && catalog === 'ready') {
            acceptWatchlist(id, data);
            const state = response.headers.get('x-finance-subscription-state');
            if (state === 'local-only') message = localPreferenceNotice('自选');
            else if (state === 'disabled')
              message = '自选已保存，行情采集未启用。';
          }
        },
        readSaved,
        id === 'default' ? refreshCatalog : readSaved,
        id,
      );
    },
    setFocus(instrument_id) {
      function applyFocus(value: string | null, signal: AbortSignal) {
        if (signal.aborted || catalog === 'denied') return;
        focus = value;
        focusWriteVersion++;
      }

      return write(
        async (headers, signal) => {
          const { data, response } = await setMarketDepthFocus({
            ...http(signal),
            headers,
            body: instrument_id
              ? { action: 'set', instrument_id }
              : { action: 'clear' },
          });
          applyFocus(data.instrument_id, signal);
          if (signal.aborted || catalog === 'denied') return;
          const state = response.headers.get('x-finance-subscription-state');
          if (state === 'local-only') message = localPreferenceNotice('焦点');
          else if (state === 'disabled')
            message = '焦点已保存，行情采集未启用。';
        },
        async (signal) => {
          const { data } = await getMarketDepthFocus(http(signal));
          applyFocus(data.instrument_id, signal);
        },
      );
    },
    refresh: () => void refreshCatalog(),
  };

  return {
    watchlistRadar({ id }) {
      return catalog === 'ready' ? radar.get(id) : undefined;
    },
    benchmark(symbol) {
      if (catalog === 'loading') return { status: 'loading' };
      return benchmarks.get(symbol) ?? { status: 'unavailable' };
    },
    get instruments() {
      return instruments;
    },
    get searchInstruments() {
      return approvedInstruments;
    },
    web,
    revision: () => revision,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    read: (request) =>
      request.id === key
        ? reading
        : { availability: catalog === 'denied' ? 'denied' : 'empty' },
    history: (request, period) =>
      request.id === key && current?.options.period === period
        ? history
        : undefined,
    async readIndicatorCatalog(caller) {
      const signal = lifecycle
        ? AbortSignal.any([lifecycle.signal, caller])
        : caller;
      try {
        const result = await readMarketChartIndicators(http(signal).signal);
        signal.throwIfAborted();
        return result;
      } catch (error) {
        if (!signal.aborted && denied(error)) revoke();
        throw error;
      }
    },
    async publishedHistory(
      request,
      period,
      { indicators, signal: caller, adjustment, nextStart, beforeTime },
    ) {
      const signal = lifecycle
        ? AbortSignal.any([lifecycle.signal, caller])
        : caller;
      const instrument = instruments.find(({ id }) => id === request.id);
      if (!instrument || catalog !== 'ready') return;
      const selection = selectionTracks(tracks, request.id, period);
      try {
        signal.throwIfAborted();
        const source = projectionTrack(selection);
        if (source && supportsChartProjection(period)) {
          const published = await readProjectedMarketChart(
            source,
            period,
            indicators,
            http(signal).signal,
            { adjustment, nextStart, beforeTime },
          );
          signal.throwIfAborted();
          if (published) return published;
        }
        if (
          indicators ||
          (adjustment && adjustment !== 'raw') ||
          nextStart ||
          beforeTime
        )
          return;
        const result = await readChartHistory(
          instrument,
          selection,
          period,
          [],
          signal,
          'comparison',
        );
        signal.throwIfAborted();
        return result;
      } catch (error) {
        if (!signal.aborted && denied(error)) revoke();
        throw error;
      }
    },
    watch(request, options) {
      const selection = { request, options };
      current = selection;
      void loadCurrent();
      return () => {
        if (current !== selection) return;
        current = undefined;
        clearSelection();
      };
    },
    start() {
      if (lifecycle) endSession('loading');
      const controller = new AbortController();
      lifecycle = controller;
      const events = new EventSource('/api/v1/events');
      stopEvents = () => events.close();
      events.addEventListener(
        'permissions',
        (message: MessageEvent<string>) => {
          if (controller.signal.aborted) return;
          try {
            const event = JSON.parse(message.data);
            if (
              event.schema_version !== '1.0' ||
              event.kind !== 'permissions' ||
              event.state !== 'authorized' ||
              !Array.isArray(event.products) ||
              !event.products.includes(product)
            ) {
              revoke();
              if (event.kind === 'permissions' && event.state === 'revoked')
                recheckAdminSession();
            }
          } catch {
            revoke();
          }
        },
      );
      events.addEventListener('job', (message: MessageEvent<string>) => {
        if (controller.signal.aborted) return;
        try {
          const event = JSON.parse(message.data);
          if (
            event?.schema_version === '1.0' &&
            event.kind === 'job' &&
            typeof event.job?.id === 'string' &&
            typeof event.job?.status === 'string'
          ) {
            emitOperationalEvent({
              kind: 'job',
              id: event.job.id,
              status: event.job.status,
              attempt:
                typeof event.job.attempt === 'number' ? event.job.attempt : 0,
            });
          }
        } catch {
          /* Ignore malformed operational frame without revoking session. */
        }
      });
      events.addEventListener('alert', (message: MessageEvent<string>) => {
        if (controller.signal.aborted) return;
        try {
          const event = JSON.parse(message.data);
          if (
            event?.schema_version === '1.0' &&
            event.kind === 'alert' &&
            typeof event.alert?.id === 'string'
          ) {
            emitOperationalEvent({
              kind: 'alert',
              id: event.alert.id,
              disposition: String(event.alert.disposition ?? 'pending'),
              phase: String(event.alert.phase ?? 'triggered'),
              severity: String(event.alert.severity ?? 'warning'),
            });
          }
        } catch {
          /* Ignore malformed operational frame. */
        }
      });
      events.addEventListener('backup', (message: MessageEvent<string>) => {
        if (controller.signal.aborted) return;
        try {
          const event = JSON.parse(message.data);
          if (
            event?.schema_version === '1.0' &&
            event.kind === 'backup' &&
            typeof event.backup?.state === 'string'
          ) {
            emitOperationalEvent({
              kind: 'backup',
              state: event.backup.state,
              alert: Boolean(event.backup.alert),
              degraded: Boolean(event.backup.degraded),
            });
          }
        } catch {
          /* Ignore malformed operational frame. */
        }
      });
      events.addEventListener('reset', (message: MessageEvent<string>) => {
        if (controller.signal.aborted) return;
        let reason: string | undefined;
        try {
          const event = JSON.parse(message.data);
          if (typeof event?.reason === 'string') reason = event.reason;
        } catch {
          /* Reset reason is optional when reloading snapshots. */
        }
        emitOperationalEvent({ kind: 'reset', reason });
        if (catalog === 'ready') {
          clearSelection();
          publish();
          void refreshCatalog();
        }
      });
      events.addEventListener('error', () => {
        if (controller.signal.aborted || catalog === 'denied') return;
        void hasAdminProduct(product, http(controller.signal).signal)
          .then((allowed) => {
            if (!allowed && !controller.signal.aborted) revoke();
          })
          .catch(() => {
            if (!controller.signal.aborted) {
              clearSelection();
              publish();
              void refreshCatalog();
            }
          });
      });
      poll = setInterval(() => {
        if (!controller.signal.aborted) void refreshCatalog();
      }, 60_000);
      void refreshCatalog();
      publish();
      return () => {
        if (lifecycle !== controller) return;
        endSession('loading');
        lifecycle = undefined;
        publish();
      };
    },
  };
}
