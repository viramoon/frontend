import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import type {
  AccountActivityData,
  AccountActivityPage,
  AccountEvent,
  AccountSummary,
} from '../../api/generated/types.gen';
import { readAccountEvents } from '../../api/portfolioWeb';
import { decimalBarPercent, decimalSign } from '../../domain/decimal';
import { OperationError } from '../../domain/operations';
import { Amount, Indicator, labels, Stamp, State, Toggle } from './AccountUI';
import { accountScope, dayMs, duration } from './accountMath';

const tabs = {
  trade: '平仓盈亏',
  fill: '成交记录',
  group: '组合归因',
  flow: '资金流水',
  order: 'Paper 对账',
};
type Tab = keyof typeof tabs;
export type Selection = {
  kind: Tab;
  symbol?: string;
  strategy?: string;
  from?: string;
  to?: string;
  group?: string;
};
type Params = AccountActivityData['query'];

function requestOf(
  id: string,
  selection: Selection,
  cursor: string | undefined,
): Params {
  const { kind, symbol, strategy, group, from, to } = selection;
  return {
    account: id,
    kind,
    symbol: symbol || undefined,
    strategy: strategy || undefined,
    group_id: group || undefined,
    from_ms: from ? Date.parse(from + 'T00:00:00Z') : undefined,
    until_ms: to ? Date.parse(to + 'T00:00:00Z') + dayMs : undefined,
    limit: 20,
    cursor,
  };
}

function replayPage(
  account: AccountSummary,
  all: AccountEvent[],
  q: Params,
): AccountActivityPage {
  const matches = all
    .filter(
      (e) =>
        e.kind === q.kind &&
        (!q.symbol || q.symbol === e.symbol) &&
        (!q.strategy || q.strategy === e.strategy) &&
        (!q.group_id || q.group_id === e.group_id) &&
        e.at_ms >= (q.from_ms ?? 0) &&
        e.at_ms < (q.until_ms ?? Infinity),
    )
    .sort((a, b) => b.at_ms - a.at_ms || b.event_id.localeCompare(a.event_id));
  const start = Number(q.cursor ?? 0);
  const end = start + (q.limit ?? 20);
  return {
    account: account.id,
    view_id: account.view_id,
    as_of_ms: account.as_of_ms ?? 0,
    state: account.state,
    items: matches.slice(start, end),
    next_cursor: matches.length > end ? String(end) : null,
  };
}

function strategyName(value: string) {
  return value === 'mixed' || value === 'unassigned' ? labels[value] : value;
}

