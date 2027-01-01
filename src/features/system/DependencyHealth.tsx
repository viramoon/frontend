import { useQuery } from '@tanstack/react-query';
import { dependencyNames, readDependencies } from '../../api/dependenciesWeb';
import type { ConnectionCheck } from '../../api/generated/types.gen';
import { UtcTime } from '../../components/OperationsStates';
import './dependencyHealth.css';

const states = {
  unconfigured: '未配置',
  reachable: '可达',
  slow: '延迟偏高',
  http_error: '接口异常',
  unreachable: '连接失败',
  timeout: '连接超时',
} satisfies Record<ConnectionCheck['state'], string>;

function ConnectionRow({ check }: { check: ConnectionCheck }) {
  const { dependency, method, state, http_status, latency_ms } = check;
  return (
    <li className="connection-row" data-state={state}>
      <strong>{dependencyNames[dependency]}</strong>
      <span className="connection-method">
        {method === 'tcp'
          ? 'TCP 握手'
          : method === 'http'
            ? `HTTP ${http_status ?? ''}`
            : '—'}
      </span>
      <span className="connection-result">{states[state]}</span>
      <span className="connection-time">
        {latency_ms == null ? '—' : `${latency_ms} ms`}
        {latency_ms != null && (
          <i className="connection-latency-bar" aria-hidden="true">
            <span
              data-tone={latency_ms >= 500 ? 'warn' : 'ok'}
              style={{
                width: `${Math.max(0, Math.min(100, Math.round((latency_ms / 500) * 100)))}%`,
              }}
            />
          </i>
        )}
      </span>
    </li>
  );
}

export function DependencyHealth() {
  const query = useQuery({
    queryKey: ['u4', 'web', 'dependencies'],
    queryFn: ({ signal }) => readDependencies(signal),
    refetchInterval: 30_000,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  return (
    <section
      className="operations-card operations-section connection-panel"
      aria-labelledby="connections-title"
    >
      <div className="connection-header">
        <h2 id="connections-title">外部依赖连接</h2>
        <button
          type="button"
          className="refresh"
          disabled={query.isFetching || query.isPaused}
          onClick={() => void query.refetch()}
        >
          {query.isFetching ? '检查中…' : '刷新连接状态'}
        </button>
      </div>
      {query.isPaused || query.isError ? (
        <p role="alert">
          {query.isPaused
            ? '网络离线，连接检查已暂停。'
            : '暂时无法读取连接状态，请稍后刷新。'}
        </p>
      ) : query.isPending ? (
        <p role="status">正在检查外部依赖…</p>
      ) : (
        <>
          <p className="operations-source">
            最近检查 <UtcTime value={query.data.checked_at} /> · 每 30 秒刷新
          </p>
          <ul className="connection-list" aria-label="连接检查结果">
            {query.data.checks.map((check) => (
              <ConnectionRow key={check.dependency} check={check} />
            ))}
          </ul>
          <p className="operations-source">
            从 web 服务器测量 TCP 握手或 HTTP 响应头耗时。达到 500 ms
            标为延迟偏高。连接可达不代表行情实时、账户已登录或备份成功。
          </p>
        </>
      )}
    </section>
  );
}
