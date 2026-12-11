import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { requestStatus } from '../../api/adminWeb';
import { fillTime, readFillMarketContext } from '../../api/fillMarketContext';
import { MarketChart } from '../../components/MarketChart';
import type { ResearchAdapter, RunResult } from '../../domain/research/adapter';

const periodLabel = { '1h': '1 小时', '4h': '4 小时' };

export function FillReview({
  fill,
  currency,
  source,
  close,
}: {
  fill: RunResult['ledger'][number];
  currency: string;
  source: ResearchAdapter['source'];
  close: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const time = fillTime(fill.fillNanos);
  const context = useQuery({
    enabled: source === 'web',
    networkMode: 'online',
    gcTime: 0,
    staleTime: 0,
    retry: false,
    queryKey: [
      'research',
      'fill-market-context',
      fill.instrument,
      fill.session,
      fill.fillNanos,
    ],
    queryFn: ({ signal }) =>
      readFillMarketContext(
        {
          instrument: fill.instrument,
          session: fill.session,
          nanos: fill.fillNanos,
        },
        signal,
      ),
  });
  useEffect(() => panel.current?.focus(), [fill]);
  const result = context.data;
  const status = requestStatus(context.error);
  return (
    <section
      className="trade-review research-stack"
      ref={panel}
      aria-labelledby="fill-review-heading"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close();
      }}
    >
      <div className="panel-heading research-panel-heading">
        <h4 id="fill-review-heading">模拟成交 K 线上下文</h4>
        <button type="button" onClick={close}>
          关闭成交上下文
        </button>
      </div>
      <p className="review-number">
        {fill.instrument} · 会话 {fill.session}
        {time && (
          <>
            {' '}
            · 成交时间（UTC） <time dateTime={time}>{time}</time>
          </>
        )}
      </p>
      {source === 'fixture' ? (
        <p className="job-note">
          此合成模拟成交未提供对应的 K 线。可查看上方账本读数。
        </p>
      ) : context.isPaused ? (
        <p role="status">离线时无法读取 K 线上下文。</p>
      ) : context.isFetching || context.isPending ? (
        <p role="status">正在读取 K 线上下文…</p>
      ) : result?.kind === 'denied' || status === 401 || status === 403 ? (
        <p role="alert">当前会话无权读取此 K 线上下文。</p>
      ) : context.isError || result?.kind === 'incomplete' ? (
        <div className="backtest-actions">
          <p role="status">
            当前可读取的行情范围有限，未确认该成交对应的 K 线。
          </p>
          <button type="button" onClick={() => void context.refetch()}>
            重新读取 K 线
          </button>
        </div>
      ) : result?.kind === 'match' ? (
        <>
          <p className="job-note">
            {time
              ? '已定位覆盖成交时刻的 K 线。'
              : '已定位同一 UTC 会话日。报告只提供成交日期。'}{' '}
            {periodLabel[result.period]} · {result.source} · 读取时点{' '}
            <time dateTime={result.asOf}>{result.asOf}</time>
          </p>
          <MarketChart
            bars={result.bars}
            instrument={fill.instrument}
            currency={currency}
            quantityUnit="股"
          />
          <p className="job-note">
            图表展示可读取的行情历史。运行清单记录回测使用的数据快照。
          </p>
        </>
      ) : (
        <p className="job-note">当前已授权的行情记录中没有对应的 K 线。</p>
      )}
    </section>
  );
}
