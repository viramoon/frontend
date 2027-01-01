import { SourceCoverage } from './SourceCoverage';
import { transferSource } from '../../domain/research/sourceCoverage';
import { useViewportTiers } from '../../hooks/useViewportTiers';
import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { requestStatus } from '../../api/adminWeb';
import {
  readFeedback,
  type Feedback,
  type FeedbackGroup,
  type Transfer,
} from '../../api/labFeedbackWeb';
import { OperationError } from '../../domain/operations';
import './lab-feedback.css';

const categoryLabels = { framework: '框架', data: '数据' };
const stateLabels = {
  blocked: '仍受阻',
  issue: '待跟进',
  pending: '待核查',
  resumed: '已续做',
};
const kindLabels = {
  sdk: '实验',
  descriptive: '描述性研究',
  interruption: '中断记录',
};
const priorityLabels = ['', '阻断研究', '多次出现', '单次出现', '核查与回顾'];
const transferLabels = { pending: '等待中', ready: '已发布', blocked: '受阻' };
const frequencies: Record<string, string> = {
  '1m': '分钟线',
  '1d': '日线',
  mixed: '混合频率',
  event: '事件',
};
const reasons: Record<string, string> = {
  verified: '持有机已核验，研究端仍需复验',
  missing: '已登记待补交易日',
  deferred: '采集资源暂不可用',
  syncing: '等待归档或同步核验',
  catalog_missing: '历史标的目录未就绪',
  unlisted: '超出名录或上市时间范围',
  identity_conflict: '标的身份或版本不一致',
  outside_lifecycle: '超出可用历史范围',
  ambiguous_source: '行情来源不唯一',
  basis_conflict: '价格或成交量口径不符',
  insufficient_granularity: '可用行情粒度不足',
  permission: '缺少有效的采集或开发许可',
  unconfigured: '行情源尚未配置',
  contract: '合约信息不一致',
  as_of: '该时点尚不可见',
  partial_coverage: '交易时段覆盖不完整',
  no_observations: '没有有效成交记录',
  invalid: '数据核验未通过',
  cancelled: '需求已取消',
  not_entitled: '订阅未覆盖所需历史或合约',
  retry_exhausted: '供应商重试次数已用尽',
  expired: '请求已过期',
  limit: '需要缩小范围或拆分请求',
};
const partitionReasons = {
  ...reasons,
  verified: '持有机已核验',
  missing: '尚待补齐',
};

function MarketItem({ t, observed }: { t: Transfer; observed: number }) {
  const ticket = transferSource(t);
  const stale = t.state === 'pending' && observed >= t.expires_at * 1000;
  const stamp = new Date(t.expires_at * 1000).toISOString();
  const activeStage =
    t.state === 'ready'
      ? 4
      : t.state === 'blocked'
        ? 2
        : t.verified > 0
          ? 3
          : 2;
  return (
    <li>
      <div className="lab-heading">
        <strong
          className={'feedback-tag feedback-' + (stale ? 'pending' : t.state)}
        >
          {stale ? '已到期，待确认' : transferLabels[t.state]}
        </strong>
        <span>
          {t.verified} / {t.required} 个核验项
        </span>
      </div>
      <ol className="transfer-stepper" aria-hidden="true">
        {(['登记', '补采', '核验', '交付'] as const).map((step, idx) => {
          const stepNum = idx + 1;
          const stepState =
            t.state === 'ready'
              ? 'done'
              : t.state === 'blocked' && stepNum === 2
                ? 'blocked'
                : stepNum < activeStage
                  ? 'done'
                  : stepNum === activeStage
                    ? 'active'
                    : 'idle';
          return (
            <li key={step} data-step={stepState}>
              {stepNum}. {step}
            </li>
          );
        })}
      </ol>
      <progress aria-label="行情核验进度" max={t.required} value={t.verified} />
      <p>
        {ticket?.unit && t.code === 'missing'
          ? '已登记待补项'
          : reasons[t.code]}
      </p>
      {t.state === 'pending' &&
        ticket?.rows.some((row) => row.state === 'blocked') && (
          <p>仍有来源受阻，其余来源可继续核验。</p>
        )}
      {ticket && (
        <>
          <p>
            {frequencies[ticket.frequency]} · {ticket.start} 至 {ticket.end} ·{' '}
            {ticket.count} 个标的
          </p>
          {ticket.unit && (
            <p className="feedback-meta">
              同一交易日的不同标的或数据产品分别计数。
            </p>
          )}
          <SourceCoverage
            rows={ticket.rows}
            ticketReasons={ticket.unit ? partitionReasons : reasons}
          />
        </>
      )}
      <small>
        请求期限{' '}
        <time dateTime={stamp}>{stamp.slice(0, 16).replace('T', ' ')} UTC</time>
      </small>
      <details>
        <summary>请求编号 · {t.request.slice(0, 10)}</summary>
        <code>{t.request}</code>
      </details>
    </li>
  );
}

