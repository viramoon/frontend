import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { privateOptions } from '../../../api/adminWeb';
import { marketVenueDepth } from '../../../api/generated/sdk.gen';
import type { DepthBook, DepthSymbol } from '../../../api/generated/types.gen';
import { DataClassLabel } from '../../../components/PanelDataClass';
import { DataState } from '../../../components/TerminalStates';
import { ReadState, Source, Table, unknownReading } from './ReadComponents';

const depthSymbols: DepthSymbol[] = [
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

export function VenueDepth() {
  const [symbol, setSymbol] = useState<DepthSymbol>();
  const read = useQuery({
    queryKey: ['options-web', 'depth', symbol],
    enabled: Boolean(symbol),
    gcTime: 0,
    queryFn: async ({ signal }) => {
      if (!symbol) throw new Error('Missing venue symbol');
      return (
        await marketVenueDepth({ ...privateOptions, signal, query: { symbol } })
      ).data;
    },
  });
  const book = read.isError ? undefined : read.data;
  return (
    <section className="option-panel" aria-labelledby="live-option-depth">
      <h2 id="live-option-depth">标的场所深度</h2>
      <DataClassLabel kind="detail" />
      <label className="option-field">
        Nasdaq 深度标的
        <select
          value={symbol ?? ''}
          onChange={(event) =>
            setSymbol(depthSymbols.find((id) => id === event.target.value))
          }
        >
          <option value="">选择标的</option>
          {depthSymbols.map((id) => (
            <option key={id}>{id}</option>
          ))}
        </select>
      </label>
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
            {book.symbol} · {book.venue} · {depthState[book.state]}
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
            <Table label="场所深度档位" headers={['方向', '价格', '数量']}>
              {(['bids', 'asks'] as const).flatMap((side) =>
                book[side].map(({ price, size }, index) => (
                  <tr key={`${side}/${index}`}>
                    <th scope="row">{side === 'bids' ? '买' : '卖'}</th>
                    <td>{price}</td>
                    <td>{size}</td>
                  </tr>
                )),
              )}
            </Table>
          )}
        </>
      )}
    </section>
  );
}
