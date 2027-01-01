import { useQuery } from '@tanstack/react-query';
import { useState, type CSSProperties } from 'react';
import { privateOptions } from '../../../api/adminWeb';
import { marketVenueDepth } from '../../../api/generated/sdk.gen';
import type { DepthBook, DepthSymbol } from '../../../api/generated/types.gen';
import { DataClassLabel } from '../../../components/PanelDataClass';
import { SymbolBadge } from '../../../components/SymbolBadge';
import { DataState } from '../../../components/TerminalStates';
import {
  decimalAdd,
  decimalBarPercent,
  fixedDecimal,
  maxDecimalMagnitude,
  zeroDecimal,
} from '../../../domain/decimal';
import {
  cashUnderlyingSymbol,
  extractTickerRoot,
  isBareSymbol,
} from '../../../domain/market/watchlist';
import { ReadState, Source, Table, unknownReading } from './ReadComponents';

const presetDepthSymbols: readonly string[] = [
  'QQQ',
  'AAPL',
  'MSFT',
  'NVDA',
  'AMZN',
  'GOOGL',
  'META',
  'TSLA',
];

const depthState: Record<DepthBook['state'], string> = {
  permission_unconfirmed: '权限未确认',
  awaiting: '等待场所档位',
  receiving: '正在接收',
  reset: '盘口已重置',
  inactive: '未订阅场所深度',
  failed: '场所深度失败',
};

