import { quantityUnit, quoteValue, amountBasis } from './HoldingUnits';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import type {
  AccountOverview,
  AccountSummary,
  AccountEvent,
} from '../../api/generated/types.gen';
import { readAccounts } from '../../api/portfolioWeb';
import { CausalLineageBar } from '../../components/CausalLineageBar';
import { SymbolBadge } from '../../components/SymbolBadge';
import { DataState } from '../../components/TerminalStates';
import {
  decimalAdd,
  decimalBarPercent,
  decimalSign,
  fixedDecimal,
  fixedText,
  formatCurrency,
  zeroDecimal,
} from '../../domain/decimal';
import { extractReplayParams } from '../../domain/market/symbolNavigation';
import { OperationError } from '../../domain/operations';
import { AccountJournal, type Selection } from './AccountJournal';
import { AccountHistory, Spark } from './AccountHistory';
import { AccountAnalytics } from './AccountAnalytics';
import { IBKRSetupLink } from './IBKRSetupLink';
import { accountScope, cohorts } from './accountMath';
import {
  Amount,
  Indicator,
  Options,
  State,
  Stamp,
  modes,
  venues,
  kinds,
  assets,
  labels,
  explain,
} from './AccountUI';
import './accounts.css';

const PortfolioStopBar = lazy(() =>
  import('./PortfolioStopBar').then((m) => ({ default: m.PortfolioStopBar })),
);
const SubaccountControlCenter = lazy(() =>
  import('./SubaccountControlCenter').then((m) => ({
    default: m.SubaccountControlCenter,
  })),
);

export type AccountReplay = {
  overview: AccountOverview;
  events: Record<string, AccountEvent[]>;
  seed: string;
};

