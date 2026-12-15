import { useQuery } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { requestStatus } from '../../api/adminWeb';
import {
  backtestReviewSeries,
  readAllBacktestReviewBlocked,
  readAllBacktestReviewFills,
  readBacktestReview,
  readBacktestReviewBars,
  readBacktestReviewFills,
  readReviewMarketState,
} from '../../api/backtestReview';
import { BacktestReviewNotice } from '../../components/BacktestReviewNotice';
import { BacktestSeriesCharts } from '../../components/BacktestSeriesCharts';
import {
  BlockedOrdersTable,
  DecisionSnapshotDetail,
  ReviewFillsTable,
  ReviewMarketChart,
} from '../../components/BacktestTradeReview';
import { useAdminProduct, useAdminSession } from '../../hooks/useAdminProduct';
import type {
  ReviewFill,
  ReviewMarketState,
} from '../../domain/backtestReview';

const pageLimit = 50;

export function HistoricalReview({
  id,
  instrument,
  lastSession,
  currency,
  source,
}: {
  id: string;
  instrument: string;
  lastSession: string;
  currency: string;
  source: string;
}) {
  const [cursors, setCursors] = useState([0]);
  const [selectedFill, setSelectedFill] = useState<ReviewFill>();
  const chart = useRef<HTMLElement>(null);
  const cursor = cursors[cursors.length - 1];
  const anchor = selectedFill?.session ?? lastSession;
  const queryKey = ['backtest-review', id];
  const series = useQuery({
    queryKey: [...queryKey, 'series'],
    queryFn: ({ signal }) => readBacktestReview(id, signal),
  });
  const session = useAdminSession();
  const access = useAdminProduct('restricted_market_data', !!session);
  const allowed = !session || (access.isSuccess && access.data === true);
  const bars = useQuery({
    enabled: allowed,
    queryKey: [...queryKey, 'bars', instrument, anchor, access.generation],
    queryFn: ({ signal }) =>
      readBacktestReviewBars(
        id,
        { instrument_id: instrument, start: anchor, end: anchor, padding: 20 },
        signal,
      ),
    gcTime: 0,
    staleTime: 0,
  });
  const market: ReviewMarketState = allowed
    ? readReviewMarketState(bars)
    : {
        kind: access.offline
          ? 'offline'
          : access.isError
            ? 'error'
            : access.isPending
              ? 'loading'
              : 'denied',
      };
  const barRange =
    allowed && bars.isSuccess && bars.data.state === 'available'
      ? {
          start: bars.data.bars.at(0)?.session,
          end: bars.data.bars.at(-1)?.session,
        }
      : undefined;
  const markers = useQuery({
    enabled: Boolean(barRange?.start && barRange.end),
    queryKey: [...queryKey, 'markers', instrument, barRange],
    queryFn: ({ signal }) =>
      readAllBacktestReviewFills(
        id,
        { instrument_id: instrument, ...barRange },
        signal,
      ),
  });
  const fills = useQuery({
    queryKey: [...queryKey, 'fills', cursor],
    queryFn: ({ signal }) =>
      readBacktestReviewFills(id, { cursor, limit: pageLimit }, signal),
  });
  const blocked = useQuery({
    queryKey: [...queryKey, 'blocked'],
    queryFn: ({ signal }) => readAllBacktestReviewBlocked(id, {}, signal),
  });

  function focusFill(fill: ReviewFill) {
    setSelectedFill(fill);
    chart.current?.focus();
  }

  const performance =
    series.isSuccess && series.data.state === 'available' ? series.data : null;
  const chartSeries = useMemo(
    () => performance && backtestReviewSeries(performance),
    [performance],
  );
  const page =
    fills.isSuccess && fills.data.state === 'available' ? fills.data : null;
  const markerFills =
    markers.isSuccess && markers.data.state === 'available'
      ? markers.data.items
      : selectedFill
        ? [selectedFill]
        : [];

  return (
    <>
      {chartSeries ? (
        <>
          <BacktestSeriesCharts currency={currency} {...chartSeries} />
          {performance?.benchmark_reason === 'not_configured' && (
            <p className="job-note">本次回测未配置基准。</p>
          )}
        </>
      ) : (
        <section className="result-section">
          <h3>净值与回撤</h3>
          <BacktestReviewNotice
            label="逐会话净值与回撤"
            query={series}
            status={requestStatus(series.error)}
          />
        </section>
      )}
      <section
        className="result-section"
        ref={chart}
        tabIndex={-1}
        aria-labelledby="historical-review-market"
      >
        <h3 id="historical-review-market">K 线买卖点回放</h3>
        <ReviewMarketChart
          instrument={instrument}
          currency={currency}
          quantityUnit="股"
          state={market.kind === 'ready' ? { ...market, source } : market}
          fills={markerFills}
          selectedIds={selectedFill ? [selectedFill.id] : undefined}
          retry={() => void (allowed ? bars.refetch() : access.refetch())}
        />
        {market.kind === 'ready' && (
          <BacktestReviewNotice
            label="K 线成交标记"
            query={markers}
            status={requestStatus(markers.error)}
          />
        )}
        {selectedFill && (
          <>
            <div className="backtest-actions">
              <button type="button" onClick={() => setSelectedFill(undefined)}>
                返回最近 K 线
              </button>
            </div>
            <DecisionSnapshotDetail fill={selectedFill} />
          </>
        )}
      </section>
      <section className="result-section">
        <h3>全量成交</h3>
        <BacktestReviewNotice
          label="全量成交"
          query={fills}
          status={requestStatus(fills.error)}
        />
        {page && (
          <>
            <ReviewFillsTable
              fills={page.items}
              selectedId={selectedFill?.id}
              onSelect={focusFill}
            />
            {(cursors.length > 1 || page.next_cursor != null) && (
              <div className="backtest-actions">
                <button
                  type="button"
                  disabled={cursors.length === 1}
                  onClick={() => setCursors((history) => history.slice(0, -1))}
                >
                  上一页成交
                </button>
                <span>第 {cursors.length} 页</span>
                <button
                  type="button"
                  disabled={page.next_cursor == null}
                  onClick={() => {
                    const next = page.next_cursor;
                    if (next != null)
                      setCursors((history) => [...history, next]);
                  }}
                >
                  下一页成交
                </button>
              </div>
            )}
          </>
        )}
      </section>
      <section className="result-section">
        <h3>被阻止与削减的订单</h3>
        <BacktestReviewNotice
          label="订单限制明细"
          query={blocked}
          status={requestStatus(blocked.error)}
        />
        {blocked.isSuccess && blocked.data.state === 'available' && (
          <BlockedOrdersTable orders={blocked.data.items} />
        )}
      </section>
    </>
  );
}
