import { useQuery } from '@tanstack/react-query';
import { useId, useState, type CSSProperties } from 'react';
import { WebRequestError } from '../../api';
import { SymbolBadge } from '../../components/SymbolBadge';
import { displayDataTime } from '../../components/TerminalStates';
import { useSymbolActions } from '../../components/symbolActions';
import {
  decimalAdd,
  decimalBarPercent,
  fixedDecimal,
  fixedText,
  maxDecimalMagnitude,
  zeroDecimal,
} from '../../domain/decimal';
import { watchlistLimit } from '../../domain/market/watchlist';
import { OperationError } from '../../domain/operations';
import {
  researchNetworkMode,
  type ResearchAdapter,
  type Strategy,
  type StrategyCandidate,
} from '../../domain/research/adapter';

const freshnessText = {
  current: '已发布',
  stale: '候选池数据陈旧',
  unknown: '候选池数据时效未知',
};

async function strategyWatchlistId(strategyId: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(strategyId),
  );
  const hash = Array.from(new Uint8Array(digest).slice(0, 24), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return `strategy-${hash}`;
}

function SyncCandidates({
  strategy,
  candidates,
}: {
  strategy: Strategy;
  candidates: readonly StrategyCandidate[];
}) {
  const { available, syncWatchlist } = useSymbolActions();
  const [sync, setSync] = useState<
    'idle' | 'saving' | 'saved' | 'denied' | 'error'
  >('idle');
  const [notice, setNotice] = useState<string>();
  const instruments = [
    ...new Set(candidates.map(({ instrument }) => instrument)),
  ];
  const label = `策略 · ${strategy.title}`;

  async function saveCandidates() {
    setSync('saving');
    try {
      const message = await syncWatchlist({
        id: await strategyWatchlistId(strategy.id),
        label,
        instrumentIds: instruments,
      });
      setNotice(message || undefined);
      setSync('saved');
    } catch (error) {
      setSync(
        error instanceof OperationError && error.code === 'forbidden'
          ? 'denied'
          : 'error',
      );
    }
  }

  return (
    <div className="backtest-actions">
      <button
        type="button"
        className="refresh"
        disabled={
          !available || sync === 'saving' || instruments.length > watchlistLimit
        }
        onClick={() => void saveCandidates()}
      >
        同步为自选分组
      </button>
      {instruments.length > watchlistLimit && (
        <p className="job-note">
          候选池超过自选分组的 {watchlistLimit} 个标的上限。
        </p>
      )}
      <div role="status">
        {sync === 'saving' && '正在同步自选…'}
        {sync === 'saved' && (notice || `已同步至 ${label}。`)}
      </div>
      {sync === 'error' && (
        <p role="alert">未能确认自选分组同步，请核对分组后重试。</p>
      )}
      {sync === 'denied' && <p role="alert">当前会话无权同步自选分组。</p>}
    </div>
  );
}

