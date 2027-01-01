import {
  matchesReference,
  objectRefHref,
  requestedObjectRef,
} from '../../domain/research/lineage';
import { useAdminSession } from '../../hooks/useAdminProduct';
import { useViewportTiers } from '../../hooks/useViewportTiers';
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import {
  adminWriteSignal,
  recheckAdminSession,
  requestStatus,
} from '../../api/adminWeb';
import { selectLabRun, backtestLab, readLab } from '../../api/strategyLabWeb';
import { OperationError } from '../../domain/operations';
import {
  configError,
  labHref,
  labModes,
  labRef,
  labSizes,
  executionHref,
  metricText,
  positiveScore,
  sameValue,
  type LabCatalog,
  type LabConfig,
  type LabEntry,
  type LabKind,
  type LabRun,
  type LabStrategy,
} from '../../domain/research/strategyLab';
import {
  LabResults,
  FactorGuide,
  FactorTable,
  type FactorNames,
} from './LabResults';
import { ParameterComparison } from './LabComparison';
import { LabFeedback } from './LabFeedback';
import { LabExecution } from './LabExecution';
import { LabTuning } from './LabTuning';
import { useAccountStrategies } from '../../hooks/useAccountStrategies';
import { useStudyLink } from '../../hooks/useStudyLink';
import {
  strategyIdentity,
  type AccountStrategies,
} from '../../domain/accountStrategies';
import './strategy-lab.css';
import {
  InvalidStudyLedger,
  mergeStudies,
  readStudies,
  type Ledger,
} from '../../api/labStudiesWeb';
import {
  StudyReader,
  RelatedStudies,
  studiesHref,
  type StudyPage,
} from './LabStudies';
import { extractReplayParams } from '../../domain/market/symbolNavigation';

function replayHref(path: string, search: string) {
  const active = extractReplayParams(search);
  if (!active.size) return path;
  const [beforeHash, hash] = path.split('#', 2);
  const [pathname, query] = beforeHash.split('?', 2);
  const params = new URLSearchParams(query);
  for (const [key, value] of active) params.set(key, value);
  return `${pathname}?${params}${hash !== undefined ? `#${hash}` : ''}`;
}

