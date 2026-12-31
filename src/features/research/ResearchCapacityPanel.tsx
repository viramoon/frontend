import { ActivePlanBindings } from './ActivePlanBindings';
import { meterPercent } from '../../domain/research/readings';
import { useViewportTiers } from '../../hooks/useViewportTiers';
import { useQuery } from '@tanstack/react-query';
import { useSnapshotExpired } from '../../hooks/useSnapshotExpired';
import { requestStatus } from '../../api/adminWeb';
import { readResearchCapacity } from '../../api/researchLineageWeb';
import { UtcTime } from '../../components/OperationsStates';
import {
  capacityStateLabels,
  dispatcherStatusLabels,
  nodeStateLabels,
  verificationModeLabels,
} from '../../domain/research/lineage';

export function ResearchCapacityPanel() {
  const viewport = useViewportTiers();
  const query = useQuery({
    queryKey: ['research', 'web', 'capacity'],
    queryFn: ({ signal }) => readResearchCapacity(signal),
    gcTime: 0,
    retry: false,
  });
  const status = requestStatus(query.error);
  const denied = status === 401 || status === 403;
  const data =
    query.isSuccess && query.isFetchedAfterMount ? query.data : undefined;
  const sessionPct = data
    ? meterPercent(
        data.dispatcher.activeColabSessions,
        data.dispatcher.maxColabSessions,
      )
    : null;
  // Use the observation time, not the time this tab last requested the snapshot.
  const observed = Date.parse(data?.observedAt ?? '');
  const validTime =
    Number.isFinite(observed) && observed <= query.dataUpdatedAt + 5000;
  const expired = useSnapshotExpired(validTime ? observed : undefined, 300_001);
  const stale =
    data?.state === 'stale' ||
    (data?.state === 'current' &&
      (expired || query.dataUpdatedAt - observed > 300_000));
  const historical = stale || !validTime;
  const snapshotState = stale ? 'stale' : data?.state;
  const unavailable = stale ? '状态已过期' : '时效未知';

  return (
    <section
      {...viewport}
      className="study-block backtest-panel study-capacity-panel"
      aria-label="Colab 与研究节点算力"
    >
      <div className="study-heading">
        <h3>Colab GPU 配额与 24h 研究节点算力</h3>
        <button
          type="button"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {query.isFetching ? '读取中…' : '刷新算力'}
        </button>
      </div>
      {query.isPending && <p role="status">正在读取算力与节点状态…</p>}
      {query.isError && (
        <p role="alert" className="study-callout" data-warn>
          {denied
            ? '当前会话无权读取研究算力与节点状态。'
            : '算力与研究节点状态读取失败，请稍后刷新。'}
        </p>
      )}
      {data && (
        <>
          <p className="study-small">
            快照状态：
            <strong>
              {snapshotState === 'current' && !validTime
                ? unavailable
                : (capacityStateLabels[snapshotState ?? ''] ?? '未知')}
            </strong>
            {validTime && data.observedAt && (
              <>
                {' · 观测时间 '}
                <UtcTime value={data.observedAt} />
              </>
            )}
          </p>
          <p className="study-small">
            研究页读取算力快照，生产机页读取主机摘要。Colab 实时库存未知。
          </p>
          {data.state === 'unconfigured' ? (
            <p role="status">
              研究端暂无算力快照，无法判断主机是否已配置调度器或研究节点。
            </p>
          ) : data.state !== 'current' && data.state !== 'stale' ? (
            <p role="alert" className="study-callout" data-warn>
              算力状态文件校验失败，请检查研究调度器权限与心跳回执。
            </p>
          ) : (
            <>
              {historical && (
                <p role="alert" className="study-callout" data-warn>
                  {stale ? '算力快照已过期' : '观测时间缺失或异常'}
                  ，以下仅为上次记录。当前额度、会话和节点状态待核对。
                </p>
              )}
              {data.dispatcher.status === 'unconfigured' ? (
                <p role="status">
                  调度器未配置或未提供快照，请单独核对研究节点。
                </p>
              ) : (
                <dl className="study-values">
                  <div>
                    <dt>Colab 调度器状态</dt>
                    <dd
                      data-state={historical ? 'stale' : data.dispatcher.status}
                    >
                      {historical
                        ? unavailable
                        : (dispatcherStatusLabels[data.dispatcher.status] ??
                          data.dispatcher.status)}
                    </dd>
                  </div>
                  <div>
                    <dt>Colab 活跃 / 上限会话</dt>
                    <dd>
                      {data.dispatcher.activeColabSessions} /{' '}
                      {data.dispatcher.maxColabSessions}
                      {sessionPct !== null && (
                        <div
                          className="study-meter-track"
                          aria-hidden="true"
                          style={{ marginTop: '0.35rem' }}
                        >
                          <span
                            data-tone={
                              data.dispatcher.activeColabSessions >=
                              data.dispatcher.maxColabSessions
                                ? 'warn'
                                : 'accent'
                            }
                            style={{
                              width: `${sessionPct}%`,
                            }}
                          />
                        </div>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>剩余日算力额度（CU）</dt>
                    <dd>
                      <code>
                        {data.dispatcher.remainingDailyCu ?? '未提供'}
                      </code>
                      {data.dispatcher.lowCuAlert && '（低额度预警）'}
                    </dd>
                  </div>
                  <div>
                    <dt>
                      {historical
                        ? '上次记录的 GPU 档位'
                        : '策略允许申请的 GPU 档位'}
                    </dt>
                    <dd>
                      {data.dispatcher.availableTiers.length
                        ? data.dispatcher.availableTiers.join(' / ')
                        : '未列出可申请档位'}
                    </dd>
                  </div>
                  <div>
                    <dt>孤儿会话回收</dt>
                    <dd>
                      累计 {data.dispatcher.reapedOrphans} 个
                      {data.dispatcher.lastOrphanReapAt && (
                        <>
                          {' · '}
                          <UtcTime value={data.dispatcher.lastOrphanReapAt} />
                        </>
                      )}
                    </dd>
                  </div>
                </dl>
              )}
              <dl className="study-values">
                <div>
                  <dt>
                    {historical ? '上次记录的在线节点' : '在线 24h 研究节点'}
                  </dt>
                  <dd>{data.dispatcher.onlineResearchNodes} 台</dd>
                </div>
              </dl>
              {!historical && !!data.dispatcher.activePlans?.length && (
                <ActivePlanBindings
                  key={query.dataUpdatedAt}
                  rows={data.dispatcher.activePlans}
                  label="Colab 活跃计划"
                  validUntil={observed + 300000}
                />
              )}
              <h4>24h 研究节点明细（{data.nodes.length} 台）</h4>
              {data.nodes.length === 0 ? (
                <p className="study-small">快照未附节点明细。</p>
              ) : (
                <ul className="study-sessions study-node-grid">
                  {data.nodes.map((node) => {
                    const vramFreePct =
                      node.freeVramMb === null
                        ? null
                        : meterPercent(node.freeVramMb, node.vramMb);
                    const effectiveState = historical ? 'stale' : node.state;
                    return (
                      <li
                        key={node.nodeId}
                        className="study-node-card"
                        data-node-state={effectiveState}
                        data-gpu-tier={node.gpuTier}
                      >
                        <div className="study-node-head">
                          <code>{node.nodeId}</code>
                          <strong
                            className="study-node-state-pill"
                            data-node-state={effectiveState}
                          >
                            {historical
                              ? unavailable
                              : (nodeStateLabels[node.state] ?? node.state)}
                          </strong>
                        </div>
                        <div className="study-node-spec">
                          {node.gpuTier}
                          {node.gpuModel ? `（${node.gpuModel}）` : ''} · 显存{' '}
                          {node.freeVramMb !== null
                            ? `${node.freeVramMb} / ${node.vramMb} MiB ${historical ? '当时可用' : '可用'}`
                            : `${node.vramMb} MiB`}
                          {node.cudaVersion
                            ? ` · CUDA ${node.cudaVersion}`
                            : ''}
                          {vramFreePct !== null && (
                            <div
                              className="study-meter-track study-node-vram"
                              aria-hidden="true"
                            >
                              <span
                                data-tone={vramFreePct < 20n ? 'warn' : 'good'}
                                style={{ width: `${vramFreePct}%` }}
                              />
                            </div>
                          )}
                        </div>
                        <div className="study-node-meta">
                          {verificationModeLabels[node.verificationMode] ??
                            node.verificationMode}{' '}
                          · 核验于 <UtcTime value={node.verifiedAt} />
                          {node.expiresAt && (
                            <>
                              {' · 授权至 '}
                              <UtcTime value={node.expiresAt} />
                            </>
                          )}
                        </div>
                        {!historical &&
                          !!node.activePlans?.length &&
                          node.expiresAt && (
                            <ActivePlanBindings
                              key={query.dataUpdatedAt}
                              rows={node.activePlans}
                              label={node.nodeId + ' 活跃计划'}
                              validUntil={Math.min(
                                observed + 300000,
                                Date.parse(node.verifiedAt) + 300000,
                                Date.parse(node.expiresAt),
                              )}
                            />
                          )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
