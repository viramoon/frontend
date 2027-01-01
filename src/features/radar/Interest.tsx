import { type FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { marketRadarInterest } from '../../api/generated/sdk.gen';
import {
  marketReadSignal,
  privateOptions,
  requestStatus,
} from '../../api/adminWeb';
import type { RadarOiDay, RadarOiWindow } from '../../api/generated/types.gen';
import {
  checkInterest,
  compareUnsigned,
  exact,
  tone,
  type InterestQuery,
  type RadarLink,
} from './model';
import { Empty, Metric, ReadState, ScrollTable } from './Common';

type Props = { query?: InterestQuery; link: RadarLink; replay: boolean };

function Form({ query, link, replay }: Props) {
  const navigate = useNavigate();
  const [error, setError] = useState('');
  function apply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const get = (name: string) => String(data.get(name) ?? '').trim();
    const next: InterestQuery = {
      root: get('root').toUpperCase(),
      expiry: get('expiry'),
      session_date: get('day') || undefined,
      compare_date: get('prior') || undefined,
    };
    const problem = checkInterest(next, replay);
    setError(problem ?? '');
    if (!problem) void navigate(link({ view: 'oi', interest: next }));
  }
  return (
    <section className="rd-panel">
      <div className="rd-between rd-pad">
        <h2>ThetaData · 两日持仓量</h2>
        <Link to={link({ scope: 'expiring' })}>从 0DTE 选择期权根 ›</Link>
      </div>
      <form
        onSubmit={apply}
        className="rd-form rd-pad"
        aria-label="两日持仓量查询"
      >
        <label>
          期权根
          <input
            name="root"
            required
            defaultValue={query?.root}
            maxLength={24}
            placeholder="如 SPXW"
            autoComplete="off"
          />
        </label>
        <label>
          到期日
          <input
            name="expiry"
            type="date"
            required
            defaultValue={query?.expiry}
          />
        </label>
        <label>
          公布日 · 可选
          <input name="day" type="date" defaultValue={query?.session_date} />
        </label>
        <label>
          比较日 · 可选
          <input name="prior" type="date" defaultValue={query?.compare_date} />
        </label>
        <button className="rd-primary" type="submit">
          对比持仓量
        </button>
        {query && <Link to={link({ view: 'oi' })}>清除条件</Link>}
        {error && <p role="alert">{error}</p>}
      </form>
      <p className="rd-guide">
        默认对比最近两个适用交易日的公布值。使用实际期权根，如 SPXW 和 SPX
        需分开查询。日更持仓量无法表示日内逐笔开平仓。
      </p>
      {replay && !query && (
        <div className="rd-pad">
          <Link
            to={link({
              view: 'oi',
              interest: { root: 'SPXW', expiry: '2026-11-19' },
            })}
          >
            查看 SPXW 合成示例 →
          </Link>
        </div>
      )}
    </section>
  );
}