function Group({ item: g }: { item: FeedbackGroup }) {
  return (
    <article
      className="lab-panel feedback-entry"
      aria-label={g.observation || '等待核查'}
    >
      <div className="lab-heading">
        <div className="feedback-meta">
          <strong className={'feedback-tag feedback-' + g.status}>
            {stateLabels[g.status]}
          </strong>
          <span>{categoryLabels[g.category]}</span>
          {g.status === 'issue' && <span>{priorityLabels[g.priority]}</span>}
        </div>
        <small>
          {g.occurrences} 次 · {g.studies} 个课题
        </small>
      </div>
      <h3>{g.observation || '尚未完成核查'}</h3>
      {g.status === 'resumed' && (
        <p className="lab-muted">同轮研究已继续，原问题是否修复仍需复验。</p>
      )}
      <dl>
        {(
          [
            ['影响', g.impact],
            ['复现方法', g.reproduce],
            ['临时办法', g.workaround],
            ['下一步', g.follow_up],
          ] as const
        ).map(
          ([title, value]) =>
            value && (
              <div key={title}>
                <dt>{title}</dt>
                <dd>{value}</dd>
              </div>
            ),
        )}
      </dl>
      <footer>
        <span>来源</span>
        {g.refs.map((r) => {
          const label = r.study + ' · 第 ' + r.round + ' 轮';
          const key = [r.kind, r.study, r.round].join('/');
          return r.linked ? (
            <Link
              key={key}
              to={
                '/strategies?' +
                new URLSearchParams({
                  library: 'lab',
                  view: 'research',
                  study: r.study,
                  number: String(r.round),
                }) +
                '#lab-feedback'
              }
            >
              {label}
            </Link>
          ) : (
            <span key={key}>
              {label} · {kindLabels[r.kind]}
            </span>
          );
        })}
        {g.refs.length < g.occurrences && (
          <small>仅列前 {g.refs.length} 条来源</small>
        )}
        {g.code && <code>{g.code}</code>}
      </footer>
    </article>
  );
}

