import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { WebRequestError } from '../../api';
import {
  adminWriteSignal,
  hasAdminProduct,
  recheckAdminSession,
} from '../../api/adminWeb';
import { useAdminSession } from '../../hooks/useAdminProduct';
import { OperationError } from '../../domain/operations';
import {
  matchesObjectDigest,
  requestedObjectRef,
  subaccountPrepareBindHref,
} from '../../domain/research/lineage';
import { bindingJson } from '../../domain/research/paperBinding';
import { ResearchEvidence, PaperBindingDraft } from './PaperResearch';
import { validationDiagnostic } from '../../api/researchWeb';
import {
  matchesRevision,
  paperDocumentBytes,
  type PaperAssignment,
  type PaperDocument,
  type PaperLibrary,
  type PaperPreview,
  type PaperRevision,
  type PaperVote,
} from '../../domain/research/paper';
import { LoadFailure } from './ResearchStates';
import './paper-strategies.css';

type View = {
  plan: PaperPreview;
  state:
    | 'validated'
    | 'stored'
    | 'unconfirmed'
    | 'conflict'
    | 'missing'
    | 'unavailable';
};

const captions = {
  validated: '校验通过',
  stored: '本机已登记',
  unconfirmed: '登记待核对',
  conflict: '版本冲突',
  missing: '目录中缺少此版本',
  unavailable: '版本待重新核对',
};

const conflictNotice = '本机策略库中存在同版本冲突。请暂停发布并核对来源。';

// An offline or failed capability check unmounts the view even when the
// next successful check belongs to the same login.
const deniedLogins = new WeakSet<object>();
const catalogKey = ['research', 'web', 'paper-strategies'] as const;

function accessDenied(error: unknown) {
  return (
    (error instanceof WebRequestError &&
      (error.status === 401 || error.status === 403)) ||
    (error instanceof OperationError && error.code === 'forbidden')
  );
}

function isLibraryConflict(error: unknown) {
  return (
    error instanceof WebRequestError &&
    error.status === 409 &&
    error.code === 'paper_version_conflict'
  );
}

function versionKey(revision: PaperRevision) {
  return revision.id + '@' + revision.version;
}

function displayTitle(row: PaperRevision) {
  return /[^\p{White_Space}\p{Cf}]/u.test(row.title) ? row.title : row.id;
}

function diagnostic(error: unknown) {
  if (isLibraryConflict(error)) return conflictNotice;
  const info = validationDiagnostic(error);
  if (info) {
    const at = info.location
      ? '第 ' + info.location.line + ' 行，第 ' + info.location.column + ' 列'
      : '';
    return [info.code, info.path, at, info.message].filter(Boolean).join(' · ');
  }
  if (error instanceof WebRequestError) {
    if (error.status === 413) return '正文不能超过 32 KiB。';
    if (error.status === 429) return '请求过于频繁，请稍后再试。';
    if (error.code === 'paper_library_full')
      return '本机策略库已满，请联系管理员核对。';
  }
  return '无法核对服务返回的策略，请检查连接与版本后再试。';
}

function loadFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reader.onabort = () =>
      reject(new Error('File unavailable'));
    reader.onload = () => {
      try {
        resolve(
          new TextDecoder('utf-8', { fatal: true }).decode(
            reader.result as ArrayBuffer,
          ),
        );
      } catch {
        reject(new Error('Invalid UTF-8'));
      }
    };
    reader.readAsArrayBuffer(file);
  });
}

function download(content: string, name: string) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(
    new Blob([content], { type: 'application/json' }),
  );
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function SyncStatus({ stamp }: { stamp: number | null }) {
  return stamp === null ? (
    <span className="paper-sync">待核验</span>
  ) : (
    <span className="paper-sync verified">
      上次核验{' '}
      <time dateTime={new Date(stamp).toISOString()}>
        {new Date(stamp).toLocaleString('zh-CN', { hour12: false })}
      </time>
    </span>
  );
}

