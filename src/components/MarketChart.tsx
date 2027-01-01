import { useViewportTiers } from '../hooks/useViewportTiers';
import type {
  ChartBar,
  ChartComparison,
  ChartIndicator,
  ChartMarker,
  ChartPriceLevel,
  ChartTimeEvent,
} from '../domain/market/chart';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  DataState,
  displayDataTime,
  type DisplayTimeZone,
} from './TerminalStates';
import {
  canvasTime,
  candleDirection,
  createMarketCanvas,
  isChartLineToken,
} from './marketCanvas';
import { MarketChartEvents } from './MarketChartEvents';
import { LightweightChartsAttribution } from './LightweightChartsAttribution';
import './market-chart.css';

const directionLabels = {
  up: '收涨',
  down: '收跌',
  flat: '平盘',
};

type TooltipProps = {
  id: string;
  bar: ChartBar;
  currency: string;
  quantityUnit?: string;
  timeZone: DisplayTimeZone;
  indicators: readonly ChartIndicator[];
  comparison?: ChartComparison;
  markers?: readonly ChartMarker[];
  index: number;
};

function ExactValueTooltip({
  id,
  bar,
  currency,
  quantityUnit,
  timeZone,
  indicators,
  comparison,
  markers,
  index,
}: TooltipProps) {
  const direction = candleDirection(bar.open, bar.close);
  const comparisonBar = comparison?.bars.find(
    (row) => canvasTime(row.time) === canvasTime(bar.time),
  );
  const hasMarkers = Boolean(markers && markers.length > 0);
  const activeMarkers = useMemo(() => {
    if (!markers?.length) return;
    const time = canvasTime(bar.time);
    return markers.filter(({ barTime }) => canvasTime(barTime) === time);
  }, [bar.time, markers]);
  return (
    <div className="market-chart-reading" id={id}>
      <div className="market-chart-reading-heading">
        <time dateTime={bar.time}>{displayDataTime(bar.time, timeZone)}</time>
        {bar.provisional && <strong>未闭合预览</strong>}
        <strong className={`market-chart-direction ${direction}`}>
          {directionLabels[direction]}
        </strong>
      </div>
      <dl className="market-chart-values" aria-label="K 线精确读数">
        {[
          ['开盘', bar.open, currency],
          ['最高', bar.high, currency],
          ['最低', bar.low, currency],
          ['收盘', bar.close, currency],
          ['成交量', bar.volume, quantityUnit],
        ].map(([label, value, unit]) => (
          <div key={label}>
            <dt>{unit ? `${label}（${unit}）` : label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {indicators.map((indicator) => {
        const point = indicator.points[index];
        return (
          <div className="market-chart-indicator" key={indicator.id}>
            <strong>{indicator.label}</strong>
            {point?.status === 'ready' ? (
              <dl className="market-chart-values" aria-label="指标精确读数">
                {indicator.lines.map(({ label, color }, column) => (
                  <div key={label}>
                    <dt
                      style={{
                        color: isChartLineToken(color)
                          ? `var(${color})`
                          : color,
                      }}
                    >
                      {label}
                    </dt>
                    <dd>{point.values[column] ?? '指标不可用'}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <span>
                {point?.status === 'warmup' ? '预热中' : '指标不可用'}
              </span>
            )}
          </div>
        );
      })}
      {comparison && (
        <dl className="market-chart-values market-chart-comparison">
          <div>
            <dt>
              {comparison.label} · 收盘（{comparison.currency}，左轴）
            </dt>
            <dd>{comparisonBar?.close ?? '该时间无基准报价'}</dd>
          </div>
        </dl>
      )}
      {hasMarkers &&
        (activeMarkers?.length ? (
          <ul className="market-chart-markers" aria-label="K 线标记">
            {activeMarkers.map((marker) => (
              <li key={marker.id}>
                {marker.label} ·{' '}
                <time dateTime={marker.time}>
                  {displayDataTime(marker.time, timeZone)}
                </time>
                {marker.price !== undefined && (
                  <>
                    {' '}
                    · 成交价 {marker.price} {currency}
                  </>
                )}
                {marker.quantity !== undefined && (
                  <>
                    {' '}
                    · 数量 {marker.quantity} {quantityUnit}
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p
            className="market-chart-markers market-chart-markers-empty"
            aria-hidden="true"
          >
            当前柱无成交标记
          </p>
        ))}
    </div>
  );
}

type MarketChartProps = {
  bars: readonly ChartBar[];
  instrument: string;
  currency: string;
  quantityUnit?: string;
  timeZone?: DisplayTimeZone;
  indicator?: ChartIndicator;
  indicators?: readonly ChartIndicator[];
  comparison?: ChartComparison;
  markers?: readonly ChartMarker[];
  events?: readonly ChartTimeEvent[];
  priceLevels?: readonly ChartPriceLevel[];
  focusTime?: string;
};

const noIndicators: readonly ChartIndicator[] = [];

export function MarketChart({
  bars,
  instrument,
  currency,
  quantityUnit,
  timeZone = 'UTC',
  indicator,
  indicators,
  comparison,
  markers,
  events = [],
  priceLevels,
  focusTime,
}: MarketChartProps) {
  const viewport = useViewportTiers();
  const host = useRef<HTMLDivElement>(null);
  const active = useRef<{
    identity: string;
    view: ReturnType<typeof createMarketCanvas>;
  }>(null);
  const tooltipId = useId();
  const selectedIndicators =
    indicators ?? (indicator ? [indicator] : noIndicators);
  const identity = JSON.stringify([
    instrument,
    currency,
    quantityUnit,
    timeZone,
    comparison?.label,
    comparison?.currency,
    focusTime,
    selectedIndicators.map(({ id, label, pane, lines }) => [
      id,
      label,
      pane,
      lines,
    ]),
  ]);
  const last = bars.length - 1;
  const focus = focusTime
    ? bars.findIndex((bar) => canvasTime(bar.time) === canvasTime(focusTime))
    : -1;
  const initial = focus < 0 ? last : focus;
  const [selection, setSelection] = useState({
    identity,
    bars,
    index: initial,
  });
  const [unavailableBars, setUnavailableBars] = useState<readonly ChartBar[]>();
  const index =
    selection.identity === identity &&
    (selection.bars === bars ||
      (selection.index >= 0 &&
        selection.index < selection.bars.length - 1 &&
        bars[selection.index]?.time === selection.bars[selection.index].time))
      ? selection.index
      : initial;
  const bar = bars[index];
  const canvasUnavailable = unavailableBars === bars;
  const extraPanes =
    new Set(
      selectedIndicators.map(({ pane }) => pane).filter((pane) => pane >= 2),
    ).size - 2;

  function removeView() {
    active.current?.view.remove();
    active.current = null;
  }

  useEffect(() => removeView, []);

  const dprTier = viewport['data-dpr-tier'];
  const viewportTier = viewport['data-viewport-tier'];
  useEffect(() => {
    active.current?.view.resize();
  }, [dprTier, viewportTier]);

  useEffect(() => {
    const container = host.current;
    if (!container) {
      removeView();
      return;
    }
    if (
      typeof ResizeObserver !== 'function' ||
      typeof CanvasRenderingContext2D !== 'function'
    ) {
      removeView();
      setUnavailableBars(bars);
      return;
    }

    try {
      if (active.current?.identity !== identity) {
        removeView();
        active.current = {
          identity,
          view: createMarketCanvas(
            container,
            timeZone,
            selectedIndicators,
            comparison,
            (source, index) =>
              setSelection((previous) =>
                previous.identity === identity &&
                previous.bars === source &&
                previous.index === index
                  ? previous
                  : { identity, bars: source, index },
              ),
          ),
        };
      }
      if (
        active.current.view.setData(
          { bars, indicators: selectedIndicators, initial },
          comparison,
          markers,
          priceLevels,
        ) === 'reset'
      ) {
        setSelection((previous) =>
          previous.identity === identity &&
          previous.bars === bars &&
          previous.index === initial
            ? previous
            : { identity, bars, index: initial },
        );
        if (focus >= 0) active.current.view.moveCrosshair(focus);
      }
      setUnavailableBars(undefined);
    } catch {
      removeView();
      container.replaceChildren();
      setUnavailableBars(bars);
    }
  }, [
    bars,
    comparison,
    focus,
    identity,
    initial,
    markers,
    priceLevels,
    selectedIndicators,
    timeZone,
  ]);

  if (!bar) return <DataState kind="empty" title="暂无 K 线" />;

  return (
    <figure
      {...viewport}
      className="market-chart"
      aria-label={`${instrument} K 线和成交量`}
    >
      <ExactValueTooltip
        id={tooltipId}
        bar={bar}
        currency={currency}
        quantityUnit={quantityUnit}
        timeZone={timeZone}
        indicators={selectedIndicators}
        comparison={comparison}
        markers={markers}
        index={index}
      />
      <div
        aria-hidden="true"
        className="market-chart-canvas"
        style={
          extraPanes > 0
            ? { minHeight: `${19 + extraPanes * 4}rem` }
            : undefined
        }
        ref={host}
        hidden={canvasUnavailable}
      />
      {canvasUnavailable && (
        <p className="market-chart-fallback">
          当前环境无法绘制图表，仍可查看精确读数。
        </p>
      )}
      <figcaption className="market-chart-footer">
        {!!priceLevels?.length && (
          <ul
            className="market-chart-levels"
            role="list"
            aria-label="叠加关键位"
          >
            {priceLevels.map(({ label, price, tone }) => (
              <li key={label} data-tone={tone}>
                {label} <code>{price}</code> {currency}
              </li>
            ))}
          </ul>
        )}
        <MarketChartEvents
          bars={bars}
          events={events}
          timeZone={timeZone}
          onSelect={(target) => {
            setSelection({ identity, bars, index: target });
            active.current?.view.moveCrosshair(target);
          }}
        />
        {bars.length > 1 && (
          <label className="market-chart-range">
            <span>K 线时间</span>
            <input
              aria-describedby={tooltipId}
              aria-valuetext={`${displayDataTime(bar.time, timeZone)}，收盘 ${bar.close} ${currency}`}
              type="range"
              min={0}
              max={bars.length - 1}
              value={index}
              onChange={(event) => {
                const index = event.currentTarget.valueAsNumber;
                setSelection({ identity, bars, index });
                active.current?.view.moveCrosshair(index);
              }}
            />
          </label>
        )}
        <div className="market-chart-attribution">
          <LightweightChartsAttribution />
        </div>
      </figcaption>
    </figure>
  );
}