function Detail({ row }: { row: AccountEvent }) {
  const financial = row.kind === 'trade' || row.kind === 'group';
  const order = row.kind === 'order';
  const fill = row.kind === 'fill';
  return (
    <div className="ac-detail">
      <dl className="ac-detail-grid">
        <Indicator name="事件时间 UTC">
          <Stamp at={row.at_ms} />
        </Indicator>
        {row.strategy && (
          <Indicator name="策略">{strategyName(row.strategy)}</Indicator>
        )}
        {row.group_id && <Indicator name="组合">{row.group_id}</Indicator>}
        {row.asset && (
          <Indicator name="资产与方向">
            {labels[row.asset] ?? row.asset} ·{' '}
            {labels[row.action] ?? row.action}
          </Indicator>
        )}
        {row.bucket && (
          <Indicator name="持仓侧">
            {labels[row.bucket] ?? row.bucket}
          </Indicator>
        )}
        {row.sector && (
          <Indicator name="板块">
            {row.sector === 'other' ? '未分类' : row.sector}
          </Indicator>
        )}
        {row.quantity != null && (
          <Indicator name="带方向数量">
            <Amount value={row.quantity} exact />
          </Indicator>
        )}
        {financial && (
          <>
            <Indicator name="开始时间 UTC">
              {row.opened_ms != null ? (
                <Stamp at={row.opened_ms} />
              ) : (
                '缺期初记录'
              )}
            </Indicator>
            <Indicator name="持有期">
              {duration(row.opened_ms, row.at_ms)}
            </Indicator>
            {row.kind === 'trade' ? (
              <Indicator name="入场价">
                <Amount value={row.entry_price} exact />
              </Indicator>
            ) : (
              <Indicator name="已匹配合约数">
                {row.observations ?? '—'}
              </Indicator>
            )}
            <Indicator name="毛盈亏">
              <Amount value={row.gross} unit={row.currency} tone exact />
            </Indicator>
            <Indicator name="资金费">
              <Amount value={row.funding} exact tone unit={row.currency} />
            </Indicator>
            <Indicator name="净盈亏">
              <Amount value={row.net} unit={row.currency} tone exact />
            </Indicator>
            <Indicator name="名义收益率">
              <Amount value={row.return_pct} exact tone unit="%" />
            </Indicator>
          </>
        )}
        {row.kind === 'trade' && (
          <>
            <Indicator name="最大浮盈 MFE">
              <Amount value={row.mfe} exact tone unit={row.currency} />
            </Indicator>
            <Indicator name="最大浮亏 MAE">
              <Amount value={row.mae} exact tone unit={row.currency} />
            </Indicator>
            <Indicator name="持仓估价样本">
              {row.observations ?? 0} 次
            </Indicator>
          </>
        )}
        {order && (
          <>
            <Indicator name="委托限价">
              <Amount value={row.limit_price} exact />
            </Indicator>
            <Indicator name="已成交量">
              <Amount value={row.filled} exact />
            </Indicator>
            <Indicator name="委托状态">
              {row.status ? (labels[row.status] ?? row.status) : '—'}
            </Indicator>
          </>
        )}
        {(order || fill) && (
          <Indicator name="参考价">
            <Amount value={row.reference} exact />
          </Indicator>
        )}
        {(order || fill || row.kind === 'trade') && (
          <>
            <Indicator name={order ? '成交均价' : fill ? '成交价' : '退出价'}>
              <Amount value={row.price} exact />
            </Indicator>
            <Indicator name="滑点成本（正为不利）">
              <Amount value={row.slippage} exact unit={row.currency} />
            </Indicator>
          </>
        )}
        {row.amount != null && (
          <Indicator
            name={
              row.kind === 'flow'
                ? '带方向金额'
                : fill
                  ? '成交额'
                  : '入场名义金额'
            }
          >
            <Amount value={row.amount} unit={row.currency} exact />
          </Indicator>
        )}
        {row.kind !== 'flow' && (
          <Indicator name="手续费">
            <Amount
              value={row.fee}
              exact
              unit={row.fee_currency ?? row.currency}
            />
          </Indicator>
        )}
        {row.check && (
          <Indicator name="核验结果">
            {labels[row.check] ?? row.check}
          </Indicator>
        )}
      </dl>
      <div className="ac-references">
        {row.trace && (
          <span>
            追踪号 <code>{row.trace}</code>
          </span>
        )}
        {row.order_key && (
          <span>
            委托引用 <code>{row.order_key}</code>
          </span>
        )}
        <span>
          记录编号 <code>{row.event_id}</code>
        </span>
      </div>
    </div>
  );
}

const headers: Record<Tab, string[]> = {
  trade: [
    '方向',
    '数量',
    '入场价',
    '退出价',
    '双边费用',
    '资金费',
    '净盈亏',
    '收益率',
    '持有期',
  ],
  group: [
    '合约数',
    '入场名义金额',
    '毛盈亏',
    '费用',
    '资金费',
    '净盈亏',
    '收益率',
  ],
  fill: ['方向', '数量', '成交价', '成交额', '手续费', '滑点成本'],
  flow: ['类别', '带方向金额'],
  order: [
    '方向',
    '委托量',
    '成交量',
    '限价',
    '均价',
    '手续费',
    '滑点成本',
    '状态',
  ],
};
function JournalRow({ item: r, kind }: { item: AccountEvent; kind: Tab }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <tr className={open ? 'ac-expanded' : ''}>
        <th scope="row">
          <button
            type="button"
            className="ac-event"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <span aria-hidden="true">{open ? '−' : '＋'}</span>
            {r.symbol ?? r.group_id ?? r.currency}
          </button>
        </th>
        <td>
          <Stamp at={r.at_ms} />
        </td>
        <td>{r.currency}</td>
        {kind === 'group' ? (
          <td>{r.observations ?? '—'}</td>
        ) : (
          <td>{labels[r.action] ?? r.action}</td>
        )}
        {(kind === 'trade' || kind === 'order' || kind === 'fill') && (
          <td>
            <Amount value={r.quantity} exact />
          </td>
        )}
        {kind === 'order' && (
          <>
            <td>
              <Amount value={r.filled} exact />
            </td>
            <td>
              <Amount value={r.limit_price} exact />
            </td>
          </>
        )}
        {kind === 'trade' && (
          <td>
            <Amount value={r.entry_price} exact />
          </td>
        )}
        {(kind === 'order' || kind === 'trade' || kind === 'fill') && (
          <td>
            <Amount value={r.price} exact />
          </td>
        )}
        {(kind === 'fill' || kind === 'group' || kind === 'flow') && (
          <td>
            <Amount value={r.amount} tone={kind === 'flow'} exact />
          </td>
        )}
        {kind === 'group' && (
          <td>
            <Amount value={r.gross} tone exact />
          </td>
        )}
        {kind !== 'flow' && (
          <td>
            <Amount
              value={r.fee}
              unit={r.fee_currency !== r.currency ? (r.fee_currency ?? '') : ''}
              exact
            />
          </td>
        )}
        {(kind === 'trade' || kind === 'group') && (
          <>
            <td>
              <Amount value={r.funding} exact tone />
            </td>
            <td>
              <Amount value={r.net} exact tone />
            </td>
            <td>
              <Amount value={r.return_pct} tone unit="%" />
            </td>
          </>
        )}
        {kind === 'trade' && <td>{duration(r.opened_ms, r.at_ms)}</td>}
        {(kind === 'fill' || kind === 'order') && (
          <td>
            <Amount value={r.slippage} exact />
          </td>
        )}
        {kind === 'order' && (
          <td>{r.status ? (labels[r.status] ?? r.status) : '—'}</td>
        )}
        <td>{r.strategy ? strategyName(r.strategy) : '—'}</td>
        <td>{r.check ? (labels[r.check] ?? r.check) : '—'}</td>
      </tr>
      {open && (
        <tr>
          <td className="ac-expand-cell" colSpan={5 + headers[kind].length}>
            <Detail row={r} />
          </td>
        </tr>
      )}
    </>
  );
}

