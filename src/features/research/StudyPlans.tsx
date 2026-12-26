import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLayoutEffect, useRef, useState, useMemo } from 'react';
import { WebRequestError } from '../../api';
import { adminWriteSignal, recheckAdminSession } from '../../api/adminWeb';
import { InvalidStudyResponse } from '../../api/studiesWeb';
import {
  fromCard,
  matchesCard,
  permitted,
  reference,
  sameCard,
  unavailable,
} from '../../api/studyCards';
import { useResearchLibrary, libraryKey } from '../../hooks/useResearchLibrary';
import { useStudyLink } from '../../hooks/useStudyLink';
import { Link, useSearchParams } from 'react-router-dom';
import { OperationError } from '../../domain/operations';
import {
  acknowledged,
  checkExpiry,
  ExpiredStudy,
  actionNames,
  computeModes,
  freshExample,
  freshV4Example,
  isV4Synthetic,
  methods,
  nextVersion,
  phaseNames,
  specExpiresAt,
  specMethod,
  specTrials,
  studyStates,
  utc,
  v4ExecutionVenues,
  v4TaskTypes,
  type StudyLibrary,
  type StudyPlan,
  type StudyRow,
  type AnyStudySpec,
  type StudyUpdate,
} from '../../domain/research/studies';
import { ResearchCapacityPanel } from './ResearchCapacityPanel';
import { StudyEditor } from './StudyEditor';
import { Evidence, Controls } from './StudyEvidence';
import type { ResearchAdapter } from '../../domain/research/adapter';
import './study-plans.css';

type Target = StudyPlan | StudyUpdate;
type Draft = { initial: AnyStudySpec; base?: AnyStudySpec };

function denied(error: unknown) {
  if (error instanceof WebRequestError && error.code === 'study_not_permitted')
    return false;
  return (
    (error instanceof OperationError && error.code === 'forbidden') ||
    (error instanceof WebRequestError &&
      (error.status === 401 || error.status === 403))
  );
}

function message(error: unknown) {
  if (error instanceof ExpiredStudy)
    return '该计划已过期，请使用新版本。暂停、收紧预算和取消仍可操作。';
  if (denied(error)) return '当前会话没有研究管理权限，请重新核对会话。';
  if (error instanceof WebRequestError) {
    if (
      error.code === 'study_not_permitted' ||
      error.code === 'library_unavailable'
    )
      return '请重新核对同版研究卡、截止纳秒、精确费用与资料授权。暂停、收紧预算和取消仍可操作。';
    switch (error.status) {
      case 404:
      case 405:
        return '当前服务未接入研究计划，或指定的版本不存在。';
      case 409:
        return '代号、版本或修订发生冲突，请先回读列表。';
      case 413:
        return '请求过大，日线/事件声明不超过 16 KiB，research.v4 矩阵声明不超过 64 KiB。';
      case 422:
        return '计划未通过校验。请检查重复字段、有效期、快照、训练窗口、候选数量及计算要求。';
      case 429:
        return '操作过于频繁，请稍后手动重试。';
      case 503:
        return '研究服务暂不可用。请核对当前版本是否已接入研究计划。';
      case 504:
        return '研究服务响应超时，请稍后重新读取。';
      case 502:
        return '服务返回的研究记录未通过核验。';
    }
  }
  if (error instanceof InvalidStudyResponse || error instanceof SyntaxError)
    return '计划摘要、审计记录或进度不一致，已停止展示和提交。';
  if (!globalThis.crypto?.subtle)
    return '此浏览器无法校验摘要，请使用安全的同源连接。';
  return '操作未完成，请检查网络和服务状态后重新读取。';
}

function label(row: StudyRow) {
  if (row.state !== 'active') return studyStates[row.state];
  return row.progress ? phaseNames[row.progress.status] : '等待回读';
}

function key(row: StudyRow) {
  return row.plan.spec.research_id + ' · v' + row.plan.spec.version;
}

const studyKey = ['research', 'web', 'studies'] as const;

