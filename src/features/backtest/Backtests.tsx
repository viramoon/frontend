import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import {
  datasetsOptions,
  WebRequestError,
  type Dataset,
  type JobStatus,
} from '../../api';
import { checkAdminSession } from '../../api/adminWeb';
import { guestBoardEnabled } from '../../api/guest';
import { BacktestRunActions } from '../../components/EntityPopover';
import { ResearchLineageView } from '../../components/ResearchLineageView';
import { SymbolBadge } from '../../components/SymbolBadge';
import {
  cancelBacktestJob,
  isJobId,
  readBacktestJob,
  readBacktestPage,
  readBacktestWorkerStatus,
  type WebJob,
} from '../../api/backtestsWeb';
import { parseObjectRefParams } from '../../domain/research/lineage';
import { useAdminProduct, useAdminSession } from '../../hooks/useAdminProduct';
import { useResearchLineage } from '../../hooks/useResearchLineage';
import { ResearchResult } from './ResearchResult';
import { useSubmission } from './useSubmission';

const statuses: Record<JobStatus, string> = {
  queued: '排队中',
  running: '运行中',
  succeeded: '成功',
  failed: '失败',
  timed_out: '超时',
};
const failures: Record<string, string> = {
  no_data: '没有可用的历史数据。',
  missing_sessions:
    '日期范围内缺失交易日数据。请选择完整区间或请管理员检查 catalog。',
  insufficient_history:
    '连续交易日不足以完成慢均线预热。请延长区间或缩短慢线周期。',
  invalid_parameters: '不支持该策略参数。',
  invalid_date: '日期不在支持范围内。',
  invalid_source: '历史数据来源校验失败。',
  invalid_instrument: '标的校验失败。',
  invalid_bar: '日线价格或时间戳校验失败。',
  execution_audit_failed: '成交审计失败。结果未发布。',
  worker_lost_twice: '执行进程重复中断，已停止自动重试。',
  job_timeout: '作业超过执行时限。',
  job_cancelled: '作业已取消。',
};

const active = (job: WebJob | undefined) =>
  job?.status === 'queued' || job?.status === 'running';

function QueryFailure({ retry }: { retry: () => void }) {
  return (
    <div className="job-message" role="alert">
      <p>无法读取数据。请检查网络或服务状态。</p>
      <button type="button" onClick={retry}>
        重新读取
      </button>
    </div>
  );
}

