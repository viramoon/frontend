import {
  canDisplayLineageMetrics,
  LineageMetrics,
  verifiedCombinationWeight,
} from './LineageMetrics';
import { GapSpans } from './GapSpans';
import {
  decimalBarPercent,
  formatStat,
  maxDecimalMagnitude,
} from '../domain/decimal';
import { researchDecimal } from '../domain/research/readings';
import { useViewportTiers } from '../hooks/useViewportTiers';
import { extractTickerRoot } from '../domain/market/watchlist';
import { seriesIdentity } from '../domain/market/reference';
import { priceCoverage, amountReason } from '../domain/market/amounts';
import { SeriesSurface } from './SeriesSurface';
import { buildSymbolDestinationHref } from '../domain/market/symbolNavigation';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  categoryLabels,
  defaultSessionDateFromNanos,
  formatObjectRefShort,
  formatUtcNanos,
  gapClassLabels,
  objectKindLabels,
  objectRefHref,
  qualityStatusLabels,
  relationLabels,
  reviewJournalPrefillHref,
  reviewStateLabels,
  subaccountPrepareBindHref,
  verificationModeLabels,
  type CatalogFilterParams,
  type CatalogItemView,
  type LineageSnapshotView,
  type ObjectRefView,
  type OptionOverlayView,
  type ResearchPageTarget,
} from '../domain/research/lineage';
import './causal-lineage-bar.css';
import './research-lineage.css';

export type OverlayRequest = {
  symbol: string;
  sessionDate: string;
  minute?: number;
  expiry?: string;
};

export type ResearchLineageViewProps = {
  open: boolean;
  onToggle: (next: boolean) => void;
  currentPage: ResearchPageTarget;
  selectedRef: ObjectRefView | null;
  onSelectRef: (ref: ObjectRefView) => void;
  catalog: {
    isPending: boolean;
    isError: boolean;
    denied: boolean;
    data?: {
      activeReleaseId: string | null;
      manifestDigest: string | null;
      lineageDigest: string | null;
      nextCursor?: string | null;
      total: number;
      items: readonly CatalogItemView[];
    };
    filters?: CatalogFilterParams;
    onApplyFilters?: (filters: CatalogFilterParams) => void;
    nextCursor?: string | null;
    isLoadingMore?: boolean;
    onLoadMore?: () => void;
    retry: () => void;
  };
  lineage: {
    isPending: boolean;
    isError: boolean;
    denied: boolean;
    notFound: boolean;
    data?: LineageSnapshotView;
    retry: () => void;
  };
  marketEntitled: boolean;
  overlayRequest: OverlayRequest | null;
  onRequestOverlay: (req: OverlayRequest) => void;
  overlay: {
    isPending: boolean;
    isError: boolean;
    denied: boolean;
    data?: OptionOverlayView;
    retry: () => void;
  };
};

function RefLinks({
  refValue,
  currentPage,
}: {
  refValue: ObjectRefView;
  currentPage: ResearchPageTarget;
}) {
  const targets: readonly [ResearchPageTarget, string][] = [
    ['library', '研究资料'],
    ['factors', '因子'],
    ['strategies', '策略与计划'],
    ['backtests', '回测'],
  ];
  const isBindableStrategy =
    refValue.kind === 'strategy_template' ||
    refValue.kind === 'strategy_binding' ||
    refValue.kind === 'paper_strategy';
  return (
    <div className="lineage-links" role="group" aria-label="跨页精确版本链接">
      {targets
        .filter(([page]) => page !== currentPage)
        .map(([page, label]) => (
          <Link key={page} to={objectRefHref(refValue, page)}>
            跳至{label} ↗
          </Link>
        ))}
      <Link
        to={reviewJournalPrefillHref({
          kind: 'object',
          reference: `${refValue.kind}:${refValue.id}@${refValue.version}${refValue.digest ? '#' + refValue.digest : ''}`,
          title: `投研对象 ${refValue.id}@${refValue.version} 复盘`,
        })}
      >
        写入复盘日志 ↗
      </Link>
      {isBindableStrategy && (
        <Link
          to={subaccountPrepareBindHref({
            strategyId: refValue.id,
            paper: refValue.kind === 'paper_strategy',
            version: refValue.version,
            digest: refValue.digest,
          })}
        >
          去子账户准备绑定 ↗
        </Link>
      )}
    </div>
  );
}