type Props = { library: StudyLibrary; factors: ResearchAdapter['listFactors'] };
export function StudyPlans({ library, factors }: Props) {
  const client = useQueryClient();
  const [revoked, setRevoked] = useState(false);
  useLayoutEffect(() => {
    if (revoked) {
      client.removeQueries({ queryKey: studyKey, exact: true });
      client.removeQueries({ queryKey: libraryKey, exact: true });
      recheckAdminSession();
    }
  }, [client, revoked]);
  // Retire the entire private view, including pending receipts and file input.
  // A capability recheck can be slow or still advertise a revoked product.
  if (revoked)
    return (
      <section className="backtest-panel" role="alert">
        研究管理权限已失效，已清除私有内容。请重新登录后再打开研究计划。
      </section>
    );
  if (typeof globalThis.crypto?.subtle?.digest !== 'function')
    return (
      <section className="backtest-panel" role="alert">
        当前浏览器无法核对摘要，未读取研究计划。请使用支持 Web Crypto
        的安全连接。
      </section>
    );
  return (
    <PrivateStudies
      library={library}
      factors={factors}
      revoke={() => setRevoked(true)}
    />
  );
}

function StudyFactors({
  report,
  factors,
}: {
  report: string;
  factors: Props['factors'];
}) {
  const { follow } = useStudyLink();
  const catalog = useQuery({
    queryKey: ['research', 'web', 'factors'],
    queryFn: () => factors(),
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });
  const reviewed = catalog.data?.filter((f) =>
    f.studyReports?.includes(report),
  );
  return (
    <section className="study-block" aria-label="日线因子复核">
      <h4>日线因子复核</h4>
      {catalog.isError ? (
        <p>因子目录暂不可读，无法核对人工审核历史。</p>
      ) : catalog.isPending ? (
        <p>正在读取因子目录…</p>
      ) : reviewed?.length ? (
        <div className="study-buttons">
          {reviewed.map((f) => {
            const factor = f.id + '@' + f.version;
            return (
              <button
                key={factor}
                type="button"
                onClick={() => follow({ page: 'factor', factor, report })}
              >
                查看审核记录 · {factor}
              </button>
            );
          })}
        </div>
      ) : (
        <p>当前获准的因子目录没有引用此报告的人工审核记录。</p>
      )}
    </section>
  );
}