function BacktestWorkerStatusSection() {
  const [open, setOpen] = useState(false);
  const [bearerInput, setBearerInput] = useState('');
  const [submittedBearer, setSubmittedBearer] = useState('');
  const session = useAdminSession();

  const needCapCheck =
    open &&
    !submittedBearer &&
    !session?.signOut &&
    session?.products === undefined;

  const capQuery = useQuery({
    queryKey: ['u4', 'web', 'backtest-worker-capabilities'],
    queryFn: ({ signal }) => checkAdminSession(signal),
    enabled: needCapCheck,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  const resolvedProducts = session
    ? session.products
    : capQuery.isError
      ? undefined
      : capQuery.data;
  const hasAdmin = Boolean(
    !session?.signOut &&
      !session?.offline &&
      !session?.failed &&
      resolvedProducts &&
      resolvedProducts.length > 0,
  );
  const canQuery =
    open &&
    !session?.signOut &&
    !session?.offline &&
    (hasAdmin || Boolean(submittedBearer));

  const statusQuery = useQuery({
    queryKey: [
      'u4',
      'web',
      'backtest-worker-status',
      hasAdmin ? 'session' : submittedBearer ? 'bearer' : 'none',
    ],
    queryFn: ({ signal }) =>
      readBacktestWorkerStatus({
        bearerToken: hasAdmin ? undefined : submittedBearer,
        signal,
      }),
    enabled: canQuery,
    staleTime: 5_000,
    gcTime: 0,
    retry: false,
  });

  const data = statusQuery.data;

  return (
    <section
      className="backtest-panel lineage-shell"
      aria-label="回测队列与租约态势"
    >
      <div className="lineage-header">
        <div>
          <h3>回测队列与租约态势</h3>
          <p className="job-note">
            管理员只读队列计数与租约健康（计数不代表工作进程心跳存活；running =
            leased_running + unleased_running）。
          </p>
        </div>
        <div className="backtest-actions">
          {canQuery && (
            <button
              type="button"
              className="quiet-button"
              disabled={statusQuery.isFetching}
              onClick={() => void statusQuery.refetch()}
            >
              {statusQuery.isFetching ? '刷新中…' : '刷新态势'}
            </button>
          )}
          <button
            type="button"
            aria-expanded={open}
            onClick={() => {
              setOpen(!open);
              setBearerInput('');
              setSubmittedBearer('');
            }}
          >
            {open ? '收起队列态势' : '展开队列态势'}
          </button>
        </div>
      </div>

      {open && (
        <div className="research-stack">
          {session?.signOut || session?.offline ? (
            <p role="status">当前无法读取队列，请联网并核实会话。</p>
          ) : needCapCheck && capQuery.isPending ? (
            <p role="status">正在核对管理员会话权限…</p>
          ) : !hasAdmin && !submittedBearer ? (
            <form
              className="research-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (bearerInput.trim()) {
                  setSubmittedBearer(bearerInput.trim());
                  setBearerInput('');
                }
              }}
            >
              <p className="job-note">
                当前未检测到管理员会话，可通过会话胶囊登录或输入管理员令牌按需查询队列态势：
              </p>
              <label>
                管理员访问令牌
                <input
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={bearerInput}
                  onChange={(event) =>
                    setBearerInput(event.currentTarget.value)
                  }
                />
              </label>
              <div className="backtest-actions">
                <button type="submit" disabled={!bearerInput.trim()}>
                  读取队列态势
                </button>
              </div>
            </form>
          ) : statusQuery.isPending ? (
            <p role="status">正在读取回测队列态势…</p>
          ) : statusQuery.isError ? (
            <div className="job-message" role="alert">
              <p>
                队列态势读取失败：
                {statusQuery.error instanceof Error
                  ? statusQuery.error.message
                  : '服务暂不可用'}
              </p>
              <div className="backtest-actions">
                <button
                  type="button"
                  onClick={() => void statusQuery.refetch()}
                >
                  重试
                </button>
                {submittedBearer && (
                  <button type="button" onClick={() => setSubmittedBearer('')}>
                    重填令牌
                  </button>
                )}
              </div>
            </div>
          ) : data ? (
            <>
              <div className="lineage-toolbar">
                <span className="status-pill">
                  队列状态：{data.queue_present ? '已初始化' : '未初始化'}
                </span>
                <span>排队中：{data.queued}</span>
                <span>运行中：{data.running}</span>
                <span>有效租约运行：{data.leased_running}</span>
                <span>无租约/过期运行：{data.unleased_running}</span>
                <span>观测时间：{data.as_of}</span>
              </div>
              {data.unleased_running > 0 && (
                <p role="alert" className="job-message">
                  孤儿无租约作业告警：当前有 {data.unleased_running}{' '}
                  个运行中作业缺少有效租约或租约已过期（恢复可能仍受锁围栏保护）。
                </p>
              )}
            </>
          ) : null}
        </div>
      )}
    </section>
  );
}

function BacktestLineageSection() {
  const [search] = useSearchParams();
  const hasUrlRef = parseObjectRefParams(search) !== null;
  const [requested, setRequested] = useState(false);
  const wantOpen = requested || hasUrlRef;
  const session = useAdminSession();
  const check = useAdminProduct(
    'strategy_research',
    wantOpen && session?.products === undefined,
  );
  const granted =
    session?.products !== undefined
      ? session.products.includes('strategy_research')
      : Boolean(check.data);
  const lineage = useResearchLineage({
    currentPage: 'backtests',
    category: 'strategies',
    enabled: wantOpen && granted,
  });

  if (wantOpen && !granted) {
    return (
      <section
        className="backtest-panel lineage-shell"
        aria-label="研究对象全血缘与期权叠加"
      >
        <div className="lineage-header">
          <h3>跨页研究全血缘与点时期权叠加</h3>
          <button type="button" onClick={() => setRequested(false)}>
            收起血缘面板
          </button>
        </div>
        <p role="status">
          {check.isPending
            ? '正在核对研究管理权限…'
            : '研究对象全血缘需要 web 管理员研究会话（strategy_research）。'}
        </p>
      </section>
    );
  }
  return (
    <ResearchLineageView
      {...lineage}
      open={wantOpen && granted}
      onToggle={(next) => {
        setRequested(next);
        lineage.onToggle(next);
      }}
    />
  );
}