const comparisons = {
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤',
  cross_up: '上穿',
  cross_down: '下穿',
};

function VoteRules({ label, vote }: { label: string; vote: PaperVote }) {
  return (
    <details>
      <summary>
        {label} {vote.atLeast} / {vote.rules.length} 票
      </summary>
      <ol className="paper-rules">
        {vote.rules.map(
          ({ factor, op, threshold, method, bars, input }, index) => (
            <li key={index}>
              <code>
                {factor} {comparisons[op]} {threshold} bp
              </code>
              <span>
                {input && input + ' · '}
                {method} · {bars} 分钟
              </span>
            </li>
          ),
        )}
      </ol>
    </details>
  );
}

function Summary({ view }: { view: View }) {
  const { plan, state } = view;
  const r = plan.revision;
  const replayOnly =
    !!plan.research && Object.values(plan.research.inputs).includes('index');
  const facts = [
    [
      r.template ? '目标类型' : '标的',
      (r.instrument ?? '运行时绑定') +
        ' · ' +
        (r.asset === 'etf' ? 'ETF' : '股票'),
    ],
    ['预热', r.warmup + ' 分钟'],
    ['因子 / 子策略', r.factors + ' / ' + r.sleeves],
    ['仓位上限', r.maxShares + ' 股'],
    ['金额上限', r.maxPositionUsd + ' USD'],
    ['标的回撤锁定', plan.drawdownBps + ' bp'],
    ['日内入场', plan.sessionEntries + ' 次'],
    ['收盘前零目标', plan.flattenMinutes + ' 分钟'],
  ];
  return (
    <>
      <div className="panel-heading research-panel-heading">
        <h3>{displayTitle(r)}</h3>
        <span className="job-status">{captions[state]}</span>
      </div>
      <div className="backtest-actions">
        <code>
          {r.id}@{r.version}
        </code>
        {state === 'stored' && <SyncStatus stamp={r.verifiedAt} />}
        {replayOnly ? (
          <span className="job-note">
            包含指数参考，仅支持历史回放。账户运行只支持股票和 ETF 角色。
          </span>
        ) : (
          <Link
            to={subaccountPrepareBindHref({
              strategyId: r.id,
              paper: true,
              version: r.version,
            })}
          >
            去子账户核对已批准方案 ↗
          </Link>
        )}
      </div>
      <div className="paper-readiness-strip" aria-hidden="true">
        <span
          className="paper-readiness-pill"
          data-tone={
            state === 'stored' || state === 'validated'
              ? 'good'
              : state === 'conflict'
                ? 'down'
                : 'warn'
          }
        >
          1. 语法与登记 · {captions[state]}
        </span>
        <span
          className="paper-readiness-pill"
          data-tone={r.verifiedAt !== null ? 'good' : 'muted'}
        >
          2. 云盘回读 · {r.verifiedAt !== null ? '已读回核验' : '待云盘读回'}
        </span>
        <span
          className="paper-readiness-pill"
          data-tone={replayOnly ? 'warn' : 'accent'}
        >
          3. 运行边界 · {replayOnly ? '含指数仅回放' : '仅预填不自动开启委托'}
        </span>
      </div>
      <dl className="paper-facts">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {plan.research && (
        <ResearchEvidence research={plan.research} revision={r} />
      )}
      <details>
        <summary>开盘与行情限制</summary>
        <p className="job-note">
          开盘后等待 {plan.openDelay} 分钟。预热后，分钟成交量低于{' '}
          {plan.minVolume}、振幅超过 {plan.rangeBps} bp 或跳空超过 {plan.gapBps}{' '}
          bp 时，模型目标归零。实际持仓需另行核对。
        </p>
      </details>
      <details>
        <summary>子策略优先级与票数</summary>
        <p className="job-note">
          先处理退出，再按下列顺序分配仓位。规则顺序与诊断摘要中的投票顺序一致。
        </p>
        <ol className="paper-legs">
          {plan.legs.map((leg) => {
            const legBig = BigInt(Math.max(0, leg.shares));
            const capBig = BigInt(Math.max(1, r.maxShares));
            const pct = Math.min(100, Number((legBig * 100n) / capBig));
            return (
              <li key={leg.id}>
                <code>{leg.id}</code> · {leg.shares} 股
                {r.maxShares > 0 && (
                  <span className="paper-leg-meter" aria-hidden="true">
                    <i style={{ width: `${pct}%` }} />
                  </span>
                )}
                <p className="job-note">
                  止损 {leg.stopBps} bp · 移动止损 {leg.trailBps} bp · 止盈{' '}
                  {leg.takeBps} bp
                </p>
                <p className="job-note">
                  最长持有 {leg.hold} 分钟 · 冷却 {leg.cooldown} 分钟
                </p>
                <VoteRules label="入场" vote={leg.entry} />
                <VoteRules label="退出" vote={leg.exit} />
              </li>
            );
          })}
        </ol>
      </details>
      <div className="paper-digest">
        <span>SHA-256</span>
        <code>{r.contentSha256}</code>
      </div>
      <details>
        <summary>查看规范 JSON</summary>
        <pre>{plan.canonical}</pre>
      </details>
    </>
  );
}