function Holdings({
  account: a,
  show,
  replay = false,
}: {
  account: AccountSummary;
  show: (s: Selection) => void;
  replay?: boolean;
}) {
  const paper = a.reconciliation;
  const [showGreeks, setShowGreeks] = useState(false);
  const hasGreeks = a.positions.some(
    (p) =>
      p.delta != null ||
      p.gamma != null ||
      p.theta != null ||
      p.vega != null ||
      p.rho != null,
  );
  return (
    <section className="ac-panel" aria-label="持仓与对账">
      <div className="ac-row">
        <h3>
          持仓与对账 <small>{a.positions.length} 个仓位</small>
        </h3>
        {hasGreeks && (
          <button
            type="button"
            className="ac-link"
            aria-expanded={showGreeks}
            onClick={() => setShowGreeks((prev) => !prev)}
          >
            {showGreeks ? '收起持仓 Greeks' : '展开持仓 Greeks'}
          </button>
        )}
        {paper && (
          <button
            type="button"
            className="ac-link"
            onClick={() => show({ kind: 'order' })}
          >
            Paper 已核对 {paper.confirmed} / {paper.orders} 笔委托 ·{' '}
            {paper.position_differences} 项持仓差异 →
          </button>
        )}
      </div>
      {a.differences.length > 0 && (
        <div className="ac-alert" role="status">
          <strong>账本与账户存在数量差异</strong>
          {a.differences.map((d) => (
            <p key={d.symbol + '/' + d.bucket}>
              <SymbolBadge instrument={d.symbol} replay={replay} /> ·{' '}
              {labels[d.bucket] ?? d.bucket} · 账本 {d.expected} / 实际{' '}
              {d.actual}
            </p>
          ))}
        </div>
      )}
      {a.positions.some((p) =>
        ['future', 'option', 'fop'].includes(p.asset),
      ) && (
        <p className="ac-muted">
          数量按持仓侧与来源原值显示。报价金额为数量 × 估价 ×
          乘数，只在线性报价适用时表示名义。期权只算权利金，未推算标的名义。账户保证金见余额，不按单腿拆分。
        </p>
      )}
      {a.positions.length ? (
        <div
          className="ac-scroll"
          tabIndex={0}
          role="region"
          aria-label="持仓与账本"
        >
          <table>
            <thead>
              <tr>
                {[
                  '合约',
                  '资产',
                  '持仓侧',
                  '数量',
                  '账本预期',
                  '乘数',
                  '计价币种',
                  '成本',
                  '估价',
                  '原币报价金额',
                  '来源市值',
                  '逐仓保证金',
                  '权重',
                  '未实现',
                  ...(showGreeks
                    ? ['Delta', 'Gamma', 'Theta', 'Vega', 'Rho']
                    : []),
                ].map((v) => (
                  <th key={v} scope="col">
                    {v}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {a.positions.map((p) => (
                <tr key={p.symbol + '/' + p.bucket}>
                  <th scope="row">
                    <span className="ac-row">
                      <button
                        type="button"
                        className="ac-link"
                        onClick={() => show({ kind: 'fill', symbol: p.symbol })}
                      >
                        {p.symbol}
                      </button>
                      <SymbolBadge
                        instrument={p.symbol}
                        replay={replay}
                        menuOnly
                      />
                    </span>
                  </th>
                  <td>{assets[p.asset] ?? p.asset}</td>
                  <td>{labels[p.bucket] ?? p.bucket}</td>
                  <td>
                    <Amount
                      value={p.quantity}
                      unit={quantityUnit(p.asset)}
                      exact
                    />
                  </td>
                  <td>
                    <Amount
                      value={p.expected}
                      unit={quantityUnit(p.asset)}
                      exact
                    />
                  </td>
                  <td>{p.multiplier}</td>
                  <td>{p.currency}</td>
                  <td>
                    <Amount value={p.cost} exact />
                  </td>
                  <td>
                    <Amount value={p.mark} exact />
                  </td>
                  <td>
                    <Amount value={quoteValue(p)} exact />{' '}
                    <small>{amountBasis(p.asset)}</small>
                  </td>
                  <td>
                    <Amount value={p.value} exact />
                  </td>
                  <td title="来源只提供账户合计，组合保证金无法逐腿分摊">
                    未提供
                  </td>
                  <td>
                    <Amount value={p.weight_pct} unit="%" />
                  </td>
                  <td>
                    <Amount value={p.unrealized} exact tone />
                  </td>
                  {showGreeks && (
                    <>
                      <td>
                        <Amount value={p.delta} exact />
                      </td>
                      <td>
                        <Amount value={p.gamma} exact />
                      </td>
                      <td>
                        <Amount value={p.theta} exact />
                      </td>
                      <td>
                        <Amount value={p.vega} exact />
                      </td>
                      <td>
                        <Amount value={p.rho} exact />
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="ac-note">当前快照中无持仓。</p>
      )}
      <p className="ac-muted">
        选择合约可查成交。期权金额包含乘数，永续合约市值为带方向的名义敞口。
      </p>
    </section>
  );
}

function AccountBalanceBar({ account: a }: { account: AccountSummary }) {
  const parts = (
    [
      { key: 'cash', label: '现金', value: a.cash },
      { key: 'margin-used', label: '已用保证金', value: a.margin_used },
      { key: 'margin-available', label: '可用额度', value: a.margin_available },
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
    <div className="ac-balance-bar" aria-hidden="true">
      <div className="ac-balance-track">
        {parts.map((part) => {
          const pct = decimalBarPercent(part.value, totalText);
          return (
            <span
              key={part.key}
              className="ac-balance-seg"
              data-segment={part.key}
              style={{ width: `${pct}%`, flexGrow: pct }}
            />
          );
        })}
      </div>
      <div className="ac-balance-legend">
        {parts.map((part) => {
          const pct = decimalBarPercent(part.value, totalText);
          return (
            <span
              key={part.key}
              className="ac-balance-chip"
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

function Focus({
  account: a,
  replay,
}: {
  account: AccountSummary;
  replay?: AccountReplay;
}) {
  const { search } = useLocation();
  const [selection, change] = useState<Selection>({ kind: 'trade' });
  const ledger = useRef<HTMLDivElement>(null);
  const show = (s: Selection) => {
    change(s);
    ledger.current?.focus({ preventScroll: true });
    ledger.current?.scrollIntoView?.({ block: 'start' });
  };
  return (
    <section className="ac-focus" aria-label="选中账户">
      <header className="ac-row ac-focus-head">
        <div>
          <div className="ac-row">
            <h2>{a.id}</h2>
            <State value={a.state} />
            <span className="ac-unit">{a.currency}</span>
          </div>
          <p className="ac-muted">
            {venues[a.source]} · {modes[a.mode]} · {kinds[a.account_type]} ·
            最后估值 <Stamp at={a.as_of_ms} /> UTC
          </p>
        </div>
        {!replay &&
          a.state === 'ready' &&
          a.equity != null &&
          a.cash != null && (
            <nav className="ac-row" aria-label="账户详情">
              <Link
                to={replayHref(
                  '/portfolio?portfolio=detail&account=' +
                    encodeURIComponent(a.id),
                  search,
                )}
              >
                持仓与敞口
              </Link>
              <Link
                to={replayHref(
                  '/portfolio/risk?account=' + encodeURIComponent(a.id),
                  search,
                )}
              >
                组合风险 ↗
              </Link>
            </nav>
          )}
      </header>
      {a.state !== 'ready' && (
        <div className="ac-alert" role="alert">
          {a.failure ? explain(a.failure) : '数据超过刷新时限。'}{' '}
          {a.as_of_ms
            ? '以下数据来自上次成功估值，已从总额中排除。'
            : '当前没有可用的历史快照。'}
        </div>
      )}
      {a.issues.length > 0 && (
        <details className="ac-issues">
          <summary>
            {a.issues.length} 项数据覆盖提示 · {explain(a.issues[0])}
          </summary>
          <ul>
            {a.issues.map((reason) => (
              <li key={reason}>{explain(reason)}</li>
            ))}
          </ul>
        </details>
      )}
      {a.as_of_ms != null && (
        <>
          <section className="ac-panel" aria-label="选中账户余额">
            <dl className="ac-strip">
              <Indicator name="净权益" caption={a.currency}>
                <Amount value={a.equity} exact />
                {a.equity != null && a.equity.trim() !== '' && (
                  <small className="ac-human-hint" aria-hidden="true">
                    ≈ {formatCurrency(a.equity, a.currency)}
                  </small>
                )}
              </Indicator>
              <Indicator name="现金">
                <Amount value={a.cash} exact />
                {a.cash != null && a.cash.trim() !== '' && (
                  <small className="ac-human-hint" aria-hidden="true">
                    ≈ {formatCurrency(a.cash, a.currency)}
                  </small>
                )}
              </Indicator>
              <Indicator name="已用保证金">
                <Amount value={a.margin_used} />
              </Indicator>
              <Indicator name="可用额度">
                <Amount value={a.margin_available} />
              </Indicator>
              <Indicator name="已知手续费" caption={a.fills + ' 笔成交'}>
                <Amount value={a.known_fees} places={6} />
              </Indicator>
              <Indicator name="资金费" caption={a.flows + ' 笔资金流水'}>
                <Amount value={a.funding} places={6} tone />
              </Indicator>
            </dl>
            <AccountBalanceBar account={a} />
            <dl className="ac-strip">
              <Indicator name="累计已实现">
                <Amount value={a.realized} exact tone />
                {a.realized != null && a.realized.trim() !== '' && (
                  <small className="ac-human-hint" aria-hidden="true">
                    ≈ {formatCurrency(a.realized, a.currency, { signed: true })}
                  </small>
                )}
              </Indicator>
              <Indicator name="当前未实现">
                <Amount value={a.unrealized} exact tone />
                {a.unrealized != null && a.unrealized.trim() !== '' && (
                  <small className="ac-human-hint" aria-hidden="true">
                    ≈{' '}
                    {formatCurrency(a.unrealized, a.currency, { signed: true })}
                  </small>
                )}
              </Indicator>
              <Indicator
                name="估值期内损益"
                caption={
                  a.period_start_ms
                    ? '自 ' +
                      new Date(a.period_start_ms).toISOString().slice(0, 10)
                    : '缺期初估值'
                }
              >
                <Amount value={a.period_pnl} exact tone />
                {a.period_pnl != null && a.period_pnl.trim() !== '' && (
                  <small className="ac-human-hint" aria-hidden="true">
                    ≈{' '}
                    {formatCurrency(a.period_pnl, a.currency, { signed: true })}
                  </small>
                )}
              </Indicator>
              <Indicator name="估值期内收益率">
                <Amount value={a.period_return_pct} unit="%" tone />
              </Indicator>
            </dl>
          </section>
          <AccountHistory
            account={a}
            onDay={(day) => show({ kind: 'trade', from: day, to: day })}
          />
          <AccountAnalytics account={a} show={show} />
          <div ref={ledger} tabIndex={-1} className="ac-anchor">
            <AccountJournal
              account={a}
              selection={selection}
              change={change}
              replay={replay ? (replay.events[a.id] ?? []) : undefined}
            />
          </div>
          <Holdings account={a} show={show} replay={Boolean(replay)} />
        </>
      )}
    </section>
  );
}

function Overview({
  accounts,
  initial,
  replay,
}: {
  accounts: AccountSummary[];
  initial?: string;
  replay?: AccountReplay;
}) {
  const [filters, setFilters] = useState({
    mode: '',
    venue: '',
    kind: '',
    unit: '',
  });
  const { mode, venue, kind, unit } = filters;
  const matching = ({ mode, venue, kind, unit }: typeof filters) =>
    accounts.filter(
      (a) =>
        (!mode || mode === a.mode) &&
        (!venue || venues[a.source] === venue) &&
        (!kind || a.account_type === kind) &&
        (!unit || a.currency === unit),
    );
  const visible = matching(filters);
  const first = (list: AccountSummary[]) =>
    (list.find((a) => a.state === 'ready') ?? list[0])?.id;
  // Refreshes can change availability. Only navigation and an explicit filter
  // or account change may switch the focused ledger.
  const [, setSearch] = useSearchParams();
  const [fallback, setFallback] = useState<string | undefined>(() =>
    first(visible),
  );
  const choice = initial ?? fallback;
  const setChoice = (id: string | undefined) => {
    setFallback(id);
    if (!replay)
      setSearch(
        { portfolio: 'accounts', ...(id ? { account: id } : {}) },
        { replace: true, preventScrollReset: true },
      );
  };
  const select = (key: keyof typeof filters) => (value: string) => {
    const next = { ...filters, [key]: value };
    setFilters(next);
    setChoice(first(matching(next)));
  };
  const chosen = visible.find((a) => a.id === choice);
  const summary = cohorts(visible);
  return (
    <>
      <div className="ac-filters ac-cohorts">
        <Options
          label="交易环境"
          value={mode}
          options={modes}
          onChange={select('mode')}
        />
        <Options
          label="平台"
          value={venue}
          options={Object.fromEntries(
            accounts.map((a) => [venues[a.source], venues[a.source]]),
          )}
          onChange={select('venue')}
        />
        <Options
          label="账户性质"
          value={kind}
          options={kinds}
          onChange={select('kind')}
        />
        <Options
          label="计价币种"
          value={unit}
          options={Object.fromEntries(
            accounts.map((a) => [a.currency, a.currency]),
          )}
          onChange={select('unit')}
        />
        <span className="ac-muted">
          显示 {visible.length} / {accounts.length} 个账户
        </span>
      </div>
      {visible.length ? (
        <>
          <div className="ac-totals">
            {summary.map((group) => (
              <section
                className="ac-panel ac-total"
                data-mode={group.rows[0].mode}
                key={group.key}
              >
                <div className="ac-row">
                  <h2>
                    {modes[group.rows[0].mode]} · {group.rows[0].currency}
                  </h2>
                  <span className="ac-muted">
                    {group.ready} / {group.rows.length} 计入
                  </span>
                </div>
                <strong>
                  <Amount value={group.equity} />
                </strong>
                <div className="ac-row">
                  <span>
                    已实现 <Amount value={group.realized} tone />
                  </span>
                  <span>
                    未实现 <Amount value={group.unrealized} tone />
                  </span>
                </div>
              </section>
            ))}
          </div>
          <section className="ac-panel ac-account-list" aria-label="全部账户">
            <div className="ac-row">
              <h2>账户分布</h2>
              <span className="ac-muted">
                按交易环境和币种合计 · 过期、失败或缺权益的账户不计入总额
              </span>
            </div>
            <div
              className="ac-scroll"
              role="region"
              aria-label="账户对比"
              tabIndex={0}
            >
              <table>
                <thead>
                  <tr>
                    {[
                      '账户',
                      '交易环境',
                      '性质',
                      '币种',
                      '净权益',
                      '已实现',
                      '未实现',
                      '估值期收益率',
                      '近 30 个采样点',
                      '数据状态',
                      '估值时间 UTC',
                    ].map((v) => (
                      <th key={v} scope="col">
                        {v}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((a) => (
                    <tr key={a.id} data-selected={a.id === chosen?.id}>
                      <th scope="row">
                        <button
                          type="button"
                          aria-pressed={a.id === chosen?.id}
                          onClick={() => setChoice(a.id)}
                        >
                          <b>{a.id}</b>
                          <span>{venues[a.source]}</span>
                        </button>
                      </th>
                      <td>{modes[a.mode]}</td>
                      <td>{kinds[a.account_type]}</td>
                      <td>{a.currency}</td>
                      <td>
                        <Amount value={a.equity} />
                      </td>
                      <td>
                        <Amount value={a.realized} tone />
                      </td>
                      <td>
                        <Amount value={a.unrealized} tone />
                      </td>
                      <td>
                        <Amount value={a.period_return_pct} tone unit="%" />
                      </td>
                      <td>
                        <Spark account={a} />
                      </td>
                      <td>
                        <State value={a.state} />
                      </td>
                      <td>
                        <Stamp at={a.as_of_ms} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          {chosen ? (
            <Focus
              key={accountScope(chosen)}
              account={chosen}
              replay={replay}
            />
          ) : (
            <p className="ac-note" role="status">
              所选账户已不可用，请重新选择。
            </p>
          )}
        </>
      ) : (
        <p className="ac-note" role="status">
          没有匹配当前筛选的账户。
        </p>
      )}
    </>
  );
}

export default function AccountWorkspace({
  initial,
  replay,
  initialTab = 'accounts',
  Control = SubaccountControlCenter,
}: {
  initial?: string;
  replay?: AccountReplay;
  initialTab?: 'accounts' | 'subaccounts';
  Control?:
    | typeof SubaccountControlCenter
    | typeof import('./SubaccountControlCenter').SubaccountControlCenter;
}) {
  const { search: rawSearch } = useLocation();
  const [search, setSearch] = useSearchParams();
  const isReplay = Boolean(replay);
  const urlSubaccounts =
    search.get('portfolio') === 'subaccounts' ||
    search.get('view') === 'subaccounts';
  const urlAccounts =
    search.get('portfolio') === 'accounts' || search.get('view') === 'accounts';
  const [activeTab, setActiveTab] = useState<'accounts' | 'subaccounts'>(
    urlSubaccounts ? 'subaccounts' : initialTab,
  );
  const tab = urlSubaccounts
    ? 'subaccounts'
    : urlAccounts
      ? 'accounts'
      : activeTab;

  const switchTab = (next: 'accounts' | 'subaccounts') => {
    setActiveTab(next);
    if (replay) {
      setSearch(
        { portfolio: 'replay', view: next },
        { replace: true, preventScrollReset: true },
      );
    } else {
      setSearch(
        {
          portfolio: next,
          ...(initial ? { account: initial } : {}),
        },
        { replace: true, preventScrollReset: true },
      );
    }
  };

  const client = useQueryClient();
  const result = useQuery({
    queryKey: ['portfolio', replay ? 'replay' : 'web', 'accounts'],
    queryFn: ({ signal }) => readAccounts(signal),
    enabled: !replay && tab === 'accounts',
    refetchInterval: replay || tab !== 'accounts' ? false : 30000,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const source = replay?.overview ?? result.data;
  const denied =
    result.error instanceof OperationError && result.error.code === 'forbidden';
  return (
    <section
      className="ac-workspace"
      aria-labelledby="ac-heading"
      data-fixture-seed={replay?.seed}
    >
      <header className="ac-row ac-top">
        <div>
          <div className="ac-row">
            <h1 id="ac-heading">账户与组合</h1>
            <span className="ac-unit">
              {tab === 'subaccounts' ? '受控分配与风控' : '只读'}
            </span>
            {replay && (
              <span className="terminal-badge replay">合成回放 · 示例数据</span>
            )}
          </div>
          {tab === 'accounts' && source && (
            <p className="ac-muted">
              总览生成于 <Stamp at={source.generated_ms} /> UTC · “—”
              表示不可核实或不适用
            </p>
          )}
        </div>
        <div className="ac-row">
          <div className="ac-toggle" role="group" aria-label="账户工作台视图">
            <button
              type="button"
              aria-pressed={tab === 'accounts'}
              onClick={() => switchTab('accounts')}
            >
              账户账本总览
            </button>
            <button
              type="button"
              aria-pressed={tab === 'subaccounts'}
              onClick={() => switchTab('subaccounts')}
            >
              虚拟子账户与委托管控
            </button>
          </div>
          {replay ? (
            <Link to="/portfolio">返回账户视图</Link>
          ) : (
            <>
              <Link
                to={replayHref(
                  '/portfolio?portfolio=replay&view=accounts',
                  rawSearch,
                )}
              >
                多账户示例
              </Link>
              {tab === 'accounts' && (
                <button
                  type="button"
                  className="ac-primary"
                  disabled={result.isFetching}
                  onClick={() =>
                    void client.invalidateQueries({
                      queryKey: ['portfolio', 'web'],
                    })
                  }
                >
                  {result.isFetching ? '刷新中…' : '刷新总览'}
                </button>
              )}
            </>
          )}
        </div>
      </header>
      {tab === 'subaccounts' ? (
        <Suspense
          fallback={
            <DataState
              kind="loading"
              title="正在加载多账户与虚拟子账户管控工作台"
            />
          }
        >
          <Control initialAccount={initial} replay={Boolean(replay)} />
        </Suspense>
      ) : (
        <>
          {!replay && (
            <Suspense fallback={null}>
              <PortfolioStopBar defaultAccountId={initial} />
            </Suspense>
          )}
          <CausalLineageBar
            ariaLabel="资金风控与五桶归因脉络"
            chainName="资金风控与五桶归因链"
            upstream={{
              stageLabel: '上游输入 / 来源',
              title: '实体账户核验本金',
              detail: '按交易环境与币种独立核算 · 过期快照不计入',
            }}
            focus={{
              stageLabel: '当前聚焦对象',
              title: '多账户账本、成交与 Paper 对账',
              detail: source
                ? `${source.accounts.length} 个已登记账户`
                : '读取中',
            }}
            downstream={{
              stageLabel: '下游消费 / 去向',
              title: '虚拟子账户分配与双层事前风控',
              detail: '父子不重复累加 · 五桶收益归因',
              to: replayHref(
                replay
                  ? '/portfolio?portfolio=replay&view=subaccounts'
                  : '/portfolio?portfolio=subaccounts',
                rawSearch,
                isReplay,
              ),
              links: [
                {
                  label: '送单前风控拦截审计 ↗',
                  to: replayHref(
                    '/portfolio/risk?view=preorder',
                    rawSearch,
                    isReplay,
                  ),
                },
              ],
            }}
          />
          {!replay && result.isError ? (
            <div role="alert" className="ac-alert">
              <DataState
                kind={denied ? 'denied' : 'empty'}
                title={denied ? '当前会话无权读取账户' : '账户总览暂不可用'}
              />
            </div>
          ) : !source ? (
            <DataState kind="loading" title="正在读取账户" />
          ) : !source.accounts.length ? (
            <div className="ac-panel">
              <DataState
                kind="empty"
                title="账户数据源尚未接入"
                detail="启用只读账户来源后，分账户余额和成交分析会显示在这里。"
              />
              <div className="ac-row">
                {!replay && <IBKRSetupLink />}
                <Link
                  to={replayHref('/settings/integrations', rawSearch, isReplay)}
                >
                  查看接口与数据源配置 ↗
                </Link>
                <Link to={replayHref('/system', rawSearch, isReplay)}>
                  查看系统与源水位 ↗
                </Link>
                <Link
                  to={replayHref(
                    '/portfolio?portfolio=replay&view=accounts',
                    rawSearch,
                  )}
                >
                  切合成回放预览 ↗
                </Link>
              </div>
            </div>
          ) : (
            <Overview
              accounts={source.accounts}
              initial={initial}
              replay={replay}
            />
          )}
        </>
      )}
    </section>
  );
}
