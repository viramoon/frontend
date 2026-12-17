import { useContext, useState } from 'react';
import { Link } from 'react-router-dom';
import { SymbolActionsContext } from '../../../components/symbolActions';
import { Table } from '../web/ReadComponents';
import { compare, direction, formatCount, fraction, eastern } from './model';
import { strikeId, type StrikeAnalysis } from './strikes';

function Band({
  side,
  value,
  high,
}: {
  side: 'call' | 'put';
  value: bigint | null;
  high: bigint;
}) {
  return (
    <span className={'oi-band ' + side}>
      <i style={{ width: fraction(value ?? 0n, high) * 100 + '%' }} />
      <span>{formatCount(value)}</span>
    </span>
  );
}

export function StrikeBands({
  analysis,
  pick,
  chosen,
}: {
  analysis: StrikeAnalysis;
  pick: (key: string) => void;
  chosen: string;
}) {
  const { bands, high, count } = analysis;
  return (
    <section className="option-panel oi-bands" aria-label="行权价持仓分布">
      <div className="oi-row">
        <h2>行权价分布</h2>
        <small>
          {bands.length} / {count} 档
        </small>
      </div>
      <p className="oi-hint">
        按观察日单边持仓量选取高位档，点击一档查看合约。
      </p>
      <div className="oi-band-head">
        <span>Call</span>
        <span>行权价</span>
        <span>Put</span>
      </div>
      {bands.length ? (
        bands.map(({ strike, call, put, matched, change }) => (
          <button
            type="button"
            key={strikeId(strike)}
            className="oi-band-row"
            title={
              '可比 ' + matched + ' 份 · 变化 ' + formatCount(change, true)
            }
            aria-pressed={chosen === strikeId(strike)}
            aria-label={
              '筛选行权价 ' +
              strike +
              '，Call ' +
              formatCount(call) +
              '，Put ' +
              formatCount(put)
            }
            onClick={() =>
              pick(chosen === strikeId(strike) ? '' : strikeId(strike))
            }
          >
            <Band side="call" value={call} high={high} />
            <strong>{strike}</strong>
            <Band side="put" value={put} high={high} />
          </button>
        ))
      ) : (
        <p className="oi-hint">观察日尚无读数。</p>
      )}
      <p className="oi-hint">左右采用相同尺度，按张数统计。横杠代表未知。</p>
    </section>
  );
}

const size = 12;
function magnitude(value: bigint) {
  return value < 0n ? -value : value;
}

export function Contracts({
  analysis,
  instrument,
  replay,
}: {
  analysis: StrikeAnalysis;
  instrument?: string | null;
  replay: boolean;
}) {
  const actions = useContext(SymbolActionsContext);
  const [strike, setStrike] = useState('');
  const [search, setSearch] = useState('');
  const [side, setSide] = useState('');
  const [order, setOrder] = useState('strike');
  const [page, setPage] = useState(0);
  const term = search.trim();
  const rows = analysis.ordered.filter(
    ({ id, contract }) =>
      (!strike || id === strike) &&
      (!side || contract.right === side) &&
      (!term ||
        contract.strike.includes(term) ||
        String(contract.con_id).includes(term)),
  );
  if (order !== 'strike') {
    const rank = (row: (typeof rows)[number]) =>
      order === 'oi'
        ? BigInt(row.contract.current?.value ?? -1)
        : row.delta === null
          ? -1n
          : magnitude(row.delta);
    rows.sort((a, b) => compare(rank(b), rank(a)));
  }
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(pages - 1, page);
  const selected = analysis.ordered.find((row) => row.id === strike);
  const drill = !replay && actions;
  function filter(key: string) {
    setStrike(key);
    setSearch('');
    setSide('');
    setPage(0);
  }
  return (
    <div className="oi-contract-grid" id="oi-detail">
      <StrikeBands analysis={analysis} pick={filter} chosen={strike} />
      <section className="option-panel oi-contracts" aria-label="合约明细">
        <div className="oi-row">
          <h2>
            合约明细 <small>{rows.length} 份</small>
          </h2>
          {strike && (
            <button
              className="oi-link"
              type="button"
              onClick={() => filter('')}
            >
              清除行权价 {selected?.contract.strike ?? strike} ×
            </button>
          )}
          <div className="oi-table-controls">
            <input
              type="search"
              placeholder="行权价 / ConId"
              aria-label="查找行权价或合约编号"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
            />
            <select
              value={side}
              aria-label="筛选合约方向"
              onChange={(e) => {
                setSide(e.target.value);
                setPage(0);
              }}
            >
              <option value="">全部方向</option>
              <option value="call">Call</option>
              <option value="put">Put</option>
            </select>
            <select
              value={order}
              aria-label="合约排序"
              onChange={(e) => {
                setOrder(e.target.value);
                setPage(0);
              }}
            >
              <option value="strike">行权价升序</option>
              <option value="oi">持仓量优先</option>
              <option value="change">变化幅度优先</option>
            </select>
          </div>
        </div>
        {rows.length ? (
          <Table
            label="按合约核对持仓量"
            headers={[
              '行权价 / 方向',
              '乘数',
              '观察日 OI',
              '对比日 OI',
              '变化',
              '合约 ConId',
            ]}
          >
            {rows
              .slice(current * size, (current + 1) * size)
              .map(({ contract, delta }) => (
                <tr key={contract.con_id}>
                  <th scope="row">
                    {contract.strike}{' '}
                    <span className={'oi-side ' + contract.right}>
                      {contract.right === 'call' ? 'Call' : 'Put'}
                    </span>
                  </th>
                  <td>{contract.multiplier}</td>
                  {[contract.current, contract.previous].map((mark, i) => (
                    <td key={i}>
                      {formatCount(mark?.value)}
                      {mark && (
                        <small>
                          <time dateTime={mark.observed_at}>
                            {eastern(mark.observed_at)}
                          </time>
                        </small>
                      )}
                    </td>
                  ))}
                  <td className={direction(delta)}>
                    {formatCount(delta, true)}
                  </td>
                  <td>
                    {drill ? (
                      <Link
                        title="查看该合约的期权流水"
                        to={drill.href('flow', instrument ?? '', {
                          contractId: contract.con_id,
                        })}
                      >
                        {contract.con_id} ↗
                      </Link>
                    ) : (
                      contract.con_id
                    )}
                  </td>
                </tr>
              ))}
          </Table>
        ) : (
          <p className="oi-hint">没有符合筛选条件的合约。</p>
        )}
        {pages > 1 && (
          <div className="oi-pagination">
            <button
              type="button"
              onClick={() => setPage(current - 1)}
              disabled={!current}
            >
              上一页
            </button>
            <span>
              {current + 1} / {pages}
            </span>
            <button
              type="button"
              onClick={() => setPage(current + 1)}
              disabled={current + 1 === pages}
            >
              下一页
            </button>
          </div>
        )}
        <p className="oi-hint">
          显示各日最后接收时间（ET）。只有同一合约两日均有读数才计算变化。
        </p>
      </section>
    </div>
  );
}
