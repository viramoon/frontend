import { useId } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { PortfolioSnapshot } from '../../api/generated/types.gen';
import { readPortfolio } from '../../api/portfolioWeb';
import { CausalLineageBar } from '../../components/CausalLineageBar';
import { SymbolBadge } from '../../components/SymbolBadge';
import { DataState, displayDataTime } from '../../components/TerminalStates';
import {
  decimalBarPercent,
  decimalSign,
  formatCurrency,
} from '../../domain/decimal';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import { OperationError } from '../../domain/operations';
import {
  concentrationThreshold,
  summarizeDrawdowns,
  summarizeConcentration,
  summarizeGreeks,
  underwaterDrawdownSeries,
  type UnderwaterDrawdownSeries,
} from './riskMath';
import {
  RiskStopNewOrdersBar,
  TwoTierPreOrderRisk,
} from './TwoTierPreOrderRisk';
import './portfolio-risk.css';

function replayHref(path: string, search: string) {
  const active = extractReplayParams(search);
  if (!active.size) return path;
  const [beforeHash, hash] = path.split('#', 2);
  const [pathname, query] = beforeHash.split('?', 2);
  const params = new URLSearchParams(query);
  if (active.get('portfolio') === 'replay') {
    const sub = params.get('portfolio');
    if ((sub === 'accounts' || sub === 'subaccounts') && !params.has('view')) {
      params.set('view', sub);
    }
  }
  for (const [key, value] of active) params.set(key, value);
  return `${pathname}?${params}${hash !== undefined ? `#${hash}` : ''}`;
}

const greekLabels = {
  delta: 'Delta',
  gamma: 'Gamma',
  vega: 'Vega',
  theta: 'Theta',
  rho: 'Rho',
};

function Greeks({ positions }: Pick<PortfolioSnapshot, 'positions'>) {
  const { total, metrics } = summarizeGreeks(positions);
  const hasValues = metrics.some(({ covered }) => covered > 0);
  return (
    <section className="risk-panel" aria-labelledby="risk-greeks">
      <h2 id="risk-greeks">净希腊值</h2>
      {hasValues ? (
        <>
          <p className="risk-note">
            单合约希腊值乘以带方向的持仓合约数。部分覆盖时显示已覆盖持仓的净值。
          </p>
          <dl className="risk-metrics">
            {metrics.map(({ key, value, covered }) => {
              const sign =
                value === null
                  ? 'none'
                  : (decimalSign(value) ?? 0) > 0
                    ? 'pos'
                    : (decimalSign(value) ?? 0) < 0
                      ? 'neg'
                      : 'zero';
              return (
                <div key={key} data-sign={sign}>
                  <dt>{greekLabels[key]}</dt>
                  <dd>
                    {value === null ? (
                      '不可用'
                    ) : (
                      <span className="risk-number">{value}</span>
                    )}
                    <small>
                      覆盖 {covered} / {total} 个期权持仓
                    </small>
                    <span className="risk-greek-cov-bar" aria-hidden="true">
                      <i
                        style={{
                          width: `${total > 0 ? Math.round((covered / total) * 100) : 0}%`,
                        }}
                      />
                    </span>
                  </dd>
                </div>
              );
            })}
          </dl>
        </>
      ) : (
        <p className="risk-note">
          {positions.length === 0
            ? '当前快照没有持仓。'
            : '当前持仓没有可用的期权希腊值。'}
        </p>
      )}
    </section>
  );
}

