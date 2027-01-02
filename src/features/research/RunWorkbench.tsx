import { WebRequestError } from '../../api';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { requestStatus } from '../../api/adminWeb';
import { backtestReviewSeries } from '../../api/backtestReview';
import { BacktestReviewNotice } from '../../components/BacktestReviewNotice';
import { BacktestSeriesCharts } from '../../components/BacktestSeriesCharts';
import {
  BacktestRunActions,
  StrategyRefCapsule,
} from '../../components/EntityPopover';
import { ResearchLineageView } from '../../components/ResearchLineageView';
import { SymbolBadge } from '../../components/SymbolBadge';
import {
  decimalSign,
  formatCurrency,
  formatPercent,
  formatRatio,
  signedDecimalDelta,
} from '../../domain/decimal';
import {
  researchHref,
  researchNetworkMode,
  type ResearchAdapter,
  type RunRequest,
  type RunResult,
  type RunStatus,
} from '../../domain/research/adapter';
import {
  matchesObjectDigest,
  parseObjectRefParams,
} from '../../domain/research/lineage';
import { formatUserFacingError } from '../../domain/userFacingErrors';
import { useResearchLineage } from '../../hooks/useResearchLineage';
import {
  FixtureNotice,
  LoadFailure,
  PendingSubmission,
} from './ResearchStates';
import { AuditedRunReview } from './AuditedRunReview';
import { CloneRunSetup } from './CloneRunSetup';
import type { RunSubmission } from './useRunSubmission';
import { runReviewQuery } from './runReviewQuery';
import {
  accountLabels,
  MonthlyHeatmap,
  RunComparison,
  RunRelativeBenchmark,
} from './RunReview';

const statuses = {
  queued: '排队中',
  running: '运行中',
  succeeded: '已完成',
  failed: '失败',
  timed_out: '已超时',
  cancelled: '已取消',
};
const active = (status: RunStatus | undefined) =>
  status === 'queued' || status === 'running';
const runHref = (id: string) => `/backtests?run=${encodeURIComponent(id)}`;

function Status({ status }: { status: RunStatus }) {
  return <span className={`job-status ${status}`}>{statuses[status]}</span>;
}

