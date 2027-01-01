import type { DecisionSignalsReading } from '../domain/decisionSignals';
import {
  decimalBarPercent,
  decimalSign,
  maxDecimalMagnitude,
} from '../domain/decimal';
import { SymbolBadge } from './SymbolBadge';

export type DecisionSignalsDrawerProps = {
  available: boolean;
  replay: boolean;
  open: boolean;
  granted: boolean;
  checkingAccess: boolean;
  loading: boolean;
  errorMessage: string | null;
  reading: DecisionSignalsReading | null;
  cursorDepth: number;
  limit: number;
  onToggle: (next: boolean) => void;
  onSetLimit: (limit: number) => void;
  onNextPage: (cursor: string) => void;
  onResetFirstPage: () => void;
  onRefresh: () => void;
};

function formatSignalNanos(rawNanos: string): string {
  if (!/^[0-9]+$/.test(rawNanos)) return rawNanos;
  try {
    const ms = Number(BigInt(rawNanos) / 1_000_000n);
    if (Number.isSafeInteger(ms) && ms >= 0) {
      return `${new Date(ms).toISOString().replace('T', ' ').replace('Z', ' UTC')} (${rawNanos} ns)`;
    }
  } catch {
    // Keep raw nanosecond text untouched.
  }
  return `${rawNanos} ns`;
}