function Concentration({ positions }: Pick<PortfolioSnapshot, 'positions'>) {
  const { total, covered, concentrated } = summarizeConcentration(positions);
  return (
    <section className="risk-panel" aria-labelledby="risk-concentration">
      <h2 id="risk-concentration">持仓集中度</h2>
      {total === 0 ? (
        <p className="risk-note">当前快照没有持仓。</p>
      ) : covered === 0 ? (
        <p className="risk-note">当前持仓没有可用的权重。</p>
      ) : (
        <>
          <p className="risk-note">
            单一持仓绝对权重达到 {concentrationThreshold.toString()}%
            时提示。权重覆盖 {covered} / {total} 个持仓。
          </p>
          {concentrated.length > 0 ? (
            <ul className="risk-concentrated">
              {concentrated.map((position) => (
                <li
                  key={position.instrument_id}
                  data-sign={
                    (decimalSign(position.weight_pct) ?? 0) < 0
                      ? 'short'
                      : 'long'
                  }
                >
                  <div className="risk-conc-head">
                    <span className="risk-number">
                      <SymbolBadge instrument={position.instrument_id} />
                    </span>
                    <span className="risk-number">{position.weight_pct}%</span>
                  </div>
                  <div className="risk-conc-bar" aria-hidden="true">
                    <span
                      className="risk-conc-fill"
                      style={{
                        width: `${decimalBarPercent(position.weight_pct, '100')}%`,
                      }}
                    />
                    <i className="risk-conc-threshold" />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="risk-note">已知权重中暂无达到提示阈值的持仓。</p>
          )}
        </>
      )}
    </section>
  );
}

function buildUnderwaterPaths(underwater: UnderwaterDrawdownSeries) {
  const width = 240;
  const topY = 5;
  const plotHeight = 46;
  const count = underwater.points.length;
  const denom = Math.max(underwater.maxPermille, 1);
  const coords = underwater.points.map((pt, index) => {
    const x = Math.round((index * width * 10) / (count - 1)) / 10;
    const y =
      underwater.maxPermille === 0
        ? topY
        : Math.round((topY + (pt.lossPermille * plotHeight) / denom) * 10) / 10;
    return `${x} ${y}`;
  });
  const linePath = `M ${coords.join(' L ')}`;
  const areaPath = `${linePath} L ${width} ${topY} L 0 ${topY} Z`;
  return { topY, bottomY: topY + plotHeight, linePath, areaPath };
}

function Drawdown({
  equity_history,
  currency,
}: Pick<PortfolioSnapshot, 'equity_history' | 'currency'>) {
  const gradientId = useId();
  const summary = summarizeDrawdowns(equity_history);
  const underwater = underwaterDrawdownSeries(equity_history);
  const maxPct = summary?.maximum.percent ?? '0';
  const latestPct = summary?.latest.percent ?? '0';
  const depthPct =
    maxPct === '0' || latestPct === '0'
      ? 0
      : maxPct.startsWith('<')
        ? latestPct.startsWith('<')
          ? 100
          : 0
        : latestPct.startsWith('<')
          ? Math.max(1, decimalBarPercent('0.0001', maxPct))
          : decimalBarPercent(latestPct, maxPct);
  const chartPaths =
    underwater.points.length >= 2 ? buildUnderwaterPaths(underwater) : null;

  return (
    <section className="risk-panel" aria-labelledby="risk-drawdown">
      <h2 id="risk-drawdown">最大回撤</h2>
      {summary === null ? (
        <p className="risk-note">当前快照没有足够的净权益历史计算回撤。</p>
      ) : (
        <>
          <p className="risk-reading risk-number">{summary.maximum.percent}%</p>
          {chartPaths && (
            <div className="risk-underwater-chart" aria-hidden="true">
              <svg
                className="risk-underwater-svg"
                viewBox="0 0 240 56"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor="var(--accent)"
                      stopOpacity="0.16"
                    />
                    <stop
                      offset="100%"
                      stopColor="var(--color-down)"
                      stopOpacity="0.4"
                    />
                  </linearGradient>
                </defs>
                <line
                  className="risk-underwater-zero"
                  x1="0"
                  y1={chartPaths.topY}
                  x2="240"
                  y2={chartPaths.topY}
                />
                {underwater.maxPermille > 0 && (
                  <>
                    <line
                      className="risk-underwater-trough-line"
                      x1="0"
                      y1={chartPaths.bottomY}
                      x2="240"
                      y2={chartPaths.bottomY}
                    />
                    <path
                      d={chartPaths.areaPath}
                      fill={`url(#${gradientId})`}
                    />
                  </>
                )}
                <path
                  className="risk-underwater-line"
                  d={chartPaths.linePath}
                  fill="none"
                />
              </svg>
            </div>
          )}
          <div className="risk-dd-depth-bar" aria-hidden="true">
            <span
              data-state={
                depthPct >= 80
                  ? 'deep'
                  : depthPct > 0
                    ? 'underwater'
                    : 'recovered'
              }
              style={{ width: `${depthPct}%` }}
            />
          </div>
          <dl className="risk-metrics">
            {summary.maximum.peak &&
              (
                [
                  ['峰值', summary.maximum.peak],
                  ['低水位', summary.maximum.trough],
                  ['首次收复前高', summary.maximum.recovery],
                ] as const
              ).map(([label, point]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    {point ? (
                      <>
                        <span className="risk-number">
                          {point.equity} {currency}
                        </span>
                        {point.equity && (
                          <small className="risk-human-hint" aria-hidden="true">
                            ≈ {formatCurrency(point.equity, currency)}
                          </small>
                        )}
                        <time className="risk-number" dateTime={point.at}>
                          {displayDataTime(point.at)}
                        </time>
                      </>
                    ) : (
                      '截至最近有效估值仍未收复'
                    )}
                  </dd>
                </div>
              ))}
            <div>
              <dt>最近有效估值</dt>
              <dd>
                <span className="risk-number">
                  距前高 {summary.latest.percent}%
                </span>
                <time
                  className="risk-number"
                  dateTime={summary.latest.point.at}
                >
                  {displayDataTime(summary.latest.point.at)}
                </time>
              </dd>
            </div>
          </dl>
          <p className="risk-note">
            按已返回的账户净权益计算，出入金也会影响读数。
          </p>
        </>
      )}
    </section>
  );
}

function RiskSnapshot({ snapshot }: { snapshot: PortfolioSnapshot }) {
  return (
    <>
      <p className="risk-note">
        估值时间{' '}
        <time className="risk-number" dateTime={snapshot.as_of}>
          {displayDataTime(snapshot.as_of)}
        </time>
      </p>
      <Greeks positions={snapshot.positions} />
      <div className="risk-columns">
        <Concentration positions={snapshot.positions} />
        <Drawdown
          equity_history={snapshot.equity_history}
          currency={snapshot.currency}
        />
      </div>
    </>
  );
}

export function PortfolioRisk() {
  const { search: rawSearch } = useLocation();
  const [search, setSearch] = useSearchParams();
  const account = search.get('account') || undefined;
  const subaccount = search.get('subaccount') || undefined;
  const urlPreorder =
    search.get('view') === 'preorder' || search.get('subaccounts') === '1';
  // The URL is the single source of truth: the in-page toggle writes it and
  // the page context bar links to it.
  const activeMode: 'snapshot' | 'preorder' = urlPreorder
    ? 'preorder'
    : 'snapshot';

  const switchMode = (next: 'snapshot' | 'preorder') => {
    const params: Record<string, string> = {};
    for (const [key, value] of extractReplayParams(rawSearch)) {
      params[key] = value;
    }
    if (account) params.account = account;
    if (next === 'preorder') params.view = 'preorder';
    setSearch(params, { replace: true, preventScrollReset: true });
  };

  const result = useQuery({
    queryKey: account
      ? ['portfolio', 'web', 'snapshot', account]
      : ['portfolio', 'web'],
    queryFn: ({ signal }) => readPortfolio(signal, account),
    enabled: activeMode === 'snapshot',
    staleTime: 0,
    gcTime: 0,
    refetchInterval: activeMode === 'snapshot' ? 30_000 : false,
  });
  const forbidden =
    result.error instanceof OperationError && result.error.code === 'forbidden';
  const subaccountAdjustHref = replayHref(
    '/portfolio?portfolio=subaccounts' +
      (account ? '&account=' + encodeURIComponent(account) : '') +
      (subaccount ? '&subaccount=' + encodeURIComponent(subaccount) : '') +
      '&tab=bind',
    rawSearch,
  );
  const accountsHref = replayHref(
    '/portfolio?portfolio=accounts' +
      (account ? '&account=' + encodeURIComponent(account) : ''),
    rawSearch,
  );

  return (
    <section className="portfolio-risk" aria-labelledby="portfolio-risk-title">
      <div className="risk-row">
        <h1 id="portfolio-risk-title">组合风险</h1>
        <div className="risk-actions">
          <div className="risk-actions" role="group" aria-label="风险视图切换">
            <button
              type="button"
              aria-pressed={activeMode === 'snapshot'}
              onClick={() => switchMode('snapshot')}
            >
              持仓希腊值与回撤
            </button>
            <button
              type="button"
              aria-pressed={activeMode === 'preorder'}
              onClick={() => switchMode('preorder')}
            >
              父子双层送单前风控与拦截审计
            </button>
          </div>
          <Link to={subaccountAdjustHref}>子账户风控绑定 ↗</Link>
          <Link to={accountsHref}>账户总览</Link>
        </div>
      </div>

      <RiskStopNewOrdersBar defaultAccountId={account} />

      <CausalLineageBar
        ariaLabel="资金风控与五桶归因脉络"
        chainName="资金风控与五桶归因链"
        upstream={{
          stageLabel: '上游输入 / 来源',
          title: '实体与子账户核验本金',
          detail: '父子不重复累加 · external_unassigned 单列隔离',
          to: accountsHref,
        }}
        focus={{
          stageLabel: '当前聚焦对象',
          title:
            activeMode === 'preorder'
              ? '父子双层送单前风控与拦截审计'
              : '组合净希腊值、集中度与最大回撤',
          detail: account ?? '全部实体账户',
        }}
        downstream={{
          stageLabel: '下游消费 / 去向',
          title: '调整子账户绑定与五桶收益归因',
          detail: '信号/回测/仿真/Paper/Live 五桶严格分离',
          to: subaccountAdjustHref,
          links: [
            {
              label: '交易盯盘执行栏 ↗',
              to: replayHref('/trading', rawSearch),
            },
          ],
        }}
      />

      {activeMode === 'preorder' ? (
        <TwoTierPreOrderRisk
          initialAccount={account}
          initialSubaccount={subaccount}
        />
      ) : (
        <>
          {result.isSuccess &&
            result.data.state === 'available' &&
            result.data.snapshot.account_id && (
              <p className="risk-note">
                {result.data.snapshot.account_id} ·{' '}
                {result.data.snapshot.source} · {result.data.snapshot.mode} ·
                只读
              </p>
            )}
          {result.isPending ? (
            <DataState kind="loading" title="正在读取组合风险" />
          ) : result.isError ? (
            <div className="risk-panel" role="alert">
              <DataState
                kind={forbidden ? 'denied' : 'empty'}
                title={
                  forbidden ? '当前会话无权读取组合风险' : '组合风险读取失败'
                }
              />
              <button
                type="button"
                className="refresh risk-retry"
                disabled={result.isFetching}
                onClick={() => void result.refetch()}
              >
                重新读取
              </button>
            </div>
          ) : result.data.state === 'disconnected' ? (
            <div className="risk-panel">
              <DataState
                kind="empty"
                title={
                  result.data.reason === 'account_selection_required'
                    ? '请选择账户'
                    : result.data.reason === 'account_unavailable'
                      ? '当前账户无可用快照'
                      : '账户数据源尚未接入'
                }
                detail="请在账户总览核对采集时间。可用快照会提供持仓、权重和净权益历史。"
              />
              <div className="risk-actions">
                <Link
                  to={replayHref('/portfolio?portfolio=accounts', rawSearch)}
                >
                  打开账户总览 ↗
                </Link>
                <Link to={replayHref('/system', rawSearch)}>
                  查看系统与源水位 ↗
                </Link>
                <Link to={replayHref('/portfolio?portfolio=replay', rawSearch)}>
                  切合成回放预览 ↗
                </Link>
              </div>
            </div>
          ) : (
            <RiskSnapshot snapshot={result.data.snapshot} />
          )}
        </>
      )}
    </section>
  );
}
