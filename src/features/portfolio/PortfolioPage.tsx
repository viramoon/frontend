import { useViewportTiers } from '../../hooks/useViewportTiers';
import { useQuery } from '@tanstack/react-query';
import {
  lazy,
  Suspense,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import type {
  PortfolioAssetClass,
  PortfolioDecimal,
  PortfolioSnapshot,
} from '../../api/generated/types.gen';
import { readPortfolio } from '../../api/portfolioWeb';
import { CausalLineageBar } from '../../components/CausalLineageBar';
import { SymbolBadge } from '../../components/SymbolBadge';
import { DataState, displayDataTime } from '../../components/TerminalStates';
import {
  decimalAdd,
  decimalBarPercent,
  decimalSign,
  fixedDecimal,
  fixedText,
  formatCurrency,
  formatPercent,
  maxDecimalMagnitude,
  zeroDecimal,
} from '../../domain/decimal';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import { OperationError } from '../../domain/operations';
import { PortfolioEquity } from './PortfolioEquity';
import { IBKRSetupLink } from './IBKRSetupLink';
import './portfolio.css';

function replayHref(
  path: string,
  search: string,
  forcePortfolioReplay = false,
) {
  const active = extractReplayParams(search);
  if (forcePortfolioReplay) active.set('portfolio', 'replay');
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

const AccountWorkspace = lazy(() => import('./AccountWorkspace'));

const assets: Record<PortfolioAssetClass, string> = {
  stock: '股票',
  etf: 'ETF',
  crypto: '加密资产',
  option: '期权',
  other: '其他',
};

function Decimal({
  value,
  unit,
  pnl = false,
}: {
  value: PortfolioDecimal | null | undefined;
  unit?: string;
  pnl?: boolean;
}) {
  if (value == null) return <>不可用</>;
  const changed = pnl && /[1-9]/.test(value);
  const suffix = unit === '%' ? '%' : unit ? ` ${unit}` : '';
  return (
    <span
      className="portfolio-number"
      data-tone={
        changed ? (value.startsWith('-') ? 'loss' : 'gain') : undefined
      }
    >
      {value}
      {suffix}
    </span>
  );
}

function Metric({
  label,
  value,
  currency,
  pnl = false,
  children,
}: {
  label: string;
  value?: PortfolioDecimal | null;
  currency?: string;
  pnl?: boolean;
  children: ReactNode;
}) {
  const sign = pnl ? decimalSign(value) : null;
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {children}
        {value != null && value.trim() !== '' && currency && (
          <small
            className="portfolio-human-hint"
            data-tone={sign === 1 ? 'gain' : sign === -1 ? 'loss' : undefined}
            aria-hidden="true"
          >
            ≈ {formatCurrency(value, currency, { signed: pnl })}
          </small>
        )}
      </dd>
    </div>
  );
}

function BalanceStructureBar({
  balances,
}: Pick<PortfolioSnapshot, 'balances'>) {
  const parts = (
    [
      { key: 'cash', label: '现金', value: balances.cash },
      { key: 'margin-used', label: '已用保证金', value: balances.margin_used },
      {
        key: 'margin-available',
        label: '可用保证金',
        value: balances.margin_available,
      },
    ] as const
  ).flatMap((part) => {
    if (part.value == null || decimalSign(part.value) !== 1) return [];
    const parsed = fixedDecimal(part.value.trim().replace(/^\+/, ''));
    return parsed && parsed.units > 0n ? [{ ...part, parsed }] : [];
  });
  if (parts.length === 0) return null;
  const total = parts.reduce(
    (acc, part) => decimalAdd(acc, part.parsed),
    zeroDecimal,
  );
  if (total.units <= 0n) return null;
  const totalText = fixedText(total);
  return (
    <div className="portfolio-balance-bar" aria-hidden="true">
      <div className="portfolio-balance-track">
        {parts.map((part) => {
          const pct = decimalBarPercent(part.value, totalText);
          return (
            <span
              key={part.key}
              className="portfolio-balance-seg"
              data-segment={part.key}
              style={{ width: `${pct}%`, flexGrow: pct }}
            />
          );
        })}
      </div>
      <div className="portfolio-balance-legend">
        {parts.map((part) => {
          const pct = decimalBarPercent(part.value, totalText);
          return (
            <span
              key={part.key}
              className="portfolio-balance-chip"
              data-segment={part.key}
            >
              <i />
              {part.label} {pct}%
            </span>
          );
        })}
      </div>
    </div>
  );
}

function PortfolioHeader({
  replay,
  account,
}: {
  replay?: string;
  account?: string | null;
}) {
  const { search } = useLocation();
  return (
    <header className="portfolio-heading">
      <h1 id="portfolio-title">账户与组合</h1>
      {replay ? (
        <>
          <p className="terminal-badge replay">合成回放 · 示例数据</p>
          <Link
            to={replayHref(
              '/portfolio?portfolio=replay&view=accounts',
              search,
              true,
            )}
          >
            多账户示例
          </Link>
          <Link
            to={replayHref(
              '/portfolio?portfolio=replay&view=subaccounts',
              search,
              true,
            )}
          >
            虚拟子账户示例
          </Link>
          <Link to="/portfolio">返回账户视图</Link>
        </>
      ) : (
        <>
          <Link
            to={replayHref(
              '/portfolio?portfolio=accounts' +
                (account ? '&account=' + encodeURIComponent(account) : ''),
              search,
            )}
          >
            账户总览
          </Link>
          <Link
            to={replayHref(
              '/portfolio?portfolio=subaccounts' +
                (account ? '&account=' + encodeURIComponent(account) : ''),
              search,
            )}
          >
            虚拟子账户与委托管控
          </Link>
          <Link to={replayHref('/portfolio?portfolio=replay', search)}>
            查看合成回放
          </Link>
        </>
      )}
    </header>
  );
}

function Positions({
  positions,
  currency,
  replay,
}: Pick<PortfolioSnapshot, 'positions' | 'currency'> & { replay?: boolean }) {
  const [showGreeks, setShowGreeks] = useState(false);
  const hasGreeks = positions.some(
    (position) =>
      position.greeks != null &&
      (position.greeks.delta != null ||
        position.greeks.gamma != null ||
        position.greeks.theta != null ||
        position.greeks.vega != null ||
        position.greeks.rho != null),
  );
  const longCount = positions.filter(
    (position) => decimalSign(position.quantity) === 1,
  ).length;
  const shortCount = positions.filter(
    (position) => decimalSign(position.quantity) === -1,
  ).length;
  const sideTotal = longCount + shortCount;
  const longBarPct =
    sideTotal > 0 ? decimalBarPercent(String(longCount), String(sideTotal)) : 0;
  const shortBarPct =
    sideTotal > 0
      ? decimalBarPercent(String(shortCount), String(sideTotal))
      : 0;
  const hasWeight = positions.some((position) => position.weight_pct != null);
  const peakWeight = maxDecimalMagnitude(
    positions.map((position) => position.weight_pct),
  );
  const peakUnrealized = maxDecimalMagnitude(
    positions.map((position) => position.unrealized_pnl),
  );
  return (
    <section className="portfolio-panel" aria-labelledby="portfolio-positions">
      <div className="portfolio-panel-head">
        <h2 id="portfolio-positions">持仓</h2>
        {hasGreeks && (
          <button
            type="button"
            className="portfolio-toggle-btn"
            aria-expanded={showGreeks}
            onClick={() => setShowGreeks((prev) => !prev)}
          >
            {showGreeks ? '收起持仓 Greeks' : '展开持仓 Greeks'}
          </button>
        )}
      </div>
      {positions.length === 0 ? (
        <p className="portfolio-note">当前快照没有持仓。</p>
      ) : (
        <>
          <div className="portfolio-positions-digest" aria-hidden="true">
            <span className="portfolio-digest-pill">
              持仓 {positions.length}
            </span>
            <span className="portfolio-digest-sides">
              <span data-side="long">多头 {longCount}</span>
              {sideTotal > 0 && (
                <span className="portfolio-side-bar">
                  {longCount > 0 && (
                    <i
                      data-side="long"
                      style={{ width: `${longBarPct}%`, flexGrow: longBarPct }}
                    />
                  )}
                  {shortCount > 0 && (
                    <i
                      data-side="short"
                      style={{
                        width: `${shortBarPct}%`,
                        flexGrow: shortBarPct,
                      }}
                    />
                  )}
                </span>
              )}
              <span data-side="short">空头 {shortCount}</span>
            </span>
            <span className="portfolio-digest-pill" data-accent="gold">
              最大绝对权重 {hasWeight ? formatPercent(peakWeight) : '—'}
            </span>
          </div>
          <div
            className="result-table-wrap"
            role="region"
            aria-label="持仓表"
            tabIndex={0}
          >
            <table className="result-table portfolio-table">
              <caption>市值和盈亏以 {currency} 计</caption>
              <thead>
                <tr>
                  {[
                    '标的',
                    '类别 / 行业',
                    '数量',
                    '平均成本',
                    '现价',
                    '市值',
                    '权重',
                    '已实现盈亏',
                    '未实现盈亏',
                    ...(showGreeks
                      ? ['Delta', 'Gamma', 'Theta', 'Vega', 'Rho']
                      : []),
                  ].map((label) => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {positions.map((position) => {
                  const weightBarPct = decimalBarPercent(
                    position.weight_pct,
                    peakWeight,
                  );
                  const weightSign = decimalSign(position.weight_pct);
                  const pnlBarPct = decimalBarPercent(
                    position.unrealized_pnl,
                    peakUnrealized,
                  );
                  const pnlSign = decimalSign(position.unrealized_pnl);
                  return (
                    <tr key={position.instrument_id}>
                      <th scope="row" className="portfolio-number">
                        <SymbolBadge
                          instrument={position.instrument_id}
                          replay={replay}
                        />
                      </th>
                      <td>
                        {assets[position.asset_class]} ·{' '}
                        {position.sector ?? '未分类'}
                      </td>
                      <td>
                        <Decimal value={position.quantity} />
                      </td>
                      <td>
                        <Decimal
                          value={position.average_cost}
                          unit={position.quote_currency}
                        />
                      </td>
                      <td>
                        <Decimal
                          value={position.mark_price}
                          unit={position.quote_currency}
                        />
                      </td>
                      <td>
                        <Decimal value={position.market_value} />
                      </td>
                      <td
                        data-weight-bar={weightBarPct > 0 ? 'true' : undefined}
                        data-weight-tone={
                          weightBarPct > 0
                            ? weightSign === -1
                              ? 'short'
                              : 'long'
                            : undefined
                        }
                        style={
                          weightBarPct > 0
                            ? ({
                                '--bar-pct': `${weightBarPct}%`,
                              } as CSSProperties)
                            : undefined
                        }
                      >
                        <Decimal value={position.weight_pct} unit="%" />
                      </td>
                      <td>
                        <Decimal value={position.realized_pnl} pnl />
                      </td>
                      <td
                        data-pnl-bar={pnlBarPct > 0 ? 'true' : undefined}
                        data-pnl-tone={
                          pnlBarPct > 0
                            ? pnlSign === -1
                              ? 'loss'
                              : 'gain'
                            : undefined
                        }
                        style={
                          pnlBarPct > 0
                            ? ({
                                '--bar-pct': `${pnlBarPct}%`,
                              } as CSSProperties)
                            : undefined
                        }
                      >
                        <Decimal value={position.unrealized_pnl} pnl />
                      </td>
                      {showGreeks && (
                        <>
                          <td>
                            <Decimal value={position.greeks?.delta} />
                          </td>
                          <td>
                            <Decimal value={position.greeks?.gamma} />
                          </td>
                          <td>
                            <Decimal value={position.greeks?.theta} />
                          </td>
                          <td>
                            <Decimal value={position.greeks?.vega} />
                          </td>
                          <td>
                            <Decimal value={position.greeks?.rho} />
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function Exposures({
  label,
  currency,
  rows,
}: {
  label: string;
  currency: string;
  rows: Array<{
    name: string;
    market_value?: PortfolioDecimal | null;
    weight_pct?: PortfolioDecimal | null;
  }>;
}) {
  const segments = rows.flatMap((row, idx) => {
    if (row.weight_pct == null) return [];
    const cleaned = row.weight_pct.trim().replace(/^\+/, '').replace(/%$/, '');
    const parsed = fixedDecimal(cleaned);
    if (!parsed || parsed.units === 0n) return [];
    const absFixed = {
      units: parsed.units < 0n ? -parsed.units : parsed.units,
      places: parsed.places,
    };
    return [
      {
        name: row.name,
        rawWeight: row.weight_pct,
        absFixed,
        absText: fixedText(absFixed),
        short: parsed.units < 0n,
        idx,
      },
    ];
  });
  const totalAbs = segments.reduce(
    (acc, seg) => decimalAdd(acc, seg.absFixed),
    zeroDecimal,
  );
  const totalAbsText = totalAbs.units > 0n ? fixedText(totalAbs) : null;
  return (
    <div className="portfolio-exposure-group">
      <h3>{label}</h3>
      {rows.length === 0 ? (
        <p className="portfolio-note">当前快照没有此类敞口。</p>
      ) : (
        <>
          <div className="portfolio-exposure-bar" aria-hidden="true">
            {totalAbsText !== null && (
              <div className="portfolio-exposure-track">
                {segments.map((seg) => {
                  const pct = decimalBarPercent(seg.absText, totalAbsText);
                  return (
                    <span
                      key={seg.name}
                      className="portfolio-exposure-seg"
                      data-seg-idx={seg.idx % 5}
                      data-sign={seg.short ? 'short' : 'long'}
                      style={{ width: `${pct}%`, flexGrow: pct }}
                    />
                  );
                })}
              </div>
            )}
            <div className="portfolio-exposure-legend">
              {rows.map((row, idx) => (
                <span
                  key={row.name}
                  className="portfolio-exposure-chip"
                  data-seg-idx={idx % 5}
                  data-sign={
                    decimalSign(row.weight_pct) === -1 ? 'short' : 'long'
                  }
                >
                  <i />
                  {row.name}{' '}
                  {row.weight_pct != null ? formatPercent(row.weight_pct) : '—'}
                </span>
              ))}
            </div>
          </div>
          <div
            className="result-table-wrap"
            role="region"
            aria-label={label}
            tabIndex={0}
          >
            <table className="result-table portfolio-table">
              <thead>
                <tr>
                  <th scope="col">分类</th>
                  <th scope="col">净市值（{currency}）</th>
                  <th scope="col">净权益占比</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.name}>
                    <th scope="row">{row.name}</th>
                    <td>
                      <Decimal value={row.market_value} />
                    </td>
                    <td>
                      <Decimal value={row.weight_pct} unit="%" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export function PortfolioPage({
  snapshot,
  replay,
}: {
  snapshot: PortfolioSnapshot;
  replay?: string;
}) {
  const {
    as_of,
    session_date,
    currency,
    equity,
    balances,
    daily_pnl,
    cumulative_pnl,
    equity_history,
    positions,
    exposure,
  } = snapshot;
  const viewport = useViewportTiers();
  const { search } = useLocation();
  const isReplay = Boolean(replay);
  const subaccountsHref = replayHref(
    replay
      ? '/portfolio?portfolio=replay&view=subaccounts'
      : '/portfolio?portfolio=subaccounts' +
          (snapshot.account_id
            ? '&account=' + encodeURIComponent(snapshot.account_id)
            : ''),
    search,
    isReplay,
  );
  const riskHref = replayHref(
    '/portfolio/risk' +
      (snapshot.account_id
        ? '?account=' + encodeURIComponent(snapshot.account_id)
        : ''),
    search,
    isReplay,
  );
  return (
    <section
      {...viewport}
      className="portfolio-page"
      aria-labelledby="portfolio-title"
      data-fixture-seed={replay}
    >
      <PortfolioHeader replay={replay} account={snapshot.account_id} />
      <CausalLineageBar
        ariaLabel="资金风控与五桶归因脉络"
        chainName="资金风控与五桶归因链"
        upstream={{
          stageLabel: '上游输入 / 来源',
          title: '实体账户只读核验本金',
          detail: snapshot.account_id
            ? `${snapshot.account_id} · ${snapshot.mode ?? '只读'}`
            : '只读账户快照',
          to: replayHref(
            replay
              ? '/portfolio?portfolio=replay&view=accounts'
              : '/portfolio?portfolio=accounts',
            search,
            isReplay,
          ),
        }}
        focus={{
          stageLabel: '当前聚焦对象',
          title: '组合净权益与持仓敞口',
          detail: `${positions.length} 个仓位 · ${currency}`,
        }}
        downstream={{
          stageLabel: '下游消费 / 去向',
          title: '虚拟子账户分配与事前风控',
          detail: '父子不重复累加 · 五桶收益归因',
          to: subaccountsHref,
          links: [
            { label: '组合希腊值与回撤 ↗', to: riskHref },
            {
              label: '送单前风控拦截审计 ↗',
              to: replayHref('/portfolio/risk?view=preorder', search, isReplay),
            },
          ],
        }}
      />
      {snapshot.account_id && (
        <p className="portfolio-note">
          {snapshot.account_id} · {snapshot.source} · {snapshot.mode} ·{' '}
          {snapshot.account_type === 'unknown'
            ? '性质待核实'
            : snapshot.account_type}{' '}
          · 只读
        </p>
      )}
      <p className="portfolio-note">
        估值时间 <time dateTime={as_of}>{displayDataTime(as_of)}</time> · 交易日{' '}
        <time dateTime={session_date}>{session_date}</time>
      </p>
      <div className="portfolio-columns">
        <section
          className="portfolio-panel"
          aria-labelledby="portfolio-balances"
        >
          <h2 id="portfolio-balances">账户余额</h2>
          <dl className="portfolio-metrics">
            <Metric label="净权益" value={equity} currency={currency}>
              <Decimal value={equity} unit={currency} />
            </Metric>
            <Metric label="现金" value={balances.cash} currency={currency}>
              <Decimal value={balances.cash} unit={currency} />
            </Metric>
            <Metric
              label="已用保证金"
              value={balances.margin_used}
              currency={currency}
            >
              <Decimal value={balances.margin_used} unit={currency} />
            </Metric>
            <Metric
              label="可用保证金"
              value={balances.margin_available}
              currency={currency}
            >
              <Decimal value={balances.margin_available} unit={currency} />
            </Metric>
          </dl>
          <BalanceStructureBar balances={balances} />
        </section>
        <section className="portfolio-panel" aria-labelledby="portfolio-pnl">
          <h2 id="portfolio-pnl">盈亏</h2>
          <dl className="portfolio-metrics">
            <Metric
              label="当日已实现"
              value={daily_pnl.realized}
              currency={currency}
              pnl
            >
              <Decimal value={daily_pnl.realized} unit={currency} pnl />
            </Metric>
            <Metric
              label="当日未实现"
              value={daily_pnl.unrealized}
              currency={currency}
              pnl
            >
              <Decimal value={daily_pnl.unrealized} unit={currency} pnl />
            </Metric>
            <Metric
              label="累计已实现"
              value={cumulative_pnl.realized}
              currency={currency}
              pnl
            >
              <Decimal value={cumulative_pnl.realized} unit={currency} pnl />
            </Metric>
            <Metric
              label="累计未实现"
              value={cumulative_pnl.unrealized}
              currency={currency}
              pnl
            >
              <Decimal value={cumulative_pnl.unrealized} unit={currency} pnl />
            </Metric>
          </dl>
        </section>
      </div>
      <PortfolioEquity
        key={snapshot.account_id}
        history={equity_history}
        currency={currency}
      />
      <Positions
        positions={positions}
        currency={currency}
        replay={Boolean(replay)}
      />
      <section className="portfolio-panel" aria-labelledby="portfolio-exposure">
        <h2 id="portfolio-exposure">组合敞口</h2>
        <div className="portfolio-columns">
          <Exposures
            label="按资产类别"
            currency={currency}
            rows={exposure.asset_classes.map((item) => ({
              ...item,
              name: assets[item.asset_class],
            }))}
          />
          <Exposures
            label="按行业"
            currency={currency}
            rows={exposure.sectors.map((item) => ({
              ...item,
              name: item.sector ?? '未分类',
            }))}
          />
        </div>
      </section>
    </section>
  );
}

export function WebPortfolio() {
  const { search: rawSearch } = useLocation();
  const [search] = useSearchParams();
  const view = search.get('portfolio');
  const account = search.get('account') || undefined;
  const result = useQuery({
    queryKey: account
      ? ['portfolio', 'web', 'snapshot', account]
      : ['portfolio', 'web'],
    queryFn: ({ signal }) => readPortfolio(signal, account),
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 30_000,
  });
  const multi =
    result.isSuccess &&
    (result.data.state === 'available'
      ? !!result.data.snapshot.account_id
      : result.data.reason !== 'account_source_unconfigured');
  if (multi && view !== 'detail') {
    return (
      <Suspense
        fallback={<DataState kind="loading" title="正在读取账户总览" />}
      >
        <AccountWorkspace initial={account} />
      </Suspense>
    );
  }
  if (result.isSuccess && result.data.state === 'available') {
    return <PortfolioPage snapshot={result.data.snapshot} />;
  }
  const forbidden =
    result.error instanceof OperationError && result.error.code === 'forbidden';
  return (
    <section className="portfolio-page" aria-labelledby="portfolio-title">
      <PortfolioHeader account={account} />
      {result.isPending ? (
        <DataState kind="loading" title="正在读取账户组合" />
      ) : result.isError ? (
        <div role="alert" className="portfolio-panel">
          <DataState
            kind={forbidden ? 'denied' : 'empty'}
            title={forbidden ? '当前会话无权读取账户组合' : '账户组合读取失败'}
          />
          <button
            className="refresh portfolio-retry"
            type="button"
            disabled={result.isFetching}
            onClick={() => void result.refetch()}
          >
            重新读取
          </button>
        </div>
      ) : result.data.state === 'disconnected' &&
        result.data.reason !== 'account_source_unconfigured' ? (
        <div className="portfolio-panel">
          <DataState
            kind="empty"
            title="当前账户无可用快照"
            detail="请从账户总览选择账户并核对采集状态。"
          />
          <div className="portfolio-heading">
            <Link to={replayHref('/portfolio?portfolio=accounts', rawSearch)}>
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
        <div className="portfolio-panel">
          <DataState
            kind="empty"
            title="账户数据源尚未接入"
            detail="接入授权的只读账户来源后，权益、盈亏和持仓会显示在此。"
          />
          <div className="portfolio-heading">
            <IBKRSetupLink />
            <Link to={replayHref('/settings/integrations', rawSearch)}>
              查看接口与数据源配置 ↗
            </Link>
            <Link to={replayHref('/system', rawSearch)}>
              查看系统与源水位 ↗
            </Link>
            <Link to={replayHref('/portfolio?portfolio=replay', rawSearch)}>
              切合成回放预览 ↗
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
