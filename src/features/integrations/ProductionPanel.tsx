import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type {
  ProductionComponent,
  ProductionDetail,
  ProductionProduct,
  ProductionServiceState,
} from '../../api/generated/types.gen';
import type { WebIntegrationsAdapter } from '../../api/integrationsWeb';
import { UtcTime } from '../../components/OperationsStates';
import './production.css';

const components: Record<ProductionComponent, string> = {
  gateway: 'IB Gateway',
  terminal: 'Theta Terminal',
  drive: 'Google Drive',
  universe: '全市场名录',
  radar: '市场雷达',
  ibkr: 'IBKR 回补',
  theta: 'ThetaData 采集',
  options: '期权与指标',
  macro: '宏观与事件',
  archive: '历史归档',
  research: '研究任务',
};

const states: Record<ProductionServiceState, string> = {
  unconfigured: '待配置',
  waiting: '等待中',
  starting: '启动中',
  running: '运行中',
  recovering: '恢复中',
  attention: '需处理',
  retrying: '等待重试',
  disabled: '未启用',
};

const products: Record<ProductionProduct, string> = {
  ibkr: 'IBKR 行情',
  theta: '期权合约与指标',
  flow: '期权流',
  macro: '宏观与事件',
};

const count = new Intl.NumberFormat('zh-CN');
const size = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });

function storageSize(mib: number) {
  return mib < 1024
    ? count.format(mib) + ' MiB'
    : size.format(mib / 1024) + ' GiB';
}

function Snapshot({
  detail,
  stale,
}: {
  detail: ProductionDetail;
  stale: boolean;
}) {
  const { storage, coverage, services } = detail;
  return (
    <>
      <div className="production-summary">
        <div>
          名录标的<strong>{count.format(detail.symbols)}</strong>
        </div>
        <div>
          缓存用量 / 预算
          <strong>
            {storageSize(storage.used_mib)} / {storageSize(storage.budget_mib)}
          </strong>
        </div>
        <div>
          磁盘可用 / 总容量
          <strong>
            {storageSize(storage.free_mib)} / {storageSize(storage.total_mib)}
          </strong>
        </div>
      </div>
      <dl className="production-services">
        {services.map(({ component, state }) => (
          <div key={component}>
            <dt>{components[component]}</dt>
            <dd data-state={stale ? 'stale' : state}>{states[state]}</dd>
          </div>
        ))}
      </dl>
      {coverage.length ? (
        <div
          className="production-scroll"
          tabIndex={0}
          role="region"
          aria-label="历史数据覆盖"
        >
          <table>
            <caption>历史数据覆盖</caption>
            <thead>
              <tr>
                <th scope="col">产品</th>
                <th scope="col">首日 – 末日</th>
                <th scope="col">已完成</th>
                <th scope="col">待处理</th>
                <th scope="col">缺口</th>
                <th scope="col">受限</th>
                <th scope="col">已归档</th>
              </tr>
            </thead>
            <tbody>
              {coverage.map((row) => (
                <tr key={row.product}>
                  <th scope="row">{products[row.product]}</th>
                  <td>
                    {row.first_day && row.last_day
                      ? row.first_day + ' – ' + row.last_day
                      : '暂无日期'}
                  </td>
                  <td>{count.format(row.completed)}</td>
                  <td>{count.format(row.pending)}</td>
                  <td className={row.gaps ? 'operations-feedback' : undefined}>
                    {count.format(row.gaps)}
                  </td>
                  <td
                    className={row.blocked ? 'operations-feedback' : undefined}
                  >
                    {count.format(row.blocked)}
                  </td>
                  <td>{count.format(row.archived)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="operations-source">
          尚无历史数据统计。完成账户和数据许可配置后，采集与回补会自动启动。
        </p>
      )}
    </>
  );
}

export function ProductionPanel({
  adapter,
}: {
  adapter: WebIntegrationsAdapter;
}) {
  const snapshot = useQuery({
    queryKey: ['u4', 'web', 'production'],
    queryFn: ({ signal }) => adapter.production(signal),
    refetchInterval: 30_000,
    retry: false,
    gcTime: 0,
  });
  const data = snapshot.data;
  if (data?.state === 'unmanaged' || snapshot.isPending) return null;
  const stale = data?.state === 'stale';
  return (
    <section
      className="operations-card production-panel"
      aria-labelledby="production-heading"
    >
      <header>
        <h2 id="production-heading">生产机</h2>
        {data?.observed_at && (
          <span className="operations-source">
            上次更新 <UtcTime value={data.observed_at} />
          </span>
        )}
        <button
          type="button"
          disabled={snapshot.isFetching}
          onClick={() => void snapshot.refetch()}
        >
          刷新状态
        </button>
      </header>
      {snapshot.isError ? (
        <p role="alert">暂时无法读取生产机状态，请稍后刷新。</p>
      ) : data?.state === 'invalid' ? (
        <p role="alert">生产机状态校验失败，请检查配置服务和目录权限。</p>
      ) : data?.state === 'unconfigured' ? (
        <p>等待生产机初始化。请先配置账户、数据许可和历史存储。</p>
      ) : (
        data?.detail && (
          <>
            {stale && (
              <p role="alert" className="operations-feedback">
                状态已过期。以下为上次记录，不能据此判断服务是否在线。
              </p>
            )}
            <Snapshot detail={data.detail} stale={stale} />
          </>
        )
      )}
      {data && !snapshot.isError && (
        <>
          <div className="operations-actions">
            <a
              href="http://127.0.0.1:8091/"
              target="_blank"
              rel="noopener noreferrer"
            >
              打开本机配置
            </a>
            <Link to="/market/radar">查看市场雷达</Link>
            <Link to="/strategies?library=studies">研究计划与结果</Link>
          </div>
          <p className="operations-source">
            账户、存储和恢复由生产机管理。远程访问请先通过 SSH 将本机 8091
            端口转发至生产机的 127.0.0.1:8091。
          </p>
        </>
      )}
    </section>
  );
}
