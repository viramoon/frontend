import { StudyRuntimeReadings } from './StudyRuntimeReadings';
import { useViewportTiers } from '../../hooks/useViewportTiers';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { WebRequestError } from '../../api';
import { recheckAdminSession } from '../../api/adminWeb';
import type { ResearchLibrary } from '../../api/generated/types.gen';
import { InvalidStudyResponse } from '../../api/studiesWeb';
import { matchesCard, reference, sameCard } from '../../api/studyCards';
import { useResearchLibrary, libraryKey } from '../../hooks/useResearchLibrary';
import { useStudyLink } from '../../hooks/useStudyLink';
import {
  deniedStudyRead,
  studyKey,
  useStudyIndex,
} from '../../hooks/useStudyIndex';
import { StudyFilterControls } from './StudyFilters';
import {
  computeModes,
  v4Methods,
  isV4Synthetic,
  specExpiresAt,
  specMethod,
  specTrials,
  unscoredReceipt,
  candidateLabel,
  phaseNames,
  planHref,
  studyStates,
  utc,
  type StudyItem,
  type StudyFilters,
  type StudyLibrary,
  type StudyRow,
} from '../../domain/research/studies';
import { ResearchCapacityPanel } from './ResearchCapacityPanel';
import { Evidence } from './StudyEvidence';
import { driveLabel, DriveTaskDetails } from './DriveTaskDetails';
import {
  matchesObjectDigest,
  matchesReference,
  requestedObjectRef,
  type ObjectRefView,
} from '../../domain/research/lineage';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import type { ResearchAdapter } from '../../domain/research/adapter';
import './study-plans.css';

function replayHref(path: string, search: string) {
  const active = extractReplayParams(search);
  if (!active.size) return path;
  const [beforeHash, hash] = path.split('#', 2);
  const [pathname, query] = beforeHash.split('?', 2);
  const params = new URLSearchParams(query);
  for (const [key, value] of active) params.set(key, value);
  return `${pathname}?${params}${hash !== undefined ? `#${hash}` : ''}`;
}

function message(error: unknown) {
  if (deniedStudyRead(error))
    return '当前会话没有研究查看权限，请重新核对会话。';
  if (error instanceof WebRequestError) {
    switch (error.status) {
      case 404:
      case 405:
        return '当前服务尚未接入研究任务列表。';
      case 429:
        return '读取过于频繁，请稍后手动重试。';
      case 503:
        return '研究服务暂不可用，请稍后重新读取。';
      case 504:
        return '研究服务响应超时，请稍后重新读取。';
      case 502:
        return '服务返回的研究记录未通过核验。';
    }
  }
  if (error instanceof InvalidStudyResponse || error instanceof SyntaxError)
    return '任务摘要、审计记录或进度不一致，已停止展示。';
  return '无法读取研究任务，请检查网络和服务状态后重新读取。';
}

function expiresAt(row: StudyItem) {
  return row.kind === 'drive'
    ? row.plan.spec.expires_at
    : specExpiresAt(row.plan.spec);
}

const staleAfter = 5 * 60 * 1000;
const groups = {
  pending: '排队或进行中',
  review: '待核对',
  completed: '已完成',
  stopped: '暂停或已停止',
};