export function VenueDepth({
  initialInstrument,
}: {
  initialInstrument?: string;
} = {}) {
  const urlSymbol = initialInstrument
    ? cashUnderlyingSymbol(extractTickerRoot(initialInstrument))
    : '';
  const [symbol, setSymbol] = useState<string>();
  const [customDraft, setCustomDraft] = useState(() =>
    urlSymbol && !presetDepthSymbols.includes(urlSymbol) ? urlSymbol : '',
  );
  const selectOptions = Array.from(
    new Set([
      ...presetDepthSymbols,
      ...(urlSymbol && isBareSymbol(urlSymbol) ? [urlSymbol] : []),
      ...(symbol && isBareSymbol(symbol) ? [symbol] : []),
    ]),
  );

  const read = useQuery({
    queryKey: ['options-web', 'depth', symbol],
    enabled: Boolean(symbol),
    gcTime: 0,
    queryFn: async ({ signal }) => {
      if (!symbol) throw new Error('Missing venue symbol');
      return (
        await marketVenueDepth({
          ...privateOptions,
          signal,
          query: { symbol: symbol as DepthSymbol },
        })
      ).data;
    },
  });
  const book = read.isError ? undefined : read.data;
  const depthMetrics =
    book &&
    book.state === 'receiving' &&
    (book.bids.length > 0 || book.asks.length > 0)
      ? (() => {
          let bidSum = zeroDecimal;
          let askSum = zeroDecimal;
          for (const row of book.bids) {
            const p = fixedDecimal(row.size);
            if (p) bidSum = decimalAdd(bidSum, p);
          }
          for (const row of book.asks) {
            const p = fixedDecimal(row.size);
            if (p) askSum = decimalAdd(askSum, p);
          }
          const totalSum = decimalAdd(bidSum, askSum);
          const bidPermille =
            totalSum.units > 0n
              ? (bidSum.units *
                  10n ** BigInt(Math.max(0, totalSum.places - bidSum.places)) *
                  1000n) /
                (totalSum.units *
                  10n ** BigInt(Math.max(0, bidSum.places - totalSum.places)))
              : 500n;
          const clampedBidPermille =
            bidPermille < 0n ? 0n : bidPermille > 1000n ? 1000n : bidPermille;
          const askPermille = 1000n - clampedBidPermille;
          const fmtPermille = (pm: bigint) =>
            `${(pm / 10n).toString()}.${(pm % 10n).toString()}%`;
          const bidSharePct = Number(clampedBidPermille) / 10;
          const peakSize = maxDecimalMagnitude([
            ...book.bids.map((r) => r.size),
            ...book.asks.map((r) => r.size),
          ]);
          return {
            hasTotal: totalSum.units > 0n,
            bidSharePct,
            bidShareText: fmtPermille(clampedBidPermille),
            askShareText: fmtPermille(askPermille),
            peakSize,
          };
        })()
      : null;

  return (
    <section className="option-panel" aria-labelledby="live-option-depth">
      <div className="option-section-heading">
        <h2 id="live-option-depth">标的场所深度</h2>
        {urlSymbol && (
          <button
            type="button"
            onClick={() => setSymbol(urlSymbol)}
            aria-label={`读取关联标的 ${urlSymbol} 场所深度`}
          >
            读取关联标的 {urlSymbol} 深度
          </button>
        )}
      </div>
      <DataClassLabel kind="detail" />
      <div className="option-filters">
        <label className="option-field">
          Nasdaq 深度标的
          <select
            value={symbol ?? ''}
            onChange={(event) => {
              const next = event.target.value.trim().toUpperCase();
              setSymbol(next || undefined);
            }}
          >
            <option value="">选择标的</option>
            {selectOptions.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        </label>
        <form
          className="option-custom-depth-form"
          onSubmit={(event) => {
            event.preventDefault();
            const normalized = customDraft.trim().toUpperCase();
            if (isBareSymbol(normalized)) {
              setSymbol(normalized);
            }
          }}
        >
          <label className="option-field">
            自定义深度标的代号
            <input
              aria-label="自定义深度标的代号"
              value={customDraft}
              placeholder="如 SPY、AMD、AVGO"
              maxLength={10}
              onChange={(event) => setCustomDraft(event.target.value)}
            />
          </label>
          <div className="backtest-actions">
            <button
              type="submit"
              disabled={!isBareSymbol(customDraft.trim().toUpperCase())}
            >
              查询该标的深度
            </button>
          </div>
        </form>
      </div>
      {symbol && !read.isPending && !read.isError && (
        <div className="backtest-actions">
          <button
            type="button"
            className="refresh"
            onClick={() => void read.refetch()}
          >
            刷新场所深度
          </button>
        </div>
      )}
      {symbol && <ReadState read={read} title="场所深度" />}
      {book && (
        <>
          <Source access={book.access} at={book.received_at} />
          <p>
            <SymbolBadge instrument={book.symbol} /> · {book.venue} ·{' '}
            {depthState[book.state]}
            {book.failure && ` · ${book.failure}`} · 返回档数{' '}
            {book.returned_rows} / {book.requested_rows} · marketDataType{' '}
            {book.market_data_type ?? unknownReading}
          </p>
          <p>
            权限确认 · 股票 L1{' '}
            {book.permissions.equity_l1_confirmed ? '已确认' : '未确认'} ·
            TotalView{' '}
            {book.permissions.totalview_confirmed ? '已确认' : '未确认'} · EDS{' '}
            {book.permissions.eds_confirmed ? '已确认' : '未确认'}
          </p>
          {book.state !== 'receiving' ||
          (!book.bids.length && !book.asks.length) ? (
            <DataState kind="empty" title="当前暂无可展示的深度档位" />
          ) : (
            <>
              {depthMetrics?.hasTotal && (
                <div className="option-depth-balance" aria-hidden="true">
                  <span className="option-depth-bid-label">
                    买盘占比 {depthMetrics.bidShareText}
                  </span>
                  <span className="option-depth-meter">
                    <i
                      data-side="bids"
                      style={{ width: `${depthMetrics.bidSharePct}%` }}
                    />
                    <i
                      data-side="asks"
                      style={{ width: `${100 - depthMetrics.bidSharePct}%` }}
                    />
                  </span>
                  <span className="option-depth-ask-label">
                    卖盘占比 {depthMetrics.askShareText}
                  </span>
                </div>
              )}
              <Table label="场所深度档位" headers={['方向', '价格', '数量']}>
                {(['bids', 'asks'] as const).flatMap((side) =>
                  book[side].map(({ price, size }, index) => {
                    const barPct = depthMetrics
                      ? decimalBarPercent(size, depthMetrics.peakSize)
                      : 0;
                    return (
                      <tr key={`${side}/${index}`}>
                        <th scope="row" data-depth-side={side}>
                          {side === 'bids' ? '买' : '卖'}
                        </th>
                        <td>{price}</td>
                        <td
                          data-depth-side={barPct > 0 ? side : undefined}
                          style={
                            barPct > 0
                              ? ({ '--bar-pct': `${barPct}%` } as CSSProperties)
                              : undefined
                          }
                        >
                          {size}
                        </td>
                      </tr>
                    );
                  }),
                )}
              </Table>
            </>
          )}
        </>
      )}
    </section>
  );
}