export function RunWorkbench({
  adapter,
  submission,
}: {
  adapter: ResearchAdapter;
  submission: RunSubmission;
}) {
  const [search, setSearch] = useSearchParams();
  const explicitId = search.get('run') || '';
  const urlObjectRef = parseObjectRefParams(search);
  const [cursor, setCursor] = useState<string>();
  const [compared, setCompared] = useState<string[]>([]);
  const lineage = useResearchLineage({
    currentPage: 'backtests',
    category: 'strategies',
    enabled: adapter.source === 'web',
  });
  const list = useQuery({
    networkMode: researchNetworkMode(adapter.source),
    gcTime: adapter.source === 'web' ? 0 : undefined,
    queryKey: ['research', adapter.source, 'runs', cursor],
    queryFn: async () =>
      adapter.listRunPage?.(cursor) ?? {
        runs: await adapter.listRuns(),
        next: undefined,
      },
    refetchInterval: (query) =>
      query.state.data?.runs.some((run) => active(run.status)) ? 1000 : false,
  });
  const urlMatchedRun =
    !explicitId && urlObjectRef
      ? list.data?.runs.find((run) => {
          if (
            urlObjectRef.kind === 'backtest_run' ||
            urlObjectRef.kind === 'backtest_report'
          )
            return run.id === urlObjectRef.id;
          const revision = run.request.revision;
          return (
            urlObjectRef.kind === 'strategy_template' &&
            revision.id === urlObjectRef.id &&
            revision.version === urlObjectRef.version &&
            matchesObjectDigest(urlObjectRef.digest, revision.contentSha256)
          );
        })
      : undefined;
  const id = explicitId || urlMatchedRun?.id || '';
  const detail = useQuery({
    networkMode: researchNetworkMode(adapter.source),
    gcTime: adapter.source === 'web' ? 0 : undefined,
    queryKey: ['research', adapter.source, 'run', id],
    queryFn: () => adapter.run(id),
    enabled: Boolean(id),
    refetchInterval: (query) =>
      active(query.state.data?.status) ? 1000 : false,
  });

  function open(runId: string) {
    setSearch(
      search.get('research') === 'replay'
        ? { run: runId, research: 'replay' }
        : { run: runId },
    );
  }

  function compare(runId: string, selected: boolean) {
    setCompared((previous) =>
      selected ? [...previous, runId] : previous.filter((id) => id !== runId),
    );
  }

  return (
    <section className="research-page">
      <header className="research-heading">
        <div>
          <h1>配置回测</h1>
          <FixtureNotice
            source={adapter.source}
            detail="作业进度与结果均为合成演示，记录保存在当前浏览器会话。"
          />
        </div>
        <Link to={researchHref('/strategies', search)}>选择策略</Link>
      </header>
      {adapter.source === 'web' && <ResearchLineageView {...lineage} />}
      {adapter.source === 'web' && adapter.workerStatus && (
        <StrategyWorkerStatusPanel readStatus={adapter.workerStatus} />
      )}
      <div className="backtest-columns">
        <section
          className="backtest-panel research-stack"
          aria-labelledby="strategy-runs-heading"
        >
          <div className="panel-heading research-panel-heading">
            <h2 id="strategy-runs-heading">配置作业</h2>
            <button type="button" onClick={() => void list.refetch()}>
              刷新作业
            </button>
          </div>
          {list.isPending && <p role="status">正在读取配置作业…</p>}
          {list.isError && (
            <LoadFailure error={list.error} retry={() => void list.refetch()}>
              配置作业列表读取失败。
            </LoadFailure>
          )}
          {list.data?.runs.length === 0 && (
            <p className="job-note">暂无配置作业。</p>
          )}
          {!list.isError && Boolean(list.data?.runs.length) && (
            <ul className="research-catalog">
              {list.data?.runs.map((run) => (
                <li key={run.id} data-focused={id === run.id || undefined}>
                  <div>
                    <Link
                      to={researchHref(runHref(run.id), search)}
                      aria-current={id === run.id ? 'page' : undefined}
                    >
                      {run.id}
                    </Link>
                    <StrategyRefCapsule
                      strategyRef={`${run.request.revision.id}@${run.request.revision.version}`}
                      digest={run.request.revision.contentSha256}
                      replay={adapter.source === 'fixture'}
                    />
                  </div>
                  <Status status={run.status} />
                  <label className="run-comparison-toggle">
                    <input
                      type="checkbox"
                      aria-label={`加入比较 ${run.id}`}
                      checked={compared.includes(run.id)}
                      onChange={(event) =>
                        compare(run.id, event.currentTarget.checked)
                      }
                    />
                    比较
                  </label>
                </li>
              ))}
            </ul>
          )}
          {(cursor || list.data?.next) && (
            <div className="backtest-actions">
              {cursor && (
                <button type="button" onClick={() => setCursor(undefined)}>
                  首页
                </button>
              )}
              {list.data?.next && (
                <button
                  type="button"
                  onClick={() => setCursor(list.data?.next)}
                >
                  下一页
                </button>
              )}
            </div>
          )}
        </section>
        <section
          className="backtest-panel research-stack"
          aria-labelledby="strategy-recovery-heading"
        >
          <h2 id="strategy-recovery-heading">作业恢复</h2>
          {submission.pending || submission.notice ? (
            <PendingSubmission submission={submission} />
          ) : (
            <KeyLookup adapter={adapter} found={open} />
          )}
        </section>
      </div>
      <RunComparison
        adapter={adapter}
        ids={compared}
        remove={(runId) => compare(runId, false)}
      />
      {id && (
        <section
          className="backtest-panel research-stack"
          aria-labelledby="strategy-run-detail"
        >
          <div className="panel-heading research-panel-heading">
            <h2 id="strategy-run-detail">配置作业 {id}</h2>
            {!detail.isError && detail.data && (
              <Status status={detail.data.status} />
            )}
          </div>
          {detail.isPending && <p role="status">正在读取配置作业详情…</p>}
          {detail.isError && (
            <LoadFailure
              error={detail.error}
              retry={() => void detail.refetch()}
            >
              配置作业详情读取失败。
            </LoadFailure>
          )}
          {detail.data === null && (
            <p className="job-note">此会话中没有该配置作业。</p>
          )}
          {!detail.isError && detail.data && (
            <>
              <BacktestRunActions
                runOrJobId={id}
                instrument={
                  (detail.data.status === 'succeeded'
                    ? detail.data.result?.ledger[0]?.instrument
                    : undefined) ?? search.get('instrument')
                }
                titleHint={`配置策略回测 ${id} (${detail.data.request.revision.id}@${detail.data.request.revision.version})`}
              />
              <RunParameters
                request={detail.data.request}
                replay={adapter.source === 'fixture'}
              />
              <CloneRunSetup
                key={`clone:${detail.data.id}`}
                adapter={adapter}
                request={detail.data.request}
                submission={submission}
              />
              {adapter.source === 'web' &&
                adapter.cancelRun &&
                active(detail.data.status) && (
                  <CancelStrategyRunControl
                    key={id}
                    runId={id}
                    cancelRun={adapter.cancelRun}
                    onRefresh={() => {
                      void detail.refetch();
                      void list.refetch();
                    }}
                  />
                )}
              {active(detail.data.status) && (
                <p role="status" className="job-note">
                  作业状态会自动更新。
                </p>
              )}
              {(detail.data.status === 'failed' ||
                detail.data.status === 'timed_out' ||
                detail.data.status === 'cancelled') && (
                <p role="alert" className="job-message">
                  {detail.data.message}
                </p>
              )}
              {detail.data.status === 'succeeded' &&
                (detail.data.result ? (
                  <Result
                    key={id}
                    id={id}
                    result={detail.data.result}
                    request={detail.data.request}
                    source={adapter.source}
                  />
                ) : (
                  <p role="status">
                    作业已完成，服务暂未提供运行清单和模拟成交。
                  </p>
                ))}
            </>
          )}
        </section>
      )}
    </section>
  );
}