function MetadataCards({ item }: { item: CatalogItemView }) {
  const meta = item.metadata;
  if (!meta) {
    return <p className="job-note">该对象未附带扩展结构化摘要。</p>;
  }
  const paramEntries = Object.entries(meta.parameters);
  const weightEntries = Object.entries(meta.combinationWeights);
  return (
    <div className="lineage-grid">
      <article className="lineage-card">
        <h4>研究假设与适用边界</h4>
        <p>{meta.hypothesis ?? '未声明独立假设文本'}</p>
        {meta.applicabilityLimits.length > 0 ? (
          <ul>
            {meta.applicabilityLimits.map((limit) => (
              <li key={limit}>{limit}</li>
            ))}
          </ul>
        ) : (
          <p className="job-note">未声明额外适用边界。</p>
        )}
      </article>

      {meta.formulaDag && (
        <article className="lineage-card">
          <h4>公式与算子 DAG</h4>
          <p>
            <code className="lineage-code">{meta.formulaDag.expression}</code>
          </p>
          <dl className="lineage-dl">
            <div>
              <dt>回看窗口</dt>
              <dd>{meta.formulaDag.lookbackBars} 根柱</dd>
            </div>
            <div>
              <dt>DAG 节点数</dt>
              <dd>{meta.formulaDag.nodeCount}</dd>
            </div>
            <div>
              <dt>算子集合</dt>
              <dd>
                {meta.formulaDag.operators.length
                  ? meta.formulaDag.operators.join(', ')
                  : '无'}
              </dd>
            </div>
            {meta.formulaDag.dagDigest && (
              <div>
                <dt>DAG 摘要</dt>
                <dd className="lineage-code">{meta.formulaDag.dagDigest}</dd>
              </div>
            )}
          </dl>
        </article>
      )}

      {(paramEntries.length > 0 || item.dependencies.length > 0) && (
        <article className="lineage-card">
          <h4>参数与锁定输入</h4>
          {paramEntries.length > 0 && (
            <dl className="lineage-dl">
              {paramEntries.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>
                    <code>{v}</code>
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {item.dependencies.length > 0 && (
            <div className="lineage-chips">
              {item.dependencies.map((dep) => (
                <Link
                  key={`${dep.kind}:${dep.id}@${dep.version}#${dep.digest}`}
                  to={objectRefHref(dep)}
                  className="lineage-code"
                >
                  {formatObjectRefShort(dep)}
                </Link>
              ))}
            </div>
          )}
        </article>
      )}

      {meta.sourceReference && (
        <article className="lineage-card">
          <h4>原件定位</h4>
          <dl className="lineage-dl">
            <div>
              <dt>原件类型 / 引用</dt>
              <dd>
                {objectKindLabels[meta.sourceReference.sourceKind] ??
                  meta.sourceReference.sourceKind}{' '}
                · <code>{meta.sourceReference.sourceRef}</code>
              </dd>
            </div>
            {meta.sourceReference.section && (
              <div>
                <dt>章节定位</dt>
                <dd>{meta.sourceReference.section}</dd>
              </div>
            )}
            {meta.sourceReference.tab && (
              <div>
                <dt>表格页签</dt>
                <dd>{meta.sourceReference.tab}</dd>
              </div>
            )}
            {meta.sourceReference.cellRange && (
              <div>
                <dt>单元格范围</dt>
                <dd>
                  <code>{meta.sourceReference.cellRange}</code>
                </dd>
              </div>
            )}
            {meta.sourceReference.revision && (
              <div>
                <dt>原件修订</dt>
                <dd>
                  <code>{meta.sourceReference.revision}</code>
                </dd>
              </div>
            )}
          </dl>
        </article>
      )}

      {meta.sampleInterval && (
        <article className="lineage-card">
          <h4>样本区间与缺口</h4>
          <dl className="lineage-dl">
            <div>
              <dt>样本起止（UTC）</dt>
              <dd>
                {formatUtcNanos(meta.sampleInterval.startNs)} 至{' '}
                {formatUtcNanos(meta.sampleInterval.endNs)}
              </dd>
            </div>
            <div>
              <dt>采样频率 / 日历</dt>
              <dd>
                {meta.sampleInterval.frequency}
                {meta.sampleInterval.calendar
                  ? ` · ${meta.sampleInterval.calendar}`
                  : ''}
                {meta.sampleInterval.barCount !== null
                  ? ` · ${meta.sampleInterval.barCount} 根`
                  : ''}
              </dd>
            </div>
          </dl>
          {meta.dataGaps.length > 0 ? (
            <ul>
              {meta.dataGaps.map((gap, index) => (
                <li key={`${gap.gapClass}-${index}`}>
                  <strong>
                    {gapClassLabels[gap.gapClass] ?? gap.gapClass}
                  </strong>{' '}
                  · {gap.count} 处
                  {gap.affectedInstruments.length > 0 && (
                    <>
                      {' · '}
                      {gap.affectedInstruments.map((sym, idx) => (
                        <span key={sym}>
                          {idx > 0 && '、'}
                          <Link
                            to={buildSymbolDestinationHref('coverage', sym, '')}
                          >
                            {sym}
                          </Link>
                        </span>
                      ))}
                    </>
                  )}
                  {gap.note ? `（${gap.note}）` : ''}
                </li>
              ))}
            </ul>
          ) : !meta.gapSpans?.length ? (
            <p className="job-note">样本期内无记录缺口。</p>
          ) : null}
        </article>
      )}

      <GapSpans spans={meta.gapSpans} />
      {meta.validationAndHoldout && (
        <article className="lineage-card">
          <h4>验证与留出结论</h4>
          <dl className="lineage-dl">
            <div>
              <dt>验证结论</dt>
              <dd>
                {meta.validationAndHoldout.validationPassed
                  ? '验证通过'
                  : '验证未通过'}{' '}
                ·{' '}
                {verificationModeLabels[
                  meta.validationAndHoldout.verificationMode
                ] ?? meta.validationAndHoldout.verificationMode}
              </dd>
            </div>
            <div>
              <dt>主指标与验证得分</dt>
              <dd>
                {meta.validationAndHoldout.primaryMetric ?? '未指定'}：
                <code>
                  {meta.validationAndHoldout.validationScore ?? '未提供'}
                </code>
              </dd>
            </div>
            <div>
              <dt>多重检验折减得分</dt>
              <dd>
                <code>
                  {meta.validationAndHoldout.deflatedScore ?? '未提供'}
                </code>
              </dd>
            </div>
            <div>
              <dt>留出集状态</dt>
              <dd>
                {meta.validationAndHoldout.holdoutRevealed
                  ? `已揭示（${meta.validationAndHoldout.holdoutRevealCount} 次）· 得分 ${meta.validationAndHoldout.holdoutScore ?? '未提供'}`
                  : '未揭示（留出隔离保护中）'}
              </dd>
            </div>
          </dl>
        </article>
      )}

      {meta.correlationBlocks && (
        <article className="lineage-card">
          <h4>相关性矩阵摘要</h4>
          <dl className="lineage-dl">
            <div>
              <dt>相关口径与规模</dt>
              <dd>
                {meta.correlationBlocks.method} ·{' '}
                {meta.correlationBlocks.factorCount} 个因子（分块{' '}
                {meta.correlationBlocks.tileSize}，已计算{' '}
                {meta.correlationBlocks.populatedTiles} 块）
              </dd>
            </div>
            <div>
              <dt>最大 / 平均绝对相关</dt>
              <dd>
                <code>{meta.correlationBlocks.maxAbsCorr ?? '未提供'}</code> /{' '}
                <code>{meta.correlationBlocks.meanAbsCorr ?? '未提供'}</code>
              </dd>
            </div>
          </dl>
        </article>
      )}

      {weightEntries.length > 0 && (
        <article className="lineage-card">
          <h4>组合权重（精确十进制）</h4>
          <dl className="lineage-dl">
            {weightEntries.map(([factorId, weight]) => (
              <div key={factorId}>
                <dt>
                  <code>{factorId}</code>
                </dt>
                <dd>
                  <code>{weight}</code>
                </dd>
              </div>
            ))}
          </dl>
        </article>
      )}
    </div>
  );
}

function referenceStatus(data: OptionOverlayView) {
  if (data.missingReason === 'legacy_archive')
    return '旧版归档，底层来源与可用时间未核实';
  const source =
    data.referenceSource === 'ibkr.index' ? 'IBKR 指数' : 'Databento EQUS.MINI';
  if (data.missingReason === 'unknown_underlying')
    return '底层身份待核实，保留实际交易根';
  if (data.missingReason === 'reference_unverified')
    return source + ' · 缺少可核对的凭据';
  if (data.missingReason === 'not_visible_at_cutoff')
    return source + ' · 截止时不可见';
  return source + ' · 首次可用 ' + formatUtcNanos(data.referenceAvailableNs);
}

function OptionOverlayPanel({
  defaultSymbol,
  defaultDate,
  marketEntitled,
  overlayRequest,
  onRequestOverlay,
  overlay,
}: Pick<
  ResearchLineageViewProps,
  'marketEntitled' | 'overlayRequest' | 'onRequestOverlay' | 'overlay'
> & {
  defaultSymbol: string;
  defaultDate: string;
}) {
  const viewport = useViewportTiers();
  const [symbol, setSymbol] = useState(overlayRequest?.symbol ?? defaultSymbol);
  const [sessionDate, setSessionDate] = useState(
    overlayRequest?.sessionDate ?? defaultDate,
  );
  const [minuteText, setMinuteText] = useState(
    overlayRequest?.minute !== undefined ? String(overlayRequest.minute) : '',
  );
  const [latestMinute, setLatestMinute] = useState(
    overlayRequest?.minute === undefined,
  );
  const parsedMin = Number(minuteText);
  const validMinute =
    latestMinute ||
    (/^\d{3}$/.test(minuteText) && parsedMin >= 570 && parsedMin <= 959);
  const [expiry, setExpiry] = useState(overlayRequest?.expiry ?? '');
  const series = seriesIdentity(symbol.trim().toUpperCase());
  const matches =
    series &&
    series.listing_root === overlayRequest?.symbol &&
    sessionDate === overlayRequest?.sessionDate &&
    (expiry || undefined) === overlayRequest?.expiry &&
    (latestMinute ? undefined : parsedMin) === overlayRequest?.minute;

  if (!marketEntitled) {
    return (
      <section className="lineage-card" aria-label="点时 K 线与期权叠加">
        <h4>点时 K 线与期权叠加（PIT）</h4>
        <p role="status">
          当前会话未获受限行情展示授权（restricted_market_data），已隐藏 K
          线与点时期权活跃度、未平仓量及偏度叠加层。
        </p>
      </section>
    );
  }

  return (
    <section
      {...viewport}
      className="lineage-card"
      aria-label="点时 K 线与期权叠加"
    >
      <h4>点时 K 线与期权叠加（严格防未来函数 PIT 截止）</h4>
      <div className="lineage-overlay-controls">
        <label>
          期权交易根
          <input
            type="text"
            value={symbol}
            maxLength={24}
            onChange={(e) => setSymbol(e.target.value.toUpperCase())}
          />
        </label>
        <label>
          交易日
          <input
            type="date"
            value={sessionDate}
            onChange={(e) => setSessionDate(e.target.value)}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={latestMinute}
            onChange={(e) => setLatestMinute(e.currentTarget.checked)}
          />
          最后已收分钟（按交易日历）
        </label>
        <label>
          纽约分钟起点
          <input
            type="number"
            min={570}
            max={959}
            disabled={latestMinute}
            aria-invalid={!validMinute}
            value={minuteText}
            onChange={(e) => setMinuteText(e.target.value)}
          />
        </label>
        <label>
          期权到期日（可选）
          <input
            type="date"
            value={expiry}
            onChange={(e) => setExpiry(e.target.value)}
          />
        </label>
        <button
          type="button"
          disabled={
            !series || !sessionDate.trim() || !validMinute || overlay.isPending
          }
          onClick={() => {
            if (!validMinute) return;
            onRequestOverlay({
              symbol: symbol.trim().toUpperCase(),
              sessionDate: sessionDate.trim(),
              minute: latestMinute ? undefined : parsedMin,
              expiry: expiry.trim() || undefined,
            });
          }}
        >
          {overlay.isPending ? '读取叠加中…' : '加载 K 线与点时期权叠加'}
        </button>
      </div>
      {series ? (
        <p className="lineage-code">
          {series.listing_root} ·{' '}
          {series.asset_class === 'unknown'
            ? '待核实底层'
            : '底层 ' +
              series.underlying_id +
              (series.asset_class === 'index'
                ? ' · 指数'
                : ' · 股票或 ETF，按当时定义核实')}
        </p>
      ) : (
        <p role="alert">请输入实际挂牌根，保留数字后缀。</p>
      )}
      {!validMinute && (
        <p role="alert">请填写 570 至 959 的整数分钟，或选用最后已收分钟。</p>
      )}
      {matches && overlay.isError && (
        <div role="alert" className="job-message">
          <p>
            {overlay.denied
              ? '行情或期权叠加权限不足，已停止展示叠加层。'
              : '点时期权叠加读取失败。'}
          </p>
          {!overlay.denied && (
            <button type="button" onClick={overlay.retry}>
              重试叠加读取
            </button>
          )}
        </div>
      )}
      {matches && !overlay.denied && !overlay.isError && overlay.data && (
        <>
          <dl className="lineage-dl">
            <div>
              <dt>交易根与底层参考</dt>
              <dd>
                {overlay.data.listingRoot} ·{' '}
                {overlay.data.assetClass === 'unknown'
                  ? '底层待核实'
                  : (overlay.data.underlyingId ?? '未核实')}{' '}
                · {referenceStatus(overlay.data)}
              </dd>
            </div>
            <div>
              <dt>权利金计价覆盖</dt>
              <dd>
                {priceCoverage(
                  overlay.data.activitySummary.priced,
                  overlay.data.activitySummary.unpriced,
                  overlay.data.activitySummary.knownPremium,
                  overlay.data.activitySummary.amountReason,
                )}
              </dd>
            </div>
            <div>
              <dt>PIT 截止窗口（UTC）</dt>
              <dd>
                {formatUtcNanos(overlay.data.barOpenNs)} 至{' '}
                {formatUtcNanos(overlay.data.barCloseNs)}（分钟{' '}
                {overlay.data.barMinute}）
              </dd>
            </div>
            <div>
              <dt>底层 K 线（OHLCV）</dt>
              <dd className="lineage-candle">
                {overlay.data.underlyingBar ? (
                  <>
                    <svg
                      width="18"
                      height="24"
                      viewBox="0 0 18 24"
                      aria-hidden="true"
                    >
                      <line
                        x1="9"
                        y1="2"
                        x2="9"
                        y2="22"
                        stroke="currentColor"
                        strokeWidth="1.5"
                      />
                      <rect
                        x="4"
                        y="6"
                        width="10"
                        height="12"
                        fill="currentColor"
                        opacity="0.35"
                      />
                    </svg>
                    <span>
                      开 <code>{overlay.data.underlyingBar.open}</code> · 高{' '}
                      <code>{overlay.data.underlyingBar.high}</code> · 低{' '}
                      <code>{overlay.data.underlyingBar.low}</code> · 收{' '}
                      <code>{overlay.data.underlyingBar.close}</code>
                      {overlay.data.underlyingBar.volume
                        ? ` · 量 ${overlay.data.underlyingBar.volume}`
                        : ''}{' '}
                      （
                      {gapClassLabels[overlay.data.underlyingBar.gapClass] ??
                        overlay.data.underlyingBar.gapClass}
                      ）
                    </span>
                  </>
                ) : (
                  '该分钟无可用底层柱，未用 Greeks 补价'
                )}
              </dd>
            </div>
            <div>
              <dt>期权总成交 / Call / Put</dt>
              <dd>
                <code>{overlay.data.activitySummary.totalVolume}</code>（Call{' '}
                <code>{overlay.data.activitySummary.callVolume}</code> / Put{' '}
                <code>{overlay.data.activitySummary.putVolume}</code>）
              </dd>
            </div>
            <div>
              <dt>权利金 Call / Put / 净方向量</dt>
              <dd>
                <code>
                  {overlay.data.activitySummary.callPremium ?? '未知'}
                </code>{' '}
                /{' '}
                <code>{overlay.data.activitySummary.putPremium ?? '未知'}</code>{' '}
                · 净方向{' '}
                <code>{overlay.data.activitySummary.netSignedVolume}</code>
              </dd>
            </div>
            <div>
              <dt>点时可见总 OI（Call / Put）</dt>
              <dd>
                <code>{overlay.data.activitySummary.totalVisibleOi}</code>（Call{' '}
                <code>{overlay.data.activitySummary.visibleCallOi}</code> / Put{' '}
                <code>{overlay.data.activitySummary.visiblePutOi}</code> · P/C{' '}
                <code>
                  {overlay.data.activitySummary.putCallOiRatio ?? '未知'}
                </code>
                ）
              </dd>
            </div>
            <div>
              <dt>偏度摘要（Spot / ATM IV / 25D Skew）</dt>
              <dd>
                现价{' '}
                <code>{overlay.data.skewSummary.referenceSpot ?? '未知'}</code>{' '}
                · ATM <code>{overlay.data.skewSummary.atmIv ?? '未知'}</code> ·
                25D Put/Call{' '}
                <code>{overlay.data.skewSummary.put25dProxyIv ?? '未知'}</code>{' '}
                /{' '}
                <code>{overlay.data.skewSummary.call25dProxyIv ?? '未知'}</code>{' '}
                · Skew{' '}
                <code>{overlay.data.skewSummary.putCallIvSkew ?? '未知'}</code>
              </dd>
            </div>
            <div>
              <dt>PIT 防未来函数剔除统计</dt>
              <dd>
                可见合约 {overlay.data.activitySummary.visibleContracts} 个 ·
                剔除截止后报价{' '}
                {overlay.data.activitySummary.excludedFutureQuotes} 条 ·
                剔除截止后 OI {overlay.data.activitySummary.excludedFutureOi} 条
              </dd>
            </div>
          </dl>
          <SeriesSurface
            key={JSON.stringify([
              overlay.data.listingRoot,
              overlay.data.barCloseNs,
              overlay.data.sessionDate,
              overlay.data.barMinute,
              overlayRequest?.expiry,
            ])}
            data={overlay.data}
            requestedExpiry={overlayRequest?.expiry}
          />
          {overlay.data.chain.length > 0 && (
            <div
              className="result-table-wrap"
              role="region"
              aria-label="点时期权合约叠加表"
              tabIndex={0}
            >
              <table className="result-table">
                <thead>
                  <tr>
                    <th scope="col">实际合约 / 规格</th>
                    <th scope="col">到期日</th>
                    <th scope="col">行权价</th>
                    <th scope="col">方向</th>
                    <th scope="col">买 / 卖 / 中间价</th>
                    <th scope="col">累计成交量（笔数）</th>
                    <th scope="col">权利金 / 覆盖</th>
                    <th scope="col">点时可见 OI</th>
                    <th scope="col">IV / Gamma</th>
                  </tr>
                </thead>
                <tbody>
                  {overlay.data.chain.map((c) => (
                    <tr
                      key={[
                        c.listingRoot,
                        c.contractId,
                        c.expiry,
                        c.strike,
                        c.right,
                      ].join('|')}
                    >
                      <td>
                        <code>{c.contractId ?? c.listingRoot}</code>
                        <br />
                        <span title={c.specVersion ?? undefined}>
                          {c.specVersion?.slice(0, 12) ?? '规格待核实'}
                        </span>
                      </td>
                      <td>{c.expiry}</td>
                      <td>
                        <code>{c.strike}</code>
                      </td>
                      <td>{c.right}</td>
                      <td>
                        <code>{c.bid ?? '—'}</code> /{' '}
                        <code>{c.ask ?? '—'}</code> /{' '}
                        <code>{c.mid ?? '—'}</code>
                      </td>
                      <td>
                        <code>{c.cumulativeVolume}</code>（{c.tradeCount}）
                      </td>
                      <td>
                        {c.unpriced === '0' ? (
                          (c.knownPremium ?? '无已计价成交')
                        ) : c.unpriced == null ? (
                          '覆盖未知'
                        ) : (
                          <>
                            未知 · {c.unpriced} 张{amountReason(c.amountReason)}
                            {c.knownPremium != null && (
                              <span> · 已知小计 {c.knownPremium}</span>
                            )}
                          </>
                        )}
                      </td>
                      <td>
                        <code>{c.visibleOi ?? '未发布'}</code>
                      </td>
                      <td>
                        <code>{c.iv ?? '—'}</code> /{' '}
                        <code>{c.gamma ?? '—'}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

const researchChainByPage: Record<
  ResearchPageTarget,
  {
    upstream: { title: string; to: string; detail: string };
    focus: { title: string; detail: string };
    downstream: {
      title: string;
      to: string;
      detail: string;
      extra: readonly { label: string; to: string }[];
    };
  }
> = {
  library: {
    upstream: {
      title: '外部权威原件与数据集',
      to: '/system',
      detail: '字节摘要与分区水位核验',
    },
    focus: {
      title: '研究资料与受控研究卡',
      detail: '分节原文 · B5:I22 原表 · v1/v2',
    },
    downstream: {
      title: '研究计划 (v2/v3/v4) 与因子',
      to: '/strategies?library=studies',
      detail: '预览登记 · 留出隔离',
      extra: [{ label: '因子库 ↗', to: '/factors' }],
    },
  },
  factors: {
    upstream: {
      title: '研究卡与研究计划 (v2/v3/v4)',
      to: '/strategies?library=studies',
      detail: '原件定位与矩阵验收',
    },
    focus: {
      title: '因子定义与横截面排行',
      detail: 'Rank IC · ICIR · 相关性',
    },
    downstream: {
      title: '日线策略与 Paper 分钟策略',
      to: '/strategies',
      detail: '锁定版本依赖',
      extra: [{ label: '配置回测 ↗', to: '/backtests?view=strategy' }],
    },
  },
  strategies: {
    upstream: {
      title: '原件研究卡与获准因子',
      to: '/factors',
      detail: '不可变版本与样本外结论',
    },
    focus: {
      title: '日线策略 / 研究计划 / Paper',
      detail: '64 位 SHA-256 锁定版本',
    },
    downstream: {
      title: '配置回测、复盘与子账户绑定',
      to: '/backtests?view=strategy',
      detail: '默认关闭委托',
      extra: [
        { label: '复盘日志 ↗', to: '/review-journal' },
        { label: '子账户准备绑定 ↗', to: '/portfolio?portfolio=subaccounts' },
      ],
    },
  },
  backtests: {
    upstream: {
      title: '锁定策略版本与数据集快照',
      to: '/strategies',
      detail: '幂等作业键与精确费用',
    },
    focus: {
      title: '回测作业与运行复盘',
      detail: '模拟成交 · K 线买卖点',
    },
    downstream: {
      title: 'K 线叠加、复盘日志与子账户绑定',
      to: '/review-journal',
      detail: '离线回测桶严格隔离',
      extra: [
        { label: '行情主图 ↗', to: '/dashboard#market-chart' },
        { label: '子账户管控 ↗', to: '/portfolio?portfolio=subaccounts' },
      ],
    },
  },
};

function refKey(ref: ObjectRefView) {
  return `${ref.kind}:${ref.id}@${ref.version}#${ref.digest}`;
}

function TopologyNodeMicroMetrics({
  node,
}: {
  node: LineageSnapshotView['forwardDependencies'][number];
}) {
  if (!canDisplayLineageMetrics(node)) return null;
  const score =
    node.validationScore != null && researchDecimal(node.validationScore)
      ? node.validationScore
      : null;
  const deflated =
    node.deflatedScore != null && researchDecimal(node.deflatedScore)
      ? node.deflatedScore
      : null;
  const gaps =
    node.gapCount != null &&
    Number.isSafeInteger(node.gapCount) &&
    node.gapCount >= 0
      ? node.gapCount
      : null;
  if (score === null && deflated === null && gaps === null) return null;
  return (
    <span className="lineage-topo-metrics">
      {score !== null && (
        <span
          className="lineage-topo-metric-pill"
          title={`验证得分原值 ${score}`}
        >
          得分 {formatStat(score, 4)}
        </span>
      )}
      {deflated !== null && (
        <span
          className="lineage-topo-metric-pill"
          title={`多重检验调整得分原值 ${deflated}`}
        >
          折减 {formatStat(deflated, 4)}
        </span>
      )}
      {gaps !== null && (
        <span
          className="lineage-topo-metric-pill"
          data-gaps={gaps === 0 ? 'zero' : 'nonzero'}
        >
          缺口 {gaps}
        </span>
      )}
    </span>
  );
}

function TopologyFlowRail({
  weights,
  maxWeight,
  active,
  direction = 'converge',
}: {
  weights: readonly (string | null | undefined)[];
  maxWeight: string;
  active: boolean;
  direction?: 'converge' | 'diverge';
}) {
  const count = Math.max(1, Math.min(weights.length, 6));
  const strokeFor = (weight: string | null | undefined) => {
    if (!weight || maxWeight === '0') return 1.6;
    const pct = decimalBarPercent(weight, maxWeight);
    return Math.round((1.4 + (pct / 100) * 2.6) * 100) / 100;
  };
  return (
    <div
      className="lineage-topology-rail"
      data-active={active ? 'true' : undefined}
      data-direction={direction}
      aria-hidden="true"
    >
      <svg viewBox="0 0 44 88" preserveAspectRatio="none">
        {Array.from({ length: count }, (_, idx) => {
          const y = count === 1 ? 44 : 16 + (idx * 56) / (count - 1);
          const hasWeight = Boolean(weights[idx]);
          const strokeWidth = strokeFor(weights[idx]);
          const path =
            direction === 'converge'
              ? `M 2 ${y} C 18 ${y}, 26 44, 40 44`
              : `M 2 44 C 16 44, 24 ${y}, 40 ${y}`;
          return (
            <g key={idx}>
              <path
                d={path}
                fill="none"
                stroke="currentColor"
                strokeWidth={strokeWidth}
                data-weighted={hasWeight ? 'true' : undefined}
                className="lineage-rail-path"
              />
              {direction === 'diverge' && (
                <path
                  d={`M 35 ${y - 4} L 42 ${y} L 35 ${y + 4}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
              )}
            </g>
          );
        })}
        {direction === 'converge' && (
          <path
            d="M 35 39 L 42 44 L 35 49"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          />
        )}
      </svg>
    </div>
  );
}

function DirectedTopologyGraph({
  snapshot,
  onSelectRef,
}: {
  snapshot: LineageSnapshotView;
  onSelectRef: (ref: ObjectRefView) => void;
}) {
  const viewport = useViewportTiers();
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const rootKey = refKey(snapshot.root.objectRef);

  const connectedKeys = new Set<string>();
  const activeEdges = new Set<number>();
  if (hoveredKey) {
    connectedKeys.add(hoveredKey);
    snapshot.edges.forEach((edge, idx) => {
      const fromK = refKey(edge.from);
      const toK = refKey(edge.to);
      if (fromK === hoveredKey || toK === hoveredKey) {
        connectedKeys.add(fromK);
        connectedKeys.add(toK);
        activeEdges.add(idx);
      }
    });
    if (hoveredKey === rootKey) {
      snapshot.forwardDependencies.forEach((n) =>
        connectedKeys.add(refKey(n.objectRef)),
      );
      snapshot.reverseConsumers.forEach((n) =>
        connectedKeys.add(refKey(n.objectRef)),
      );
    } else {
      connectedKeys.add(rootKey);
    }
  }

  const upstreamSorted = [...snapshot.forwardDependencies].sort(
    (a, b) => b.distance - a.distance,
  );
  const downstreamSorted = [...snapshot.reverseConsumers].sort(
    (a, b) => a.distance - b.distance,
  );
  const weightByKey = new Map<string, string>();
  for (const node of [...upstreamSorted, ...downstreamSorted]) {
    const allowedWeight = verifiedCombinationWeight(node);
    if (allowedWeight !== null) {
      weightByKey.set(refKey(node.objectRef), allowedWeight);
    }
  }
  const maxWeight = maxDecimalMagnitude([...weightByKey.values()]);
  const upstreamActive =
    hoveredKey === rootKey ||
    upstreamSorted.some((n) => connectedKeys.has(refKey(n.objectRef)));
  const downstreamActive =
    hoveredKey === rootKey ||
    downstreamSorted.some((n) => connectedKeys.has(refKey(n.objectRef)));

  return (
    <section
      {...viewport}
      className="lineage-card lineage-topology"
      aria-label="有向证据流拓扑图"
    >
      <div className="lineage-topology-head">
        <h4>有向证据流拓扑图</h4>
        <span className="lineage-topology-summary">
          上游 {snapshot.forwardDependencies.length} 节点 · 聚焦根对象 · 下游{' '}
          {snapshot.reverseConsumers.length} 节点 · 有向边 {snapshot.totalEdges}{' '}
          条
        </span>
      </div>
      <div className="lineage-topology-columns">
        <div className="lineage-topology-col" data-stage="upstream">
          <div className="lineage-topology-col-title">上游证据源（按跳数）</div>
          {upstreamSorted.length === 0 ? (
            <p className="job-note">起点对象（无上游输入）</p>
          ) : (
            <div className="lineage-topology-nodes">
              {upstreamSorted.map((node) => {
                const key = refKey(node.objectRef);
                const dimmed = hoveredKey !== null && !connectedKeys.has(key);
                const verifiedWeight = weightByKey.get(key);
                return (
                  <button
                    key={key}
                    type="button"
                    className="lineage-topo-node"
                    data-role="upstream"
                    data-tainted={node.taintedLicense ? 'true' : undefined}
                    data-active={hoveredKey === key ? 'true' : undefined}
                    data-dimmed={dimmed ? 'true' : undefined}
                    onMouseEnter={() => setHoveredKey(key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onFocus={() => setHoveredKey(key)}
                    onBlur={() => setHoveredKey(null)}
                    onClick={() => onSelectRef(node.objectRef)}
                  >
                    <span className="lineage-topo-badges">
                      <span className="lineage-topo-hop">
                        -{node.distance} 跳
                      </span>
                      <span className="lineage-topo-kind">
                        {objectKindLabels[node.objectRef.kind] ??
                          node.objectRef.kind}
                      </span>
                      {verifiedWeight !== undefined && (
                        <span
                          className="lineage-topo-weight"
                          title={`组合权重原值 ${verifiedWeight}`}
                        >
                          w {formatStat(verifiedWeight, 2)}
                        </span>
                      )}
                      {node.taintedLicense && (
                        <span className="lineage-topo-taint">许可受限</span>
                      )}
                    </span>
                    <code className="lineage-topo-id">{node.objectRef.id}</code>
                    <small className="lineage-topo-meta">
                      版本 {node.objectRef.version} ·{' '}
                      {relationLabels[node.relation] ?? node.relation}
                    </small>
                    <TopologyNodeMicroMetrics node={node} />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <TopologyFlowRail
          weights={upstreamSorted.map((n) =>
            weightByKey.get(refKey(n.objectRef)),
          )}
          maxWeight={maxWeight}
          active={upstreamActive}
          direction="converge"
        />

        <div className="lineage-topology-col" data-stage="root">
          <div className="lineage-topology-col-title">当前锚定根对象</div>
          <div
            className="lineage-topo-node lineage-topo-root"
            data-role="root"
            data-active={hoveredKey === rootKey ? 'true' : undefined}
            tabIndex={0}
            onMouseEnter={() => setHoveredKey(rootKey)}
            onMouseLeave={() => setHoveredKey(null)}
            onFocus={() => setHoveredKey(rootKey)}
            onBlur={() => setHoveredKey(null)}
          >
            <span className="lineage-topo-badges">
              <span className="lineage-topo-hop">0 跳 · 根</span>
              <span className="lineage-topo-kind">
                {objectKindLabels[snapshot.root.objectRef.kind] ??
                  snapshot.root.objectRef.kind}
              </span>
              <span className="lineage-topo-partition">
                {snapshot.root.visibilityPartition}
              </span>
            </span>
            <code className="lineage-topo-id">
              {snapshot.root.objectRef.id}
            </code>
            <small className="lineage-topo-meta">
              版本 {snapshot.root.objectRef.version} ·{' '}
              {reviewStateLabels[snapshot.root.reviewState] ??
                snapshot.root.reviewState}
            </small>
          </div>
        </div>

        <TopologyFlowRail
          weights={downstreamSorted.map((n) =>
            weightByKey.get(refKey(n.objectRef)),
          )}
          maxWeight={maxWeight}
          active={downstreamActive}
          direction="diverge"
        />

        <div className="lineage-topology-col" data-stage="downstream">
          <div className="lineage-topology-col-title">下游消费与衍生</div>
          {downstreamSorted.length === 0 ? (
            <p className="job-note">终端对象（暂无下游引用）</p>
          ) : (
            <div className="lineage-topology-nodes">
              {downstreamSorted.map((node) => {
                const key = refKey(node.objectRef);
                const dimmed = hoveredKey !== null && !connectedKeys.has(key);
                const verifiedWeight = weightByKey.get(key);
                return (
                  <button
                    key={key}
                    type="button"
                    className="lineage-topo-node"
                    data-role="downstream"
                    data-tainted={node.taintedLicense ? 'true' : undefined}
                    data-active={hoveredKey === key ? 'true' : undefined}
                    data-dimmed={dimmed ? 'true' : undefined}
                    onMouseEnter={() => setHoveredKey(key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onFocus={() => setHoveredKey(key)}
                    onBlur={() => setHoveredKey(null)}
                    onClick={() => onSelectRef(node.objectRef)}
                  >
                    <span className="lineage-topo-badges">
                      <span className="lineage-topo-hop">
                        +{node.distance} 跳
                      </span>
                      <span className="lineage-topo-kind">
                        {objectKindLabels[node.objectRef.kind] ??
                          node.objectRef.kind}
                      </span>
                      {verifiedWeight !== undefined && (
                        <span
                          className="lineage-topo-weight"
                          title={`组合权重原值 ${verifiedWeight}`}
                        >
                          w {formatStat(verifiedWeight, 2)}
                        </span>
                      )}
                      {node.taintedLicense && (
                        <span className="lineage-topo-taint">许可受限</span>
                      )}
                    </span>
                    <code className="lineage-topo-id">{node.objectRef.id}</code>
                    <small className="lineage-topo-meta">
                      版本 {node.objectRef.version} ·{' '}
                      {relationLabels[node.relation] ?? node.relation}
                    </small>
                    <TopologyNodeMicroMetrics node={node} />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {snapshot.edges.length > 0 && (
        <div
          className="lineage-edge-strip"
          role="group"
          aria-label="有向边关系明细"
        >
          {snapshot.edges.slice(0, 12).map((edge, idx) => {
            const highlighted = activeEdges.has(idx);
            const fromKey = refKey(edge.from);
            const toKey = refKey(edge.to);
            const weightEligible =
              edge.edgeType === 'depends_on' || edge.edgeType === 'consumed_by';
            const edgeWeight = !weightEligible
              ? undefined
              : fromKey === rootKey
                ? weightByKey.get(toKey)
                : toKey === rootKey
                  ? weightByKey.get(fromKey)
                  : undefined;
            return (
              <span
                key={`${fromKey}->${toKey}-${edge.edgeType}-${idx}`}
                className="lineage-edge-pill"
                data-highlighted={highlighted ? 'true' : undefined}
              >
                <code>{edge.from.id}</code>
                <small>
                  —{relationLabels[edge.edgeType] ?? edge.edgeType}
                  {edgeWeight ? ` (${formatStat(edgeWeight, 2)})` : ''}→
                </small>
                <code>{edge.to.id}</code>
              </span>
            );
          })}
          {snapshot.edges.length > 12 && (
            <small className="job-note">
              其余 {snapshot.edges.length - 12} 条边已折叠
            </small>
          )}
        </div>
      )}
    </section>
  );
}

export function ResearchLineageView({
  open,
  onToggle,
  currentPage,
  selectedRef,
  onSelectRef,
  catalog,
  lineage,
  marketEntitled,
  overlayRequest,
  onRequestOverlay,
  overlay,
}: ResearchLineageViewProps) {
  const stage = researchChainByPage[currentPage];
  const upstreamCount = lineage.data?.forwardDependencies.length;
  const downstreamCount = lineage.data?.reverseConsumers.length;
  const [kindDraft, setKindDraft] = useState(catalog.filters?.kind ?? '');
  const [instrumentDraft, setInstrumentDraft] = useState(
    catalog.filters?.instrument ?? '',
  );
  const [topicDraft, setTopicDraft] = useState(catalog.filters?.topic ?? '');
  const [qualityDraft, setQualityDraft] = useState(
    catalog.filters?.qualityStatus ?? '',
  );
  const [reviewDraft, setReviewDraft] = useState(
    catalog.filters?.reviewState ?? '',
  );
  const [partitionDraft, setPartitionDraft] = useState(
    catalog.filters?.visibilityPartition ?? '',
  );
  const nextCursor = catalog.nextCursor ?? catalog.data?.nextCursor ?? null;

  return (
    <section
      id="research-lineage-panel"
      className="backtest-panel lineage-shell"
      aria-label="研究对象全血缘与期权叠加"
    >
      <div className="lineage-header">
        <div className="causal-vein-stages">
          <span className="causal-vein-tag">投研证据链</span>
          <div className="causal-stage" data-role="upstream">
            <small>上游输入 / 来源</small>
            <div className="causal-stage-main">
              <Link to={stage.upstream.to}>{stage.upstream.title}</Link>
              <span>
                {upstreamCount !== undefined
                  ? `${upstreamCount} 项上游依赖`
                  : stage.upstream.detail}
              </span>
            </div>
          </div>
          <span className="causal-arrow" aria-hidden="true">
            →
          </span>
          <div className="causal-stage" data-role="focus">
            <small>当前聚焦对象</small>
            <div className="causal-stage-main">
              <strong>
                {lineage.data?.root.metadata?.title ?? stage.focus.title}
              </strong>
              <span className="lineage-code">
                {selectedRef
                  ? formatObjectRefShort(selectedRef)
                  : stage.focus.detail}
              </span>
            </div>
          </div>
          <span className="causal-arrow" aria-hidden="true">
            →
          </span>
          <div className="causal-stage" data-role="downstream">
            <small>下游消费 / 去向</small>
            <div className="causal-stage-main">
              <Link to={stage.downstream.to}>{stage.downstream.title}</Link>
              <span>
                {downstreamCount !== undefined
                  ? `${downstreamCount} 项下游消费`
                  : stage.downstream.detail}
              </span>
            </div>
            <div className="causal-stage-links">
              {stage.downstream.extra.map((link) => (
                <Link key={link.to} to={link.to}>
                  {link.label}
                </Link>
              ))}
            </div>
          </div>
        </div>
        <button
          type="button"
          className="causal-vein-toggle"
          aria-expanded={open}
          onClick={() => onToggle(!open)}
        >
          {open ? '收起血缘面板' : '展开血缘与期权叠加'}
        </button>
      </div>
      {open && (
        <>
          <div className="lineage-toolbar" style={{ marginTop: '0.75rem' }}>
            {catalog.isPending && (
              <span role="status">正在读取研究对象目录…</span>
            )}
            {catalog.isError && (
              <div role="alert" className="job-message">
                <span>
                  {catalog.denied
                    ? '当前会话无权读取研究对象目录。'
                    : '研究对象目录读取失败。'}
                </span>
                {!catalog.denied && (
                  <button type="button" onClick={catalog.retry}>
                    重新读取目录
                  </button>
                )}
              </div>
            )}
            {catalog.data && (
              <>
                <label>
                  已发布研究对象（共 {catalog.data.total} 项
                  {catalog.data.activeReleaseId
                    ? ` · 发布集 ${catalog.data.activeReleaseId}`
                    : ''}
                  ）
                  <select
                    aria-label="选择研究对象查看血缘"
                    value={
                      selectedRef
                        ? `${selectedRef.kind}|${selectedRef.id}|${selectedRef.version}|${selectedRef.digest}`
                        : ''
                    }
                    onChange={(e) => {
                      const [kind, id, version, digest = ''] =
                        e.target.value.split('|');
                      if (kind && id && version) {
                        onSelectRef({ kind, id, version, digest });
                      }
                    }}
                  >
                    <option value="">请选择研究对象</option>
                    {catalog.data.items.map((item) => {
                      const r = item.objectRef;
                      const val = `${r.kind}|${r.id}|${r.version}|${r.digest}`;
                      return (
                        <option key={val} value={val}>
                          [{objectKindLabels[r.kind] ?? r.kind}]{' '}
                          {item.metadata?.title ?? r.id} · {r.version}
                        </option>
                      );
                    })}
                  </select>
                </label>
                {nextCursor && catalog.onLoadMore && (
                  <button
                    type="button"
                    disabled={catalog.isLoadingMore}
                    onClick={catalog.onLoadMore}
                  >
                    {catalog.isLoadingMore ? '正在加载更多…' : '加载更多目录项'}
                  </button>
                )}
              </>
            )}
            {catalog.onApplyFilters && (
              <details className="lineage-catalog-filters">
                <summary>
                  服务端目录筛选（类型 / 标的 / 主题 / 分区 / 质量 / 审核）
                </summary>
                <form
                  className="lineage-toolbar"
                  onSubmit={(event) => {
                    event.preventDefault();
                    catalog.onApplyFilters?.({
                      kind: kindDraft.trim() || undefined,
                      instrument: instrumentDraft.trim() || undefined,
                      topic: topicDraft.trim() || undefined,
                      qualityStatus: qualityDraft || undefined,
                      reviewState: reviewDraft || undefined,
                      visibilityPartition: partitionDraft || undefined,
                    });
                  }}
                >
                  <label>
                    对象类型
                    <select
                      aria-label="目录筛选类型"
                      value={kindDraft}
                      onChange={(e) => setKindDraft(e.target.value)}
                    >
                      <option value="">全部类型</option>
                      {Object.entries(objectKindLabels).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label} ({k})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    标的筛选
                    <input
                      aria-label="目录筛选标的"
                      value={instrumentDraft}
                      onChange={(e) => setInstrumentDraft(e.target.value)}
                      placeholder="如 SPY.ARCA"
                    />
                  </label>
                  <label>
                    主题筛选
                    <input
                      aria-label="目录筛选主题"
                      value={topicDraft}
                      onChange={(e) => setTopicDraft(e.target.value)}
                      placeholder="如 momentum"
                    />
                  </label>
                  <label>
                    可见分区
                    <select
                      aria-label="目录筛选可见分区"
                      value={partitionDraft}
                      onChange={(e) => setPartitionDraft(e.target.value)}
                    >
                      <option value="">全部可见分区</option>
                      <option value="dev">研发分区 (dev)</option>
                      <option value="holdout">留出分区 (holdout)</option>
                    </select>
                  </label>
                  <label>
                    质量状态
                    <select
                      aria-label="目录筛选质量"
                      value={qualityDraft}
                      onChange={(e) => setQualityDraft(e.target.value)}
                    >
                      <option value="">全部质量</option>
                      {Object.entries(qualityStatusLabels).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label} ({k})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    审核状态
                    <select
                      aria-label="目录筛选审核状态"
                      value={reviewDraft}
                      onChange={(e) => setReviewDraft(e.target.value)}
                    >
                      <option value="">全部审核状态</option>
                      {Object.entries(reviewStateLabels).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label} ({k})
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="submit">应用目录筛选</button>
                  <button
                    type="button"
                    onClick={() => {
                      setKindDraft('');
                      setInstrumentDraft('');
                      setTopicDraft('');
                      setPartitionDraft('');
                      setQualityDraft('');
                      setReviewDraft('');
                      catalog.onApplyFilters?.({});
                    }}
                  >
                    重置目录筛选
                  </button>
                </form>
              </details>
            )}
          </div>

          {!catalog.isError &&
            catalog.data &&
            catalog.data.items.length === 0 &&
            !selectedRef && (
              <p role="status" className="job-note">
                当前目录暂无已发布研究对象。
              </p>
            )}

          {selectedRef && (
            <>
              {lineage.isPending && (
                <p role="status">正在读取对象血缘与验证摘要…</p>
              )}
              {lineage.isError && (
                <div role="alert" className="job-message">
                  <p>
                    {lineage.denied
                      ? '当前会话无权读取该研究对象血缘。'
                      : lineage.notFound
                        ? '未找到匹配的精确版本对象或摘要已变更，拒绝降级为可变版本。'
                        : '研究对象血缘读取失败。'}
                  </p>
                  {!lineage.denied && (
                    <button type="button" onClick={lineage.retry}>
                      重试血缘读取
                    </button>
                  )}
                </div>
              )}
              {lineage.data && (
                <>
                  <div
                    className="lineage-card"
                    style={{ marginTop: '0.75rem' }}
                  >
                    <div className="lineage-header">
                      <div>
                        <h4>
                          {lineage.data.root.metadata?.title ??
                            lineage.data.root.objectRef.id}
                        </h4>
                        <p className="lineage-code">
                          {lineage.data.root.canonicalUri}
                        </p>
                      </div>
                      <RefLinks
                        refValue={lineage.data.root.objectRef}
                        currentPage={currentPage}
                      />
                    </div>
                    <dl className="lineage-dl">
                      <div>
                        <dt>对象类型 / 分类</dt>
                        <dd>
                          {objectKindLabels[lineage.data.root.objectRef.kind] ??
                            lineage.data.root.objectRef.kind}{' '}
                          ·{' '}
                          {categoryLabels[lineage.data.root.category] ??
                            lineage.data.root.category}
                        </dd>
                      </div>
                      <div>
                        <dt>精确版本 / 摘要</dt>
                        <dd className="lineage-code">
                          {lineage.data.root.objectRef.version} ·{' '}
                          {lineage.data.root.objectRef.digest}
                        </dd>
                      </div>
                      <div>
                        <dt>审核状态 / 质量</dt>
                        <dd>
                          {reviewStateLabels[lineage.data.root.reviewState] ??
                            lineage.data.root.reviewState}{' '}
                          ·{' '}
                          {qualityStatusLabels[
                            lineage.data.root.qualityStatus
                          ] ?? lineage.data.root.qualityStatus}
                        </dd>
                      </div>
                      <div>
                        <dt>可见分区 / 许可</dt>
                        <dd>
                          {lineage.data.root.visibilityPartition} ·{' '}
                          <code>{lineage.data.root.license.licenseId}</code>
                          {lineage.data.root.license.expiresAtNs != null && (
                            <span>
                              {' '}
                              · 许可到期{' '}
                              {formatUtcNanos(
                                lineage.data.root.license.expiresAtNs,
                              )}
                            </span>
                          )}
                          {lineage.data.root.license.revoked && (
                            <span className="lineage-warn">（许可已吊销）</span>
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>血缘完整性核验</dt>
                        <dd
                          className={
                            lineage.data.integrity.holdoutLeakDetected ||
                            lineage.data.integrity.licenseTainted ||
                            lineage.data.integrity.hasCycles ||
                            lineage.data.integrity.danglingRefsCount > 0
                              ? 'lineage-warn'
                              : undefined
                          }
                        >
                          {lineage.data.integrity.holdoutLeakDetected
                            ? '检测到留出泄漏 · '
                            : '无留出泄漏 · '}
                          {lineage.data.integrity.licenseTainted
                            ? '许可受限传染 · '
                            : '许可链洁净 · '}
                          {lineage.data.integrity.hasCycles
                            ? '存在环 · '
                            : '无环 DAG · '}
                          悬空引用 {lineage.data.integrity.danglingRefsCount}
                          （共 {lineage.data.totalEdges} 条边）
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <MetadataCards item={lineage.data.root} />

                  <DirectedTopologyGraph
                    snapshot={lineage.data}
                    onSelectRef={onSelectRef}
                  />

                  <div className="lineage-grid">
                    <section className="lineage-card" aria-label="上游依赖血缘">
                      <h4>
                        上游输入依赖（{lineage.data.forwardDependencies.length}
                        ）
                      </h4>
                      {lineage.data.forwardDependencies.length === 0 ? (
                        <p className="job-note">无上游研究对象依赖。</p>
                      ) : (
                        <ul className="lineage-neighbors">
                          {lineage.data.forwardDependencies.map((dep) => (
                            <li
                              key={`${dep.objectRef.kind}:${dep.objectRef.id}@${dep.objectRef.version}#${dep.objectRef.digest}`}
                            >
                              <div>
                                <strong>{dep.title ?? dep.objectRef.id}</strong>{' '}
                                <small>
                                  （
                                  {relationLabels[dep.relation] ?? dep.relation}{' '}
                                  · {dep.distance} 跳）
                                </small>
                                <div className="lineage-code">
                                  {formatObjectRefShort(dep.objectRef)}
                                </div>
                                <LineageMetrics item={dep} />
                              </div>
                              <div className="lineage-links">
                                <button
                                  type="button"
                                  onClick={() => onSelectRef(dep.objectRef)}
                                >
                                  查看血缘
                                </button>
                                <Link to={objectRefHref(dep.objectRef)}>
                                  打开对象页 ↗
                                </Link>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>

                    <section className="lineage-card" aria-label="下游消费血缘">
                      <h4>
                        下游消费与产出（{lineage.data.reverseConsumers.length}）
                      </h4>
                      {lineage.data.reverseConsumers.length === 0 ? (
                        <p className="job-note">暂无下游策略或报告引用。</p>
                      ) : (
                        <ul className="lineage-neighbors">
                          {lineage.data.reverseConsumers.map((consumer) => (
                            <li
                              key={`${consumer.objectRef.kind}:${consumer.objectRef.id}@${consumer.objectRef.version}#${consumer.objectRef.digest}`}
                            >
                              <div>
                                <strong>
                                  {consumer.title ?? consumer.objectRef.id}
                                </strong>{' '}
                                <small>
                                  （
                                  {relationLabels[consumer.relation] ??
                                    consumer.relation}{' '}
                                  · {consumer.distance} 跳）
                                </small>
                                <div className="lineage-code">
                                  {formatObjectRefShort(consumer.objectRef)}
                                </div>
                                <LineageMetrics item={consumer} />
                              </div>
                              <div className="lineage-links">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSelectRef(consumer.objectRef)
                                  }
                                >
                                  查看血缘
                                </button>
                                <Link to={objectRefHref(consumer.objectRef)}>
                                  打开对象页 ↗
                                </Link>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  </div>

                  <OptionOverlayPanel
                    key={`${lineage.data.root.objectRef.kind}:${lineage.data.root.objectRef.id}@${lineage.data.root.objectRef.version}`}
                    defaultSymbol={extractTickerRoot(
                      lineage.data.root.instruments[0] ?? 'SPY',
                    )}
                    defaultDate={defaultSessionDateFromNanos(
                      lineage.data.root.asOfNs,
                    )}
                    marketEntitled={marketEntitled}
                    overlayRequest={overlayRequest}
                    onRequestOverlay={onRequestOverlay}
                    overlay={overlay}
                  />
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