function JournalPageDigest({
  items,
  kind,
}: {
  items: AccountEvent[];
  kind: Tab;
}) {
  if (items.length === 0) return null;

  if (kind === 'trade' || kind === 'group') {
    let winCount = 0;
    let lossCount = 0;
    let flatCount = 0;
    for (const item of items) {
      const sign = decimalSign(item.net);
      if (sign === 1) winCount += 1;
      else if (sign === -1) lossCount += 1;
      else flatCount += 1;
    }
    const pairTotal = winCount + lossCount;
    const winPct =
      pairTotal > 0
        ? decimalBarPercent(String(winCount), String(pairTotal))
        : 0;
    const lossPct =
      pairTotal > 0
        ? decimalBarPercent(String(lossCount), String(pairTotal))
        : 0;
    return (
      <div className="ac-journal-digest" data-kind={kind} aria-hidden="true">
        <span className="ac-digest-pill">本页 {items.length} 笔</span>
        <span className="ac-digest-stat" data-tone="gain">
          盈利 {winCount} 笔
        </span>
        {pairTotal > 0 && (
          <span className="ac-digest-bar">
            {winCount > 0 && (
              <i
                data-tone="gain"
                style={{ width: `${winPct}%`, flexGrow: winPct }}
              />
            )}
            {lossCount > 0 && (
              <i
                data-tone="loss"
                style={{ width: `${lossPct}%`, flexGrow: lossPct }}
              />
            )}
          </span>
        )}
        <span className="ac-digest-stat" data-tone="loss">
          亏损 {lossCount} 笔
        </span>
        {flatCount > 0 && (
          <span className="ac-digest-stat">持平/待核 {flatCount} 笔</span>
        )}
      </div>
    );
  }

  if (kind === 'fill' || kind === 'order') {
    let buyCount = 0;
    let sellCount = 0;
    let otherCount = 0;
    for (const item of items) {
      const act = item.action.toLowerCase();
      if (act === 'buy' || (act !== 'sell' && decimalSign(item.quantity) === 1))
        buyCount += 1;
      else if (act === 'sell' || decimalSign(item.quantity) === -1)
        sellCount += 1;
      else otherCount += 1;
    }
    const pairTotal = buyCount + sellCount;
    const buyPct =
      pairTotal > 0
        ? decimalBarPercent(String(buyCount), String(pairTotal))
        : 0;
    const sellPct =
      pairTotal > 0
        ? decimalBarPercent(String(sellCount), String(pairTotal))
        : 0;
    return (
      <div className="ac-journal-digest" data-kind={kind} aria-hidden="true">
        <span className="ac-digest-pill">本页 {items.length} 笔</span>
        <span className="ac-digest-stat" data-tone="gain">
          买入 {buyCount} 笔
        </span>
        {pairTotal > 0 && (
          <span className="ac-digest-bar">
            {buyCount > 0 && (
              <i
                data-tone="gain"
                style={{ width: `${buyPct}%`, flexGrow: buyPct }}
              />
            )}
            {sellCount > 0 && (
              <i
                data-tone="loss"
                style={{ width: `${sellPct}%`, flexGrow: sellPct }}
              />
            )}
          </span>
        )}
        <span className="ac-digest-stat" data-tone="loss">
          卖出 {sellCount} 笔
        </span>
        {otherCount > 0 && (
          <span className="ac-digest-stat">其他 {otherCount} 笔</span>
        )}
      </div>
    );
  }

  let inflowCount = 0;
  let outflowCount = 0;
  let neutralCount = 0;
  for (const item of items) {
    const sign = decimalSign(item.amount);
    if (sign === 1 || (sign === null && item.action === 'deposit'))
      inflowCount += 1;
    else if (sign === -1 || (sign === null && item.action === 'withdrawal'))
      outflowCount += 1;
    else neutralCount += 1;
  }
  const pairTotal = inflowCount + outflowCount;
  const inflowPct =
    pairTotal > 0
      ? decimalBarPercent(String(inflowCount), String(pairTotal))
      : 0;
  const outflowPct =
    pairTotal > 0
      ? decimalBarPercent(String(outflowCount), String(pairTotal))
      : 0;
  return (
    <div className="ac-journal-digest" data-kind={kind} aria-hidden="true">
      <span className="ac-digest-pill">本页 {items.length} 笔</span>
      <span className="ac-digest-stat" data-tone="gain">
        流入 {inflowCount} 笔
      </span>
      {pairTotal > 0 && (
        <span className="ac-digest-bar">
          {inflowCount > 0 && (
            <i
              data-tone="gain"
              style={{ width: `${inflowPct}%`, flexGrow: inflowPct }}
            />
          )}
          {outflowCount > 0 && (
            <i
              data-tone="gold"
              style={{ width: `${outflowPct}%`, flexGrow: outflowPct }}
            />
          )}
        </span>
      )}
      <span className="ac-digest-stat" data-tone="gold">
        流出 {outflowCount} 笔
      </span>
      {neutralCount > 0 && (
        <span className="ac-digest-stat">零额/待核 {neutralCount} 笔</span>
      )}
    </div>
  );
}