export function DecisionSignalsDrawer({
  available,
  replay,
  open,
  granted,
  checkingAccess,
  loading,
  errorMessage,
  reading,
  cursorDepth,
  limit,
  onToggle,
  onSetLimit,
  onNextPage,
  onResetFirstPage,
  onRefresh,
}: DecisionSignalsDrawerProps) {
  if (!available || replay) return null;

  return (
    <section
      className="backtest-panel lineage-shell decision-signals-drawer"
      aria-label="策略决策信号流水"
    >
      <div className="lineage-header">
        <div>
          <h3>决策信号流水</h3>
          <p className="job-note">
            策略 → 审批决策信号 →
            子账户委托/归因观察链路（只读流水，记录存在不代表实时委托模式已开启）。
          </p>
        </div>
        <div className="backtest-actions">
          {open && granted && (
            <button
              type="button"
              className="quiet-button"
              disabled={loading}
              onClick={onRefresh}
            >
              {loading ? '刷新中…' : '刷新信号'}
            </button>
          )}
          <button
            type="button"
            aria-expanded={open}
            onClick={() => onToggle(!open)}
          >
            {open ? '收起决策信号流水' : '展开决策信号流水'}
          </button>
        </div>
      </div>

      {open && (
        <div className="research-stack">
          {checkingAccess ? (
            <p role="status">正在核对管理员会话权限…</p>
          ) : !granted ? (
            <p role="status">
              读取审批决策信号流水需要已登录的 Web
              管理员会话。请通过右上角会话胶囊核对或开启管理员会话。
            </p>
          ) : errorMessage ? (
            <div className="job-message" role="alert">
              <p>决策信号流水读取失败：{errorMessage}</p>
              <button type="button" onClick={onRefresh}>
                重试
              </button>
            </div>
          ) : !reading && loading ? (
            <p role="status">正在读取已发布决策信号…</p>
          ) : reading?.state === 'unpublished' ? (
            <p role="status" className="job-note">
              当前尚未发布审批决策信号包（decision_not_published）。
            </p>
          ) : reading?.state === 'cursor_expired' ? (
            <div className="job-message" role="alert">
              <p>{reading.message}</p>
              <button type="button" onClick={onResetFirstPage}>
                回到首页
              </button>
            </div>
          ) : reading?.state === 'published' ? (
            <>
              <div className="lineage-toolbar">
                <span>
                  发布计划摘要：
                  <code title={reading.page.planSha256}>
                    {reading.page.planSha256}
                  </code>
                </span>
                <span>契约版本：v{reading.page.schemaVersion}</span>
                <span className="status-pill">
                  许可：{reading.page.access.license}
                </span>
                <span className="status-pill">
                  本地记录：
                  {reading.page.access.recordLocal ? '允许' : '禁止'} ·
                  非展示衍生：
                  {reading.page.access.deriveNonDisplay ? '允许' : '禁止'} ·
                  再分发：
                  {reading.page.access.redistribute ? '允许' : '禁止'}
                </span>
                <label>
                  每页条数{' '}
                  <select
                    aria-label="信号每页条数"
                    value={String(limit)}
                    onChange={(event) =>
                      onSetLimit(Number(event.currentTarget.value))
                    }
                  >
                    <option value="10">10</option>
                    <option value="20">20</option>
                    <option value="50">50</option>
                    <option value="100">100</option>
                  </select>
                </label>
              </div>

              {reading.page.items.length === 0 ? (
                <p role="status" className="job-note">
                  当前已发布决策计划暂无信号条目。
                </p>
              ) : (
                (() => {
                  const peakShares = maxDecimalMagnitude(
                    reading.page.items.map((item) => item.targetShares),
                  );
                  let longCount = 0;
                  let shortCount = 0;
                  let flatCount = 0;
                  for (const item of reading.page.items) {
                    const s = decimalSign(item.targetShares);
                    if (s === null || s === 0) flatCount++;
                    else if (s > 0) longCount++;
                    else shortCount++;
                  }
                  const renderTargetShares = (targetShares: string) => {
                    const s = decimalSign(targetShares);
                    const tone =
                      s === null || s === 0 ? 'flat' : s > 0 ? 'long' : 'short';
                    const pct = decimalBarPercent(targetShares, peakShares);
                    return (
                      <div className="decision-share-cell" data-tone={tone}>
                        <code>{targetShares}</code>
                        {pct > 0 && (
                          <span
                            className="decision-share-bar"
                            aria-hidden="true"
                          >
                            <i data-tone={tone} style={{ width: `${pct}%` }} />
                          </span>
                        )}
                      </div>
                    );
                  };
                  return (
                    <>
                      <div
                        className="decision-signals-digest"
                        aria-hidden="true"
                      >
                        <span>本页 {reading.page.items.length} 条</span>
                        <span data-tone="long">多头目标 {longCount}</span>
                        <span data-tone="short">空头目标 {shortCount}</span>
                        <span data-tone="flat">平仓归零 {flatCount}</span>
                      </div>
                      <div className="result-table-wrap">
                        <table
                          className="result-table"
                          aria-label="已发布决策信号表"
                        >
                          <thead>
                            <tr>
                              <th>信号类别</th>
                              <th>标的</th>
                              <th>目标股数 (target_shares)</th>
                              <th>信号纳秒时点</th>
                              <th>配方 / 来源通道</th>
                              <th>回放偏移 / 序号</th>
                            </tr>
                          </thead>
                          <tbody>
                            {reading.page.items.map((entry, idx) =>
                              entry.kind === 'strategy_bundle' ? (
                                <tr
                                  key={`bundle-${entry.instrumentId}-${entry.signalTs}-${entry.replayOffset}-${idx}`}
                                >
                                  <td>
                                    <code>strategy_bundle</code>
                                  </td>
                                  <td>
                                    <SymbolBadge
                                      instrument={entry.instrumentId}
                                    />
                                  </td>
                                  <td>
                                    {renderTargetShares(entry.targetShares)}
                                  </td>
                                  <td>
                                    <code>
                                      {formatSignalNanos(entry.signalTs)}
                                    </code>
                                  </td>
                                  <td>
                                    {entry.session} ·{' '}
                                    <code>{entry.recipe}</code>
                                    {entry.reason ? ` · ${entry.reason}` : ''}
                                  </td>
                                  <td>
                                    <code>offset={entry.replayOffset}</code>
                                  </td>
                                </tr>
                              ) : (
                                <tr
                                  key={`sma-${entry.cursor}-${entry.seq}-${idx}`}
                                >
                                  <td>
                                    <code>sma_crossover</code>
                                  </td>
                                  <td>
                                    <SymbolBadge
                                      instrument={entry.instrumentId}
                                    />
                                  </td>
                                  <td>
                                    {renderTargetShares(entry.targetShares)}
                                  </td>
                                  <td>
                                    <code>
                                      {formatSignalNanos(entry.decisionTs)}
                                    </code>
                                    <div className="job-note">
                                      交易所: <code>{entry.exchangeTs} ns</code>{' '}
                                      · 首达:{' '}
                                      <code>{entry.firstAvailableTs} ns</code>
                                    </div>
                                  </td>
                                  <td>
                                    <code>
                                      {entry.source}/{entry.product}/
                                      {entry.channel}
                                    </code>{' '}
                                    · 许可 <code>{entry.license}</code>
                                  </td>
                                  <td>
                                    <code>
                                      epoch={entry.epoch} seq={entry.seq}{' '}
                                      offset=
                                      {entry.replayOffset}
                                    </code>
                                  </td>
                                </tr>
                              ),
                            )}
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                })()
              )}

              {(cursorDepth > 0 || reading.page.nextCursor !== null) && (
                <div className="backtest-actions">
                  {cursorDepth > 0 && (
                    <button type="button" onClick={onResetFirstPage}>
                      回到首页
                    </button>
                  )}
                  {reading.page.nextCursor !== null && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        if (reading.page.nextCursor) {
                          onNextPage(reading.page.nextCursor);
                        }
                      }}
                    >
                      下一页信号
                    </button>
                  )}
                </div>
              )}
            </>
          ) : null}
        </div>
      )}
    </section>
  );
}