function StrategyWorkerStatusPanel({
  readStatus,
}: {
  readStatus: NonNullable<ResearchAdapter['workerStatus']>;
}) {
  const [open, setOpen] = useState(false);
  const statusQuery = useQuery({
    queryKey: ['research', 'web', 'worker-status'],
    queryFn: ({ signal }) => readStatus(signal),
    enabled: open,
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
            队列与租约只读摘要（running = leased_running + unleased_running）。
          </p>
        </div>
        <div className="backtest-actions">
          {open && (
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
            onClick={() => setOpen((prev) => !prev)}
          >
            {open ? '收起队列态势' : '展开队列态势'}
          </button>
        </div>
      </div>
      {open && (
        <div className="research-stack">
          {statusQuery.isPending ? (
            <p role="status">正在读取回测队列态势…</p>
          ) : statusQuery.isError ? (
            <LoadFailure
              error={statusQuery.error}
              retry={() => void statusQuery.refetch()}
            >
              回测队列态势读取失败。
            </LoadFailure>
          ) : data ? (
            <>
              <div className="lineage-toolbar">
                <span className="status-pill">
                  队列状态：{data.queuePresent ? '已初始化' : '未初始化'}
                </span>
                <span>排队中：{data.queued}</span>
                <span>运行中：{data.running}</span>
                <span>有效租约运行：{data.leasedRunning}</span>
                <span>无租约/过期运行：{data.unleasedRunning}</span>
                <span>观测时间：{data.asOf}</span>
              </div>
              {data.queued + data.running > 0 && (
                <div className="worker-queue-bar" aria-hidden="true">
                  {data.leasedRunning > 0 && (
                    <span
                      data-part="leased"
                      style={{ flexGrow: data.leasedRunning }}
                    />
                  )}
                  {data.unleasedRunning > 0 && (
                    <span
                      data-part="unleased"
                      style={{ flexGrow: data.unleasedRunning }}
                    />
                  )}
                  {data.queued > 0 && (
                    <span
                      data-part="queued"
                      style={{ flexGrow: data.queued }}
                    />
                  )}
                </div>
              )}
              {data.unleasedRunning > 0 && (
                <p role="alert" className="job-message">
                  孤儿无租约作业告警：当前有 {data.unleasedRunning}{' '}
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

function CancelStrategyRunControl({
  runId,
  cancelRun,
  onRefresh,
}: {
  runId: string;
  cancelRun: NonNullable<ResearchAdapter['cancelRun']>;
  onRefresh: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [timeoutPending, setTimeoutPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  async function confirmCancel() {
    if (busy) return;
    setBusy(true);
    setErrorMessage('');
    setTimeoutPending(false);
    try {
      await cancelRun(runId);
      setConfirming(false);
      onRefresh();
    } catch (error) {
      if (error instanceof WebRequestError && error.status === 504) {
        setTimeoutPending(true);
        setErrorMessage(
          '取消请求响应超时，结果待核实。请先点击「回读核实作业状态」确认是否已取消，切勿重复提交。',
        );
      } else {
        setErrorMessage(
          `取消失败：${formatUserFacingError(error, { fallback: '取消请求未能完成，请刷新核实状态。' })}`,
        );
      }
    } finally {
      setBusy(false);
    }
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
          aria-label={`确认取消作业 ${runId}`}
        >
          <p className="job-note">
            防误触二次确认：确认取消配置回测作业 #{runId}？
          </p>
          <div className="backtest-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => void confirmCancel()}
            >
              {busy ? '正在取消…' : `确认取消作业 #${runId}`}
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
                  onRefresh();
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
    </div>
  );
}

function KeyLookup({
  adapter,
  found,
}: {
  adapter: ResearchAdapter;
  found: (id: string) => void;
}) {
  const [key, setKey] = useState('');
  const [looking, setLooking] = useState(false);
  const [notice, setNotice] = useState('');

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!key.trim() || looking) return;
    setLooking(true);
    setNotice('');
    try {
      const result = await adapter.byKey(key.trim());
      if (result.kind === 'found') found(result.id);
      else setNotice('未查到该作业键。');
    } catch (error) {
      setNotice(
        error instanceof WebRequestError &&
          error.code === 'finance_contract_pending'
          ? '作业查询待接入 · finance_contract_pending'
          : '无法查询作业键，请稍后重试。',
      );
    } finally {
      setLooking(false);
    }
  }
  return (
    <form className="research-form" onSubmit={(event) => void lookup(event)}>
      <label>
        作业键
        <input
          value={key}
          onChange={(event) => {
            setKey(event.target.value);
            setNotice('');
          }}
          disabled={looking}
        />
      </label>
      <div className="backtest-actions">
        <button type="submit" disabled={looking || !key.trim()}>
          按键查找
        </button>
      </div>
      <p role="status">{looking ? '正在查找作业…' : notice}</p>
    </form>
  );
}

function RunParameters({
  request,
  replay = false,
}: {
  request: RunRequest;
  replay?: boolean;
}) {
  return (
    <dl className="research-facts">
      <div>
        <dt>策略版本</dt>
        <dd>
          <StrategyRefCapsule
            strategyRef={`${request.revision.id}@${request.revision.version}`}
            digest={request.revision.contentSha256}
            replay={replay}
          />
        </dd>
      </div>
      <div>
        <dt>内容 SHA-256</dt>
        <dd>
          <code>{request.revision.contentSha256}</code>
        </dd>
      </div>
      <div>
        <dt>数据集</dt>
        <dd>
          <code>{request.datasetId}</code>
        </dd>
      </div>
      <div>
        <dt>作业时间窗（结束日不含）</dt>
        <dd>
          {request.start} 至 {request.end}
        </dd>
      </div>
    </dl>
  );
}

function Result({
  id,
  result,
  request,
  source,
}: {
  id: string;
  result: RunResult;
  request: RunRequest;
  source: ResearchAdapter['source'];
}) {
  const isAuditedReview = source === 'web' && result.reviewAvailable === true;
  const review = useQuery(runReviewQuery(id, isAuditedReview));
  const series = useMemo(
    () =>
      review.data?.state === 'available'
        ? backtestReviewSeries(review.data)
        : undefined,
    [review.data],
  );
  const sessions = useMemo(
    () => (series?.equity ?? result.equity).map(({ session }) => session),
    [series?.equity, result.equity],
  );
  const benchmark = series?.benchmark?.equity.some(
    ({ value }) => value !== null,
  )
    ? series.benchmark
    : undefined;
  const manifest = result.manifest;
  const account = review.data?.account_kind ?? manifest.accountKind;
  const humanFinal = formatCurrency(result.finalEquity, result.currency);
  const excessEquity = result.benchmark
    ? signedDecimalDelta(result.finalEquity, result.benchmark.finalEquity)
    : null;
  const perf = result.performance;
  return (
    <>
      <div className="result-lead">
        <div>
          <p className="metric-label">期末权益</p>
          <p className="pnl-reading">
            <strong className="pnl-value">{result.finalEquity}</strong>
            <span className="currency">{result.currency}</span>
            {humanFinal !== `${result.finalEquity} ${result.currency}` && (
              <small className="run-human-badge" aria-hidden="true">
                ≈ {humanFinal}
              </small>
            )}
            {excessEquity && (
              <small
                className="run-excess-pill"
                data-tone={
                  excessEquity.sign > 0
                    ? 'up'
                    : excessEquity.sign < 0
                      ? 'down'
                      : 'flat'
                }
                aria-hidden="true"
              >
                较基准{' '}
                {formatCurrency(excessEquity.text, result.currency, {
                  signed: true,
                })}
              </small>
            )}
          </p>
        </div>
        {result.benchmark && (
          <dl className="result-metrics">
            <div>
              <dt>{result.benchmark.title} · 期末权益</dt>
              <dd>
                {result.benchmark.finalEquity} {result.currency}
              </dd>
            </div>
          </dl>
        )}
      </div>
      {perf && (
        <div className="run-kpi-strip" aria-hidden="true">
          <div>
            <span>年化复合 (CAGR)</span>
            <strong
              data-tone={
                decimalSign(perf.cagr) === 1
                  ? 'up'
                  : decimalSign(perf.cagr) === -1
                    ? 'down'
                    : undefined
              }
            >
              {perf.cagr !== null
                ? formatPercent(perf.cagr, { signed: true })
                : '—'}
            </strong>
          </div>
          <div>
            <span>夏普比率 (Sharpe)</span>
            <strong
              data-tone={
                decimalSign(perf.sharpe) === 1
                  ? 'up'
                  : decimalSign(perf.sharpe) === -1
                    ? 'down'
                    : undefined
              }
            >
              {perf.sharpe !== null ? formatRatio(perf.sharpe) : '—'}
            </strong>
          </div>
          <div>
            <span>最大回撤</span>
            <strong
              data-tone={
                (decimalSign(perf.maxDrawdown) ?? 0) !== 0 ? 'down' : undefined
              }
            >
              {perf.maxDrawdown !== null
                ? formatPercent(perf.maxDrawdown)
                : '—'}
            </strong>
          </div>
          <div>
            <span>年化换手</span>
            <strong>
              {perf.turnover !== null ? formatPercent(perf.turnover) : '—'}
            </strong>
          </div>
        </div>
      )}
      {isAuditedReview && (
        <BacktestReviewNotice
          query={review}
          label="逐会话复盘序列"
          status={requestStatus(review.error)}
        />
      )}
      <BacktestSeriesCharts
        currency={result.currency}
        equity={series?.equity ?? result.equity}
        drawdown={series?.drawdown}
        benchmark={benchmark}
      />
      {isAuditedReview && review.data?.state === 'available' && (
        <AuditedRunReview
          id={id}
          currency={result.currency}
          dataset={request.datasetId}
          sessions={sessions}
        />
      )}
      <section className="result-section" aria-labelledby="strategy-manifest">
        <h3 id="strategy-manifest">运行清单</h3>
        <dl className="research-facts">
          <div>
            <dt>编译计划与引擎</dt>
            <dd>
              <code>{manifest.planVersion}</code>
              <br />
              <code>{manifest.engine}</code>
            </dd>
          </div>
          <div>
            <dt>数据快照 SHA-256</dt>
            <dd>
              <code>{manifest.snapshotSha256}</code>
            </dd>
          </div>
          <div>
            <dt>点时股票池</dt>
            <dd>
              <code>{manifest.universe}</code>
            </dd>
          </div>
          <div>
            <dt>交易日历与时区</dt>
            <dd>
              {manifest.calendar} · {manifest.timezone}
            </dd>
          </div>
          <div>
            <dt>预热与价格口径</dt>
            <dd>
              {manifest.warmupSessions} 个会话 ·{' '}
              <code>{manifest.priceBasis}</code>
            </dd>
          </div>
          <div>
            <dt>账户类型</dt>
            <dd>{account ? accountLabels[account] : '不可用'}</dd>
          </div>
          <div>
            <dt>手续费 / 滑点</dt>
            <dd>
              {manifest.commissionBps} / {manifest.slippageBps} bp
            </dd>
          </div>
        </dl>
      </section>
      {result.windows && result.windows.length > 0 && (
        <details className="result-provenance">
          <summary>多时间窗绩效明细（{result.windows.length} 个窗口）</summary>
          <div className="result-table-wrap">
            <table className="result-table">
              <thead>
                <tr>
                  <th scope="col">窗口</th>
                  <th scope="col">覆盖</th>
                  <th scope="col">区间</th>
                  <th scope="col">净值变动（%）</th>
                  <th scope="col">CAGR（%）</th>
                  <th scope="col">年化波动率（%）</th>
                  <th scope="col">Sharpe</th>
                  <th scope="col">最大回撤（%）</th>
                  <th scope="col">换手（%）</th>
                </tr>
              </thead>
              <tbody>
                {result.windows.map((w) => (
                  <tr key={w.window}>
                    <th scope="row">{w.window}</th>
                    <td>{w.coverage === 'full' ? '完整' : w.coverage}</td>
                    <td>
                      {w.start && w.end ? `${w.start} 至 ${w.end}` : '未提供'}
                    </td>
                    <td>{w.returnPct ?? '不可用'}</td>
                    <td>{w.cagr ?? '不可用'}</td>
                    <td>{w.volatility ?? '不可用'}</td>
                    <td>{w.sharpe ?? '不可用'}</td>
                    <td>{w.maxDrawdown ?? '不可用'}</td>
                    <td>{w.turnover ?? '不可用'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {(!isAuditedReview || review.data?.state === 'available') && (
        <RunRelativeBenchmark
          result={result}
          hasSessionBenchmark={Boolean(benchmark)}
        />
      )}
      <MonthlyHeatmap
        result={series ? { ...result, equity: series.equity } : result}
        request={request}
      />
      {!isAuditedReview && <LegacyLedger result={result} source={source} />}
    </>
  );
}

function LegacyLedger({
  result,
  source,
}: {
  result: RunResult;
  source: ResearchAdapter['source'];
}) {
  return (
    <section className="result-section" aria-labelledby="strategy-ledger">
      <h3 id="strategy-ledger">模拟成交账本</h3>
      <p className="job-note">
        {source === 'fixture'
          ? '此合成作业未提供审计成交快照和日线回放。'
          : '旧作业未保存可分页的审计成交、决策快照、受阻订单和研究日线。'}
      </p>
      {result.ledger.length === 0 ? (
        <p className="job-note">所选时间窗内没有模拟成交。</p>
      ) : (
        <div
          className="result-table-wrap"
          role="region"
          aria-label="模拟成交账本表"
          tabIndex={0}
        >
          <table className="result-table">
            <caption>金额单位 {result.currency}，数量单位为股</caption>
            <thead>
              <tr>
                <th scope="col">会话</th>
                <th scope="col">标的</th>
                <th scope="col">{result.benchmark ? '配方' : '方向'}</th>
                <th scope="col">数量</th>
                <th scope="col">成交价</th>
                <th scope="col">费用</th>
                {result.benchmark && <th scope="col">剩余现金</th>}
              </tr>
            </thead>
            <tbody>
              {result.ledger.map((fill, index) => (
                <tr key={index}>
                  <td>{fill.session}</td>
                  <td>
                    <SymbolBadge instrument={fill.instrument} />
                  </td>
                  <td>
                    <code>{fill.recipe ?? fill.side ?? '未提供'}</code>
                  </td>
                  <td>{fill.quantity}</td>
                  <td>{fill.price}</td>
                  <td>{fill.fee}</td>
                  {result.benchmark && <td>{fill.cashAfter}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
