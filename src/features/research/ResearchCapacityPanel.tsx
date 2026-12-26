import { useQuery } from '@tanstack/react-query';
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
  const query = useQuery({
    queryKey: ['research', 'web', 'capacity'],
    queryFn: ({ signal }) => readResearchCapacity(signal),
    gcTime: 0,
    retry: false,
  });
  const status = requestStatus(query.error);
  const denied = status === 401 || status === 403;
  const data = query.data;
  const stale = data?.state === 'stale';

  return (
    <section
      className="study-block backtest-panel"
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
            <strong>{capacityStateLabels[data.state] ?? data.state}</strong>
            {data.observedAt && (
              <>
                {' · 观测时间 '}
                <UtcTime value={data.observedAt} />
              </>
            )}
          </p>
          {stale && (
            <p role="alert" className="study-callout" data-warn>
              算力快照已过期，以下为上次观测记录，节点在线状态已降级为待确认。
            </p>
          )}
          {data.state === 'unconfigured' ? (
            <p role="status">
              尚未配置 Colab 调度器或 24h
              研究节点。请先在主机配置服务登记算力池。
            </p>
          ) : data.state === 'invalid' ? (
            <p role="alert" className="study-callout" data-warn>
              算力状态文件校验失败，请检查研究调度器权限与心跳回执。
            </p>
          ) : (
            <>
              <dl className="study-values">
                <div>
                  <dt>Colab 调度器状态</dt>
                  <dd data-state={stale ? 'stale' : data.dispatcher.status}>
                    {stale
                      ? '状态已过期'
                      : (dispatcherStatusLabels[data.dispatcher.status] ??
                        data.dispatcher.status)}
                  </dd>
                </div>
                <div>
                  <dt>Colab 活跃 / 上限会话</dt>
                  <dd>
                    {data.dispatcher.activeColabSessions} /{' '}
                    {data.dispatcher.maxColabSessions}
                  </dd>
                </div>
                <div>
                  <dt>剩余日算力额度（CU）</dt>
                  <dd>
                    <code>{data.dispatcher.remainingDailyCu ?? '未提供'}</code>
                    {data.dispatcher.lowCuAlert && '（低额度预警）'}
                  </dd>
                </div>
                <div>
                  <dt>可用 GPU 档位</dt>
                  <dd>
                    {data.dispatcher.availableTiers.length
                      ? data.dispatcher.availableTiers.join(' / ')
                      : '无可用 GPU 档位'}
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
                <div>
                  <dt>在线 24h 研究节点</dt>
                  <dd>{data.dispatcher.onlineResearchNodes} 台</dd>
                </div>
              </dl>
              <h4>24h 研究节点明细（{data.nodes.length} 台）</h4>
              {data.nodes.length === 0 ? (
                <p className="study-small">当前没有已登记的 24h 研究节点。</p>
              ) : (
                <ul className="study-sessions">
                  {data.nodes.map((node) => (
                    <li key={node.nodeId}>
                      <div>
                        <code>{node.nodeId}</code> ·{' '}
                        <strong>
                          {stale
                            ? '状态已过期'
                            : (nodeStateLabels[node.state] ?? node.state)}
                        </strong>
                      </div>
                      <div>
                        {node.gpuTier}
                        {node.gpuModel ? `（${node.gpuModel}）` : ''} · 显存{' '}
                        {node.freeVramMb !== null
                          ? `${node.freeVramMb} / ${node.vramMb} MiB 可用`
                          : `${node.vramMb} MiB`}
                        {node.cudaVersion ? ` · CUDA ${node.cudaVersion}` : ''}
                      </div>
                      <div>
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
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
