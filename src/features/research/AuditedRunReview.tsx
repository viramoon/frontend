import { useQuery } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { requestStatus } from '../../api/adminWeb';
import {
  readAllBacktestReviewBlocked,
  readAllBacktestReviewFills,
  readBacktestReviewBars,
  readBacktestReviewFills,
} from '../../api/backtestReview';
import {
  BlockedOrdersTable,
  ReviewFillsTable,
  RoundTripTable,
} from '../../components/BacktestTradeReview';
import { BacktestReviewNotice } from '../../components/BacktestReviewNotice';
import {
  pairReviewFills,
  tradeExcursions,
  type ReviewFill,
  type ReviewTrade,
  type TradeExcursion,
} from '../../domain/backtestReview';
import { FillReview, type ReviewSelection } from './FillReview';
import { runReviewReadOptions } from './runReviewQuery';

const noFills: readonly ReviewFill[] = [];
const instrumentBatchSize = 4;
const fillPageSize = 50;

type ExcursionStatus =
  | 'denied'
  | 'source_denied'
  | 'missing'
  | 'rate_limited'
  | 'error';

type InstrumentTrades = { start: string; end: string; trades: ReviewTrade[] };
type CompletedExcursions = {
  values: [string, TradeExcursion][];
  outcome?: 'source_denied' | 'missing';
};

async function readExcursions(
  id: string,
  trades: readonly ReviewTrade[],
  sessions: readonly string[],
  completed: Map<string, CompletedExcursions>,
  signal: AbortSignal,
) {
  const groups = new Map<string, InstrumentTrades>();
  for (const trade of trades) {
    const start = trade.entry.session;
    const end = trade.exit.session;
    const group = groups.get(trade.instrument) ?? { start, end, trades: [] };
    if (start < group.start) group.start = start;
    if (end > group.end) group.end = end;
    group.trades.push(trade);
    groups.set(trade.instrument, group);
  }
  const outcomes = new Set<ExcursionStatus>();
  const instruments = [...groups].filter(
    ([instrument]) => !completed.has(instrument),
  );
  for (
    let offset = 0;
    offset < instruments.length;
    offset += instrumentBatchSize
  ) {
    if (outcomes.has('rate_limited') || outcomes.has('denied')) break;
    await Promise.all(
      instruments
        .slice(offset, offset + instrumentBatchSize)
        .map(async ([instrument_id, group]) => {
          try {
            const result = await readBacktestReviewBars(
              id,
              { instrument_id, start: group.start, end: group.end },
              signal,
            );
            if (result.state !== 'available') {
              completed.set(instrument_id, {
                values: [],
                outcome:
                  result.reason === 'source_not_allowed'
                    ? 'source_denied'
                    : 'missing',
              });
              return;
            }
            const values: CompletedExcursions['values'] = group.trades.map(
              (trade) => [
                trade.id,
                tradeExcursions(trade, result.bars, sessions),
              ],
            );
            completed.set(instrument_id, {
              values,
              outcome: values.some(
                ([, value]) => value.mae === null || value.mfe === null,
              )
                ? 'missing'
                : undefined,
            });
          } catch (error) {
            signal.throwIfAborted();
            const status = requestStatus(error);
            if (status === 429) outcomes.add('rate_limited');
            else if (status === 401 || status === 403) outcomes.add('denied');
            else outcomes.add('error');
          }
        }),
    );
  }
  const values = new Map<string, TradeExcursion>();
  for (const result of completed.values()) {
    if (result.outcome) outcomes.add(result.outcome);
    for (const [trade, value] of result.values) values.set(trade, value);
  }
  return { values, outcomes };
}

const excursionMessages = {
  denied: '当前会话无权读取部分或全部持仓区间日线。',
  source_denied: '部分或全部持仓区间日线的数据源许可不允许用于复盘。',
  missing: '部分或全部交易的持仓区间缺少完整日线高低点。',
  rate_limited:
    '持仓区间日线读取达到频率限制。稍后可继续读取剩余标的，已计算的数值会保留。',
  error: '部分或全部持仓区间日线读取失败。',
};