export function PaperStrategies({ library }: { library: PaperLibrary }) {
  const client = useQueryClient();
  const loginScope = useAdminSession()?.loginScope;
  const [denied, setDenied] = useState(false);
  useLayoutEffect(() => {
    if (!denied) return;
    // Removing the query before the private view unmounts lets a pending
    // observer update recreate it and fetch the denied catalog again.
    client.removeQueries({ queryKey: catalogKey, exact: true });
    recheckAdminSession();
  }, [client, denied]);
  if (denied || (loginScope && deniedLogins.has(loginScope))) {
    return (
      <section className="backtest-panel" role="alert">
        管理员授权已失效，已清除私有内容。请重新登录后再打开策略库。
      </section>
    );
  }
  if (typeof globalThis.crypto?.subtle?.digest !== 'function') {
    return (
      <section className="backtest-panel" role="alert">
        无法核对策略摘要，私有策略库尚未加载。请使用支持 Web Crypto
        的浏览器，通过 HTTPS 或本机回环地址访问。
      </section>
    );
  }
  function revoke() {
    if (loginScope) deniedLogins.add(loginScope);
    setDenied(true);
  }
  return <PaperLibraryView library={library} revoke={revoke} />;
}

function PaperLibraryView({
  library,
  revoke,
}: {
  library: PaperLibrary;
  revoke: () => void;
}) {
  const [urlSearch] = useSearchParams();
  const [draft, setDraft] = useState('');
  const [fileName, setFileName] = useState('');
  const [format, setFormat] = useState<PaperDocument['format']>('yaml');
  const [view, setView] = useState<View & { checkedThrough: number }>();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [owner] = useState(adminWriteSignal);
  const operation = useRef<AbortController | null>(null);
  const preview = useRef<HTMLElement>(null);
  const catalogRequest = useRef(0);
  const autoInspectedRef = useRef<string | null>(null);
  const [blockedThrough, setBlockedThrough] = useState(
    () => new Map<string, number>(),
  );
  // Keep only the verified version metadata, never the document, after closing
  // a preview. A later successful list supersedes these per-version receipts.
  const [receipts, setReceipts] = useState(
    () =>
      new Map<string, { revision: PaperRevision; checkedThrough: number }>(),
  );
  const size = new TextEncoder().encode(draft).length;

  function onDenied() {
    operation.current?.abort();
    revoke();
  }

  const catalog = useQuery({
    queryKey: catalogKey,
    gcTime: 0,
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      // A 401 can also retire the entire route before its pending query
      // effect runs. Never start a new read on behalf of that old view.
      owner.throwIfAborted();
      const request = ++catalogRequest.current;
      try {
        return { request, rows: await library.list({ signal, onDenied }) };
      } catch (reason) {
        if (!signal.aborted && accessDenied(reason)) onDenied();
        throw reason;
      }
    },
  });
  // A read that started before a detail conflict cannot clear that conflict.
  // Re-fetching a failed list may also reset its error before any data arrives.
  const listRequest = catalog.data?.request ?? 0;
  const needsRefresh = [...blockedThrough.values()].some(
    (n) => n >= listRequest,
  );

  function requireRefresh(revision: PaperRevision) {
    // Clearing a preview must keep invalidations for all affected versions
    // until a newer catalog succeeds.
    const through = catalogRequest.current;
    setBlockedThrough((previous) => {
      const key = versionKey(revision);
      if (previous.get(key) === through) return previous;
      const active = new Map([...previous].filter(([, n]) => n >= listRequest));
      active.set(key, through);
      return active;
    });
  }
  const canRegister =
    catalog.isSuccess && catalog.fetchStatus === 'idle' && !needsRefresh;
  useEffect(() => () => operation.current?.abort(), []);

  function reset() {
    setView(undefined);
    setError('');
    setNote('');
  }

  async function run(
    label: string,
    action: (signal: AbortSignal) => Promise<void>,
  ) {
    if (operation.current) return;
    const current = new AbortController();
    // Keep the original administrator's lifetime through the optional GET.
    const signal = AbortSignal.any([current.signal, owner]);
    operation.current = current;
    setBusy(label);
    setNote('');
    setError('');
    try {
      await action(signal);
    } catch (reason) {
      if (!signal.aborted) {
        if (accessDenied(reason)) revoke();
        else setError(diagnostic(reason));
      }
    } finally {
      if (!current.signal.aborted) {
        setBusy('');
        operation.current = null;
      }
    }
  }

  function show(next: View, checkedThrough = catalogRequest.current) {
    setView({ ...next, checkedThrough });
    if (next.state === 'stored') {
      const revision = next.plan.revision;
      setReceipts((previous) => {
        const active = new Map(
          [...previous].filter(
            ([, item]) => item.checkedThrough >= listRequest,
          ),
        );
        active.set(revision.contentSha256, { revision, checkedThrough });
        return active;
      });
    }
    preview.current?.focus();
  }

  function choose(file: File) {
    reset();
    if (
      !file.size ||
      file.size > paperDocumentBytes ||
      !/\.(ya?ml|json)$/i.test(file.name)
    ) {
      setError('请选择非空的 YAML 或 JSON 文件，最大 32 KiB。');
      return;
    }
    void run('正在读取文件…', async (signal) => {
      try {
        const text = await loadFile(file);
        if (signal.aborted) return;
        setDraft(text);
        setFileName(file.name);
        setFormat(/\.json$/i.test(file.name) ? 'json' : 'yaml');
      } catch {
        if (!signal.aborted) setError('文件无法读取，请选用 UTF-8 编码。');
      }
    });
  }

  function validate() {
    reset();
    void run('正在校验…', async (signal) => {
      const plan = await library.validate(
        { format, content: draft },
        { signal, onDenied },
      );
      if (!signal.aborted) show({ plan, state: 'validated' });
    });
  }

  function stored(
    plan: PaperPreview,
    message: string,
    checkedThrough?: number,
  ) {
    show({ plan, state: 'stored' }, checkedThrough);
    setNote(message);
    void catalog.refetch();
  }

  async function readVersion(revision: PaperRevision, signal: AbortSignal) {
    let checkedThrough = catalogRequest.current;
    try {
      const plan = await library.read(revision, { signal, onDenied }, () => {
        checkedThrough = catalogRequest.current;
      });
      return { plan, checkedThrough };
    } catch (reason) {
      if (
        !signal.aborted &&
        reason instanceof WebRequestError &&
        (reason.status === 404 || reason.status === 409)
      )
        requireRefresh(revision);
      throw reason;
    }
  }

  async function recover(plan: PaperPreview, signal: AbortSignal) {
    try {
      const { plan: actual, checkedThrough } = await readVersion(
        plan.revision,
        signal,
      );
      if (signal.aborted) return;
      if (matchesRevision(plan.revision, actual.revision)) {
        stored(
          actual,
          '已读回相同版本和摘要，确认本机登记成功。',
          checkedThrough,
        );
      } else {
        requireRefresh(plan.revision);
        show({ plan, state: 'conflict' });
        setError('同一版本已有其他内容。请递增版本后重新校验。');
      }
    } catch (reason) {
      if (signal.aborted) return;
      if (accessDenied(reason)) throw reason;
      // Revalidating the draft alone must not clear an unresolved write.
      requireRefresh(plan.revision);
      show({ plan, state: 'unconfirmed' });
      setError(
        isLibraryConflict(reason)
          ? conflictNotice
          : reason instanceof WebRequestError && reason.status === 404
            ? '暂未查到该版本。请稍后再次核对，系统不会自动重发。'
            : '登记结果未知。请恢复连接后再次核对版本。',
      );
    }
  }

  function register(plan: PaperPreview) {
    if (!canRegister) return;
    void run('正在登记…', async (signal) => {
      const revision = await library.register(plan, { signal, onDenied });
      if (signal.aborted) return;
      if (revision) {
        stored({ ...plan, revision }, '已登记到本机。云盘核验后仍需单独审批。');
      } else {
        setBusy('正在核对版本…');
        await recover(plan, signal);
      }
    });
  }

  function inspect(revision: PaperRevision) {
    reset();
    void run('正在读取版本…', async (signal) => {
      const { plan, checkedThrough } = await readVersion(revision, signal);
      if (signal.aborted) return;
      if (!matchesRevision(revision, plan.revision)) {
        requireRefresh(revision);
        setError('目录与版本摘要不一致，请刷新目录后核对。');
        return;
      }
      show({ plan, state: 'stored' }, checkedThrough);
    });
  }

  const ref = requestedObjectRef(urlSearch);
  const paperId = urlSearch.get('paper_id')?.trim();
  const paperVersion = urlSearch.get('paper_version')?.trim();
  const hasPaperParams = paperId !== undefined || paperVersion !== undefined;
  const linked = hasPaperParams || ref !== undefined;
  const candidate =
    linked && catalog.isSuccess
      ? catalog.data.rows.find(
          (row) =>
            (!hasPaperParams ||
              (row.id === paperId && row.version === paperVersion)) &&
            (ref === undefined ||
              (ref?.kind === 'paper_strategy' &&
                row.id === ref.id.replace(/^paper[:/]/, '') &&
                (row.version === ref.version ||
                  (!hasPaperParams &&
                    Boolean(ref.digest) &&
                    row.version === ref.version.replace(/^v/i, ''))) &&
                matchesObjectDigest(ref.digest, row.contentSha256))),
        )
      : undefined;

  useEffect(() => {
    if (!candidate || view || busy || operation.current) return;
    const key = versionKey(candidate);
    if (autoInspectedRef.current === key) return;
    autoInspectedRef.current = key;
    inspect(candidate);
  });

  // Keep the last successfully read catalog even when a later refresh fails.
  // The beginning of each request determines precedence, not completion time.
  const newerCatalog =
    view?.state === 'stored' &&
    catalog.data &&
    catalog.data.request > view.checkedThrough
      ? catalog.data.rows
      : undefined;
  let summary: View | undefined = view;
  let warning = '';
  if (view && newerCatalog) {
    const expected = view.plan.revision;
    const current = newerCatalog.find(
      (row) => row.id === expected.id && row.version === expected.version,
    );
    if (current && matchesRevision(expected, current)) {
      summary = { ...view, plan: { ...view.plan, revision: current } };
    } else {
      summary = { plan: view.plan, state: current ? 'conflict' : 'missing' };
      warning = current
        ? '目录中的同一版本已与预览不符，请停止发布并重新核对来源。'
        : '最新目录中未找到预览版本，请检查本机目录并重新读取。';
    }
  }

  const binding =
    summary?.state === 'stored' &&
    summary.plan.research?.indexRoots &&
    summary.plan.revision.verifiedAt !== null &&
    canRegister
      ? summary.plan
      : undefined;

  function downloadCanonical(plan: PaperPreview) {
    const prior = catalogRequest.current;
    void run('正在核对下载权限…', async (signal) => {
      if (!(await hasAdminProduct('strategy_research', signal)))
        throw new WebRequestError(403, 'Forbidden');
      if (signal.aborted) return;
      if (catalogRequest.current !== prior) {
        setError('目录正在更新，请重新核对版本。');
        return;
      }
      download(plan.canonical, plan.revision.contentSha256 + '.json');
    });
  }

  function downloadRequest(values: PaperAssignment, backtestId: string | null) {
    if (!binding) return;
    const selected = binding;
    const expected = selected.revision;
    const prior = catalogRequest.current;
    void run('正在复核绑定版本…', async (signal) => {
      function invalidate(state: 'missing' | 'conflict') {
        requireRefresh(expected);
        show({ plan: selected, state });
        setError(
          state === 'missing'
            ? '此版本已缺失，请刷新目录后重新核对。'
            : '策略已变更，请刷新目录后重新核对。',
        );
      }
      const result = await readVersion(expected, signal).catch(
        (reason: unknown) => {
          if (signal.aborted) return;
          if (
            reason instanceof WebRequestError &&
            (reason.status === 404 || reason.status === 409)
          ) {
            invalidate(reason.status === 404 ? 'missing' : 'conflict');
            return;
          }
          // A malformed response can also mean the current compiler can no
          // longer represent a previously valid reference. Retire both
          // downloads until a new read succeeds.
          if (!accessDenied(reason)) {
            requireRefresh(expected);
            show({ plan: selected, state: 'unavailable' });
          }
          throw reason;
        },
      );
      if (signal.aborted || !result) return;
      const { plan, checkedThrough } = result;
      if (
        !matchesRevision(expected, plan.revision) ||
        plan.canonical !== selected.canonical ||
        !plan.research?.indexRoots ||
        plan.research.indexRoots.join(',') !==
          selected.research?.indexRoots?.join(',')
      ) {
        invalidate('conflict');
        return;
      }
      // Preserve the receipt even if a later access check fails or a list
      // invalidates the draft. checkedThrough orders both reads by start time.
      show({ state: 'stored', plan }, checkedThrough);
      if (!(await hasAdminProduct('strategy_research', signal)))
        throw new WebRequestError(403, 'Forbidden');
      if (signal.aborted) return;
      if (catalogRequest.current !== prior) {
        setError('目录正在更新，请重新核对组合。');
        return;
      }
      if (plan.revision.verifiedAt === null) {
        setError('此版本缺少云盘核验，请等待重新核验。');
        return;
      }
      download(
        bindingJson(expected, values, backtestId),
        expected.contentSha256 + '.binding.json',
      );
    });
  }

  const rows = catalog.data?.rows
    .map((row) => {
      const receipt = receipts.get(row.contentSha256);
      return receipt &&
        receipt.checkedThrough >= listRequest &&
        matchesRevision(row, receipt.revision)
        ? receipt.revision
        : row;
    })
    .filter((r) =>
      [r.title, r.id, r.instrument ?? '模板', r.version]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    );
  return (
    <section
      className="paper-library research-stack"
      aria-label="Paper 分钟策略"
    >
      <p className="job-note">
        该库仅供分钟级模拟交易。登记仅保存到本机。启用发布后，独立进程会同步到私有云盘。运行前需要固定版本和单独授权，此页面无法启动交易。
      </p>
      <div className="paper-workspace">
        <section className="backtest-panel research-stack">
          <div className="panel-heading research-panel-heading">
            <h2>导入策略</h2>
            <span className="job-note">PaperStrategy v1 / v2</span>
          </div>
          <form
            className="research-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy && draft.trim() && size <= paperDocumentBytes)
                validate();
            }}
          >
            <fieldset disabled={!!busy}>
              <div className="paper-upload">
                <label>
                  配置格式
                  <select
                    value={format}
                    onChange={(e) => {
                      reset();
                      setFormat(e.target.value === 'json' ? 'json' : 'yaml');
                    }}
                  >
                    <option value="yaml">YAML</option>
                    <option value="json">JSON</option>
                  </select>
                </label>
                <label>
                  本地文件
                  <span className="paper-picker">
                    <span className="paper-file-action" aria-hidden="true">
                      选择文件
                    </span>
                    <bdi className="paper-file-label" aria-live="polite">
                      {fileName || 'YAML 或 JSON'}
                    </bdi>
                    <input
                      aria-label="本地文件"
                      type="file"
                      accept=".yaml,.yml,.json"
                      onChange={(e) => {
                        const file = e.currentTarget.files?.[0];
                        e.currentTarget.value = '';
                        if (file) choose(file);
                      }}
                    />
                  </span>
                </label>
              </div>
              <label>
                策略正文
                <textarea
                  aria-describedby="paper-draft-help"
                  spellCheck={false}
                  autoComplete="off"
                  rows={12}
                  value={draft}
                  placeholder="粘贴配置，或选择 UTF-8 文件"
                  onChange={(e) => {
                    reset();
                    setFileName('');
                    setDraft(e.target.value);
                  }}
                />
              </label>
              <div className="paper-size" id="paper-draft-help">
                <span>请勿填写账户、凭据或交易授权。</span>
                <span>
                  {size} / {paperDocumentBytes} 字节
                </span>
              </div>
              {size > paperDocumentBytes && (
                <p role="alert" className="job-message">
                  正文不能超过 32 KiB。
                </p>
              )}
              <div className="backtest-actions">
                <button
                  className="submit-backtest"
                  type="submit"
                  disabled={!draft.trim() || size > paperDocumentBytes}
                >
                  校验策略
                </button>
                <button
                  type="button"
                  disabled={!draft && !view && !error}
                  onClick={() => {
                    reset();
                    setFileName('');
                    setDraft('');
                  }}
                >
                  清空
                </button>
              </div>
            </fieldset>
          </form>
        </section>
        <section
          ref={preview}
          tabIndex={-1}
          className="backtest-panel research-stack paper-preview"
          aria-label="版本核对"
        >
          <h2>版本核对</h2>
          {busy && <p role="status">{busy}</p>}
          {error && (
            <p role="alert" className="job-message">
              {error}
            </p>
          )}
          {warning && (
            <p role="alert" className="job-message">
              {note && '此前曾确认本机登记成功。'}
              {warning}
            </p>
          )}
          {note && !warning && (
            <p role="status" className="job-note">
              {note}
            </p>
          )}
          {!view && !busy && !error && (
            <div className="paper-empty">
              <h3>校验后可核对配置</h3>
              <p>
                查看标的、预热周期、子策略优先级和仓位上限。也可以从下方目录读取已登记版本。
              </p>
              <p>相同 ID 和版本只对应一份内容。修改配置时请递增版本。</p>
            </div>
          )}
          {view && summary && (
            <>
              <Summary view={summary} />
              {binding?.research ? (
                <PaperBindingDraft
                  key={binding.revision.contentSha256 + ':' + listRequest}
                  research={binding.research}
                  busy={!!busy}
                  onDownload={downloadRequest}
                />
              ) : (
                summary.plan.research && (
                  <p className="job-note">
                    {!summary.plan.research.indexRoots
                      ? '服务未提供指数类型范围，请升级后重新读取此版本再准备绑定。'
                      : '登记后，请等待云盘核验并刷新目录，核对无冲突后即可准备绑定。'}
                  </p>
                )
              )}
              {summary.state === 'stored' && catalog.isError && (
                <p className="job-note">
                  目录刷新失败，显示上次成功读取的状态。
                </p>
              )}
              {view.state === 'validated' && !canRegister && (
                <p className="job-note">
                  {needsRefresh
                    ? '请先核对版本和上次登记结果，刷新目录后再登记。'
                    : '本机目录成功读取后才能登记。'}
                </p>
              )}
              <div className="backtest-actions">
                {view.state === 'validated' && (
                  <button
                    type="button"
                    className="submit-backtest"
                    disabled={!!busy || !canRegister}
                    onClick={() => register(view.plan)}
                  >
                    登记此版本
                  </button>
                )}
                {view.state === 'unconfirmed' && (
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() =>
                      void run('正在核对版本…', (signal) =>
                        recover(view.plan, signal),
                      )
                    }
                  >
                    再次核对版本
                  </button>
                )}
                <button
                  type="button"
                  disabled={
                    !!busy ||
                    !!warning ||
                    summary.state === 'conflict' ||
                    summary.state === 'missing' ||
                    summary.state === 'unavailable' ||
                    (view.state === 'stored' && catalog.isFetching)
                  }
                  onClick={() => downloadCanonical(view.plan)}
                >
                  下载规范 JSON
                </button>
              </div>
            </>
          )}
        </section>
      </div>
      <section
        className="backtest-panel research-stack"
        aria-label="分钟策略目录"
      >
        <div className="panel-heading research-panel-heading">
          <h2>本机版本</h2>
          <div className="backtest-actions">
            <input
              type="search"
              aria-label="筛选本机版本"
              placeholder="名称、标的或版本"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button
              type="button"
              disabled={catalog.isFetching || !!busy}
              onClick={() => void catalog.refetch()}
            >
              刷新目录
            </button>
          </div>
        </div>
        <p className="job-note">
          核验时间按本机时区显示，表示曾从云盘读回相同内容。当前连接和审批状态需单独确认。
        </p>
        {linked && catalog.isSuccess && !candidate && (
          <p role="status">
            未找到与链接相符的分钟策略版本，请核对版本和摘要。
          </p>
        )}
        {catalog.isPending ? (
          <p role="status">正在读取本机版本…</p>
        ) : catalog.isError ? (
          <LoadFailure
            error={catalog.error}
            retry={() => void catalog.refetch()}
          >
            {isLibraryConflict(catalog.error)
              ? conflictNotice
              : '分钟策略目录读取失败。'}
          </LoadFailure>
        ) : rows?.length ? (
          <ul className="paper-rows">
            {rows.map((row) => (
              <li key={versionKey(row)}>
                <div>
                  <strong>{displayTitle(row)}</strong>
                  <code>
                    {row.id}@{row.version}
                  </code>
                </div>
                <div>
                  {row.template
                    ? '模板 · ' +
                      row.template.referenceCount +
                      ' 个参考 · ' +
                      row.template.backtestCount +
                      ' 次回测'
                    : row.instrument}
                  <span>
                    {row.factors} 个因子 · {row.sleeves} 个子策略
                  </span>
                </div>
                {(blockedThrough.get(versionKey(row)) ?? -1) >= listRequest ? (
                  <span>待重新核对</span>
                ) : (
                  <SyncStatus stamp={row.verifiedAt} />
                )}
                <div className="backtest-actions">
                  <Link
                    to={subaccountPrepareBindHref({
                      strategyId: row.id,
                      paper: true,
                      version: row.version,
                    })}
                  >
                    去子账户核对已批准方案 ↗
                  </Link>
                  <button
                    type="button"
                    disabled={!!busy}
                    aria-label={'查看 ' + row.id + '@' + row.version}
                    onClick={() => inspect(row)}
                  >
                    查看
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="job-note">
            {catalog.data?.rows.length
              ? '未找到匹配的版本。'
              : '还没有登记的分钟策略。'}
          </p>
        )}
      </section>
    </section>
  );
}
