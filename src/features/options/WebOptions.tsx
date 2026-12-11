import { useQuery } from '@tanstack/react-query';
import {
  useEffect,
  useId,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { WebRequestError } from '../../api';
import { privateOptions } from '../../api/adminWeb';
import {
  marketVenueDepth,
  optionsChain,
  optionsExposure,
  optionsFlowObservations,
  optionsFlowVerification,
} from '../../api/generated/sdk.gen';
import type {
  DealerScenario,
  DepthBook,
  DepthSymbol,
  ExposureView,
  OptionFlowObservation,
  OptionFlowObservationPage,
  OptionFlowVerificationPage,
  ProductPolicy,
  VerifiedTrade,
} from '../../api/generated/types.gen';
import {
  watchOptionFlow,
  type OptionFlowStatus,
  type OptionFlowView,
} from '../../api/optionsFlowWeb';
import { DataClassLabel } from '../../components/PanelDataClass';
import { DataState, displayDataTime } from '../../components/TerminalStates';
import { decimalKeys } from './decimal';
import { FlowTable, type FlowTableEntry } from './FlowTable';
import { GammaExpiryTable, GammaStrikePlot } from './GammaDistribution';
import './options.css';

const unknown = '未知';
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
const scenarios: Record<DealerScenario, string> = {
  absolute: '绝对 gamma 集中度',
  dealer_short: '客户净买 · 做市商净卖',
  dealer_long: '客户净卖 · 做市商净买',
  call_long_put_short: 'Call 正 / Put 负假设',
};

function ReadState({
  read,
  title,
}: {
  read: {
    isPending: boolean;
    isError: boolean;
    error: unknown;
    refetch: () => unknown;
  };
  title: string;
}) {
  if (read.isPending)
    return <DataState kind="loading" title={`正在读取${title}`} />;
  if (!read.isError) return null;
  const error = read.error instanceof WebRequestError ? read.error : undefined;
  if (error?.status === 401 || error?.status === 403)
    return <DataState kind="denied" title={`无权查看${title}`} />;

  const pending = error?.code === 'finance_contract_pending';
  const noData =
    error?.status === 404 && error.code === 'market_read_not_found';
  return (
    <div role={pending || noData ? 'status' : 'alert'}>
      <DataState
        kind="empty"
        title={
          noData
            ? `暂无${title}数据`
            : `${title}${pending ? '待接入' : '读取失败'}`
        }
        detail={pending ? error.code : noData ? undefined : error?.message}
      />
      <button
        type="button"
        className="refresh"
        onClick={() => void read.refetch()}
      >
        重新读取{title}
      </button>
    </div>
  );
}

function Source({ access, at }: { access: ProductPolicy; at?: string | null }) {
  return (
    <p className="option-note">
      来源 {access.source} / {access.product} · 许可 {access.license}
      {at && (
        <>
          {' '}
          · <time dateTime={at}>{displayDataTime(at)}</time>
        </>
      )}
    </p>
  );
}

function Table({
  label,
  headers,
  children,
}: {
  label: string;
  headers: string[];
  children: ReactNode;
}) {
  return (
    <div
      className="result-table-wrap"
      role="region"
      aria-label={label}
      tabIndex={0}
    >
      <table className="result-table">
        <thead>
          <tr>
            {headers.map((name) => (
              <th scope="col" key={name}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function WebOptions({
  page,
  embedded = false,
}: {
  page: 'flow' | 'exposure';
  embedded?: boolean;
}) {
  const [contractId, setContractId] = useState('');
  const [flowFormKey, setFlowFormKey] = useState(0);

  function selectContract(conId: number) {
    const next = String(conId);
    if (next === contractId) return;
    setContractId(next);
    // A chain selection starts a fresh flow form for the new contract.
    setFlowFormKey((key) => key + 1);
  }

  return (
    <section className="options-terminal">
      {!embedded && <h1>{page === 'flow' ? '期权流水' : '期权敞口'}</h1>}
      <Chain onSelect={page === 'flow' ? selectContract : undefined} />
      {page === 'flow' ? (
        <Flow
          key={flowFormKey}
          contractId={contractId}
          onContractChange={setContractId}
        />
      ) : (
        <>
          <Exposure />
          <VenueDepth />
        </>
      )}
    </section>
  );
}

function Chain({ onSelect }: { onSelect?: (conId: number) => void }) {
  const headingId = useId();
  const [underlying, setUnderlying] = useState<string>();
  const [after, setAfter] = useState<number>();
  const read = useQuery({
    queryKey: ['options-web', 'chain', underlying, after],
    enabled: Boolean(underlying),
    gcTime: 0,
    queryFn: async ({ signal }) =>
      (
        await optionsChain({
          ...privateOptions,
          signal,
          query: {
            underlying_con_id: Number(underlying),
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
          const id = String(
            new FormData(event.currentTarget).get('underlying'),
          );
          if (underlying === id && after === undefined) void read.refetch();
          setUnderlying(id);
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
                  <td>{item.primary_exchange ?? unknown}</td>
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

type FlowQuery = { con_id: number; start: string; end: string };

function Flow({
  contractId,
  onContractChange,
}: {
  contractId: string;
  onContractChange: (value: string) => void;
}) {
  const [subscription, setSubscription] = useState<number>();
  const [request, setRequest] = useState<FlowQuery>();
  const [offset, setOffset] = useState(0);
  const [verified, setVerified] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const read = useQuery({
    queryKey: ['options-web', 'flow', request, verified, offset],
    enabled: Boolean(request),
    gcTime: 0,
    queryFn: async ({ signal }) => {
      if (!request) throw new Error('Missing options flow window');
      const query = { ...request, offset, limit: 20 };
      return verified
        ? (await optionsFlowVerification({ ...privateOptions, signal, query }))
            .data
        : (await optionsFlowObservations({ ...privateOptions, signal, query }))
            .data;
    },
  });
  const result = read.isError ? undefined : read.data;
  const mode = verified ? '核验流水' : '观察流水';
  const con_id = Number(contractId);
  const validContract =
    Number.isInteger(con_id) && con_id >= 1 && con_id <= 2147483647;
  function load(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const start = new Date(String(values.get('start')) + 'Z');
    const end = new Date(String(values.get('end')) + 'Z');
    if (!(start < end) || !validContract) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setOffset(0);
    const query = {
      con_id,
      start: start.toISOString(),
      end: end.toISOString(),
    };
    if (
      offset === 0 &&
      request?.con_id === con_id &&
      request.start === query.start &&
      request.end === query.end
    )
      void read.refetch();
    setRequest(query);
  }
  return (
    <section
      className="option-panel option-flow-panel"
      aria-labelledby="live-option-flow"
    >
      <h2 id="live-option-flow">观察与历史核验</h2>
      <DataClassLabel kind="detail" />
      <form className="option-filters" onSubmit={load}>
        <label className="option-field">
          流水合约 IBKR ConId
          <input
            name="contract"
            type="number"
            value={contractId}
            onChange={(event) => {
              onContractChange(event.target.value);
              setSubscription(undefined);
            }}
            required
            min={1}
            max={2147483647}
          />
        </label>
        <label className="option-field">
          开始时间（UTC）
          <input name="start" type="datetime-local" required />
        </label>
        <label className="option-field">
          结束时间（UTC，不含）
          <input name="end" type="datetime-local" required />
        </label>
        <label className="option-field">
          流水类型
          <select
            value={verified ? 'verified' : 'observed'}
            onChange={(event) => {
              setVerified(event.target.value === 'verified');
              setOffset(0);
            }}
          >
            <option value="observed">观察线索</option>
            <option value="verified">历史核验</option>
          </select>
        </label>
        <div className="backtest-actions">
          <button className="refresh" type="submit">
            读取流水
          </button>
          {subscription === undefined ? (
            <button
              type="button"
              disabled={!validContract}
              onClick={() => setSubscription(con_id)}
            >
              订阅实时观察
            </button>
          ) : (
            <button type="button" onClick={() => setSubscription(undefined)}>
              停止实时观察
            </button>
          )}
        </div>
      </form>
      {invalid && <p role="alert">请输入递增的 UTC 时间区间和有效合约号。</p>}
      {subscription !== undefined && (
        <LiveFlow key={subscription} conId={subscription} />
      )}
      {request && <ReadState read={read} title={mode} />}
      {result && (
        <>
          <p>
            合约 {result.con_id} · {displayDataTime(result.start)} 至{' '}
            {displayDataTime(result.end)}
          </p>
          {'items' in result ? (
            <ObservationRows page={result} />
          ) : (
            <VerificationRows page={result} />
          )}
          <div className="backtest-actions">
            {offset > 0 && (
              <button type="button" onClick={() => setOffset(0)}>
                流水首页
              </button>
            )}
            {result.next_offset !== null && (
              <button
                type="button"
                onClick={() => setOffset(result.next_offset ?? 0)}
              >
                下一页流水
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

const liveStatus: Record<OptionFlowStatus, string> = {
  connecting: '正在连接观察流',
  live: '正在接收实时观察',
  reconnecting: '观察流已断开，正在续传 · 已确认观察保留',
  recovering: '观察流已重置，正在读取恢复快照',
  pending: '实时观察待接入',
  denied: '无权查看实时观察',
  unavailable: '实时观察上游不可用，等待重试',
};

function LiveFlow({ conId }: { conId: number }) {
  const [view, setView] = useState<OptionFlowView>({
    status: 'connecting',
    rows: [],
  });
  useEffect(() => watchOptionFlow(conId, setView), [conId]);
  return (
    <section aria-labelledby="live-observations">
      <h3 id="live-observations">实时观察 · 合约 {conId}</h3>
      <p
        role={
          view.status === 'unavailable' || view.status === 'denied'
            ? 'alert'
            : 'status'
        }
      >
        {view.status === 'live' && (
          <span className="terminal-live-dot" aria-hidden="true" />
        )}
        {liveStatus[view.status]}
      </p>
      {view.status === 'live' && view.rows.length === 0 && (
        <DataState kind="empty" title="暂无实时观察线索" />
      )}
      {view.rows.length > 0 && (
        <FlowTable
          label="实时观察流水"
          entries={view.rows.map(({ id, observation, access }) =>
            observationTableEntry(id, observation, access),
          )}
        />
      )}
    </section>
  );
}

function ObservationRows({ page }: { page: OptionFlowObservationPage }) {
  return (
    <>
      {page.items.length === 0 ? (
        <DataState kind="empty" title="所选区间暂无观察线索" />
      ) : (
        <FlowTable
          label="观察流水"
          entries={page.items.map((item, index) => {
            const { clue } = item;
            return observationTableEntry(
              `${clue.generation}/${clue.observed_at}/${clue.observation.kind}/${index}`,
              item,
            );
          })}
        />
      )}
      <Source access={page.access} at={page.as_of} />
    </>
  );
}

function observationTableEntry(
  id: string,
  item: OptionFlowObservation,
  access?: ProductPolicy,
): FlowTableEntry {
  const { clue } = item;
  const evidence = clue.observation;
  const volume = evidence.kind === 'volume_increase';
  return {
    id,
    time: clue.observed_at,
    contract: (
      <span className="flow-contract-number">
        ConId {clue.con_id}
        <br /> <time dateTime={clue.cohort.expiry}>{clue.cohort.expiry}</time>
      </span>
    ),
    kind: volume ? '累计放量' : '报价异动',
    direction: '方向未知',
    premium: volume ? (evidence.evidence.estimated_premium ?? null) : null,
    estimated: true,
    status: '待历史核验',
    evidence: <ObservationEvidence item={item} access={access} />,
  };
}

function ObservationEvidence({
  item: { clue, coverage, budget },
  access,
}: {
  item: OptionFlowObservation;
  access?: ProductPolicy;
}) {
  return (
    <>
      {access && <Source access={access} />}
      <p>
        观察代次 {clue.generation} · 观察时间{' '}
        <time dateTime={clue.observed_at}>
          {displayDataTime(clue.observed_at)}
        </time>{' '}
        · 置信度未知
      </p>
      <p>
        规则 {clue.rule_version} · 乘数 {clue.multiplier} · 调度状态{' '}
        {budget.phase}
      </p>
      {clue.observation.kind === 'volume_increase' ? (
        <p>
          实测累计量差 {clue.observation.evidence.delta_contracts} ·
          估计权利金额 {clue.observation.evidence.estimated_premium ?? unknown}{' '}
          · 单笔规模未知
        </p>
      ) : (
        <p>
          实测价差 {clue.observation.evidence.spread} · 典型价差{' '}
          {clue.observation.evidence.typical_spread}
        </p>
      )}
      <CoverageEvidence coverage={coverage} />
    </>
  );
}

function CoverageEvidence({
  coverage,
}: {
  coverage: OptionFlowObservation['coverage'];
}) {
  if (!coverage) return <p>订阅覆盖未知</p>;
  return (
    <>
      <p>
        订阅区间 {coverage.covered.length} · 未订阅 {coverage.uncovered.length}{' '}
        · 覆盖未知 {coverage.unknown.length}
      </p>
      {coverage.uncovered.length > 0 && (
        <ul aria-label="未订阅时间段">
          {coverage.uncovered.map(({ start, end }) => (
            <li key={`${start}/${end}`}>
              {displayDataTime(start)} 至 {displayDataTime(end)}（不含末端）
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

const verificationStatuses = {
  active: '已核验',
  pending_verification: '待历史核验',
  superseded: '已被替换',
  cancelled: '已取消',
  applied_cancellation: '取消已应用',
  unresolved_amendment: '更正待解析',
  non_trade_marker: '非成交标记',
} satisfies Record<VerifiedTrade['status'], string>;

const verificationDirections = {
  estimated_buy: '推测主动买',
  estimated_sell: '推测主动卖',
  unknown: '方向未知',
} satisfies Record<VerifiedTrade['inference']['direction'], string>;

const verificationConditions = {
  regular: '普通成交',
  complex_leg: '明确多腿',
  provider_sweep: '成交条件',
  provider_block: '成交条件',
  correction: '更正',
  cancellation: '取消',
} as const;

function reachesThreshold(
  value: string | null,
  threshold: string | null | undefined,
) {
  if (value === null || threshold == null) return false;
  const [amount, floor] = decimalKeys([value, threshold]);
  return amount >= floor;
}

function VerificationRows({ page }: { page: OptionFlowVerificationPage }) {
  return (
    <>
      <p>
        已核验 {page.counts.verified} · 方向未知 {page.counts.unknown} ·
        不可用区间 {page.counts.unavailable_intervals} · 待核验区间{' '}
        {page.counts.pending_intervals}
      </p>
      {page.trades.length === 0 ? (
        <DataState kind="empty" title="所选区间暂无核验成交" />
      ) : (
        <FlowTable
          label="核验流水"
          entries={page.trades.map((entry) =>
            verificationTableEntry(
              entry,
              page.con_id,
              page.observation_coverage,
            ),
          )}
        />
      )}
      <Source access={page.access} at={page.verified_at} />
      {page.trades.length === 0 && (
        <CoverageEvidence coverage={page.observation_coverage} />
      )}
      {page.issues.length > 0 && (
        <ul aria-label="核验缺口">
          {page.issues.map((issue, index) => (
            <li key={`${issue.start}/${issue.kind}/${index}`}>
              {displayDataTime(issue.start)} 至 {displayDataTime(issue.end)} ·{' '}
              {issue.kind} · {issue.reason}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function verificationTableEntry(
  entry: VerifiedTrade,
  conId: number,
  coverage: OptionFlowVerificationPage['observation_coverage'],
): FlowTableEntry {
  const { trade, status, inference, condition, suspected_scale } = entry;
  const mapped =
    condition.meaning.status === 'mapped'
      ? condition.meaning.condition
      : undefined;
  const canceled = status === 'cancelled' || status === 'applied_cancellation';
  const premium = canceled ? null : (entry.premium ?? null);
  const marks: string[] = [];
  if (mapped === 'provider_sweep') marks.push('sweep 条件');
  if (mapped === 'provider_block') marks.push('block 条件');
  else if (
    status === 'active' &&
    reachesThreshold(
      trade.row.quantity,
      suspected_scale.block_contracts_threshold,
    )
  )
    marks.push('疑似 block');
  return {
    id: `${trade.batch.requested_start}/${trade.batch.page}/${trade.row.occurred_at}/${trade.occurrence}`,
    time: trade.row.occurred_at,
    contract: <span className="flow-contract-number">ConId {conId}</span>,
    kind: mapped ? verificationConditions[mapped] : '未映射或缺失',
    direction: verificationDirections[inference.direction],
    premium,
    status: verificationStatuses[status],
    marks,
    largePremium:
      status === 'active' &&
      reachesThreshold(
        premium,
        suspected_scale.institution_scale_premium_threshold,
      ),
    evidence: <VerificationEvidence entry={entry} coverage={coverage} />,
  };
}

function VerificationEvidence({
  entry,
  coverage,
}: {
  entry: VerifiedTrade;
  coverage: OptionFlowVerificationPage['observation_coverage'];
}) {
  const {
    trade,
    status,
    inference,
    condition,
    premium,
    link,
    suspected_scale,
  } = entry;
  return (
    <>
      <p>
        记录定位 · 第 {trade.batch.page} 页 · 同秒第 {trade.occurrence} 笔
      </p>
      <p>
        成交时间 {displayDataTime(trade.row.occurred_at)} · 成交{' '}
        {trade.row.price} × {trade.row.quantity} · 记录状态 {status}
      </p>
      <p>
        场所 {trade.row.exchange} · 取得时间{' '}
        {displayDataTime(trade.batch.obtained_at)} · 原报权利金额{' '}
        {premium ?? unknown}
      </p>
      <p>
        方向 {inference.direction} · 置信度 {inference.confidence} ·{' '}
        {inference.reason} · 规则 {inference.rule_version}
      </p>
      <CoverageEvidence coverage={coverage} />
      <p>
        原始条件 {trade.row.special_conditions || '无'} · 映射{' '}
        {condition.mapping_version} ·{' '}
        {condition.meaning.status === 'mapped'
          ? condition.meaning.condition
          : condition.meaning.status}
      </p>
      {inference.quote && (
        <p>
          报价证据 {inference.quote.quote.row.bid ?? unknown} /{' '}
          {inference.quote.quote.row.ask ?? unknown} · {inference.quote.age_ms}{' '}
          ms
        </p>
      )}
      {link && (
        <p>
          成交关联 {link.action.kind} ·{' '}
          {link.action.kind === 'original'
            ? link.action.native_id
            : `关联 ${link.action.target_native_id} · 修订 ${link.action.revision}`}
        </p>
      )}
      <p>
        规模判定 {suspected_scale.block_contracts_threshold ?? unknown}
        （大宗合约阈值） /{' '}
        {suspected_scale.institution_scale_premium_threshold ?? unknown}
        （机构规模金额阈值）
      </p>
    </>
  );
}

function Exposure() {
  const [instrument, setInstrument] = useState('SPY.ARCA');
  const [scenario, setScenario] = useState<DealerScenario>('absolute');
  const [slice, setSlice] = useState<'all' | 'zero_dte' | 'later'>('all');
  const read = useQuery({
    queryKey: ['options-web', 'exposure', instrument, scenario],
    gcTime: 0,
    queryFn: async ({ signal }) =>
      (
        await optionsExposure({
          ...privateOptions,
          signal,
          query: { underlying_id: instrument, scenario },
        })
      ).data,
  });
  const data = read.isError ? undefined : read.data;
  const report = data?.report;
  return (
    <section
      className="option-panel gamma-panel"
      aria-labelledby="live-option-exposure"
    >
      <h2 id="live-option-exposure">Gamma 敞口</h2>
      {report && (
        <p className="gamma-summary">
          {report.underlying_id} · 估值时点{' '}
          <time dateTime={report.as_of}>{displayDataTime(report.as_of)}</time> ·
          交易日 {report.session_date} ·{' '}
          {report[slice].coverage.partial ? '局部覆盖' : '完整覆盖'}
        </p>
      )}
      <DataClassLabel kind="price-volume" />
      <form
        className="option-filters"
        onSubmit={(event) => {
          event.preventDefault();
          const id = String(
            new FormData(event.currentTarget).get('instrument'),
          ).trim();
          if (id && id === instrument) void read.refetch();
          else if (id) setInstrument(id);
        }}
      >
        <label className="option-field">
          标的 Instrument ID
          <input name="instrument" defaultValue={instrument} required />
        </label>
        <div className="backtest-actions">
          <button className="refresh" type="submit">
            读取敞口
          </button>
        </div>
        <label className="option-field">
          敞口假设
          <select
            value={scenario}
            onChange={(event) =>
              setScenario(event.target.value as DealerScenario)
            }
          >
            {Object.entries(scenarios).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="option-field">
          到期范围
          <select
            value={slice}
            onChange={(event) => setSlice(event.target.value as typeof slice)}
          >
            <option value="all">全部</option>
            <option value="zero_dte">0DTE</option>
            <option value="later">后续到期</option>
          </select>
        </label>
      </form>
      <ReadState read={read} title="敞口" />
      {data && report && (
        <>
          <ExposureReadings
            view={report[slice]}
            concentration={report.scenario === 'absolute'}
            spot={report.spot?.value}
            sessionDate={report.session_date}
          />
          {report.gamma_grid && (
            <details>
              <summary>查看情景网格口径</summary>
              <p>
                {report.gamma_grid.model} ·{' '}
                {displayDataTime(report.gamma_grid.as_of)} · 年化利率{' '}
                {report.gamma_grid.annual_risk_free_rate} · 年化股息率{' '}
                {report.gamma_grid.annual_dividend_yield}
              </p>
              <p>评估现货点 {report.gamma_grid.spots.join('、')}</p>
            </details>
          )}
          <p className="gamma-summary">
            模型 {report.model_version} · 假设 {scenarios[report.scenario]} ·
            实测现货 {report.spot?.value ?? unknown}
            {report.spot?.observed_at &&
              ` @ ${displayDataTime(report.spot.observed_at)}`}
          </p>
          <Source access={data.access} at={report.as_of} />
        </>
      )}
    </section>
  );
}

function ExposureReadings({
  view,
  concentration,
  spot,
  sessionDate,
}: {
  view: ExposureView;
  concentration: boolean;
  spot?: string | null;
  sessionDate: string;
}) {
  const { coverage, totals, walls, flip } = view;
  const wall = (value: ExposureView['walls']['largest_absolute']) =>
    value ? `${value.strike}（${value.exposure}）` : unknown;
  return (
    <>
      <p className="gamma-summary">
        绝对集中度 {totals.absolute ?? unknown} · 净 GEX {totals.gex ?? unknown}
        （USD delta / 1%）
      </p>
      {coverage.valid_contracts === 0 && (
        <DataState kind="empty" title="所选范围暂无有效敞口输入" />
      )}
      {view.by_strike.length > 0 && (
        <GammaStrikePlot
          title="按行权价敞口"
          concentration={concentration}
          showAbsolute
          references={{
            spot,
            walls: {
              absolute: walls.largest_absolute?.strike,
              positive: walls.largest_positive?.strike,
              negative: walls.most_negative?.strike,
            },
            flips:
              flip.status === 'crossings'
                ? flip.crossings.map(({ lower_spot, upper_spot }) => ({
                    lower: lower_spot,
                    upper: upper_spot,
                  }))
                : [],
          }}
          buckets={view.by_strike.map(({ strike, totals }) => ({
            label: strike,
            exposure: totals.gex ?? null,
            absolute: totals.absolute,
            plotValue: (concentration ? totals.absolute : totals.gex) ?? null,
          }))}
        />
      )}
      {view.by_expiry.length > 0 && (
        <GammaExpiryTable
          title="按到期日敞口"
          showAbsolute
          buckets={view.by_expiry.map(({ expiry, totals }) => ({
            label: expiry === sessionDate ? `${expiry} · 0DTE` : expiry,
            exposure: totals.gex ?? null,
            absolute: totals.absolute,
            plotValue: (concentration ? totals.absolute : totals.gex) ?? null,
          }))}
        />
      )}
      <p>
        绝对集中 wall {wall(walls.largest_absolute)} · 最大正 wall{' '}
        {wall(walls.largest_positive)} · 最大负 wall {wall(walls.most_negative)}
      </p>
      <p>
        Gamma flip ·{' '}
        {flip.status === 'crossings'
          ? flip.crossings
              .map(
                ({ lower_spot, upper_spot }) => `${lower_spot}–${upper_spot}`,
              )
              .join('、')
          : flip.status === 'no_flip'
            ? '网格内无过零点'
            : `未评估（${flip.reason}）`}
      </p>
      <p>
        {coverage.partial ? '局部覆盖' : '完整覆盖'} · 有效合约{' '}
        {coverage.valid_contracts} / {coverage.candidate_contracts} ·{' '}
        {coverage.universe_complete ? '合约集合完整' : '合约集合未齐'}
      </p>
      <p>
        OI 基准日 {coverage.open_interest_dates.join('、') || '日期未证实'} ·
        日期未证实合约 {coverage.unconfirmed_open_interest_dates} · 有效 OI /
        全部 OI {coverage.eligible_open_interest} /{' '}
        {coverage.total_open_interest ?? unknown}
      </p>
      <p>
        实测覆盖 {displayDataTime(coverage.observed.earliest)} 至{' '}
        {displayDataTime(coverage.observed.latest)}
      </p>
      {coverage.open_interest_observed && (
        <p>
          OI 观察 {displayDataTime(coverage.open_interest_observed.earliest)} 至{' '}
          {displayDataTime(coverage.open_interest_observed.latest)}
        </p>
      )}
      <p>
        缺失 Gamma {coverage.exclusions.missing_gamma} · 缺失 OI{' '}
        {coverage.exclusions.missing_open_interest} · 陈旧 Gamma{' '}
        {coverage.exclusions.stale_gamma} · 陈旧现货{' '}
        {coverage.exclusions.stale_spot} · 时间偏差{' '}
        {coverage.exclusions.spot_gamma_skew}
      </p>
    </>
  );
}

const depthState: Record<DepthBook['state'], string> = {
  permission_unconfirmed: '权限未确认',
  awaiting: '等待场所档位',
  receiving: '正在接收',
  reset: '盘口已重置',
  inactive: '未订阅场所深度',
  failed: '场所深度失败',
};

function VenueDepth() {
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
            {book.market_data_type ?? unknown}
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