export function AuditedRunReview({
  id,
  currency,
  dataset,
  sessions,
}: {
  id: string;
  currency: string;
  dataset: string;
  sessions: readonly string[];
}) {
  const [selection, setSelection] = useState<ReviewSelection>();
  const [cursors, setCursors] = useState([0]);
  const opener = useRef<HTMLElement>(null);
  const completedExcursions = useRef(new Map<string, CompletedExcursions>());
  const cursor = cursors[cursors.length - 1];
  const key = ['research', 'web', 'backtest-review', id];
  const fullFills = useQuery({
    ...runReviewReadOptions,
    queryKey: [...key, 'all-fills'],
    queryFn: ({ signal }) => readAllBacktestReviewFills(id, {}, signal),
  });
  const fillPage = useQuery({
    ...runReviewReadOptions,
    queryKey: [...key, 'fills', cursor],
    queryFn: ({ signal }) =>
      readBacktestReviewFills(id, { cursor, limit: fillPageSize }, signal),
  });
  const blocked = useQuery({
    ...runReviewReadOptions,
    queryKey: [...key, 'blocked'],
    queryFn: ({ signal }) => readAllBacktestReviewBlocked(id, {}, signal),
  });
  const fills =
    fullFills.data?.state === 'available' ? fullFills.data.items : noFills;
  const trades = useMemo(() => pairReviewFills(fills), [fills]);
  const heldTrades = useMemo(
    () => trades.filter(({ entry, exit }) => entry.session < exit.session),
    [trades],
  );
  const excursions = useQuery({
    ...runReviewReadOptions,
    enabled: heldTrades.length > 0,
    queryKey: [...key, 'excursions'],
    queryFn: ({ signal }) =>
      readExcursions(
        id,
        heldTrades,
        sessions,
        completedExcursions.current,
        signal,
      ),
  });
  const outcomes = excursions.data?.outcomes;
  const page = fillPage.data?.state === 'available' ? fillPage.data : undefined;
  const markers = useMemo(() => {
    if (fullFills.data?.state === 'available') return fills;
    const visible = new Map((page?.items ?? []).map((fill) => [fill.id, fill]));
    if (selection?.kind === 'fill')
      visible.set(selection.fill.id, selection.fill);
    return [...visible.values()];
  }, [fullFills.data, fills, page, selection]);

  function select(next: ReviewSelection) {
    if (document.activeElement instanceof HTMLElement)
      opener.current = document.activeElement;
    setSelection(next);
  }

  return (
    <>
      <FillReview
        id={id}
        selection={selection}
        preview={fills[0] ?? page?.items[0]}
        fills={markers}
        currency={currency}
        dataset={dataset}
        close={() => {
          setSelection(undefined);
          opener.current?.focus();
        }}
      />
      <BacktestReviewNotice
        query={fullFills}
        label="配对交易的成交记录"
        status={requestStatus(fullFills.error)}
      />
      {fullFills.data?.state === 'available' && (
        <>
          {heldTrades.length > 0 && excursions.isPaused && (
            <p role="status">离线时无法读取计算 MAE/MFE 所需的日线。</p>
          )}
          {heldTrades.length > 0 &&
            !excursions.isPaused &&
            excursions.isPending && (
              <p role="status">正在读取持仓区间日线并计算 MAE/MFE…</p>
            )}
          {outcomes &&
            [...outcomes].map((outcome) => (
              <p className="job-note" key={outcome}>
                {excursionMessages[outcome]}
              </p>
            ))}
          {(excursions.isError ||
            outcomes?.has('error') ||
            outcomes?.has('rate_limited')) && (
            <div className="backtest-actions">
              {excursions.isError && (
                <p role="alert">未能读取计算 MAE/MFE 所需的日线。</p>
              )}
              <button
                type="button"
                disabled={excursions.isFetching}
                onClick={() => void excursions.refetch()}
              >
                {outcomes?.has('rate_limited')
                  ? '继续读取持仓区间日线'
                  : '重读持仓区间日线'}
              </button>
            </div>
          )}
          <RoundTripTable
            trades={trades}
            selectedId={
              selection?.kind === 'trade' ? selection.trade.id : undefined
            }
            excursions={excursions.data?.values}
            onSelect={(trade) => select({ kind: 'trade', trade })}
          />
        </>
      )}
      <section
        className="result-section"
        aria-labelledby="audited-fill-heading"
      >
        <h3 id="audited-fill-heading">全量模拟成交</h3>
        <BacktestReviewNotice
          query={fillPage}
          label="全量模拟成交"
          status={requestStatus(fillPage.error)}
        />
        {page && (
          <ReviewFillsTable
            fills={page.items}
            selectedId={
              selection?.kind === 'fill' ? selection.fill.id : undefined
            }
            onSelect={(fill) => select({ kind: 'fill', fill })}
          />
        )}
        {(cursors.length > 1 || page?.next_cursor != null) && (
          <div className="backtest-actions" role="group" aria-label="成交分页">
            <button
              type="button"
              disabled={cursors.length === 1}
              onClick={() => setCursors((previous) => previous.slice(0, -1))}
            >
              上一页成交
            </button>
            <span>第 {cursors.length} 页</span>
            <button
              type="button"
              disabled={page?.next_cursor == null}
              onClick={() => {
                const next = page?.next_cursor;
                if (next != null && next > cursor)
                  setCursors((previous) => [...previous, next]);
              }}
            >
              下一页成交
            </button>
          </div>
        )}
      </section>
      <section
        className="result-section"
        aria-labelledby="audited-blocked-heading"
      >
        <h3 id="audited-blocked-heading">被阻止或削减的订单</h3>
        <BacktestReviewNotice
          query={blocked}
          label="被阻止或削减的订单"
          status={requestStatus(blocked.error)}
        />
        {blocked.data?.state === 'available' && (
          <BlockedOrdersTable orders={blocked.data.items} />
        )}
      </section>
    </>
  );
}