export function Backtests() {
  const [search, setSearch] = useSearchParams();
  const [cursor, setCursor] = useState<string>();
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);
  const managed = guestBoardEnabled();
  const catalog = useQuery(datasetsOptions());
  const requestedInstrument = search.get('instrument');
  const prepared = catalog.data?.items.find(
    ({ instrument }) => instrument === requestedInstrument,
  );
  const list = useQuery({
    queryKey: ['backtests-web', 'page', cursor],
    queryFn: ({ signal }) => readBacktestPage(cursor, signal, managed),
    refetchInterval: 5_000,
  });
  const id = search.get('job') ?? '';
  const selected = isJobId(id);
  const detail = useQuery({
    queryKey: ['backtests-web', 'job', id],
    queryFn: ({ signal }) => readBacktestJob(id, signal, managed),
    enabled: selected,
    refetchInterval: (query) => (active(query.state.data) ? 2_000 : false),
  });

  function show(id: string) {
    setSearch({ job: id });
    void list.refetch();
  }

  return (
    <section className="backtest-page">
      <h1>回测</h1>
      <p className="page-intro">在已导入的日线数据上运行单标的均线策略。</p>
      {!online && (
        <p role="alert" className="job-message">
          网络已断开。页面显示最近读取的数据，恢复连接后可刷新。
        </p>
      )}
      <BacktestLineageSection />
      <BacktestWorkerStatusSection />
      <div className="backtest-columns">
        <section className="backtest-panel" aria-labelledby="new-backtest">
          <h2 id="new-backtest">新建作业</h2>
          {catalog.isPending && <p role="status">正在读取历史数据目录…</p>}
          {catalog.isError && (
            <QueryFailure retry={() => void catalog.refetch()} />
          )}
          {(!requestedInstrument || catalog.data) && (
            <BacktestForm
              key={requestedInstrument ?? ''}
              datasets={catalog.data?.items ?? []}
              prepared={prepared}
              onAccepted={show}
            />
          )}
          {requestedInstrument && catalog.isSuccess && !prepared && (
            <p className="job-note">
              {requestedInstrument} 暂无匹配的历史数据集。
            </p>
          )}
          {catalog.isSuccess && !catalog.data.items.length && (
            <p className="job-note">
              暂无历史数据。请管理员先导入经过审核的日线。
            </p>
          )}
        </section>
        <section className="backtest-panel" aria-labelledby="backtest-history">
          <div className="panel-heading">
            <h2 id="backtest-history">作业列表</h2>
            <button
              type="button"
              className="quiet-button"
              onClick={() => void list.refetch()}
            >
              刷新
            </button>
          </div>
          {list.isPending && <p role="status">正在读取作业…</p>}
          {list.isError && <QueryFailure retry={() => void list.refetch()} />}
          {list.isSuccess && !list.data.items.length && (
            <p className="job-note">暂无作业。</p>
          )}
          {list.data && (
            <>
              <ul className="job-list">
                {list.data.items.map((job) => (
                  <li key={job.id}>
                    <button
                      type="button"
                      aria-current={id === job.id ? 'true' : undefined}
                      onClick={() => show(job.id)}
                    >
                      <span>
                        <strong>#{job.id}</strong>{' '}
                        {'instrument' in job.request
                          ? job.request.instrument
                          : '策略包'}
                      </span>
                      <span className={`job-status ${job.status}`}>
                        {statuses[job.status]}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {(cursor != null || list.data.next_cursor != null) && (
                <div className="backtest-actions">
                  {cursor != null && (
                    <button type="button" onClick={() => setCursor(undefined)}>
                      首页
                    </button>
                  )}
                  {list.data.next_cursor != null && (
                    <button
                      type="button"
                      onClick={() =>
                        setCursor(list.data.next_cursor ?? undefined)
                      }
                    >
                      下一页
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
      {selected && (
        <section
          className="backtest-panel job-detail"
          aria-labelledby="job-detail"
        >
          <h2 id="job-detail">作业 #{id} 结果</h2>
          {detail.isPending && <p role="status">正在读取作业状态…</p>}
          {detail.isError && (
            <QueryFailure retry={() => void detail.refetch()} />
          )}
          {!detail.isError && detail.data && <JobDetail job={detail.data} />}
        </section>
      )}
    </section>
  );
}

function BacktestForm({
  datasets,
  prepared,
  onAccepted,
}: {
  datasets: Dataset[];
  prepared?: Dataset;
  onAccepted: (id: string) => void;
}) {
  const [instrument, setInstrument] = useState(prepared?.instrument ?? '');
  const [start, setStart] = useState(prepared?.first_session ?? '');
  const [end, setEnd] = useState(prepared?.last_session ?? '');
  const [fast, setFast] = useState('5');
  const [slow, setSlow] = useState('20');
  const [shares, setShares] = useState('10');
  const [validation, setValidation] = useState('');
  const credential = useRef<HTMLInputElement>(null);
  const { key } = useLocation();
  const submission = useSubmission((id) => {
    if (credential.current) credential.current.value = '';
    onAccepted(id);
  }, key);
  const dataset = datasets.find((d) => d.instrument === instrument);

  function select(value: string) {
    const next = datasets.find((d) => d.instrument === value);
    setInstrument(value);
    setStart(next?.first_session ?? '');
    setEnd(next?.last_session ?? '');
    setValidation('');
  }

  function token() {
    const current = credential.current?.value.trim();
    if (!current) setValidation('请填写回测提交令牌。');
    else setValidation('');
    return current;
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const [short, long, quantity] = [fast, slow, shares].map(Number);
    if (
      !dataset ||
      !start ||
      !end ||
      start >= end ||
      start < dataset.first_session ||
      end > dataset.last_session
    ) {
      setValidation('请选择该标的可用的日期范围，起始日须早于结束日。');
      return;
    }
    if (
      ![short, long, quantity].every(Number.isInteger) ||
      short < 2 ||
      long <= short ||
      long > 250 ||
      quantity < 1 ||
      quantity > 1000
    ) {
      setValidation(
        '请输入整数参数。快线至少 2 日，慢线须大于快线且最多 250 日，股数为 1 至 1000。',
      );
      return;
    }
    const bearer = token();
    if (bearer)
      void submission.create(
        {
          strategy: 'SmaCrossover',
          instrument: dataset.instrument,
          start: start + 'T00:00:00Z',
          end: end + 'T00:00:00Z',
          params: { fast_period: short, slow_period: long, shares: quantity },
        },
        bearer,
      );
  }

  function recover(retry: boolean) {
    const bearer = token();
    if (bearer) void submission.recover(bearer, retry);
  }

  return (
    <form className="research-form" onSubmit={create} noValidate>
      <fieldset
        disabled={
          submission.busy || submission.pending !== null || !datasets.length
        }
      >
        <label>
          历史标的
          <select
            value={instrument}
            onChange={(event) => select(event.target.value)}
          >
            <option value="">选择标的</option>
            {datasets.map((item) => (
              <option key={item.instrument} value={item.instrument}>
                {item.instrument} ·{' '}
                {item.data_kind === 'historical' ? '历史数据' : '测试数据'}
              </option>
            ))}
          </select>
        </label>
        {dataset && (
          <p className="job-note">
            {dataset.source} · {dataset.first_session} 至 {dataset.last_session}
          </p>
        )}
        <div className="research-fields dates">
          <label>
            起始日期
            <input
              type="date"
              value={start}
              min={dataset?.first_session}
              max={dataset?.last_session}
              onChange={(event) => setStart(event.target.value)}
            />
          </label>
          <label>
            结束日期
            <input
              type="date"
              value={end}
              min={dataset?.first_session}
              max={dataset?.last_session}
              onChange={(event) => setEnd(event.target.value)}
            />
          </label>
        </div>
        <div className="research-fields">
          <label>
            快线天数
            <input
              type="number"
              min="2"
              max="249"
              value={fast}
              onChange={(event) => setFast(event.target.value)}
            />
          </label>
          <label>
            慢线天数
            <input
              type="number"
              min="3"
              max="250"
              value={slow}
              onChange={(event) => setSlow(event.target.value)}
            />
          </label>
          <label>
            目标股数
            <input
              type="number"
              min="1"
              max="1000"
              value={shares}
              onChange={(event) => setShares(event.target.value)}
            />
          </label>
        </div>
      </fieldset>
      <label>
        回测提交令牌
        <input
          ref={credential}
          type="password"
          autoComplete="off"
          spellCheck={false}
          disabled={submission.busy}
        />
      </label>
      <div className="backtest-actions">
        {submission.pending ? (
          <>
            <button
              type="button"
              disabled={submission.busy}
              onClick={() => recover(false)}
            >
              查询原提交
            </button>
            {submission.absent && (
              <button
                type="button"
                disabled={submission.busy}
                onClick={() => recover(true)}
              >
                用原参数重试
              </button>
            )}
          </>
        ) : (
          <button
            className="submit-backtest"
            type="submit"
            disabled={submission.busy || !datasets.length}
          >
            提交回测
          </button>
        )}
      </div>
      {validation && (
        <p role="alert" className="job-message">
          {validation}
        </p>
      )}
      <p aria-live="polite" className="job-note">
        {submission.busy
          ? '正在处理提交…'
          : submission.notice ||
            (submission.pending &&
              `${submission.pending.request.instrument} 的提交待确认，请查询原提交。`)}
      </p>
    </form>
  );
}

function CancelJobControl({ job }: { job: WebJob }) {
  const queryClient = useQueryClient();
  const session = useAdminSession();
  const [confirming, setConfirming] = useState(false);
  const [bearer, setBearer] = useState('');
  const [busy, setBusy] = useState(false);
  const [timeoutPending, setTimeoutPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [notice, setNotice] = useState('');

  const hasSubmissionSession = Boolean(
    !session?.signOut && session?.products?.includes('backtest_submission'),
  );

  async function refreshJob() {
    await queryClient.invalidateQueries({ queryKey: ['backtests-web'] });
  }

  async function handleConfirmCancel() {
    if (busy) return;
    const token = bearer.trim();
    if (!hasSubmissionSession && !token) {
      setErrorMessage(
        '当前未开启具备回测提交权限（backtest_submission）的管理员会话，请先登录会话胶囊或填写回测提交令牌。',
      );
      return;
    }
    setBusy(true);
    setErrorMessage('');
    setNotice('');
    setTimeoutPending(false);
    try {
      await cancelBacktestJob(job.id, {
        bearerToken: hasSubmissionSession ? undefined : token,
      });
      setBearer('');
      setConfirming(false);
      // Refresh the public view with its own anonymous read.
      setNotice(`已取消作业 #${job.id}。`);
      await refreshJob();
    } catch (error) {
      if (error instanceof WebRequestError && error.status === 504) {
        setTimeoutPending(true);
        setErrorMessage(
          `取消请求网关超时（504）：结果未知，请先点击「回读核实作业状态」查询 GET /api/v1/backtests/${job.id} 确认是否已取消，切勿盲目重复提交。`,
        );
      } else {
        setErrorMessage(
          error instanceof Error
            ? `取消失败：${error.message}`
            : '取消请求未能完成，请稍后核实作业状态。',
        );
      }
    } finally {
      setBusy(false);
    }
  }

  if (!active(job)) {
    return notice ? (
      <p role="status" className="job-note">
        {notice}
      </p>
    ) : null;
  }

  return (
    <div className="research-stack">
      {!confirming ? (
        <div className="backtest-actions">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setConfirming(true);
              setErrorMessage('');
            }}
          >
            取消作业
          </button>
        </div>
      ) : (
        <div
          className="backtest-panel"
          role="region"
          aria-label={`确认取消作业 #${job.id}`}
        >
          <p className="job-note">
            确认后先核对作业 #{job.id}{' '}
            的状态。只有仍在排队或运行中的作业才会提交一次取消请求。
          </p>
          {!hasSubmissionSession && (
            <label>
              回测提交令牌
              <input
                type="password"
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                value={bearer}
                onChange={(event) => setBearer(event.currentTarget.value)}
              />
            </label>
          )}
          <div className="backtest-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleConfirmCancel()}
            >
              {busy ? '正在取消…' : `确认取消作业 #${job.id}`}
            </button>
            <button
              type="button"
              className="quiet-button"
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                setErrorMessage('');
                setTimeoutPending(false);
              }}
            >
              放弃返回
            </button>
            {timeoutPending && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setTimeoutPending(false);
                  setErrorMessage('');
                  void refreshJob();
                }}
              >
                回读核实作业状态
              </button>
            )}
          </div>
        </div>
      )}
      {errorMessage && (
        <p role="alert" className="job-message">
          {errorMessage}
        </p>
      )}
      {notice && (
        <p role="status" className="job-note">
          {notice}
        </p>
      )}
    </div>
  );
}

function JobDetail({ job }: { job: WebJob }) {
  const instrument =
    'instrument' in job.request ? job.request.instrument : undefined;
  return (
    <>
      <div className="job-detail-status">
        <span className={`job-status ${job.status}`}>
          {job.error === 'job_cancelled' ? '已取消' : statuses[job.status]}
        </span>
        <span>
          {instrument ? <SymbolBadge instrument={instrument} /> : '策略包'} ·{' '}
          {job.request.strategy} · 第 {job.attempt} 次执行
        </span>
      </div>
      <BacktestRunActions
        runOrJobId={job.id}
        instrument={instrument}
        isHistoricalJob
        titleHint={`历史回测作业 #${job.id}${instrument ? ` (${instrument})` : ''} 复盘`}
      />
      <CancelJobControl key={job.id} job={job} />
      {active(job) && <p role="status">页面会自动更新此作业的状态。</p>}
      {(job.status === 'failed' || job.status === 'timed_out') && (
        <p role="alert" className="job-message">
          {failures[job.error ?? ''] ??
            '作业未完成。请检查参数或将作业编号交给管理员。'}
        </p>
      )}
      {job.summary && <ResearchResult jobId={job.id} summary={job.summary} />}
    </>
  );
}
