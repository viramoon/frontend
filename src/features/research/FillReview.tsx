import { skipToken, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef } from 'react';
import {
  readBacktestReviewBars,
  readReviewMarketState,
} from '../../api/backtestReview';
import {
  DecisionSnapshotDetail,
  ReviewMarketChart,
} from '../../components/BacktestTradeReview';
import type { ReviewFill, ReviewTrade } from '../../domain/backtestReview';
import { runReviewReadOptions } from './runReviewQuery';

export type ReviewSelection =
  | { kind: 'fill'; fill: ReviewFill }
  | { kind: 'trade'; trade: ReviewTrade };

export function FillReview({
  id,
  selection,
  preview,
  fills,
  currency,
  dataset,
  close,
}: {
  id: string;
  selection?: ReviewSelection;
  preview?: ReviewFill;
  fills: readonly ReviewFill[];
  currency: string;
  dataset: string;
  close: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const trade = selection?.kind === 'trade' ? selection.trade : undefined;
  const selectedEntry =
    selection?.kind === 'fill' ? selection.fill : trade?.entry;
  const entry = selectedEntry ?? preview;
  const exit = trade?.exit;
  const context = useQuery({
    ...runReviewReadOptions,
    queryKey: [
      'research',
      'web',
      'review-bars',
      id,
      entry?.instrument,
      entry?.session,
      exit?.session ?? entry?.session,
    ],
    queryFn: entry
      ? ({ signal }) =>
          readBacktestReviewBars(
            id,
            {
              instrument_id: entry.instrument,
              start: entry.session,
              end: exit?.session ?? entry.session,
              padding: 20,
            },
            signal,
          )
      : skipToken,
  });
  const selectedIds = useMemo(
    () =>
      [selectedEntry?.id, exit?.id].filter(
        (fill): fill is string => fill !== undefined,
      ),
    [selectedEntry?.id, exit?.id],
  );
  useEffect(() => {
    if (selection) panel.current?.focus();
  }, [selection]);
  const state = entry
    ? readReviewMarketState(context)
    : { kind: 'idle' as const };

  return (
    <section
      className="trade-review research-stack"
      ref={panel}
      aria-labelledby="fill-review-heading"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && selection) close();
      }}
    >
      <div className="panel-heading research-panel-heading">
        <h3 id="fill-review-heading">回测日线复盘</h3>
        {selectedEntry && (
          <button type="button" onClick={close}>
            关闭成交上下文
          </button>
        )}
      </div>
      {entry && (
        <p className="review-number">
          {!selection && '首笔成交 · '}
          {entry.instrument} · {entry.session}
          {exit && ` 至 ${exit.session}`}
          {' · 前后各最多 20 根日线'}
        </p>
      )}
      <ReviewMarketChart
        instrument={entry?.instrument ?? ''}
        currency={currency}
        quantityUnit="股"
        state={state.kind === 'ready' ? { ...state, source: dataset } : state}
        fills={fills}
        selectedIds={selectedIds}
        retry={() => void context.refetch()}
      />
      {selectedEntry && (
        <DecisionSnapshotDetail
          fill={selectedEntry}
          title={exit ? '开仓决策快照' : undefined}
        />
      )}
      {exit && <DecisionSnapshotDetail fill={exit} title="平仓决策快照" />}
    </section>
  );
}