function Results({ data, observed }: { data: Feedback; observed: number }) {
  const [params] = useSearchParams();
  const requests = params.getAll('transfer');
  const transfers =
    requests.length === 0
      ? data.transfers
      : data.transfers.filter(
          (t) => requests.length === 1 && t.request === requests[0],
        );
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [search, setSearch] = useState('');
  const phrase = search.trim().toLocaleLowerCase();
  const visible = data.groups.filter(
    (g) =>
      (!category || g.category === category) &&
      (!status || g.status === status) &&
      (!priority || String(g.priority) === priority) &&
      (!phrase ||
        [
          g.observation,
          g.code,
          g.impact,
          g.follow_up,
          g.reproduce,
          g.workaround,
          ...g.refs.map((r) => r.study),
        ].some((s) => s.toLocaleLowerCase().includes(phrase))),
  );
  const healthTotal =
    data.clear + data.resumed + data.pending + data.issue + data.blocked;
  return (
    <>
      <div className="feedback-counts">
        {(['blocked', 'issue', 'pending', 'resumed'] as const).map((key) => (
          <div key={key}>
            <span>{stateLabels[key]}</span>
            <strong className={'feedback-' + key}>{data[key]}</strong>
          </div>
        ))}
      </div>
      {healthTotal > 0 && (
        <div className="feedback-health-bar" aria-hidden="true">
          {data.clear > 0 && (
            <span data-health="clear" style={{ flexGrow: data.clear }} />
          )}
          {data.resumed > 0 && (
            <span data-health="resumed" style={{ flexGrow: data.resumed }} />
          )}
          {data.pending > 0 && (
            <span data-health="pending" style={{ flexGrow: data.pending }} />
          )}
          {data.issue > 0 && (
            <span data-health="issue" style={{ flexGrow: data.issue }} />
          )}
          {data.blocked > 0 && (
            <span data-health="blocked" style={{ flexGrow: data.blocked }} />
          )}
        </div>
      )}
      <p className="lab-muted">
        {data.rounds} 轮研究 · {data.records} 条核查记录 · {data.clear} 项通过 ·{' '}
        {data.failures}{' '}
        次执行失败。每条记录分别核查框架和数据。相同问题合并展示，按影响最大的状态筛选。
      </p>
      <div className="feedback-layout">
        <section
          className="feedback-list"
          aria-labelledby="feedback-group-title"
        >
          <h2 id="feedback-group-title">
            研究问题{' '}
            <small>
              {visible.length} / {data.group_count} 组
            </small>
          </h2>
          <div className="feedback-filters">
            <input
              type="search"
              aria-label="搜索反馈"
              placeholder="搜索课题、问题或影响"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              aria-label="反馈类别"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">框架与数据</option>
              <option value="framework">框架</option>
              <option value="data">数据</option>
            </select>
            <select
              aria-label="问题组状态"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">全部状态</option>
              {Object.entries(stateLabels).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
            <select
              aria-label="反馈优先级"
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
            >
              <option value="">全部优先级</option>
              {priorityLabels.map(
                (p, i) =>
                  p && (
                    <option key={p} value={String(i)}>
                      {p}
                    </option>
                  ),
              )}
            </select>
            {(category || status || priority || search) && (
              <button
                type="button"
                onClick={() => {
                  setCategory('');
                  setStatus('');
                  setPriority('');
                  setSearch('');
                }}
              >
                重置筛选
              </button>
            )}
          </div>
          {data.groups.length < data.group_count && (
            <p className="lab-muted">
              按优先级展示前 {data.groups.length} 组，筛选在已载入的范围内进行。
            </p>
          )}
          {!visible.length && (
            <p className="lab-panel" role="status">
              {data.group_count
                ? '没有符合筛选条件的问题。'
                : data.records
                  ? '已核查的记录均通过。'
                  : '暂无反馈记录。研究完成或中断后，核查结果会显示在这里。'}
            </p>
          )}
          {visible.map((g) => (
            <Group item={g} key={g.id} />
          ))}
        </section>
        <aside
          className="lab-panel feedback-transfers"
          aria-labelledby="feedback-market-title"
        >
          <h2 id="feedback-market-title">
            行情补采 <small>{data.transfer_count} 项</small>
          </h2>
          {transfers.some((t) => t.state === 'pending') && (
            <p className="lab-muted">
              这里显示上次同步的进度。反馈暂停时，数据仍可能已交付。请按原请求编号复验，避免重复申请。
            </p>
          )}
          {data.transfers.length < data.transfer_count && (
            <p className="lab-muted">仅展示最近的 100 项，未就绪请求优先。</p>
          )}
          {requests.length > 0 && (
            <>
              <Link to="/strategies?library=lab&view=feedback">
                查看全部补采请求
              </Link>
              {!transfers.length && (
                <p role="status">当前已发布的记录中未找到这项补采请求。</p>
              )}
            </>
          )}
          {!requests.length && !data.transfers.length && (
            <p className="lab-muted">暂无纯数据请求记录。</p>
          )}
          <ul>
            {transfers.map((t) => (
              <MarketItem t={t} key={t.request} observed={observed} />
            ))}
          </ul>
        </aside>
      </div>
    </>
  );
}

export function LabFeedback({ revoke }: { revoke: () => void }) {
  const viewport = useViewportTiers();
  const query = useQuery({
    queryKey: ['research', 'web', 'strategy-lab', 'feedback'],
    queryFn: ({ signal }) => readFeedback(signal),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: (q) =>
      q.state.status === 'success' &&
      q.state.data?.transfers.some((t) => t.state === 'pending')
        ? 30_000
        : false,
  });
  const denied =
    [401, 403].includes(requestStatus(query.error) ?? 0) ||
    (query.error instanceof OperationError && query.error.code === 'forbidden');
  useEffect(() => {
    if (denied) revoke();
  }, [denied, revoke]);
  if (denied) return <p role="alert">当前会话没有研究权限。</p>;
  return (
    <section
      {...viewport}
      className="lab-feedback-center"
      aria-label="研究反馈"
    >
      <div className="lab-heading">
        <h2>研究反馈</h2>
        <button
          type="button"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {query.isFetching ? '正在读取…' : '刷新反馈'}
        </button>
      </div>
      {query.isError ? (
        <p role="alert">反馈或补采进度未能核验。请检查研究服务后重试。</p>
      ) : query.data ? (
        <Results data={query.data} observed={query.dataUpdatedAt} />
      ) : (
        <p role="status">正在核对研究反馈和补采进度…</p>
      )}
    </section>
  );
}