function PrivateStudies({
  library,
  factors,
  revoke,
}: Props & {
  revoke: () => void;
}) {
  const [searchParams] = useSearchParams();
  const [capacityOpen, setCapacityOpen] = useState(
    () => searchParams.get('capacity') === '1',
  );
  const index = useQuery({
    queryKey: studyKey,
    gcTime: 0,
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      try {
        return await library.list(signal);
      } catch (error) {
        if (!signal.aborted && denied(error)) revoke();
        throw error;
      }
    },
  });
  const current = useRef<AbortController | null>(null);
  useLayoutEffect(
    () => () => {
      current.current?.abort();
    },
    [],
  );
  const [busy, setBusy] = useState('');
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string>();
  const [daily, setDaily] = useState<Draft>();
  const { target, follow, lost } = useStudyLink();
  const [dismissed, dismiss] = useState(false);
  const link = dismissed ? undefined : target;
  const requested = link?.page === 'plan' ? link : undefined;
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  const [uncertain, setUncertain] = useState<{
    target: Target;
    checked: boolean;
  }>();
  const rows = index.data ?? [];
  const matching = rows.filter((row) =>
    key(row).includes(filter.trim().toLowerCase()),
  );
  const sources = useResearchLibrary(
    !!requested || rows.some((x) => x.plan.spec.schema === 'research.v3'),
  );
  const currentLibrary = sources.data;
  const card = currentLibrary?.cards?.find(
    (c) => requested && sameCard(c, requested.card),
  );
  const prefill = requested && requested.mode !== 'open';
  const initial = useMemo(
    () =>
      prefill && currentLibrary && card
        ? fromCard(currentLibrary, card, requested.mode === 'simulation')
        : undefined,
    [prefill, currentLibrary, card, requested],
  );
  const draft: Draft | undefined = initial ? { initial } : daily;
  const linkedRow = requested
    ? rows.find(
        ({ plan: { spec } }) =>
          spec.schema === 'research.v3' &&
          sameCard(spec, requested.card) &&
          (!card || matchesCard(card, spec)),
      )
    : link?.page === 'report'
      ? rows.find(
          (x) =>
            x.plan.spec.schema === 'research.v2' &&
            x.progress?.status === 'complete' &&
            x.progress.verdict === 'inconclusive' &&
            x.progress.report === link.report,
        )
      : undefined;
  const directed = requested || link?.page === 'report' || (lost && !dismissed);
  const row = directed
    ? linkedRow
    : (matching.find((x) => x.plan.digest === selected) ?? matching[0]);
  const associated = currentLibrary?.cards?.find(
    (c) =>
      row &&
      row.plan.spec.schema !== 'research.v4' &&
      matchesCard(c, row.plan.spec),
  );
  const restricted =
    !!row &&
    row.plan.spec.schema !== 'research.v4' &&
    !permitted(currentLibrary, row.plan.spec);
  const locked = !!busy || index.isFetching;
  const blocked = locked || !!uncertain || !index.isSuccess;
  function setDraft(next?: Draft) {
    dismiss(true);
    setDaily(next);
  }
  function rejectCard(): never {
    throw new WebRequestError(
      403,
      'study_not_permitted',
      'study_not_permitted',
    );
  }
  async function checkCard(s: AnyStudySpec, signal: AbortSignal) {
    if (s.schema !== 'research.v3') return;
    const confirmed = await sources.refetch();
    signal.throwIfAborted();
    if (!confirmed.isSuccess || !permitted(confirmed.data, s)) rejectCard();
  }

  function clearFeedback() {
    setProblem('');
    setNotice('');
  }

  // Guard both clicks within a single render and completions from a retired
  // route/session. TanStack Query owns only the private read, never a mutation.
  async function once<T>(
    name: string,
    run: (signal: AbortSignal) => Promise<T>,
  ) {
    if (current.current) return;
    const handle = new AbortController();
    const signal = AbortSignal.any([handle.signal, adminWriteSignal()]);
    current.current = handle;
    clearFeedback();
    setBusy(name);
    try {
      const result = await run(signal);
      signal.throwIfAborted();
      return result;
    } catch (e) {
      if (!signal.aborted) {
        if (denied(e)) revoke();
        else {
          setProblem(message(e));
          if (
            e instanceof WebRequestError &&
            ['study_not_permitted', 'library_unavailable'].includes(
              e.code ?? '',
            ) &&
            currentLibrary
          )
            void sources.refetch();
        }
      }
    } finally {
      if (current.current === handle) {
        current.current = null;
        setBusy('');
      }
    }
  }
  async function readBack(target: Target, signal: AbortSignal) {
    setUncertain({ target, checked: false });
    const fresh = await index.refetch({ cancelRefetch: true });
    signal.throwIfAborted();
    if (!fresh.isSuccess || !fresh.data) return;
    if (!acknowledged(fresh.data, target)) {
      setUncertain({ target, checked: true });
      return;
    }
    setFilter('');
    setSelected(target.digest);
    setDraft(undefined);
    setUncertain(undefined);
    setNotice(
      'canonical' in target
        ? '已按摘要回读登记版本，等待获准的同步。'
        : '已回读控制记录 · ' +
            actionNames[target.action] +
            '。以同修订的同步进度为准。',
    );
  }
  function refresh() {
    if (requested || row?.plan.spec.schema === 'research.v3')
      void sources.refetch();
    void once('正在回读…', async (signal) => {
      if (uncertain) return readBack(uncertain.target, signal);
      await index.refetch();
    });
  }
  function update(target: Target) {
    if (blocked) return;
    void once('正在提交并回读…', async (signal) => {
      if ('canonical' in target) {
        checkExpiry(specExpiresAt(target.spec));
        await checkCard(target.spec, signal);
        await library.register(target, signal);
      } else {
        if (
          !row ||
          target.digest !== row.plan.digest ||
          target.expected_revision !== row.revision
        )
          throw new InvalidStudyResponse();
        const expiresAt = specExpiresAt(row.plan.spec);
        checkExpiry(expiresAt, target.action);
        if (target.action === 'resume' || target.action === 'priority')
          await checkCard(row.plan.spec, signal);
        await library.control(target, signal, expiresAt);
      }
      signal.throwIfAborted();
      await readBack(target, signal);
    });
  }
  function start(base?: AnyStudySpec) {
    clearFeedback();
    const example = freshExample(rows, Date.now());
    const initial = base
      ? { ...base, version: nextVersion(rows, base.research_id) }
      : example;
    setDraft({ initial, base });
  }
  function startMatrix() {
    clearFeedback();
    setDraft({ initial: freshV4Example(rows, Date.now()) });
  }
  const open = rows.filter(
    (x) =>
      x.state === 'active' &&
      (!x.progress || ['queued', 'running'].includes(x.progress.status)),
  ).length;
  const review = rows.filter(
    (x) => x.progress && ['blocked', 'review'].includes(x.progress.status),
  ).length;
  const reports = rows.filter((x) => x.progress?.status === 'complete').length;
  return (
    <section className="studies" aria-label="分布式研究计划">
      <div className="study-toolbar">
        <div>
          <h2>研究计划</h2>
          <p className="study-small">
            登记版本、核对同步进度与研究证据。计算节点自行领取，研究结果不会自动上线。
          </p>
        </div>
        <div className="study-buttons">
          <Link to="/research-library">从研究卡创建</Link>
          <button
            type="button"
            aria-expanded={capacityOpen}
            onClick={() => setCapacityOpen((prev) => !prev)}
          >
            {capacityOpen ? '收起算力' : '算力面板'}
          </button>
          <button type="button" onClick={refresh} disabled={locked}>
            {uncertain ? '回读确认' : '刷新列表'}
          </button>
          <button
            type="button"
            onClick={startMatrix}
            disabled={blocked || !!draft}
          >
            矩阵/GPU 计划
          </button>
          <button
            type="button"
            className="submit-backtest"
            onClick={() => start()}
            disabled={blocked || !!draft}
          >
            新建计划
          </button>
        </div>
      </div>
      {capacityOpen && <ResearchCapacityPanel />}
      {(busy || notice || index.isFetching) && (
        <p role="status" className="study-callout">
          {busy || (index.isFetching ? '正在读取研究计划…' : notice)}
        </p>
      )}
      {problem && (
        <p role="alert" className="study-callout" data-warn>
          {problem}
        </p>
      )}
      {directed && !draft && !row && index.isSuccess && (
        <div className="study-callout" role="status">
          {lost
            ? '回链已失效，请从有权查看的资料或因子重新定位。'
            : requested && sources.isPending
              ? '正在核对同版研究卡…'
              : requested && !card
                ? '同版研究卡不可读或摘要已变化。不会替换为其他版本。'
                : requested && prefill && currentLibrary && card
                  ? unavailable(
                      currentLibrary,
                      card,
                      requested.mode === 'simulation',
                    )
                  : requested
                    ? '此研究卡尚无同版计划或报告。'
                    : '未找到同一修订的获准日线报告。'}
          <div className="study-buttons">
            <button type="button" onClick={() => dismiss(true)}>
              查看全部计划
            </button>
          </div>
        </div>
      )}
      {uncertain && (
        <div className="study-callout" data-warn role="alert">
          <strong>
            操作待确认 ·{' '}
            {'canonical' in uncertain.target
              ? '登记计划'
              : actionNames[uncertain.target.action] +
                '（原修订 ' +
                uncertain.target.expected_revision +
                '）'}
          </strong>
          <p>
            摘要 <code>{uncertain.target.digest}</code>
          </p>
          <p>
            {uncertain.checked
              ? '列表中未找到匹配的登记或动作，可能发生并发冲突或写入仍在完成。请核对版本和审计记录。'
              : '尚无可核验的回执。请回读确认，系统不会自动重发。'}
          </p>
          {uncertain.checked && index.isSuccess && (
            <button
              type="button"
              disabled={locked}
              onClick={() => {
                setUncertain(undefined);
                setDraft(undefined);
                setNotice(
                  '已结束本次核对，未重发请求。下次操作前请先刷新列表。',
                );
              }}
            >
              结束核对，不重发
            </button>
          )}
        </div>
      )}
      {index.isError && (
        <p role="alert" className="study-callout" data-warn>
          {message(index.error)}
        </p>
      )}
      {(index.isSuccess || draft) && (
        <>
          {index.isSuccess && (
            <dl className="study-overview">
              <div>
                <dt>已登记版本</dt>
                <dd>{rows.length}</dd>
              </div>
              <div>
                <dt>待同步或进行中</dt>
                <dd>{open}</dd>
              </div>
              <div>
                <dt>阻塞或待复核</dt>
                <dd>{review}</dd>
              </div>
              <div>
                <dt>已验收报告</dt>
                <dd>{reports}</dd>
              </div>
            </dl>
          )}
          <div className={index.isSuccess ? 'study-layout' : undefined}>
            {index.isSuccess && (
              <aside
                className="study-list backtest-panel"
                aria-label="版本列表"
              >
                <label>
                  查找计划
                  <input
                    type="search"
                    value={filter}
                    placeholder="输入研究代号"
                    disabled={!!draft || locked}
                    onChange={(e) => {
                      dismiss(true);
                      setFilter(e.target.value);
                    }}
                  />
                </label>
                {!matching.length && (
                  <p className="study-small">
                    {rows.length ? '没有匹配的版本' : '尚未登记研究计划'}
                  </p>
                )}
                <ul>
                  {matching.map((item) => {
                    const spec = item.plan.spec;
                    const methodText =
                      spec.schema === 'research.v4'
                        ? `${v4TaskTypes[spec.task_type]} · ${methods[specMethod(spec)]}`
                        : methods[specMethod(spec)];
                    return (
                      <li key={item.plan.digest}>
                        <button
                          type="button"
                          disabled={locked || !!draft}
                          aria-current={
                            !draft && item === row ? 'true' : undefined
                          }
                          onClick={() => {
                            dismiss(true);
                            setSelected(item.plan.digest);
                            clearFeedback();
                          }}
                        >
                          <strong>{key(item)}</strong>
                          <span>{label(item)}</span>
                          <small>
                            {methodText} ·{' '}
                            {item.state === 'cancelled'
                              ? '控制修订 ' + item.revision
                              : item.progress
                                ? item.progress.accepted.length +
                                  ' / ' +
                                  specTrials(spec) +
                                  ' 个已验收'
                                : '无同步记录'}
                          </small>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </aside>
            )}
            {draft ? (
              <StudyEditor
                key={
                  card
                    ? [
                        card.card_digest,
                        card.study_ready,
                        currentLibrary?.valid_until,
                      ].join('/')
                    : draft.initial.schema
                }
                initial={draft.initial}
                card={initial ? card : undefined}
                base={draft.base}
                rows={rows}
                disabled={blocked}
                close={() => {
                  setDraft(undefined);
                  clearFeedback();
                }}
                register={update}
                preview={(content) =>
                  once('正在校验声明…', async (signal) => {
                    const preview = await library.preview(content, signal);
                    if (initial) {
                      if (
                        !card ||
                        preview.spec.schema === 'research.v4' ||
                        !matchesCard(card, preview.spec) ||
                        (initial.snapshot === 'synthetic') !==
                          (preview.spec.snapshot === 'synthetic')
                      )
                        rejectCard();
                    } else if (
                      preview.spec.schema !== 'research.v2' &&
                      preview.spec.schema !== 'research.v4'
                    )
                      rejectCard();
                    await checkCard(preview.spec, signal);
                    return preview;
                  })
                }
              />
            ) : row ? (
              <article
                className="study-content backtest-panel"
                aria-label="计划详情"
              >
                <div className="study-heading">
                  <h3>{key(row)}</h3>
                  <span className="study-pill">{studyStates[row.state]}</span>
                </div>
                <p className="study-small">
                  {row.plan.spec.schema === 'research.v4' ? (
                    <>
                      {v4TaskTypes[row.plan.spec.task_type]} ·{' '}
                      {v4ExecutionVenues[row.plan.spec.execution_venue]} ·{' '}
                      {computeModes[row.plan.spec.compute]} ·{' '}
                      {isV4Synthetic(row.plan.spec) ? '合成数据' : '锁定快照'} ·
                      优先级 {row.priority}
                    </>
                  ) : (
                    <>
                      {methods[row.plan.spec.method]} ·{' '}
                      {computeModes[row.plan.spec.compute]} ·{' '}
                      {row.plan.spec.snapshot === 'synthetic'
                        ? '合成数据'
                        : '快照输入'}{' '}
                      · 优先级 {row.priority}
                    </>
                  )}
                </p>
                <p className="study-small">
                  到期 {utc(specExpiresAt(row.plan.spec))}
                </p>
                {row.plan.spec.schema === 'research.v3' ? (
                  <div className="study-block">
                    <h4>同版研究卡 · {row.plan.spec.template}</h4>
                    <p>
                      截止 {row.plan.spec.as_of_ns} UTC 纳秒 · 成本{' '}
                      {row.plan.spec.cost_bps} 基点
                    </p>
                    {associated && currentLibrary ? (
                      <>
                        <p>{associated.hypothesis}</p>
                        <div className="study-buttons">
                          {[...associated.documents, ...associated.tables].map(
                            (entry) => (
                              <button
                                type="button"
                                key={entry}
                                onClick={() =>
                                  follow({
                                    page: 'library',
                                    card: reference(associated),
                                    entry,
                                  })
                                }
                              >
                                {associated.documents.includes(entry)
                                  ? '回到原文'
                                  : '回到原表'}{' '}
                                ·{' '}
                                {
                                  [
                                    ...currentLibrary.documents,
                                    ...currentLibrary.tables,
                                  ].find((x) => x.id === entry)?.title
                                }{' '}
                                ·{' '}
                                {
                                  currentLibrary.sources?.find(
                                    (s) => s.entry_id === entry,
                                  )?.locator
                                }
                              </button>
                            ),
                          )}
                        </div>
                      </>
                    ) : (
                      <p>同版原件不可读或未关联，只显示独立研究记录。</p>
                    )}
                    {restricted && row.state !== 'cancelled' && (
                      <p className="study-callout" data-warn>
                        当前授权或版本不满足条件。暂停、收紧预算和取消仍可操作。
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="study-buttons">
                    <button
                      type="button"
                      disabled={blocked}
                      onClick={() => start(row.plan.spec)}
                    >
                      以此版新建
                    </button>
                  </div>
                )}
                <Evidence row={row} />
                {row.plan.spec.schema === 'research.v2' &&
                  row.progress?.status === 'complete' &&
                  row.progress.verdict === 'inconclusive' && (
                    <StudyFactors
                      report={row.progress.report}
                      factors={factors}
                    />
                  )}
                <Controls
                  key={row.plan.digest + ':' + row.revision}
                  row={row}
                  restricted={restricted}
                  disabled={blocked}
                  submit={update}
                />
              </article>
            ) : directed ? null : (
              <section className="study-content study-empty backtest-panel">
                <h3>
                  {rows.length ? '换个代号试试' : '从一份可复算的计划开始'}
                </h3>
                <p>
                  {rows.length
                    ? '清空查找条件，查看全部历史版本。'
                    : '用合成数据验证不同窗口，或导入已有的 JSON 声明。先预览内容与尝试预算，再决定是否登记。'}
                </p>
                <div className="study-buttons">
                  <button
                    type="button"
                    disabled={blocked}
                    onClick={() => (rows.length ? setFilter('') : start())}
                  >
                    {rows.length ? '查看全部' : '创建合成示例'}
                  </button>
                  {!rows.length && (
                    <button
                      type="button"
                      disabled={blocked}
                      onClick={startMatrix}
                    >
                      创建矩阵示例
                    </button>
                  )}
                </div>
              </section>
            )}
          </div>
        </>
      )}
    </section>
  );
}