// The projection time records the last update, not a heartbeat. Avoid
// inferring that a task is offline, finished or failed from elapsed time.
function describe(row: StudyItem, now: number) {
  const drive = row.kind === 'drive';
  const p = row.progress;
  const status = p?.status;
  const identity = drive
    ? row.plan.spec.task_id
    : row.plan.spec.research_id + ' · v' + row.plan.spec.version;
  const title = row.context?.title
    ? row.context.title + ' · ' + identity
    : identity;
  const phase = drive
    ? driveLabel(row.progress)
    : row.state !== 'active'
      ? studyStates[row.state]
      : row.progress
        ? phaseNames[row.progress.status]
        : '等待回读';
  const completed = status === 'complete' || status === 'COMPLETED';
  const stopped = drive
    ? status === 'CANCELLED'
    : row.state !== 'active' || status === 'expired';
  const review = drive
    ? ['BLOCKED', 'FAILED', 'CONFLICT', 'UNKNOWN'].includes(row.progress.status)
    : status === 'blocked' || status === 'review';
  const expired = expiresAt(row) * 1000 <= now;
  const stale =
    !completed &&
    !stopped &&
    !review &&
    !!p &&
    p.synced_at * 1000 + staleAfter <= now;
  const group: keyof typeof groups = completed
    ? 'completed'
    : review || stale
      ? 'review'
      : stopped || expired
        ? 'stopped'
        : 'pending';
  const label =
    stale || (expired && !completed && !stopped && !review)
      ? '上次 · ' + phase
      : phase;
  const digest = drive ? row.plan.spec.manifest_sha256 : row.plan.digest;
  const summary = drive
    ? 'Drive · ' + digest.slice(0, 8) + '…' + digest.slice(-4)
    : v4Methods[specMethod(row.plan.spec)] +
      ' · ' +
      (row.state === 'cancelled'
        ? '控制修订 ' + row.revision
        : unscoredReceipt(row)
          ? '待核对评分'
          : row.progress
            ? row.progress.accepted.length +
              ' / ' +
              specTrials(row.plan.spec) +
              ' 个' +
              candidateLabel(row)
            : '无同步记录');
  return {
    row,
    title,
    label,
    summary,
    group,
    expired,
    stale,
    id: row.kind + ':' + digest,
  };
}

function useStudyClock(rows: StudyItem[], updated: number) {
  const [tick, setNow] = useState(Date.now);
  const now = Math.max(tick, updated);
  // A deadline can pass between foreground polls or while a read is pending.
  const next = Math.min(
    ...rows
      .flatMap((row) => [
        expiresAt(row) * 1000,
        row.kind === 'history' && row.progress?.lease_expires_at
          ? row.progress.lease_expires_at * 1000
          : 0,
        row.progress ? row.progress.synced_at * 1000 + staleAfter : 0,
      ])
      .filter((t) => t > now),
  );
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const update = () => setNow(Date.now());
    const timer = window.setTimeout(
      update,
      Math.min(next - Date.now(), 2147483647),
    );
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [next, now]);
  return now;
}

