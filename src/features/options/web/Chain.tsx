import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { privateOptions } from '../../../api/adminWeb';
import { optionsChain } from '../../../api/generated/sdk.gen';
import { DataClassLabel } from '../../../components/PanelDataClass';
import { SymbolBadge } from '../../../components/SymbolBadge';
import { DataState } from '../../../components/TerminalStates';
import { extractTickerRoot } from '../../../domain/market/watchlist';
import { InterestLink } from '../InterestLink';
import { ReadState, Source, Table, unknownReading } from './ReadComponents';

export type SelectedOptionContract = {
  underlyingConId: number;
  conId: number;
  summary: string;
  symbol: string;
};

const COMMON_UNDERLYING_CONIDS: readonly {
  symbol: string;
  conId: string;
}[] = [
  { symbol: 'SPY', conId: '756733' },
  { symbol: 'QQQ', conId: '320227571' },
  { symbol: 'AAPL', conId: '265598' },
  { symbol: 'MSFT', conId: '272093' },
  { symbol: 'NVDA', conId: '4815740' },
  { symbol: 'TSLA', conId: '76792991' },
];

export function Chain({
  instrument,
  selectedContractId,
  onSelect,
}: {
  instrument?: string;
  selectedContractId?: string;
  onSelect?: (conId: number, meta?: SelectedOptionContract) => void;
}) {
  const headingId = useId();
  const urlTicker = instrument ? extractTickerRoot(instrument) : '';
  const matchedPreset = COMMON_UNDERLYING_CONIDS.find(
    (item) => item.symbol === urlTicker,
  );
  const [underlyingInput, setUnderlyingInput] = useState(
    () => matchedPreset?.conId ?? '',
  );
  const [underlying, setUnderlying] = useState<string>();
  const [expiry, setExpiry] = useState<string>();
  const [after, setAfter] = useState<number>();
  const read = useQuery({
    queryKey: ['options-web', 'chain', underlying, expiry, after],
    enabled: Boolean(underlying),
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const data = (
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
      ).data;
      if (
        data.underlying_con_id !== Number(underlying) ||
        new Set(data.items.map((i) => i.con_id)).size !== data.items.length ||
        data.items.some((i) => expiry && i.expiry !== expiry)
      )
        throw new Error('Inconsistent chain identity');
      return data;
    },
  });
  const page = read.isError ? undefined : read.data;
  return (
    <section className="option-panel" aria-labelledby={headingId}>
      <div className="option-section-heading">
        <h2 id={headingId}>期权链</h2>
        {urlTicker && (
          <span className="option-note">
            当前关联标的：{urlTicker}
            {matchedPreset ? `（已预填 ConId ${matchedPreset.conId}）` : ''}
          </span>
        )}
      </div>
      <DataClassLabel kind="price-volume" />
      <div
        className="option-flow-preset-buttons"
        role="group"
        aria-label="常用标的快捷填入"
      >
        {COMMON_UNDERLYING_CONIDS.map((preset) => (
          <button
            key={preset.symbol}
            type="button"
            aria-pressed={underlyingInput === preset.conId}
            onClick={() => setUnderlyingInput(preset.conId)}
          >
            {preset.symbol}
          </button>
        ))}
      </div>
      <form
        className="option-filters"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const id = String(form.get('underlying') ?? underlyingInput).trim();
          const date = String(form.get('expiry') ?? '') || undefined;
          if (!id) return;
          if (underlying === id && expiry === date && after === undefined)
            void read.refetch();
          setUnderlying(id);
          setExpiry(date);
          setAfter(undefined);
        }}
      >
        <details className="option-advanced-conid" open>
          <summary>
            标的标识与到期日（支持上方标的快捷点选或手工核对 ConId）
          </summary>
          <div className="option-filters">
            <label className="option-field">
              标的 IBKR ConId
              <input
                name="underlying"
                type="number"
                required
                min={1}
                max={2147483647}
                value={underlyingInput}
                onChange={(event) => setUnderlyingInput(event.target.value)}
              />
            </label>
            <label className="option-field">
              期权链到期日（可选）
              <input name="expiry" type="date" />
            </label>
          </div>
        </details>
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
              {page.items.map((item) => {
                const summary = `${item.symbol} ${item.expiry} ${item.right === 'call' ? 'Call' : 'Put'} ${item.strike} (#${item.con_id})`;
                const isSelected =
                  selectedContractId !== undefined &&
                  selectedContractId === String(item.con_id);
                return (
                  <tr
                    key={item.con_id}
                    data-selected={isSelected || undefined}
                    onClick={
                      onSelect
                        ? () =>
                            onSelect(item.con_id, {
                              conId: item.con_id,
                              underlyingConId: page.underlying_con_id,
                              symbol: item.symbol,
                              summary,
                            })
                        : undefined
                    }
                    className={
                      onSelect ? 'option-chain-selectable-row' : undefined
                    }
                  >
                    <th scope="row">
                      {onSelect ? (
                        <>
                          <button
                            type="button"
                            aria-pressed={isSelected}
                            onClick={(event) => {
                              event.stopPropagation();
                              onSelect(item.con_id, {
                                conId: item.con_id,
                                underlyingConId: page.underlying_con_id,
                                symbol: item.symbol,
                                summary,
                              });
                            }}
                            aria-label={`选择流水合约 ${item.con_id}`}
                          >
                            {item.con_id}
                          </button>
                          {isSelected && (
                            <span
                              className="option-chain-linked-pill"
                              aria-hidden="true"
                            >
                              当前联动
                            </span>
                          )}
                        </>
                      ) : (
                        item.con_id
                      )}
                    </th>
                    <td onClick={(event) => event.stopPropagation()}>
                      <SymbolBadge instrument={item.symbol} />
                    </td>
                    <td>{item.expiry}</td>
                    <td>{item.right === 'call' ? 'Call' : 'Put'}</td>
                    <td>{item.strike}</td>
                    <td>{item.multiplier}</td>
                    <td>{item.primary_exchange ?? unknownReading}</td>
                    <td onClick={(event) => event.stopPropagation()}>
                      <InterestLink
                        underlyingConId={page.underlying_con_id}
                        expiry={item.expiry}
                        label="两日对比"
                      />
                    </td>
                  </tr>
                );
              })}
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