function Pages({
  account,
  selection,
  replay,
}: {
  account: AccountSummary;
  selection: Selection;
  replay?: AccountEvent[];
}) {
  const [pages, setPages] = useState<string[]>([]);
  const q = requestOf(account.id, selection, pages.at(-1));
  const result = useQuery({
    queryKey: [
      'portfolio',
      replay ? 'replay' : 'web',
      'account-events',
      accountScope(account),
      account.as_of_ms,
      account.state,
      q,
    ],
    queryFn: ({ signal }) => readAccountEvents(q, signal),
    enabled: !replay && account.as_of_ms != null,
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchInterval: replay ? false : 30_000,
  });
  if (account.as_of_ms == null)
    return <p className="ac-note">等待账户首次采集成功。</p>;
  if (!replay && result.isError) {
    const denied =
      result.error instanceof OperationError &&
      result.error.code === 'forbidden';
    return (
      <div className="ac-note" role="alert">
        {denied ? '当前会话无权读取明细' : '明细暂时无法读取'}
        {!denied && pages.length > 0 && (
          <button type="button" onClick={() => setPages([])}>
            首页
          </button>
        )}
        {!denied && (
          <button type="button" onClick={() => void result.refetch()}>
            重试
          </button>
        )}
      </div>
    );
  }
  const data = replay ? replayPage(account, replay, q) : result.data;
  if (!data)
    return (
      <p className="ac-note" role="status">
        正在读取明细…
      </p>
    );
  if (
    !account.view_id ||
    data.account !== account.id ||
    data.view_id !== account.view_id
  ) {
    return (
      <p className="ac-note" role="alert">
        账户来源已变化，已隐藏明细。请刷新总览后重新核对。
      </p>
    );
  }
  const next = data.next_cursor;
  const kind = selection.kind;
  return (
    <>
      <div className="ac-row ac-ledger-time">
        <span>
          快照时间 UTC <Stamp at={data.as_of_ms} />
          {data.state !== 'ready' && <State value={data.state} />}
        </span>
        <span>
          {data.as_of_ms !== account.as_of_ms
            ? '与总览采样时间不同，刷新后核对。'
            : '展开首列可查看完整记录'}
        </span>
      </div>
      {data.items.length ? (
        <>
          <JournalPageDigest items={data.items} kind={kind} />
          <div
            className="ac-scroll"
            role="region"
            tabIndex={0}
            aria-label={tabs[kind] + '表'}
          >
            <table>
              <thead>
                <tr>
                  {[
                    kind === 'group' ? '组合' : '标的 / 币种',
                    '时间 UTC',
                    '币种',
                    ...headers[kind],
                    '策略',
                    '核验',
                  ].map((v) => (
                    <th scope="col" key={v}>
                      {v}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <JournalRow key={item.event_id} item={item} kind={kind} />
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="ac-note">已采集范围内暂无符合条件的{tabs[kind]}。</p>
      )}
      <div className="ac-row ac-pager">
        <span>
          第 {pages.length + 1} 页 · {data.items.length} 条
        </span>
        <div className="ac-row">
          <button
            type="button"
            disabled={!pages.length}
            onClick={() => setPages([])}
          >
            首页
          </button>
          <button
            type="button"
            disabled={!pages.length}
            onClick={() => setPages(pages.slice(0, -1))}
          >
            上一页
          </button>
          <button
            type="button"
            disabled={!next || pages.includes(next)}
            onClick={() => next && setPages([...pages, next])}
          >
            下一页
          </button>
        </div>
      </div>
    </>
  );
}

const help: Record<Tab, string> = {
  trade:
    '每行是一批 FIFO 平仓。净盈亏已扣双边费用并计入可归属资金费，收益率以入场名义金额为基数。',
  fill: '费用按实际收费币种展示，正滑点表示不利。参考价缺失时不推算滑点。',
  flow: '正为流入，负为流出。入金、出金和划转不计为投资收益。',
  group:
    '仅展示明确指定的组合。未全部平仓或金额不完整时留空，组合与单笔盈亏不可重复相加。',
  order:
    '按成交回报核对方向、合约、数量、限价与费用。此处无法下单、撤单或重试委托。',
};

function Filters({
  selection,
  change,
}: {
  selection: Selection;
  change: (s: Selection) => void;
}) {
  const [invalid, setInvalid] = useState(false);
  function apply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const get = (field: string) =>
      String(form.get(field) ?? '').trim() || undefined;
    const from = get('from');
    const to = get('to');
    if (from && to && from > to) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    change({
      kind: selection.kind,
      symbol: get('symbol'),
      strategy: get('strategy'),
      group: get('group'),
      from,
      to,
    });
  }
  return (
    <form className="ac-filters" onSubmit={apply}>
      {selection.kind !== 'group' && (
        <label>
          标的
          <input
            name="symbol"
            maxLength={79}
            defaultValue={selection.symbol}
            placeholder="完整合约代码"
          />
        </label>
      )}
      <label>
        策略
        <input
          name="strategy"
          maxLength={79}
          defaultValue={selection.strategy}
          placeholder="策略名称"
        />
      </label>
      {selection.kind !== 'order' && (
        <label>
          组合
          <input
            name="group"
            defaultValue={selection.group}
            maxLength={79}
            placeholder="组合编号"
          />
        </label>
      )}
      <label>
        开始日期
        <input
          type="date"
          name="from"
          min="1970-01-01"
          max="2099-12-31"
          defaultValue={selection.from}
        />
      </label>
      <label>
        结束日期
        <input
          type="date"
          name="to"
          min="1970-01-01"
          max="2099-12-31"
          defaultValue={selection.to}
        />
      </label>
      <button type="submit" className="ac-primary">
        筛选
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.currentTarget.form?.reset();
          setInvalid(false);
          change({ kind: selection.kind });
        }}
      >
        清除
      </button>
      {invalid && (
        <span className="ac-error" role="alert">
          开始日期不能晚于结束日期
        </span>
      )}
    </form>
  );
}

export function AccountJournal({
  account,
  selection,
  change,
  replay,
}: {
  account: AccountSummary;
  selection: Selection;
  change: (s: Selection) => void;
  replay?: AccountEvent[];
}) {
  const key = JSON.stringify(selection);
  const options = Object.fromEntries(
    Object.entries(tabs).filter(
      ([k]) => k !== 'order' || account.mode === 'paper',
    ),
  );
  return (
    <section className="ac-panel ac-journal" aria-label="成交与资金明细">
      <div className="ac-row">
        <h3>成交与资金明细</h3>
        <Toggle
          label="明细类型"
          options={options}
          value={selection.kind}
          onChange={(v) =>
            change({
              ...selection,
              kind: v as Tab,
              symbol: v === 'group' ? undefined : selection.symbol,
              group: v === 'order' ? undefined : selection.group,
            })
          }
        />
      </div>
      <p className="ac-muted">
        {help[selection.kind]}
        {(selection.symbol || selection.strategy) &&
          ' 筛选明细包含该账户的所有币种，请按每行币种核对。'}
      </p>
      <Filters selection={selection} change={change} key={'form' + key} />
      <Pages
        account={account}
        selection={selection}
        replay={replay}
        key={'data' + key}
      />
    </section>
  );
}