function Day({ day, heading }: { day: RadarOiDay; heading: string }) {
  return (
    <section className="rd-day">
      <h3>
        {heading} · {day.published}
      </h3>
      <small>
        推定持仓日 {day.business_date ?? '—'} · {exact(day.contracts)} 个合约
      </small>
      <div className="rd-twins">
        <Metric title="Call" value={exact(day.calls)} tone="rd-blue" />
        <Metric title="Put" value={exact(day.puts)} tone="rd-gold" />
      </div>
    </section>
  );
}
function magnitude(n?: string | null) {
  return n == null ? -1n : BigInt(n.replace(/^-/u, ''));
}
function Table({ data }: { data: RadarOiWindow }) {
  const [side, setSide] = useState('');
  const [sort, setSort] = useState('change');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const size = 25;
  const items = data.rows.filter(
    (r) => (!side || r.right === side) && r.strike.startsWith(search.trim()),
  );
  items.sort((a, b) => {
    const x = magnitude(a.change),
      y = magnitude(b.change);
    if (sort === 'change' && x !== y) return x > y ? -1 : 1;
    return (
      compareUnsigned(a.strike, b.strike) || a.right.localeCompare(b.right)
    );
  });
  const max = items.reduce(
    (best, r) => (magnitude(r.change) > best ? magnitude(r.change) : best),
    1n,
  );
  const start = Math.min(
    offset,
    Math.max(0, Math.floor((items.length - 1) / size) * size),
  );
  return (
    <section className="rd-panel" aria-label="按合约对比">
      <div className="rd-between rd-pad">
        <h2>
          按行权价对比 <small>{items.length} 个合约</small>
        </h2>
        <div className="rd-inline">
          <select
            aria-label="合约方向"
            value={side}
            onChange={(e) => {
              setSide(e.target.value);
              setOffset(0);
            }}
          >
            <option value="">双边</option>
            <option value="C">Call</option>
            <option value="P">Put</option>
          </select>
          <input
            className="rd-strike"
            type="search"
            placeholder="行权价"
            aria-label="搜索行权价"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setOffset(0);
            }}
          />
          <select
            aria-label="合约排序"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              setOffset(0);
            }}
          >
            <option value="change">变化绝对值</option>
            <option value="strike">行权价升序</option>
          </select>
        </div>
      </div>
      {data.truncated && (
        <p className="rd-guide rd-caution">
          汇总使用全部合约。明细仅返回变化绝对值最大的 500
          行，筛选只作用于这些行。
        </p>
      )}
      {items.length > 0 ? (
        <ScrollTable label="两日 OI 明细" variant="interest">
          <thead>
            <tr>
              <th>行权价</th>
              <th>方向</th>
              <th>{data.previous.published}</th>
              <th>{data.current.published}</th>
              <th>变化 · 张</th>
              <th>减少 ← 0 → 增加</th>
            </tr>
          </thead>
          <tbody>
            {items.slice(start, start + size).map((r) => (
              <tr key={r.strike + r.right}>
                <th scope="row">{exact(r.strike)}</th>
                <td className={r.right === 'C' ? 'rd-blue' : 'rd-gold'}>
                  {r.right === 'C' ? 'Call' : 'Put'}
                </td>
                <td>{exact(r.previous)}</td>
                <td>{exact(r.current)}</td>
                <td className={tone(r.change)}>{exact(r.change, true)}</td>
                <td>
                  {r.change == null ? (
                    <small>不可比</small>
                  ) : (
                    <div aria-hidden="true" className="rd-hist">
                      <i
                        className={tone(r.change)}
                        style={{
                          width:
                            'calc(' +
                            String((magnitude(r.change) * 5000n) / max) +
                            ' * 0.01%)',
                        }}
                      />
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </ScrollTable>
      ) : (
        <Empty title="没有符合条件的 OI 明细">
          缺测与零持仓分开表示，请核对公布日期和可用的行权价。
        </Empty>
      )}
      {items.length > size && (
        <nav aria-label="OI 明细分页" className="rd-pad rd-inline">
          <button
            type="button"
            disabled={!start}
            onClick={() => setOffset(start - size)}
          >
            上一页
          </button>
          <span>
            {start + 1}–{Math.min(start + size, items.length)} / {items.length}
          </span>
          <button
            type="button"
            disabled={start + size >= items.length}
            onClick={() => setOffset(start + size)}
          >
            下一页
          </button>
        </nav>
      )}
    </section>
  );
}
function Result({ query, replay }: { query: InterestQuery; replay: boolean }) {
  const read = useQuery({
    queryKey: [
      'options-web',
      'radar-interest',
      replay ? 'replay' : 'live',
      query,
    ],
    gcTime: 0,
    retry: false,
    networkMode: replay ? 'always' : 'online',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async ({ signal }) =>
      replay
        ? (await import('./fixture')).replayOi(query)
        : (
            await marketRadarInterest({
              ...privateOptions,
              query,
              signal: marketReadSignal(signal),
            })
          ).data,
  });
  const w = read.isError || read.isPaused ? undefined : read.data;
  const denied = [401, 403].includes(requestStatus(read.error) ?? 0);
  return (
    <>
      <div className="rd-between">
        <h2>
          {query.root} <small>{query.expiry} 到期</small>
        </h2>
        {!replay && !denied && (
          <button
            type="button"
            disabled={read.isFetching}
            onClick={() => void read.refetch()}
          >
            刷新 OI
          </button>
        )}
      </div>
      {w ? (
        <>
          <div className="rd-panel rd-days">
            <Day day={w.previous} heading="比较日" />
            <Day day={w.current} heading="公布日" />
            <section className="rd-day">
              <h3>可比合约净变化</h3>
              <small>{exact(w.matched)} 个同根、同到期、同价、同方向合约</small>
              <div className="rd-twins">
                <Metric
                  title="Call 变化"
                  value={exact(w.call_change, true)}
                  tone={tone(w.call_change)}
                />
                <Metric
                  title="Put 变化"
                  value={exact(w.put_change, true)}
                  tone={tone(w.put_change)}
                />
              </div>
            </section>
          </div>
          <small>
            两日总量包含当日所有已知合约。净变化只比较两日都存在的合约，可能与总量相减不同。横线表示缺测。
          </small>
          <Table data={w} />
        </>
      ) : (
        <ReadState error={read.error} offline={read.isPaused} history />
      )}
    </>
  );
}
export function Interest(props: Props) {
  const key = JSON.stringify(props.query);
  return (
    <>
      <Form key={key} {...props} />
      {props.query && (
        <Result
          key={'result-' + key}
          query={props.query}
          replay={props.replay}
        />
      )}
    </>
  );
}
