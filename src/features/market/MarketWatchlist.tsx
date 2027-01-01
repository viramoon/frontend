import { memo, useId, useState } from 'react';
import { DataClassLabel } from '../../components/PanelDataClass';
import { DataState, displayDataTime } from '../../components/TerminalStates';
import type { ChartBar } from '../../domain/market/chart';
import {
  hasReading,
  watchlistGroups,
  type MarketInstrument,
  type MarketReading,
  type WatchlistGroup,
  type WatchlistGroupRead,
} from '../../domain/market/marketData';
import { bookDecimal } from '../../domain/market/orderBook';
import {
  compareWatchlistRatios,
  formatWatchlistRatio,
  watchlistRadarMetrics,
  type WatchlistRadarSeries,
} from '../../domain/market/watchlistRadar';
import type { MarketPreferences } from './marketPreferences';
import { Change } from './MarketQuotes';

type Group = {
  id: WatchlistGroup;
  options?: readonly { id: WatchlistGroup; label: string }[];
  status?: WatchlistGroupRead['state'];
  change: (id: WatchlistGroup) => void;
  retry: () => void;
  message?: string;
};

type Sort = 'default' | 'change' | 'volumeRatio';

function WatchlistTabs({ group, panel }: { group: Group; panel: string }) {
  const options = group.options ?? watchlistGroups;
  return (
    <div className="market-watchlist-tabs" role="tablist" aria-label="自选分组">
      {options.map(({ id, label }, index) => (
        <button
          key={id}
          id={`${panel}-${id}`}
          type="button"
          role="tab"
          aria-controls={panel}
          aria-selected={id === group.id}
          tabIndex={id === group.id ? 0 : -1}
          className="market-control"
          onClick={() => {
            if (id !== group.id) group.change(id);
          }}
          onKeyDown={(event) => {
            const last = options.length - 1;
            const targets: Record<string, number | undefined> = {
              ArrowLeft: index === 0 ? last : index - 1,
              ArrowRight: index === last ? 0 : index + 1,
              Home: 0,
              End: last,
            };
            const target = targets[event.key];
            if (target === undefined) return;
            event.preventDefault();
            const tabs =
              event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                '[role="tab"]',
              );
            tabs?.[target]?.focus();
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Sparkline({ bars }: { bars: readonly ChartBar[] }) {
  const closes = bars.map(({ close }) => bookDecimal(close));
  const [first, ...rest] = closes;
  const [low, high] = rest.reduce(
    ([low, high], value) => [
      value < low ? value : low,
      value > high ? value : high,
    ],
    [first, first],
  );
  const points = closes
    .map((value, index) => {
      const x = 2 + Math.floor((index * 56) / (closes.length - 1));
      const y =
        high === low ? 9 : 2 + Number(((high - value) * 14n) / (high - low));
      return `${x},${y}`;
    })
    .join(' ');
  return (
    <svg
      className="market-radar-sparkline"
      viewBox="0 0 60 18"
      aria-hidden="true"
    >
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  );
}

type Radar = ReturnType<typeof watchlistRadarMetrics>;

const seriesMetrics = new WeakMap<WatchlistRadarSeries, Radar>();

function readMetrics(series: WatchlistRadarSeries) {
  const cached = seriesMetrics.get(series);
  if (cached) return cached;
  const metrics = watchlistRadarMetrics(series);
  seriesMetrics.set(series, metrics);
  return metrics;
}

const RadarReadout = memo(function RadarReadout({
  id,
  series,
  metrics,
}: {
  id: string;
  series?: WatchlistRadarSeries;
  metrics?: Radar;
}) {
  const latest = metrics?.latest;
  const change = metrics?.change;
  const volume = metrics?.volumeRatio;
  const state =
    series?.freshness === 'stale'
      ? '1h 陈旧'
      : series?.freshness === 'unknown'
        ? '1h 时效未知'
        : undefined;
  return (
    <span
      id={id}
      className="market-radar-readout"
      title={
        series && latest
          ? `${series.source} · 最新闭合 1h K 线起点 ${displayDataTime(latest.time, 'UTC')}`
          : undefined
      }
    >
      {metrics && metrics.bars.length >= 2 && <Sparkline bars={metrics.bars} />}
      {state && <span className="market-stale-label">{state}</span>}
      {change || volume ? (
        <>
          <span
            className={
              change &&
              (change.numerator > 0n
                ? 'market-change--up'
                : change.numerator < 0n
                  ? 'market-change--down'
                  : undefined)
            }
          >
            {change
              ? `1h ${formatWatchlistRatio(change, true)}`
              : '1h 涨跌幅缺失'}
          </span>
          <span>
            {volume
              ? `量比 ${formatWatchlistRatio(volume, false)}`
              : '量比缺失'}
          </span>
        </>
      ) : (
        <span>1h 涨跌幅、量比缺失</span>
      )}
    </span>
  );
});

const quoteStates = {
  denied: '无权',
  empty: '无数据',
  loading: '加载中',
  unavailable: '暂不可用',
  disabled_by_profile: '配置已关闭',
  region_restricted: '区域限制',
};

export function MarketWatchlist({
  instruments,
  prefs,
  query,
  saveDisabled,
  group,
  readQuote,
  readRadar,
  onQueryChange,
  onSelect,
  onPreferencesChange,
}: {
  instruments: readonly MarketInstrument[];
  prefs: MarketPreferences;
  query: string;
  saveDisabled: boolean;
  group?: Group;
  readQuote: (instrument: MarketInstrument) => MarketReading;
  readRadar: (instrument: MarketInstrument) => WatchlistRadarSeries | undefined;
  onQueryChange: (query: string) => void;
  onSelect: (id: string) => void;
  onPreferencesChange: (changes: Partial<MarketPreferences>) => void;
}) {
  const searchId = useId();
  const panel = useId();
  const [sort, setSort] = useState<Sort>('default');
  const search = query.trim().toLowerCase();
  const saved = new Set(prefs.saved);
  const instrumentIds = new Set(instruments.map(({ id }) => id));
  const visible = [
    ...instruments
      .filter(
        ({ id, name, product }) =>
          (!prefs.onlySaved || saved.has(id)) &&
          `${id} ${name} ${product}`.toLowerCase().includes(search),
      )
      .map((instrument) => ({ id: instrument.id, instrument })),
    ...[...saved]
      .filter(
        (id) => !instrumentIds.has(id) && id.toLowerCase().includes(search),
      )
      .map((id) => ({ id, instrument: undefined })),
  ];
  const rows = visible.map(({ id, instrument }) => {
    const reading = instrument && readQuote(instrument);
    const series =
      instrument &&
      reading?.availability !== 'denied' &&
      reading?.availability !== 'disabled_by_profile' &&
      reading?.availability !== 'region_restricted'
        ? readRadar(instrument)
        : undefined;
    const metrics = series && readMetrics(series);
    return { id, instrument, reading, series, metrics };
  });
  if (sort !== 'default')
    rows.sort((left, right) =>
      compareWatchlistRatios(left.metrics?.[sort], right.metrics?.[sort]),
    );

  const isSaved = saved.has(prefs.selected);
  const full = saved.size >= 64 && !isSaved;
  const editable = instruments.some(
    ({ id, kind }) => id === prefs.selected && kind !== 'diagnostic',
  );
  return (
    <div className="market-watchlist-content">
      <h2>自选</h2>
      <DataClassLabel kind="price-volume" />
      {group && <WatchlistTabs group={group} panel={panel} />}
      <div
        className="market-watchlist-panel"
        role={group && 'tabpanel'}
        id={panel}
        aria-labelledby={group && `${panel}-${group.id}`}
      >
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
        <label className="market-field-label market-radar-sort">
          排序
          <select
            value={sort}
            onChange={(event) => setSort(event.currentTarget.value as Sort)}
          >
            <option value="default">默认顺序</option>
            <option value="change">1h 收盘涨跌幅</option>
            <option value="volumeRatio">1h 量比</option>
            <option value="factor" disabled>
              因子得分未接入
            </option>
          </select>
        </label>
        <p className="market-radar-note">与上一根已收盘 1h K 线比较。</p>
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
        ) : rows.length === 0 ? (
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
          <ul
            className="market-instruments"
            onKeyDown={(event) => {
              if (
                event.key !== 'ArrowDown' &&
                event.key !== 'ArrowUp' &&
                event.key !== 'Home' &&
                event.key !== 'End'
              ) {
                return;
              }
              const items = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  'button:not(:disabled)',
                ),
              );
              const idx = items.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              if (idx < 0 || items.length < 2) return;
              event.preventDefault();
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? items.length - 1
                    : event.key === 'ArrowDown'
                      ? (idx + 1) % items.length
                      : (idx - 1 + items.length) % items.length;
              items[next]?.focus();
            }}
          >
            {rows.map(({ id, instrument, reading, series, metrics }, index) => (
              <li key={id}>
                <button
                  type="button"
                  disabled={!instrument}
                  aria-pressed={id === prefs.selected}
                  aria-label={`${id === 'SPY.ARCA' ? 'SPY · Arca' : id} ${instrument?.product ?? '目录无可用行情'}`}
                  aria-describedby={`${panel}-quote-${index} ${panel}-radar-${index}`}
                  onClick={() => onSelect(id)}
                >
                  <span className="market-instrument-name">
                    <strong>{id === 'SPY.ARCA' ? 'SPY · Arca' : id}</strong>
                    <span>{instrument?.product ?? '目录无可用行情'}</span>
                  </span>
                  <span
                    id={`${panel}-quote-${index}`}
                    className="market-instrument-price"
                  >
                    {reading && hasReading(reading) ? (
                      <>
                        <span>
                          {reading.quote?.price ??
                            (metrics?.latest
                              ? `1h 收盘 ${metrics.latest.close}`
                              : reading.quote
                                ? '已观测报价'
                                : '暂无报价')}
                        </span>
                        {reading.availability === 'stale' ? (
                          <span className="market-stale-label">陈旧</span>
                        ) : (
                          reading.quote && <Change quote={reading.quote} />
                        )}
                      </>
                    ) : (
                      <span>
                        {metrics?.latest
                          ? `1h 收盘 ${metrics.latest.close}`
                          : reading && quoteStates[reading.availability]}
                      </span>
                    )}
                  </span>
                  <RadarReadout
                    id={`${panel}-radar-${index}`}
                    series={series}
                    metrics={metrics}
                  />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
