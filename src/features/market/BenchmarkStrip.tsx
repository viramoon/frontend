import { decimalSign } from '../../domain/decimal';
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

function changeDirection(change: string | undefined): 'up' | 'down' | 'flat' {
  if (!change) return 'flat';
  const token = change.trim().split(/\s+/)[0] ?? '';
  const sign = decimalSign(token);
  return sign === 1 ? 'up' : sign === -1 ? 'down' : 'flat';
}

export function BenchmarkStrip({
  read,
  activeInstrument,
  canSelectInstrument,
  onSelectInstrument,
}: {
  read(symbol: Benchmark): BenchmarkReading;
  activeInstrument?: string;
  canSelectInstrument?: (instrument: string) => boolean;
  onSelectInstrument?: (instrument: string) => void;
}) {
  const entries = benchmarkSymbols.map((symbol) => {
    const { status, sample } = read(symbol);
    const instrument = sample?.instrument;
    const selectable = Boolean(
      instrument &&
        onSelectInstrument &&
        (!canSelectInstrument || canSelectInstrument(instrument)),
    );
    const active = Boolean(
      instrument && activeInstrument && activeInstrument === instrument,
    );
    const sign = changeDirection(sample?.change);
    return { symbol, status, sample, instrument, selectable, active, sign };
  });
  const hasSelectable = entries.some((entry) => entry.selectable);

  return (
    <section className="benchmark-strip" aria-label="宏观基准">
      <ul
        className="benchmark-strip-list"
        tabIndex={hasSelectable ? undefined : 0}
        aria-label="基准行情，可横向滚动"
      >
        {entries.map(
          ({
            symbol,
            status,
            sample,
            instrument,
            selectable,
            active,
            sign,
          }) => (
            <li
              key={symbol}
              className="benchmark-tile"
              data-interactive={selectable ? 'true' : undefined}
              data-active={active ? 'true' : undefined}
              data-sign={sign}
              tabIndex={selectable ? 0 : undefined}
              onClick={
                selectable && instrument
                  ? () => onSelectInstrument?.(instrument)
                  : undefined
              }
              onKeyDown={
                selectable && instrument
                  ? (event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onSelectInstrument?.(instrument);
                        return;
                      }
                      if (
                        event.key === 'ArrowRight' ||
                        event.key === 'ArrowLeft' ||
                        event.key === 'Home' ||
                        event.key === 'End'
                      ) {
                        const list = event.currentTarget.parentElement;
                        if (!list) return;
                        const items = Array.from(
                          list.querySelectorAll<HTMLLIElement>(
                            '.benchmark-tile[data-interactive="true"]',
                          ),
                        );
                        const idx = items.indexOf(event.currentTarget);
                        if (idx < 0 || items.length < 2) return;
                        event.preventDefault();
                        const nextIdx =
                          event.key === 'Home'
                            ? 0
                            : event.key === 'End'
                              ? items.length - 1
                              : event.key === 'ArrowRight'
                                ? (idx + 1) % items.length
                                : (idx - 1 + items.length) % items.length;
                        const target = items[nextIdx];
                        target?.focus();
                        target?.scrollIntoView?.({
                          block: 'nearest',
                          inline: 'nearest',
                        });
                      }
                    }
                  : undefined
              }
            >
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
                    role="group"
                    aria-label={`最新价 ${sample.price} ${sample.currency}`}
                  >
                    {sample.price} <small>{sample.currency}</small>
                  </div>
                  <div
                    className="benchmark-change"
                    data-sign={sign}
                    title={sample.changeBasis}
                  >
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
          ),
        )}
      </ul>
    </section>
  );
}
