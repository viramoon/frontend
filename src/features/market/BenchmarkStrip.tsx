import {
  benchmarkSymbols,
  type Benchmark,
  type BenchmarkReading,
} from '../../domain/market/benchmarkData';
import './benchmark-strip.css';

const states: Record<BenchmarkReading['status'], string> = {
  loading: '读取中',
  unconnected: '未接入',
  empty: '暂无读数',
  unavailable: '暂不可用',
  unknown: '时效未知',
  ready: '已更新',
  stale: '数据陈旧',
};

export function BenchmarkStrip({
  read,
}: {
  read(symbol: Benchmark): BenchmarkReading;
}) {
  return (
    <section className="benchmark-strip" aria-label="宏观基准">
      <ul
        className="benchmark-strip-list"
        tabIndex={0}
        aria-label="基准行情，可横向滚动"
      >
        {benchmarkSymbols.map((symbol) => {
          const { status, sample } = read(symbol);
          return (
            <li key={symbol} className="benchmark-tile">
              <div className="benchmark-tile-heading">
                <strong>{symbol}</strong>
                <span data-state={status}>
                  {sample?.delay
                    ? `延迟 ${sample.delay}`
                    : sample?.replay && status === 'ready'
                      ? '合成回放'
                      : states[status]}
                  {sample?.delay && status === 'stale' ? ' · 数据陈旧' : ''}
                </span>
              </div>
              {sample ? (
                <>
                  <div
                    className="benchmark-price"
                    aria-label={`最新价 ${sample.price} ${sample.currency}`}
                  >
                    {sample.price} <small>{sample.currency}</small>
                  </div>
                  <div className="benchmark-change" title={sample.changeBasis}>
                    {sample.change === undefined
                      ? '涨跌暂无'
                      : `${sample.change} · ${sample.changeBasis ?? '涨跌'}`}
                  </div>
                  <div className="benchmark-source" title={sample.instrument}>
                    {sample.source} ·{' '}
                    <time dateTime={sample.asOf}>
                      {sample.asOf.replace('T', ' ').replace(/Z$/, ' UTC')}
                    </time>
                  </div>
                </>
              ) : (
                <div className="benchmark-source">价格和涨跌暂无</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