function CandidatesRead({
  read,
  source,
  strategy,
}: {
  read: NonNullable<ResearchAdapter['latestCandidates']>;
  source: ResearchAdapter['source'];
  strategy: Strategy;
}) {
  const { id, version } = strategy;
  const result = useQuery({
    queryKey: ['research', source, 'strategy-candidates', id, version],
    networkMode: researchNetworkMode(source),
    gcTime: source === 'web' ? 0 : undefined,
    queryFn: ({ signal }) => read({ id, version }, signal),
  });

  if (result.isPending) return <p role="status">正在读取策略候选池…</p>;
  if (result.isError) {
    const { error } = result;
    const denied =
      (error instanceof WebRequestError &&
        (error.status === 401 || error.status === 403)) ||
      (error instanceof OperationError && error.code === 'forbidden');
    if (denied) return <p role="alert">当前会话无权读取策略候选池。</p>;
    return (
      <div role="alert">
        <p>策略候选池读取失败。</p>
        <button type="button" onClick={() => void result.refetch()}>
          重新读取候选池
        </button>
      </div>
    );
  }
  if (result.data.state === 'unpublished')
    return <p className="job-note">此策略版本尚未发布候选池。</p>;

  const { asOf, candidates, freshness } = result.data;
  const entryCount = candidates.filter((c) => c.signal === 'entry').length;
  const holdCount = candidates.length - entryCount;
  const peakScore = maxDecimalMagnitude(candidates.map((c) => c.score));
  const peakWeight = maxDecimalMagnitude(candidates.map((c) => c.targetWeight));
  let sumWeight = zeroDecimal;
  let hasAnyWeight = false;
  for (const c of candidates) {
    if (c.targetWeight !== null) {
      const parsed = fixedDecimal(c.targetWeight);
      if (parsed) {
        sumWeight = decimalAdd(sumWeight, parsed);
        hasAnyWeight = true;
      }
    }
  }
  return (
    <>
      <p className="job-note">
        {source === 'fixture' && '合成回放 · '}
        {freshnessText[freshness]} ·{' '}
        <time dateTime={asOf}>{displayDataTime(asOf)}</time>
      </p>
      {candidates.length ? (
        <>
          <div className="candidate-posture-strip" aria-hidden="true">
            <span data-signal="entry">新入选 {entryCount}</span>
            <span data-signal="hold">续持有 {holdCount}</span>
            {hasAnyWeight && <span>权重小计 {fixedText(sumWeight)}</span>}
          </div>
          <div className="result-table-wrap">
            <table className="result-table" aria-label="入选与持有标的">
              <thead>
                <tr>
                  <th scope="col">标的</th>
                  <th scope="col">信号</th>
                  <th scope="col">信号得分</th>
                  <th scope="col">目标权重（比例）</th>
                </tr>
              </thead>
              <tbody>
                {candidates.map(
                  ({ instrument, signal, score, targetWeight }) => {
                    const scorePct = decimalBarPercent(score, peakScore);
                    const weightPct = decimalBarPercent(
                      targetWeight,
                      peakWeight,
                    );
                    return (
                      <tr key={instrument}>
                        <th scope="row">
                          <SymbolBadge
                            instrument={instrument}
                            replay={source === 'fixture' || undefined}
                          />
                        </th>
                        <td>{signal === 'entry' ? '入选' : '持有'}</td>
                        <td
                          data-score-bar={scorePct > 0 ? 'true' : undefined}
                          style={
                            scorePct > 0
                              ? ({
                                  '--bar-pct': `${scorePct}%`,
                                } as CSSProperties)
                              : undefined
                          }
                        >
                          {score ?? '不可用'}
                        </td>
                        <td
                          data-weight-bar={weightPct > 0 ? 'true' : undefined}
                          style={
                            weightPct > 0
                              ? ({
                                  '--bar-pct': `${weightPct}%`,
                                } as CSSProperties)
                              : undefined
                          }
                        >
                          {targetWeight ?? '不可用'}
                        </td>
                      </tr>
                    );
                  },
                )}
              </tbody>
            </table>
          </div>
          <SyncCandidates strategy={strategy} candidates={candidates} />
        </>
      ) : (
        <p className="job-note">此截面没有入选或持有标的。</p>
      )}
    </>
  );
}

export function StrategyCandidates({
  adapter,
  strategy,
}: {
  adapter: ResearchAdapter;
  strategy: Strategy;
}) {
  const heading = useId();
  const read = adapter.latestCandidates;
  return (
    <section
      className="backtest-panel research-stack"
      aria-labelledby={heading}
    >
      <h2 id={heading}>最新截面信号与候选池</h2>
      {strategy.kind === 'research_only' ? (
        <p className="job-note">此版本仅供历史研究，候选池不可用。</p>
      ) : read ? (
        <CandidatesRead
          read={read}
          source={adapter.source}
          strategy={strategy}
        />
      ) : (
        <p className="job-note">
          候选池不可用。当前接口未提供可关联到此策略版本的已发布信号。
        </p>
      )}
    </section>
  );
}
