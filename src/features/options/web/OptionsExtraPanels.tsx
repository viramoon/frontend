import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { privateOptions } from '../../../api/adminWeb';
import { optionsFlow, optionsHistory } from '../../../api/generated/sdk.gen';
import { SymbolBadge } from '../../../components/SymbolBadge';
import { displayDataTime } from '../../../components/TerminalStates';
import { ObservationRows, VerificationRows } from './FlowRows';
import { ReadState, Source } from './ReadComponents';

type SummaryRequest = {
  instrument_id?: string;
  con_id: number;
  mode: 'observed' | 'verified';
  from: string;
  until: string;
  offset: number;
};

type HistoryRequest = {
  underlying_con_id: number;
  start: string;
  end: string;
  offset: number;
};

function recentHour() {
  const end = Math.floor(Date.now() / 60_000) * 60_000;
  return { start: end - 3_600_000, end };
}

function validContract(text: string) {
  return /^[1-9][0-9]{0,9}$/.test(text.trim()) && Number(text) <= 2_147_483_647;
}

const historyStatusLabels = {
  no_bars: '区间内无分钟 K 线 (no_bars)',
  expired: '合约已过期无法拉取 (expired)',
  request_failed: '上游请求失败 (request_failed)',
} as const;

export function OptionsFlowSummaryPanel({
  defaultInstrument = 'SPY.ARCA',
  defaultConId = '',
}: {
  defaultInstrument?: string;
  defaultConId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [instrumentId, setInstrumentId] = useState(defaultInstrument);
  const [conIdText, setConIdText] = useState(defaultConId);
  const [mode, setMode] = useState<'observed' | 'verified'>('observed');
  const [window] = useState(recentHour);
  const [from, setFrom] = useState(() => new Date(window.start).toISOString());
  const [until, setUntil] = useState(() => new Date(window.end).toISOString());
  const [invalid, setInvalid] = useState(false);
  const [revision, setRevision] = useState(0);
  const [request, setRequest] = useState<SummaryRequest | null>(null);

  const query = useQuery({
    queryKey: ['options-web', 'legacy-flow-summary', request, revision],
    enabled: open && request !== null,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      if (!request) throw new Error('Missing options flow summary query');
      const { data } = await optionsFlow({
        ...privateOptions,
        signal,
        query: {
          mode: request.mode,
          from: request.from,
          until: request.until,
          offset: request.offset,
          limit: 20,
          ...(request.instrument_id
            ? { instrument_id: request.instrument_id }
            : {}),
          con_id: request.con_id,
        },
      });
      return data;
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validContract(conIdText) || !(Date.parse(from) < Date.parse(until))) {
      setRequest(null);
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setRevision((value) => value + 1);
    setRequest({
      instrument_id: instrumentId.trim() || undefined,
      con_id: Number(conIdText),
      mode,
      from: from.trim(),
      until: until.trim(),
      offset: 0,
    });
  }

  return (
    <section
      className="option-panel"
      aria-labelledby="options-flow-summary-heading"
    >
      <div className="option-section-heading">
        <h3 id="options-flow-summary-heading">统一流水汇总检索</h3>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          {open ? '收起统一流水汇总' : '展开统一流水汇总'}
        </button>
      </div>
      {open && (
        <>
          <form className="option-filters" onSubmit={handleSubmit}>
            <label className="option-field">
              标的代号
              <input
                aria-label="汇总检索标的代号"
                value={instrumentId}
                onChange={(event) => setInstrumentId(event.currentTarget.value)}
              />
            </label>
            <label className="option-field">
              已确认的合约 ConId（必填）
              <input
                aria-label="汇总检索 ConId"
                required
                inputMode="numeric"
                value={conIdText}
                onChange={(event) => setConIdText(event.currentTarget.value)}
              />
            </label>
            <label className="option-field">
              汇总模式
              <select
                aria-label="汇总检索模式"
                value={mode}
                onChange={(event) =>
                  setMode(
                    event.currentTarget.value === 'verified'
                      ? 'verified'
                      : 'observed',
                  )
                }
              >
                <option value="observed">实时观察汇总 (observed)</option>
                <option value="verified">历史核验汇总 (verified)</option>
              </select>
            </label>
            <label className="option-field">
              起始 UTC (from)
              <input
                aria-label="汇总起始 UTC"
                value={from}
                onChange={(event) => setFrom(event.currentTarget.value)}
                required
              />
            </label>
            <label className="option-field">
              截止 UTC (until)
              <input
                aria-label="汇总截止 UTC"
                value={until}
                onChange={(event) => setUntil(event.currentTarget.value)}
                required
              />
            </label>
            <button type="submit" disabled={query.isFetching}>
              {query.isFetching ? '查询中…' : '查询流水汇总'}
            </button>
          </form>
          {invalid && (
            <p role="alert">请输入有效合约编号与先后有序的 UTC 时间。</p>
          )}
          {request && <ReadState read={query} title="流水汇总" />}
          {query.isSuccess && (
            <>
              {'items' in query.data ? (
                <ObservationRows page={query.data} />
              ) : (
                <VerificationRows page={query.data} />
              )}
              <div className="backtest-actions">
                {(request?.offset ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      request && setRequest({ ...request, offset: 0 })
                    }
                  >
                    汇总首页
                  </button>
                )}
                {query.data.next_offset != null && (
                  <button
                    type="button"
                    disabled={query.isFetching}
                    onClick={() =>
                      request &&
                      setRequest({
                        ...request,
                        offset: query.data.next_offset!,
                      })
                    }
                  >
                    下一页汇总
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

export function OptionsHistoryBatchPanel() {
  const [open, setOpen] = useState(false);
  const [underlyingConId, setUnderlyingConId] = useState('756733');
  const [window] = useState(recentHour);
  const [startNs, setStartNs] = useState(() =>
    String(BigInt(window.start) * 1_000_000n),
  );
  const [endNs, setEndNs] = useState(() =>
    String(BigInt(window.end) * 1_000_000n),
  );
  const [invalid, setInvalid] = useState(false);
  const [revision, setRevision] = useState(0);
  const [request, setRequest] = useState<HistoryRequest | null>(null);

  const query = useQuery({
    queryKey: ['options-web', 'history-batches', request, revision],
    enabled: open && request !== null,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      if (!request) throw new Error('Missing options history request');
      const { data } = await optionsHistory({
        ...privateOptions,
        signal,
        query: {
          underlying_con_id: request.underlying_con_id,
          start: request.start,
          end: request.end,
          offset: request.offset,
          limit: 20,
        },
      });
      return data;
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !validContract(underlyingConId) ||
      ![startNs, endNs].every(
        (t) =>
          /^[0-9]{1,20}$/.test(t.trim()) && BigInt(t) <= 18446744073709551615n,
      ) ||
      BigInt(startNs) >= BigInt(endNs)
    ) {
      setRequest(null);
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setRevision((value) => value + 1);
    setRequest({
      underlying_con_id: Number(underlyingConId),
      start: startNs.trim(),
      end: endNs.trim(),
      offset: 0,
    });
  }

  return (
    <section
      className="option-panel"
      aria-labelledby="options-history-ledger-heading"
    >
      <div className="option-section-heading">
        <h3 id="options-history-ledger-heading">期权分钟历史批次台账</h3>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          {open ? '收起历史批次台账' : '展开期权历史批次台账'}
        </button>
      </div>
      {open && (
        <>
          <form className="option-filters" onSubmit={handleSubmit}>
            <label className="option-field">
              底层标的 ConId
              <input
                aria-label="历史台账底层 ConId"
                value={underlyingConId}
                onChange={(event) =>
                  setUnderlyingConId(event.currentTarget.value)
                }
                required
              />
            </label>
            <label className="option-field">
              起始纳秒 (start)
              <input
                aria-label="历史台账起始纳秒"
                value={startNs}
                onChange={(event) => setStartNs(event.currentTarget.value)}
                required
              />
            </label>
            <label className="option-field">
              截止纳秒 (end)
              <input
                aria-label="历史台账截止纳秒"
                value={endNs}
                onChange={(event) => setEndNs(event.currentTarget.value)}
                required
              />
            </label>
            <button type="submit" disabled={query.isFetching}>
              {query.isFetching ? '读取中…' : '查询历史批次台账'}
            </button>
          </form>
          {invalid && (
            <p role="alert">请输入有效底层标的编号与先后有序的纳秒时间。</p>
          )}
          {request && <ReadState read={query} title="期权历史批次" />}
          {query.isSuccess && (
            <>
              <p>
                底层 ConId #{query.data.underlying_con_id} · 区间{' '}
                <code>{query.data.start}</code> 至 <code>{query.data.end}</code>{' '}
                · 快照 {displayDataTime(query.data.as_of)}
              </p>
              {query.data.items.length === 0 ? (
                <p>当前区间暂无已归档期权历史批次。</p>
              ) : (
                <div className="result-table-wrap">
                  <table
                    className="result-table"
                    aria-label="期权分钟历史批次表"
                  >
                    <thead>
                      <tr>
                        <th>期权合约</th>
                        <th>批次状态 / 分钟柱数</th>
                        <th>首根收盘 / 末根收盘</th>
                        <th>总成交量摘要</th>
                      </tr>
                    </thead>
                    <tbody>
                      {query.data.items.map((item) => {
                        const res = item.result;
                        const first =
                          res.status === 'available' ? res.bars[0] : undefined;
                        const last =
                          res.status === 'available'
                            ? res.bars[res.bars.length - 1]
                            : undefined;
                        return (
                          <tr key={item.instrument_id}>
                            <td>
                              <SymbolBadge instrument={item.instrument_id} />
                            </td>
                            <td>
                              {res.status === 'available'
                                ? `已就绪 (${res.bars.length} 根分钟柱)`
                                : historyStatusLabels[res.status]}
                            </td>
                            <td>
                              {first && last ? (
                                <code>
                                  {first.data.close} → {last.data.close}
                                </code>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td>
                              {first && last ? (
                                <code>
                                  首柱量 {first.data.volume} · 末柱量{' '}
                                  {last.data.volume}
                                </code>
                              ) : (
                                '—'
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <Source access={query.data.access} at={query.data.as_of} />
              <div className="backtest-actions">
                {(request?.offset ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      request && setRequest({ ...request, offset: 0 })
                    }
                  >
                    批次首页
                  </button>
                )}
                {query.data.next_offset != null && (
                  <button
                    type="button"
                    disabled={query.isFetching}
                    onClick={() =>
                      request &&
                      setRequest({
                        ...request,
                        offset: query.data.next_offset!,
                      })
                    }
                  >
                    下一页批次
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