const queryKey = ['research', 'web', 'strategy-lab'] as const;
const kindLabel = { strategy: '策略', factor: '因子', document: '文档' };
const kinds: LabKind[] = ['strategy', 'factor', 'document'];
const relations = new Map([
  ['uses', '采用'],
  ['proposes', '提出'],
  ['cites', '引用'],
  ['explains', '解释'],
  ['documents', '说明'],
  ['evaluates', '评估'],
  ['supports', '支持'],
  ['derived_from', '源自'],
  ['describes', '说明'],
]);
function denied(error: unknown) {
  return (
    [401, 403].includes(requestStatus(error) ?? 0) ||
    (error instanceof OperationError && error.code === 'forbidden')
  );
}
function explain(error: unknown) {
  switch (requestStatus(error)) {
    case 403:
    case 401:
      return '当前会话已失效或没有研究权限。';
    case 404:
      return '未找到指定版本，请刷新目录后重新选择。';
    case 409:
      return '版本或数据已变化，请刷新并重新回测。';
    case 422:
      return '参数未通过校验，请核对因子和资金设置。';
    case 429:
      return '研究进程繁忙，请稍后再试。';
    case 503:
      return '策略实验室尚未配置或服务暂不可用。';
    default:
      return '未能核实服务返回的结果，请刷新目录核对状态。';
  }
}
type Edit = { key: string; draft: LabConfig; back?: string };
function draftKey(c: LabCatalog, s: LabStrategy, names: FactorNames) {
  return JSON.stringify([
    c.scope,
    labRef('strategy', s),
    s.factor_ids.map((id) => [id, names.get(id)?.ref, names.get(id)?.gateOnly]),
  ]);
}
type Actions = {
  refreshing: boolean;
  onWriting: (value: boolean) => void;
  edited?: Edit;
  saveEdit: (value: Edit) => void;
  refresh: () => Promise<LabCatalog | undefined>;
  revoke: () => void;
};
function Experiment({
  strategy: s,
  catalog,
  names,
  readingStudies,
  refreshing,
  onWriting,
  edited,
  saveEdit,
  previousRun,
  compare,
  remember,
  refresh,
  revoke,
}: {
  strategy: LabStrategy;
  catalog: LabCatalog;
  names: FactorNames;
  readingStudies: boolean;
  previousRun: LabRun | undefined;
  compare?: LabRun;
  remember: (run: LabRun) => void;
} & Actions) {
  const [params] = useSearchParams();
  const positiveBest = s.best && positiveScore(s.best.validation_sharpe);
  const factors = s.factor_ids.map((id) => names.get(id)?.title ?? id);
  const editKey = draftKey(catalog, s, names);
  const fromTrial = edited?.key === editKey ? edited.back : undefined;
  const [draft, setDraft] = useState(
    (edited?.key === editKey ? edited.draft : undefined) ??
      previousRun?.config ??
      (positiveBest ? s.best!.config : s.config),
  );
  const [run, setRun] = useState<LabRun | undefined>(() =>
    JSON.stringify(draft) === JSON.stringify(previousRun?.config)
      ? previousRun
      : undefined,
  );
  const [confirm, setConfirm] = useState<{
    action: 'activate' | 'deactivate';
    target: string;
    previous?: string;
  }>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'backtest' | 'activate' | 'deactivate'>();
  const current = useRef<AbortController | null>(null);
  const output = useRef<HTMLElement>(null);
  useEffect(
    () => () => {
      current.current?.abort();
      onWriting(false);
    },
    [onWriting],
  );
  const gateIndices = s.factor_ids.flatMap((key, i) =>
    names.get(key)?.gateOnly ? [i] : [],
  );
  const problem =
    configError(draft, s.factor_ids.length) ??
    (gateIndices.length > 0 &&
    (draft.mode !== 'sequential' ||
      gateIndices.some((i) => !/^[-]?0(?:\.0+)?$/.test(draft.weights[i])))
      ? '仅作前提条件的因子必须使用顺序筛选，且权重为零。'
      : undefined);
  const ready = !!catalog.dataset && s.ready;
  // Web has two lab workers. Leave one available for an immediate experiment
  // while the first page of study metadata is still loading.
  const accounts = useAccountStrategies(true, readingStudies);
  const { follow } = useStudyLink();
  const choices = (page?: AccountStrategies) =>
    page?.strategies.filter(
      (candidate) =>
        candidate.kind === 'lab' &&
        candidate.strategy_id === s.id &&
        candidate.strategy_version === s.version,
    ) ?? [];
  const approved = choices(accounts.catalog);
  const active =
    !!run &&
    (s.active?.run_id === run.run_id ||
      approved.some((candidate) => candidate.strategy_digest === run.run_id));
  const eligible =
    !!run &&
    run.validation_sharpe !== null &&
    (run.validation_metrics?.trades ?? run.metrics.trades) > 0;
  const allowed = ready && catalog.can_activate && eligible && !active;
  function edit(config: LabConfig) {
    setDraft(config);
    saveEdit({ key: editKey, draft: config, back: fromTrial });
    setRun(undefined);
    setConfirm(undefined);
    setNotice('');
    setError('');
  }
  const activating =
    confirm?.action === 'activate' &&
    confirm.target === run?.run_id &&
    confirm.previous === s.active?.run_id;
  const stopping =
    confirm?.action === 'deactivate' &&
    confirm.previous === s.active?.run_id &&
    (confirm.target === s.active?.run_id ||
      approved.some(
        (candidate) => candidate.strategy_digest === confirm.target,
      ));
  function stop(runId: string) {
    setConfirm({
      action: 'deactivate',
      target: runId,
      previous: s.active?.run_id,
    });
  }
  async function submit(action: 'backtest' | 'activate' | 'deactivate') {
    if (current.current || refreshing) return;
    if (action !== 'deactivate' && (problem || !ready)) return;
    if (action === 'activate' && (!activating || !allowed)) return;
    if (action === 'deactivate' && (!stopping || !catalog.can_activate)) return;
    const controller = new AbortController();
    current.current = controller;
    const signal = AbortSignal.any([controller.signal, adminWriteSignal()]);
    setBusy(action);
    onWriting(true);
    setError('');
    setConfirm(undefined);
    setNotice('');
    try {
      if (action !== 'backtest') {
        if (!confirm) return;
        // Only one run is previewed by the lab. Recheck any other selected
        // digest in the same account catalog before revoking it.
        if (action === 'deactivate' && confirm.target !== s.active?.run_id) {
          const fresh = choices(await accounts.readCatalog(signal));
          if (
            !fresh.some(
              (candidate) => candidate.strategy_digest === confirm.target,
            )
          ) {
            setError('该回测编号已不在审核目录中，请重新核对。');
            return;
          }
        }
        await selectLabRun(action, s, confirm.target, signal);
        signal.throwIfAborted();
        const snapshot = await refresh();
        signal.throwIfAborted();
        const projection = accounts.available
          ? await accounts.readCatalog(signal).catch(() => undefined)
          : undefined;
        if (signal.aborted) return;
        const stillApproved = choices(projection).some(
          (candidate) => candidate.strategy_digest === confirm.target,
        );
        const saved = snapshot?.strategies.find(
          (i) => i.id === s.id && i.version === s.version,
        );
        if (
          !saved ||
          (action === 'activate'
            ? saved.active?.run_id !== confirm.target && !stillApproved
            : saved.active?.run_id === confirm.target || stillApproved)
        ) {
          setError('未能从目录确认变更结果，请先刷新核对当前版本。');
        } else if (accounts.available && !projection) {
          setError(
            '信号变更已提交，账户策略目录暂时无法核验。请刷新已选版本，不要重复提交。',
          );
        } else if (action === 'deactivate') {
          setNotice('已停用该版本的本地信号。');
        } else if (accounts.available && !stillApproved) {
          setNotice('本地信号已选用，本次回测尚未进入账户审核目录。');
        }
      } else {
        setRun(undefined);
        const result = await backtestLab(
          s,
          draft,
          signal,
          catalog.dataset?.rows,
          catalog.scope,
        );
        signal.throwIfAborted();
        remember(result);
        setRun(result);
        output.current?.focus();
        await refresh();
      }
    } catch (e) {
      if (signal.aborted) return;
      if (denied(e)) revoke();
      else {
        setError(explain(e));
        if (action !== 'backtest') await refresh();
      }
    } finally {
      if (current.current === controller && !controller.signal.aborted)
        onWriting(false);
      current.current = null;
      if (!signal.aborted) setBusy(undefined);
    }
  }
  return (
    <div className="lab-experiment">
      <form
        className="lab-panel"
        onSubmit={(e) => {
          e.preventDefault();
          void submit('backtest');
        }}
      >
        <fieldset disabled={!!busy || refreshing}>
          <div className="lab-heading">
            <h2>参数设置</h2>
            <button type="button" onClick={() => edit(s.config)}>
              原始参数
            </button>
          </div>
          {fromTrial && (
            <p className="lab-muted">
              已从研究试验载入参数。修改后须重新回测。{' '}
              <Link to={replayHref(fromTrial, params.toString())}>
                返回试验对照 ↗
              </Link>
            </p>
          )}
          {!ready && (
            <p className="lab-disabled" role="status">
              {catalog.dataset
                ? '此版本尚未获准使用当前开发数据集。请管理员核对因子覆盖与策略版本授权后刷新目录。'
                : '尚未配置研究数据集，或数据与当前目录未绑定。请管理员绑定开发样本后刷新目录。可先查看策略、文档与因子。'}
            </p>
          )}
          {s.best && (
            <div className="lab-best">
              <div>
                {positiveBest ? '最佳默认值' : '历史最高分'}{' '}
                <strong>
                  验证段 Sharpe {metricText(s.best.validation_sharpe, false)}
                </strong>
              </div>
              <button type="button" onClick={() => edit(s.best!.config)}>
                {positiveBest ? '加载最佳参数' : '查看最高分参数'}
              </button>
            </div>
          )}
          {s.best && !positiveBest && (
            <p className="lab-disabled">
              验证段最高 Sharpe 未超过零。首次打开使用原始参数，最高分仅供比较。
            </p>
          )}
          {ready && (
            <p className="lab-muted">
              仅初始资金和单边成本与原始参数相同的回测，才参与最佳默认值比较。回测不会自动启用信号。
            </p>
          )}
          {s.active && (
            <div className="lab-heading">
              <span>
                本地信号已启用{' '}
                <code title={s.active.run_id}>
                  {s.active.run_id.slice(0, 12)}
                </code>
              </span>
              <button type="button" onClick={() => edit(s.active!.config)}>
                加载信号参数
              </button>
            </div>
          )}
          {accounts.available && (
            <section aria-label="已选回测与账户绑定" className="lab-activation">
              <div className="lab-heading">
                <strong>已审核的回测版本</strong>
                <button
                  type="button"
                  disabled={readingStudies}
                  onClick={accounts.refresh}
                >
                  刷新已选版本
                </button>
              </div>
              {accounts.failed ? (
                <p role="status">无法核验账户策略。请刷新后再准备绑定。</p>
              ) : !accounts.catalog ? (
                <p role="status">正在核对已选版本…</p>
              ) : !approved.length ? (
                <p>当前策略尚无已审核的账户版本。</p>
              ) : (
                <>
                  <p className="lab-muted">
                    按回测编号核对参数，进入子账户只预填绑定草稿。
                  </p>
                  {approved.map((candidate) => (
                    <div
                      className="lab-approved-run"
                      key={candidate.strategy_digest}
                    >
                      <div>
                        {candidate.instrument} · {candidate.frequency}
                        {candidate.holding_bars != null
                          ? ' · 持有 ' + candidate.holding_bars + ' 根'
                          : ' · 动态持有期'}
                        {run?.run_id === candidate.strategy_digest &&
                          ' · 本次回测'}
                      </div>
                      <code>{candidate.strategy_digest}</code>
                      <div className="lab-actions">
                        <button
                          type="button"
                          onClick={() =>
                            follow({
                              page: 'binding',
                              strategy: strategyIdentity(candidate),
                            })
                          }
                        >
                          去子账户准备绑定 →
                        </button>
                        {catalog.can_activate &&
                          candidate.strategy_digest !== s.active?.run_id && (
                            <button
                              type="button"
                              onClick={() => stop(candidate.strategy_digest)}
                            >
                              停用此编号
                            </button>
                          )}
                      </div>
                    </div>
                  ))}
                </>
              )}
            </section>
          )}
          {catalog.can_activate &&
            (stopping ? (
              <div
                className="lab-activation"
                role="group"
                aria-label="确认停用"
              >
                <p>
                  停用「{s.title}」v{s.version}{' '}
                  这个回测编号的本地信号？使用该编号的账户将失去策略资格。请先核对持仓和在途委托。此操作不会撤单或平仓。
                </p>
                <code>{confirm.target}</code>
                <div className="lab-actions">
                  <button type="button" onClick={() => setConfirm(undefined)}>
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={() => void submit('deactivate')}
                  >
                    确认停用本地信号
                  </button>
                </div>
              </div>
            ) : (
              s.active && (
                <button type="button" onClick={() => stop(s.active!.run_id)}>
                  {busy === 'deactivate' ? '核对停用状态…' : '停用本地信号'}
                </button>
              )
            ))}
          {notice && (
            <p role="status" className="lab-success">
              {notice}
            </p>
          )}
          <LabTuning
            gateIndices={gateIndices}
            config={draft}
            factors={factors}
            edit={edit}
          />
          <ParameterComparison
            strategy={s}
            current={draft}
            factors={factors}
            prior={run ? compare : previousRun}
          />
          {(!sameValue(s.config.initial_cash, draft.initial_cash) ||
            !sameValue(s.config.cost_bps, draft.cost_bps)) && (
            <p className="lab-disabled">
              初始资金或单边成本已更改，本次回测不参与默认参数排名。
            </p>
          )}
          {problem && (
            <p role="alert">{problem} 小数最多 16 位，不支持科学计数法。</p>
          )}
          <button
            className="lab-primary"
            type="submit"
            disabled={!ready || !!problem}
          >
            {busy === 'backtest' ? '回测中…' : '运行回测'}
          </button>
        </fieldset>
      </form>
      <section
        className="lab-results"
        aria-label="回测与启用"
        tabIndex={-1}
        ref={output}
      >
        {error && (
          <p className="lab-panel" role="alert">
            {error}
          </p>
        )}
        {run ? (
          <div className="lab-panel">
            <LabResults run={run} names={names} prior={compare} />
            <Link
              to={replayHref(
                executionHref(labRef('strategy', s)),
                params.toString(),
              )}
            >
              核对策略执行与回执（历史单窗）→
            </Link>
            <section className="lab-activation">
              <h3>本地策略信号</h3>
              <p className="lab-muted">
                按回测编号单独选用或停用。此处只预览一个编号。请在子账户核对所有已审核版本、账户开关和许可。
              </p>
              <details>
                <summary>回测编号 · {run.run_id.slice(0, 12)}</summary>
                <code>{run.run_id}</code>
              </details>
              {active ? (
                <p role="status" className="lab-success">
                  本地信号已启用当前回测版本
                </p>
              ) : !eligible ? (
                <p role="status">
                  验证段缺少有效 Sharpe 或交易样本，暂不能启用。
                </p>
              ) : !allowed ? (
                <p role="status">当前服务未授权启用本地信号。</p>
              ) : activating ? (
                <div role="group" aria-label="确认启用">
                  <p>
                    启用「{s.title}」v{s.version} · {labModes[draft.mode]} ·{' '}
                    {labSizes[draft.sizing]}
                    ，将该回测编号加入本地信号候选？其他已选版本保持不变。
                  </p>
                  <code>{run.run_id}</code>
                  <div className="lab-actions">
                    <button type="button" onClick={() => setConfirm(undefined)}>
                      取消
                    </button>
                    <button
                      className="lab-primary"
                      type="button"
                      disabled={!!busy || refreshing}
                      onClick={() => void submit('activate')}
                    >
                      确认启用本地信号
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!!busy || refreshing}
                  onClick={() =>
                    setConfirm({
                      action: 'activate',
                      target: run.run_id,
                      previous: s.active?.run_id,
                    })
                  }
                >
                  {busy === 'activate' ? '正在核对信号状态…' : '启用本地信号'}
                </button>
              )}
            </section>
          </div>
        ) : (
          <div className="lab-panel lab-await">
            <h2>回测表现</h2>
            {!ready ? (
              <p>
                回测暂不可用。数据就绪后，可在这里查看收益、Sharpe、P95
                回撤与因子五段表现。
              </p>
            ) : (
              <>
                <p role="status">
                  {busy === 'backtest'
                    ? '正在按时间顺序回放数据…'
                    : '运行回测后查看收益、Sharpe、回撤与各因子五段表现。'}
                </p>
                <dl>
                  <div>
                    <dt>开发样本</dt>
                    <dd>{catalog.dataset?.rows.toLocaleString()} 期</dd>
                  </div>
                  <div>
                    <dt>年化周期</dt>
                    <dd>{catalog.dataset?.annual_periods} 期</dd>
                  </div>
                  <div>
                    <dt>验证区间</dt>
                    <dd>末段 30%</dd>
                  </div>
                </dl>
                <p>
                  {previousRun
                    ? '已保留上次结果。再次回测后可并排比较两个版本的表现。'
                    : '可比配置中，只有验证段 Sharpe 最高且大于零的配置会自动载入。'}
                </p>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
function entries<K extends LabKind, T extends LabEntry>(kind: K, items: T[]) {
  return items.map((item) => ({ kind, item, ref: labRef(kind, item) }));
}
function Workspace({
  catalog: c,
  ledger,
  studyError,
  page,
  refreshing,
  onWriting,
  edited,
  saveEdit,
  refresh,
  revoke,
}: {
  catalog?: LabCatalog;
  ledger?: Ledger;
  studyError?: string;
  page: StudyPage;
} & Actions) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [search, setSearch] = useState({ kind: '', value: '' });
  const [latest, setLatest] = useState<{
    strategyRef: string;
    run: LabRun;
    names: FactorNames;
    compare?: LabRun;
  }>();
  if (params.get('view') === 'research') {
    if (studyError && !ledger) return <p role="alert">{studyError}</p>;
    if (!ledger) return <p role="status">正在核对研究记录与版本…</p>;
    return (
      <>
        {!c && (
          <p role="status" className="lab-muted">
            版本目录暂不可用。可只读核对研究记录，恢复目录后再载入参数。
          </p>
        )}
        <StudyReader
          page={page}
          pageError={studyError}
          ledger={ledger}
          catalog={c}
          load={
            c
              ? (s, t, names, back) => {
                  setLatest(undefined);
                  saveEdit({
                    key: draftKey(c, s, names),
                    draft: t.result.config,
                    back,
                  });
                  void navigate(
                    replayHref(
                      labHref(labRef('strategy', s), s.object_ref),
                      params.toString(),
                    ),
                  );
                }
              : undefined
          }
        />
      </>
    );
  }
  if (!c) return null;
  const list = [
    ...entries('strategy', c.strategies),
    ...entries('factor', c.factors),
    ...entries('document', c.documents),
  ];
  const nodes = new Map(list.map((node) => [node.ref, node]));
  const requested = params.getAll('object');
  const object = requestedObjectRef(params);
  const selected =
    object !== undefined
      ? list.find(
          (n) =>
            (!requested.length ||
              (requested.length === 1 && requested[0] === n.ref)) &&
            matchesReference(object, n.item.object_ref),
        )
      : requested.length
        ? requested.length === 1
          ? nodes.get(requested[0])
          : undefined
        : (list.find((n) => n.kind === params.get('kind')) ?? list[0]);
  if (params.get('view') === 'execution') {
    return (
      <LabExecution
        catalog={c}
        recent={latest?.run}
        requested={requested.length ? (selected?.ref ?? '') : undefined}
        revoke={revoke}
      />
    );
  }
  const kind = selected?.kind ?? 'strategy';
  const filter = search.kind === kind ? search.value : '';
  const setFilter = (value: string) => setSearch({ kind, value });
  const source = latest && nodes.get(latest.strategyRef);
  const evaluation =
    selected?.kind === 'factor' &&
    latest?.names.get(selected.item.id)?.ref === selected.ref
      ? latest.run.factors.find((f) => f.id === selected.item.id)
      : undefined;
  const visible = list.filter(
    (n) =>
      n.kind === kind &&
      [n.item.title, n.item.id, n.item.version, n.item.summary].some((text) =>
        text.toLowerCase().includes(filter.trim().toLowerCase()),
      ),
  );
  const links = c.links.flatMap((link) => {
    if (!selected || ![link.from, link.to].includes(selected.ref)) return [];
    const outgoing = link.from === selected.ref;
    const peer = nodes.get(outgoing ? link.to : link.from);
    return peer ? [{ link, peer, outgoing }] : [];
  });
  const names: FactorNames = new Map();
  if (selected?.kind === 'strategy') {
    for (const id of selected.item.factor_ids) {
      const exact = links.find(
        ({ peer, link }) =>
          peer.kind === 'factor' &&
          peer.item.id === id &&
          link.relation === 'uses',
      )?.peer;
      const candidates = list.filter(
        (n) => n.kind === 'factor' && n.item.id === id,
      );
      const factor =
        exact ?? (candidates.length === 1 ? candidates[0] : undefined);
      if (factor?.kind === 'factor')
        names.set(id, {
          ref: factor.ref,
          title: factor.item.title,
          gateOnly: factor.item.gate_only === true,
        });
    }
  }
  return (
    <div className="lab-layout">
      <aside className="lab-directory" aria-label="实验室目录">
        <nav className="lab-switch" aria-label="对象分类">
          {kinds.map((k) => {
            const group = list.filter((n) => n.kind === k);
            return group.length ? (
              <Link
                key={k}
                aria-current={k === kind ? 'page' : undefined}
                to={replayHref(
                  labHref(group[0].ref, group[0].item.object_ref),
                  params.toString(),
                )}
                onClick={() => setFilter('')}
              >
                {kindLabel[k]} <small>{group.length}</small>
              </Link>
            ) : (
              <span key={k}>{kindLabel[k]} 0</span>
            );
          })}
        </nav>
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label="筛选实验室目录"
          placeholder="搜索名称、代号或版本"
        />
        <nav className="lab-list" aria-label="版本目录">
          {visible.map((n) => (
            <Link
              key={n.ref}
              aria-current={n === selected ? 'page' : undefined}
              to={replayHref(
                labHref(n.ref, n.item.object_ref),
                params.toString(),
              )}
            >
              <strong>{n.item.title}</strong>
              <span>
                {n.item.id} · v{n.item.version}
                {n.kind === 'strategy' && n.item.active ? ' · 信号已启用' : ''}
              </span>
            </Link>
          ))}
          {!visible.length && <p>{filter ? '没有匹配项' : '暂无可用条目'}</p>}
        </nav>
      </aside>
      {!selected ? (
        <p className="lab-panel" role="status">
          {requested.length || object !== undefined
            ? '未找到链接中的精确版本，请从目录重新选择。'
            : '目录为空，请先在生产机配置研究资料。'}
        </p>
      ) : (
        <article className="lab-detail" key={selected.ref}>
          <header>
            <div className="lab-heading">
              <span className="lab-kicker">
                {kindLabel[kind]} · {selected.item.id} / v
                {selected.item.version}
              </span>
              <div
                className="lab-cross-bridge"
                role="group"
                aria-label="跨模块深链跳转"
              >
                {selected.kind === 'factor' && (
                  <Link
                    to={replayHref(
                      selected.item.object_ref
                        ? objectRefHref(selected.item.object_ref, 'factors')
                        : `/factors?ref_kind=factor_definition&ref_id=${encodeURIComponent(selected.item.id)}&ref_version=${encodeURIComponent(selected.item.version)}`,
                      params.toString(),
                    )}
                  >
                    在因子工作台核对 ↗
                  </Link>
                )}
                {selected.kind === 'strategy' && (
                  <>
                    <Link
                      to={replayHref(
                        selected.item.object_ref
                          ? objectRefHref(
                              selected.item.object_ref,
                              'strategies',
                            )
                          : '/strategies',
                        params.toString(),
                      )}
                    >
                      前往日线策略工作台 ↗
                    </Link>
                    <Link
                      to={replayHref(
                        selected.item.object_ref
                          ? objectRefHref(selected.item.object_ref, 'backtests')
                          : '/backtests?view=strategy',
                        params.toString(),
                      )}
                    >
                      前往配置回测工作台 ↗
                    </Link>
                  </>
                )}
                {selected.kind === 'document' && (
                  <Link to={replayHref('/research-library', params.toString())}>
                    前往研究资料库 ↗
                  </Link>
                )}
              </div>
            </div>
            <h2>{selected.item.title}</h2>
            <p>{selected.item.summary}</p>
          </header>
          {ledger && (
            <RelatedStudies ledger={ledger} object={selected.ref} catalog={c} />
          )}
          {studyError && (
            <p role="status" className="lab-muted">
              研究记录暂不可用，请刷新后核对。
            </p>
          )}
          {links.length > 0 && (
            <nav aria-label="关联版本" className="lab-links">
              {links.map(({ link, peer, outgoing }, i) => (
                <Link
                  key={i}
                  to={replayHref(
                    labHref(peer.ref, peer.item.object_ref),
                    params.toString(),
                  )}
                  onClick={() => setFilter('')}
                >
                  <small>
                    {outgoing ? '→' : '←'}{' '}
                    {relations.get(link.relation) ?? link.relation} ·{' '}
                    {kindLabel[peer.kind]}
                  </small>
                  <strong>
                    {peer.item.title} <span>v{peer.item.version}</span>
                  </strong>
                  {link.anchor && <span>{link.anchor}</span>}
                </Link>
              ))}
            </nav>
          )}
          {selected.kind === 'document' && (
            <section className="lab-panel lab-reading">
              <h3>文档正文</h3>
              {selected.item.url && (
                <a
                  href={selected.item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  在 Google Drive 查看原件 ↗
                </a>
              )}
              <p>{selected.item.body || '目录未附正文。'}</p>
            </section>
          )}
          {selected.kind === 'factor' && (
            <section className="lab-panel">
              <h3>计算公式</h3>
              <pre>{selected.item.formula}</pre>
              {evaluation && source && latest ? (
                <>
                  <p className="lab-muted">
                    最近一次回测 ·{' '}
                    <Link
                      to={replayHref(
                        labHref(source.ref, source.item.object_ref),
                        params.toString(),
                      )}
                    >
                      {source.item.title} v{source.item.version}
                    </Link>{' '}
                    ·{' '}
                    <code title={latest.run.run_id}>
                      {latest.run.run_id.slice(0, 12)}
                    </code>
                  </p>
                  <FactorGuide />
                  <FactorTable
                    factor={evaluation}
                    entry={undefined}
                    gateOnly={selected.item.gate_only}
                  />
                </>
              ) : (
                <p className="lab-muted">
                  选择关联策略运行回测，查看该因子的分组收益和 P95 回撤。
                </p>
              )}
            </section>
          )}
          {selected.kind === 'strategy' && (
            <Experiment
              strategy={selected.item}
              catalog={c}
              names={names}
              readingStudies={page.busy}
              refreshing={refreshing}
              onWriting={onWriting}
              edited={edited}
              saveEdit={saveEdit}
              previousRun={
                latest?.strategyRef === selected.ref ? latest.run : undefined
              }
              compare={
                latest?.strategyRef === selected.ref
                  ? latest.compare
                  : undefined
              }
              remember={(run) =>
                setLatest((last) => ({
                  strategyRef: selected.ref,
                  run,
                  names,
                  compare:
                    last?.strategyRef === selected.ref
                      ? last.run.run_id === run.run_id
                        ? last.compare
                        : last.run
                      : undefined,
                }))
              }
              refresh={refresh}
              revoke={revoke}
            />
          )}
        </article>
      )}
    </div>
  );
}
export default function StrategyLab() {
  const client = useQueryClient();
  const session = useAdminSession();
  const [params] = useSearchParams();
  const viewport = useViewportTiers();
  const [locked, lock] = useState(false);
  const [editing, saveEdit] = useState<Edit>();
  const [generation, reset] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [writing, setWriting] = useState(false);
  const [cleared, showCleared] = useState(false);
  const feedback = params.get('view') === 'feedback';
  const query = useQuery({
    queryKey: [...queryKey, session?.generation],
    queryFn: ({ signal }) => readLab(signal),
    enabled: !locked && !feedback,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const research = params.get('view') === 'research';
  // A received archive has its own access check and may have no local catalog.
  // Never reuse a cached catalog or its scope after a failed refresh.
  const c = query.isSuccess ? query.data : undefined;
  const archiveOnly =
    research &&
    ((query.isError && !denied(query.error)) ||
      (refreshing && query.isPending));
  const shouldRead =
    !feedback &&
    !locked &&
    params.get('view') !== 'execution' &&
    (archiveOnly || (!!c && (c.scope !== undefined || research)));
  const studyKey = [
    ...queryKey,
    'studies',
    session?.generation,
    archiveOnly ? 'archive' : c?.scope,
  ];
  const studies = useInfiniteQuery({
    queryKey: studyKey,
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => readStudies(signal, pageParam),
    getNextPageParam: (page) => page.next_cursor,
    select: mergeStudies,
    enabled: shouldRead,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const deniedStudies = denied(studies.error);
  const staleCursor = requestStatus(studies.error) === 409;
  const restartStudies =
    staleCursor || studies.error instanceof InvalidStudyLedger;
  const accessLost = deniedStudies || denied(query.error);
  useEffect(() => {
    if (!accessLost || locked) return;
    lock(true);
    saveEdit(undefined);
    client.removeQueries({ queryKey });
    recheckAdminSession();
  }, [client, accessLost, locked]);
  const revoke = () => {
    lock(true);
    saveEdit(undefined);
    client.removeQueries({ queryKey });
    recheckAdminSession();
  };
  const refresh = async () => {
    showCleared(false);
    const result = await query.refetch();
    return result.isSuccess ? result.data : undefined;
  };
  async function reload() {
    if (refreshing || writing) return;
    setRefreshing(true);
    try {
      const result = await query.refetch();
      if (
        shouldRead &&
        ((result.isSuccess && !!c && result.data.scope === c.scope) ||
          (archiveOnly && result.isError && !denied(result.error)))
      ) {
        if (restartStudies)
          await client.resetQueries({ queryKey: studyKey, exact: true });
        else await studies.refetch();
      }
      reset((n) => n + 1);
      showCleared(result.isSuccess);
    } finally {
      setRefreshing(false);
    }
  }
  return (
    <section {...viewport} className="strategy-lab" aria-label="策略实验室">
      <header className="lab-top">
        <h1>策略实验室</h1>
        {!locked &&
          !denied(query.error) &&
          !deniedStudies &&
          params.get('view') !== 'execution' && (
            <nav aria-label="实验室视图" className="ledger-nav">
              <Link
                aria-current={!research && !feedback ? 'page' : undefined}
                to={replayHref('/strategies?library=lab', params.toString())}
              >
                版本目录
              </Link>
              <Link
                aria-current={research ? 'page' : undefined}
                to={replayHref(studiesHref(), params.toString())}
              >
                研究记录
              </Link>
              <Link
                aria-current={feedback ? 'page' : undefined}
                to={replayHref(
                  '/strategies?library=lab&view=feedback',
                  params.toString(),
                )}
              >
                研究反馈
              </Link>
            </nav>
          )}
        {!locked &&
          !deniedStudies &&
          !feedback &&
          !research &&
          !denied(query.error) &&
          (params.get('view') === 'execution' ? (
            <Link
              to={replayHref(
                params.get('object')
                  ? labHref(params.get('object')!)
                  : '/strategies?library=lab',
                params.toString(),
              )}
            >
              ← 返回研究目录
            </Link>
          ) : (
            <Link to={replayHref(executionHref(), params.toString())}>
              执行设置与回执（历史单窗）→
            </Link>
          ))}
        {c?.dataset &&
          !feedback &&
          !research &&
          !deniedStudies &&
          !locked &&
          !query.isError && (
            <span>
              <code>
                {c.dataset.id} · v{c.dataset.version}
              </code>{' '}
              {c.dataset.start} — {c.dataset.end}
            </span>
          )}
        {!locked && !feedback && params.get('view') !== 'execution' && (
          <button
            type="button"
            title="重新读取目录，清除试算与对照，保留同版策略的编辑参数"
            disabled={
              query.isFetching || studies.isFetching || refreshing || writing
            }
            onClick={() => void reload()}
          >
            刷新目录
          </button>
        )}
      </header>
      {cleared &&
        !feedback &&
        !locked &&
        !query.isError &&
        params.get('view') !== 'execution' && (
          <p role="status" className="lab-muted">
            已刷新目录并清除上次试算与比较。同一策略及因子版本的编辑参数仍保留，请重新回测。
          </p>
        )}
      {locked || accessLost ? (
        <p role="alert">当前会话已失效，请重新登录后再打开。</p>
      ) : feedback ? (
        <LabFeedback revoke={revoke} />
      ) : query.isError && !archiveOnly ? (
        <>
          <p role="alert">{explain(query.error)}</p>
          {params.get('view') === 'execution' && !denied(query.error) && (
            <LabExecution
              requested={params.get('object') ?? undefined}
              recent={undefined}
              revoke={revoke}
            />
          )}
        </>
      ) : !c && !archiveOnly ? (
        <p role="status">正在读取策略、因子与文档…</p>
      ) : (
        <Workspace
          key={JSON.stringify([
            generation,
            c?.scope,
            c?.dataset,
            c?.can_activate,
            c?.strategies.map((s) => [
              s.id,
              s.version,
              s.ready,
              s.factor_ids,
              s.config,
            ]),
            c?.links,
            c?.factors.map((f) => [f.id, f.version, f.gate_only]),
          ])}
          catalog={c}
          ledger={
            studies.isError && !studies.isFetchNextPageError
              ? undefined
              : studies.data
          }
          page={{
            onAccessChange: (expired) => {
              if (expired) return revoke();
              client.removeQueries({ queryKey: [...queryKey, 'study-curve'] });
              void client.resetQueries({ queryKey: studyKey, exact: true });
            },
            hasNext: studies.hasNextPage && !restartStudies,
            busy: studies.isFetching || refreshing,
            more: () => {
              if (!studies.isFetching && !refreshing)
                void studies.fetchNextPage();
            },
          }}
          studyError={
            studies.isError
              ? staleCursor
                ? '研究记录已更新，请刷新目录后重新核对。'
                : explain(studies.error)
              : undefined
          }
          refreshing={refreshing}
          onWriting={setWriting}
          edited={editing}
          saveEdit={saveEdit}
          refresh={refresh}
          revoke={revoke}
        />
      )}
    </section>
  );
}