type Props = { library: StudyLibrary; factors: ResearchAdapter['listFactors'] };
export function StudyPlans({ library, factors }: Props) {
  const client = useQueryClient();
  const [search] = useSearchParams();
  const urlRef = requestedObjectRef(search);
  const [revoked, setRevoked] = useState(false);
  useLayoutEffect(() => {
    if (revoked) {
      client.removeQueries({ queryKey: studyKey });
      client.removeQueries({ queryKey: libraryKey, exact: true });
      recheckAdminSession();
    }
  }, [client, revoked]);
  // Retire the entire private view, including linked sources.
  // A capability recheck can be slow or still advertise a revoked product.
  if (revoked)
    return (
      <section className="backtest-panel" role="alert">
        研究查看权限已失效，已清除私有内容。请重新登录后再打开研究任务。
      </section>
    );
  if (typeof globalThis.crypto?.subtle?.digest !== 'function')
    return (
      <section className="backtest-panel" role="alert">
        当前浏览器无法核对摘要，未读取研究任务。请使用支持 Web Crypto
        的安全连接。
      </section>
    );
  return (
    <PrivateStudies
      key={JSON.stringify([urlRef, search.getAll('plan_digest')])}
      urlRef={urlRef}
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

function HistoricalDetails({
  row,
  currentLibrary,
  factors,
}: {
  row: StudyRow;
  currentLibrary?: ResearchLibrary | null;
  factors: Props['factors'];
}) {
  const { follow } = useStudyLink();
  const associated = currentLibrary?.cards?.find((c) =>
    matchesCard(c, row.plan.spec),
  );
  return (
    <>
      <p className="study-small">
        {v4Methods[specMethod(row.plan.spec)]} ·{' '}
        {computeModes[row.plan.spec.compute]} ·{' '}
        {(
          row.plan.spec.schema === 'research.v4'
            ? isV4Synthetic(row.plan.spec)
            : row.plan.spec.snapshot === 'synthetic'
        )
          ? '合成数据'
          : '快照输入'}{' '}
        · 优先级 {row.priority} · 修订 {row.revision}
      </p>
      <p className="study-small">到期 {utc(expiresAt(row))}</p>
      {row.plan.spec.schema === 'research.v3' && (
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
          {currentLibrary?.stale_reason && associated && (
            <p className="study-callout" data-warn>
              资料刷新失败，关联信息来自上次获准的快照。
            </p>
          )}
        </div>
      )}
      <Evidence row={row} />
      {row.plan.spec.schema === 'research.v2' &&
        row.progress?.status === 'complete' &&
        row.progress.verdict === 'inconclusive' && (
          <StudyFactors report={row.progress.report} factors={factors} />
        )}
    </>
  );
}

function PrivateStudies({
  urlRef,
  library,
  factors,
  revoke,
}: Props & {
  urlRef?: ObjectRefView | null;
  revoke: () => void;
}) {
  const [searchParams] = useSearchParams();
  const viewport = useViewportTiers();
  const [capacityOpen, setCapacityOpen] = useState(
    () => searchParams.get('capacity') === '1',
  );
  const [filters, applyFilters] = useState<StudyFilters>({});
  const pages = useStudyIndex(library, filters, revoke);
  const { index, loaded, entries } = pages;
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string>();
  const { target, lost } = useStudyLink();
  const [dismissed, dismiss] = useState(false);
  const link = dismissed ? undefined : target;
  const requested = link?.page === 'plan' ? link : undefined;
  const directed = requested || link?.page === 'report' || (lost && !dismissed);
  const rows = entries.filter((row) => row.kind !== 'matrix');
  const matrixCount = entries.length - rows.length;
  const now = useStudyClock(rows, index.dataUpdatedAt);
  const items = rows.map((row) => describe(row, now));
  const matching = items.filter(({ title }) =>
    title.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const needsLibrary =
    !!requested || rows.some((row) => row.plan.spec.schema === 'research.v3');
  const sources = useResearchLibrary(loaded && needsLibrary);
  const card = sources.data?.cards?.find(
    (c) => requested && sameCard(c, requested.card),
  );
  const digests = searchParams.getAll('plan_digest');
  const linkedPlan = !dismissed && (urlRef !== undefined || digests.length > 0);
  const linked = directed || linkedPlan;
  const candidates =
    !directed && !selected && linkedPlan
      ? items.filter(({ row }) => {
          if (
            digests.length &&
            (digests.length !== 1 || digests[0] !== row.plan.digest)
          )
            return false;
          if (urlRef === undefined) return true;
          if (urlRef?.kind !== 'study_plan') return false;
          return row.objectRef
            ? matchesReference(urlRef, row.objectRef)
            : row.kind === 'history' &&
                row.plan.spec.research_id === urlRef.id &&
                String(row.plan.spec.version) ===
                  urlRef.version.replace(/^v/i, '') &&
                matchesObjectDigest(urlRef.digest, row.plan.digest);
        })
      : [];
  const urlMatchedItem = candidates.length === 1 ? candidates[0] : undefined;
  const active = directed
    ? items.find(
        ({ row }) =>
          row.kind === 'history' &&
          (requested
            ? card && matchesCard(card, row.plan.spec)
            : link?.page === 'report' &&
              row.plan.spec.schema === 'research.v2' &&
              row.progress?.status === 'complete' &&
              row.progress.verdict === 'inconclusive' &&
              row.progress.report === link.report),
      )
    : selected
      ? matching.find((item) => item.id === selected)
      : linkedPlan
        ? urlMatchedItem
        : matching[0];
  // The list may be reordered by the next poll. Keep even the initial
  // detail bound to its identity until the user picks a different record.
  // Pin before paint. A deferred update can recreate a removed query
  // while a simultaneous session change is retiring the private view.
  const initialId = !directed && !selected ? active?.id : undefined;
  useLayoutEffect(() => {
    if (initialId) setSelected(initialId);
  }, [initialId]);

  const row = active?.row;
  const refresh = () => {
    if (loaded && needsLibrary) void sources.refetch();
    void index.refetch();
  };
  return (
    <section {...viewport} className="studies" aria-label="只读研究任务">
      <div className="study-toolbar">
        <div>
          <h2>补数与 Colab 进度</h2>
          <p className="study-small">
            研究任务统一通过 Google Drive 下发，本页仅提供只读进度与结果核对
          </p>
        </div>
        <div className="study-buttons">
          <Link to={replayHref('/research-library', searchParams.toString())}>
            研究与战绩
          </Link>
          <button
            type="button"
            aria-expanded={capacityOpen}
            onClick={() => setCapacityOpen((prev) => !prev)}
          >
            {capacityOpen ? '收起算力' : '算力面板'}
          </button>
          <button type="button" onClick={refresh} disabled={pages.busy}>
            刷新列表
          </button>
        </div>
      </div>
      {capacityOpen && <ResearchCapacityPanel />}
      <StudyFilterControls
        current={filters}
        apply={(value) => {
          dismiss(true);
          setSelected(undefined);
          setFilter('');
          applyFilters(value);
        }}
      />
      {loaded && pages.hasNext && (
        <div className="study-buttons" data-study-page="partial">
          <span>已核对 {entries.length} 项，另有记录可加载。</span>
          {!pages.expired && (
            <button
              type="button"
              disabled={pages.busy}
              onClick={() => void pages.more()}
            >
              {pages.error ? '重试加载更多任务' : '加载更多任务'}
            </button>
          )}
          {pages.error && (
            <p role="alert">
              {pages.expired
                ? '游标已过期或记录冲突，请刷新列表重新核对。'
                : '未能加载下一页，可稍后重试。'}
              已保留核对过的记录。
            </p>
          )}
        </div>
      )}

      {index.isFetching && !loaded && (
        <p role="status" className="study-callout">
          正在读取研究任务…
        </p>
      )}
      {index.isError && (
        <p role="alert" className="study-callout" data-warn>
          {message(index.error)}
        </p>
      )}
      {matrixCount > 0 && (
        <p role="status" className="study-callout">
          有 {matrixCount} 条 research.v4
          历史记录。需更新客户端后核对矩阵进度和报告。
          {rows.length > 0 && '下方仅统计可查看的记录。'}
        </p>
      )}
      {loaded && (!matrixCount || rows.length > 0 || linked) && (
        <>
          <dl className="study-overview">
            {Object.entries(groups).map(([group, label]) => (
              <div key={group} data-group={group}>
                <dt>{label}</dt>
                <dd>{items.filter((item) => item.group === group).length}</dd>
              </div>
            ))}
          </dl>
          {items.length > 0 && (
            <div className="study-posture-bar" aria-hidden="true">
              {(Object.keys(groups) as (keyof typeof groups)[]).map((group) => {
                const count = items.filter(
                  (item) => item.group === group,
                ).length;
                return count > 0 ? (
                  <span
                    key={group}
                    data-group={group}
                    style={{ flexGrow: count }}
                  />
                ) : null;
              })}
            </div>
          )}
          <div className="study-layout">
            <aside
              id="study-task-list"
              className="study-list backtest-panel"
              aria-label="任务列表"
            >
              <div className="study-list-head">
                <label>
                  查找任务
                  <input
                    type="search"
                    value={filter}
                    autoComplete="off"
                    placeholder="任务标识或研究代号"
                    onChange={(e) => {
                      dismiss(true);
                      setSelected(undefined);
                      setFilter(e.target.value);
                    }}
                  />
                </label>
                {active && (
                  <a href="#study-detail-panel" className="study-mobile-jump">
                    跳至详情 ↓
                  </a>
                )}
              </div>
              <ul>
                {matching.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-current={item === active ? 'true' : undefined}
                      onClick={() => {
                        dismiss(true);
                        setSelected(item.id);
                      }}
                    >
                      <strong>{item.title}</strong>
                      <span data-group={item.group}>{item.label}</span>
                      <small>{item.summary}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </aside>
            {active && row ? (
              <article
                id="study-detail-panel"
                key={active.id}
                className="study-content backtest-panel"
                aria-label={row.kind === 'drive' ? '任务详情' : '计划详情'}
              >
                <div className="study-heading">
                  <h3>{active.title}</h3>
                  <div className="study-heading-badges">
                    <span className="study-pill" data-group={active.group}>
                      {active.label}
                    </span>
                    <a href="#study-task-list" className="study-mobile-jump">
                      返回列表 ↑
                    </a>
                  </div>
                </div>
                {row.context?.hypothesis && <p>{row.context.hypothesis}</p>}
                {(row.context?.study || row.context?.parent) && (
                  <nav className="study-buttons" aria-label="研究关联">
                    {row.context.study && (
                      <Link
                        to={replayHref(
                          '/strategies?' +
                            new URLSearchParams({
                              library: 'lab',
                              view: 'research',
                              study: row.context.study.id,
                              number: String(row.context.study.round),
                              plan_digest: row.plan.digest,
                            }),
                          searchParams.toString(),
                        )}
                      >
                        核对课题 {row.context.study.id} 第{' '}
                        {row.context.study.round} 轮 ↗
                      </Link>
                    )}
                    {row.context.parent && (
                      <Link
                        to={replayHref(
                          planHref(row.context.parent),
                          searchParams.toString(),
                        )}
                      >
                        回看上一份计划 ↗
                      </Link>
                    )}
                  </nav>
                )}
                {(active.expired || active.stale) && (
                  <p className="study-callout" data-warn>
                    {active.expired && '声明已过期，仅供历史核对。'}
                    {active.stale &&
                      '进度超过 5 分钟未更新，无法确认任务是否仍在运行。'}
                  </p>
                )}
                <StudyRuntimeReadings row={row} now={now} />
                {row.kind === 'drive' ? (
                  <DriveTaskDetails task={row} />
                ) : (
                  <HistoricalDetails
                    row={row}
                    currentLibrary={sources.data}
                    factors={factors}
                  />
                )}
              </article>
            ) : (
              <section className="study-content study-empty backtest-panel">
                <h3>
                  {linked
                    ? '关联记录'
                    : selected
                      ? '所选任务已不在列表中'
                      : rows.length
                        ? '没有匹配的任务'
                        : '暂无研究任务'}
                </h3>
                <p role="status">
                  {linked && pages.hasNext
                    ? '已加载的记录中没有匹配项。请继续加载更多任务。'
                    : directed
                      ? lost
                        ? '回链已失效，请从有权查看的资料或因子重新定位。'
                        : requested && sources.isPending
                          ? '正在核对同版研究卡…'
                          : requested && !card
                            ? '同版研究卡不可读或摘要已变化。不会替换为其他版本。'
                            : requested
                              ? '此研究卡尚无同版计划或报告。'
                              : '未找到同一修订的获准日线报告。'
                      : linkedPlan
                        ? digests.length === 1 &&
                          /^[0-9a-f]{64}$/.test(digests[0]) &&
                          urlRef === undefined
                          ? '未找到与链接相符的历史计划。计划需单独发布，本机模拟可能只交付研究轮次。可返回原轮次核对计算场所和证据。'
                          : '未找到与链接相符的历史计划。请核对代号、版本和摘要。'
                        : selected
                          ? '请重新选择要核对的任务。'
                          : rows.length
                            ? '清空查找条件，查看全部任务。'
                            : '收到 Google Drive 任务后，这里将显示补数与执行状态。'}
                </p>
                {(linked || selected || rows.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      dismiss(true);
                      setSelected(undefined);
                      setFilter('');
                    }}
                  >
                    查看全部任务
                  </button>
                )}
              </section>
            )}
          </div>
        </>
      )}
    </section>
  );
}
