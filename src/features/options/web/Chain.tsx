import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { privateOptions } from '../../../api/adminWeb';
import { optionsChain } from '../../../api/generated/sdk.gen';
import { DataClassLabel } from '../../../components/PanelDataClass';
import { DataState } from '../../../components/TerminalStates';
import { InterestLink } from '../InterestLink';
import { ReadState, Source, Table, unknownReading } from './ReadComponents';

export function Chain({ onSelect }: { onSelect?: (conId: number) => void }) {
  const headingId = useId();
  const [underlying, setUnderlying] = useState<string>();
  const [expiry, setExpiry] = useState<string>();
  const [after, setAfter] = useState<number>();
  const read = useQuery({
    queryKey: ['options-web', 'chain', underlying, expiry, after],
    enabled: Boolean(underlying),
    gcTime: 0,
    queryFn: async ({ signal }) =>
      (
        await optionsChain({
          ...privateOptions,
          signal,
          query: {
            underlying_con_id: Number(underlying),
            expiry,
            after_con_id: after,
            limit: 30,
          },
        })
      ).data,
  });
  const page = read.isError ? undefined : read.data;
  return (
    <section className="option-panel" aria-labelledby={headingId}>
      <h2 id={headingId}>期权链</h2>
      <DataClassLabel kind="price-volume" />
      <form
        className="option-filters"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const id = String(form.get('underlying'));
          const date = String(form.get('expiry') ?? '') || undefined;
          if (underlying === id && expiry === date && after === undefined)
            void read.refetch();
          setUnderlying(id);
          setExpiry(date);
          setAfter(undefined);
        }}
      >
        <label className="option-field">
          标的 IBKR ConId
          <input
            name="underlying"
            type="number"
            required
            min={1}
            max={2147483647}
          />
        </label>
        <label className="option-field">
          期权链到期日（可选）
          <input name="expiry" type="date" />
        </label>
        <div className="backtest-actions">
          <button className="refresh" type="submit">
            读取期权链
          </button>
        </div>
      </form>
      {underlying && <ReadState read={read} title="期权链" />}
      {page && (
        <>
          <Source access={page.access} at={page.as_of} />
          <p>
            标的 ConId {page.underlying_con_id} ·{' '}
            {page.discovery_complete ? '合约发现完成' : '合约发现未完成'}
          </p>
          <InterestLink
            underlyingConId={page.underlying_con_id}
            expiry={expiry}
          />
          {page.items.length === 0 ? (
            <DataState kind="empty" title="本页暂无期权合约" />
          ) : (
            <Table
              label="期权合约表"
              headers={[
                '合约 ConId',
                '标的',
                '到期日',
                '类型',
                '行权价',
                '乘数',
                '场所',
                '持仓量',
              ]}
            >
              {page.items.map((item) => (
                <tr key={item.con_id}>
                  <th scope="row">
                    {onSelect ? (
                      <button
                        type="button"
                        onClick={() => onSelect(item.con_id)}
                        aria-label={`选择流水合约 ${item.con_id}`}
                      >
                        {item.con_id}
                      </button>
                    ) : (
                      item.con_id
                    )}
                  </th>
                  <td>{item.symbol}</td>
                  <td>{item.expiry}</td>
                  <td>{item.right === 'call' ? 'Call' : 'Put'}</td>
                  <td>{item.strike}</td>
                  <td>{item.multiplier}</td>
                  <td>{item.primary_exchange ?? unknownReading}</td>
                  <td>
                    <InterestLink
                      underlyingConId={page.underlying_con_id}
                      expiry={item.expiry}
                      label="两日对比"
                    />
                  </td>
                </tr>
              ))}
            </Table>
          )}
          <div className="backtest-actions">
            {after !== undefined && (
              <button type="button" onClick={() => setAfter(undefined)}>
                期权链首页
              </button>
            )}
            {page.next_after_con_id != null && (
              <button
                type="button"
                onClick={() => setAfter(page.next_after_con_id ?? undefined)}
              >
                下一页合约
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
