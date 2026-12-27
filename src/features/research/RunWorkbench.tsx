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
  return (
    <>
      <div className="result-lead">
        <div>
          <p className="metric-label">期末权益</p>
          <p className="pnl-reading">
            <strong className="pnl-value">{result.finalEquity}</strong>
            <span className="currency">{result.currency}</span>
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
