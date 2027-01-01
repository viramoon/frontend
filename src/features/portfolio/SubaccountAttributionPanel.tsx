import { DailyAttribution, PagedDailyAttribution } from './DailyAttribution';
import { useViewportTiers } from '../../hooks/useViewportTiers';
import type { TimedEntityDetail as EntityAccountDetail } from '../../api/subaccountsWeb';
import { useState } from 'react';
import type { EntityAccountView } from '../../api/generated/types.gen';
import {
  ENVIRONMENT_LABELS,
  EXTERNAL_UNASSIGNED_KEY,
  VIEWING_PRESETS_STORAGE_KEY,
  projectDetailForViewingTarget,
  type ProjectedViewingSummary,
  type SavedViewingPreset,
  type TimelineAnnotation,
  type ViewingTargetSpec,
} from '../../domain/subaccountAttribution';

function loadSavedPresets(): SavedViewingPreset[] {
  try {
    const raw = window.localStorage.getItem(VIEWING_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedViewingPreset =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        Boolean(item.target) &&
        typeof item.target.entityId === 'string',
    );
  } catch {
    return [];
  }
}

function persistPresets(presets: SavedViewingPreset[]) {
  try {
    window.localStorage.setItem(
      VIEWING_PRESETS_STORAGE_KEY,
      JSON.stringify(presets),
    );
  } catch {
    /* Storage quota or privacy mode fallback: in-memory state remains usable. */
  }
}

function TargetSummaryCard({
  heading,
  projected,
}: {
  heading: string;
  projected: ProjectedViewingSummary;
}) {
  return (
    <div className="ac-panel ac-view-card">
      <div className="ac-row">
        <h4>{heading}</h4>
        <span className="ac-unit">
          {ENVIRONMENT_LABELS[projected.environment] ?? projected.environment} ·{' '}
          {projected.currency}
        </span>
      </div>
      <p className="ac-muted">{projected.scopeLabel}</p>
      <dl className="ac-strip">
        <div className="ac-metric">
          <dt>净值（NAV）</dt>
          <dd className="ac-amount">{projected.navText}</dd>
        </div>
        <div className="ac-metric">
          <dt>本金与分配</dt>
          <dd className="ac-amount">{projected.allocatedOrVerifiedText}</dd>
        </div>
        <div className="ac-metric">
          <dt>可用 / 预留现金</dt>
          <dd className="ac-amount">
            {projected.availableCashText} / {projected.reservedCashText}
          </dd>
        </div>
        <div className="ac-metric">
          <dt>已实现盈亏</dt>
          <dd className="ac-amount">{projected.realizedPnlText}</dd>
        </div>
        <div className="ac-metric">
          <dt>未实现盈亏</dt>
          <dd className="ac-amount">{projected.unrealizedPnlText}</dd>
        </div>
        <div className="ac-metric">
          <dt>已知手续费 / 当前回撤</dt>
          <dd className="ac-amount">
            {projected.feesPaidText} · {projected.drawdownBpsText}
          </dd>
        </div>
      </dl>
      <p className="ac-muted">{projected.capitalTransferNote}</p>

      {projected.bucketNote ? (
        <p>{projected.bucketNote}</p>
      ) : (
        <div
          className="ac-scroll"
          role="region"
          aria-label={`${heading}五桶收益归因`}
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                <th scope="col">归因分桶</th>
                <th scope="col">已实现计入口径</th>
                <th scope="col">完备状态</th>
                <th scope="col">已实现净收益</th>
                <th scope="col">未实现浮盈亏</th>
                <th scope="col">已知手续费</th>
                <th scope="col">事件 / 成交笔数</th>
                <th scope="col">未知原因</th>
              </tr>
            </thead>
            <tbody>
              {projected.buckets.map((b) => (
                <tr key={b.key}>
                  <th scope="row">{b.label}</th>
                  <td>
                    {b.countsTowardRealizedPnl
                      ? '计入真实/模拟已实现'
                      : '严禁计入已实现'}
                  </td>
                  <td>{b.completenessBadge}</td>
                  <td className="ac-amount">{b.realizedDisplay}</td>
                  <td className="ac-amount">{b.unrealizedDisplay}</td>
                  <td className="ac-amount">{b.feesDisplay}</td>
                  <td>
                    {b.filledEventCount} / {b.eventCount}（
                    {b.totalFilledSharesAbs} 股）
                  </td>
                  <td>
                    {b.unknownReasonsText.length
                      ? b.unknownReasonsText.join('、')
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function TimelineChartAndTrace({
  projected,
}: {
  projected: ProjectedViewingSummary;
}) {
  const [selectedId, setSelectedId] = useState<string>('');
  const viewport = useViewportTiers();
  const annotations = projected.annotations;
  const active: TimelineAnnotation | undefined =
    annotations.find((a) => a.id === selectedId) ?? annotations[0];

  const priceLinePoints = annotations
    .filter((a) => a.priceText !== null)
    .map((a) => `${a.chartX},${a.chartY}`)
    .join(' ');

  return (
    <div
      {...viewport}
      className="ac-panel"
      role="group"
      aria-label="开平仓信号与风控拦截追溯图表"
    >
      <div className="ac-row">
        <h4>开平仓信号、事前风控拦截与成交追溯图表</h4>
        <span className="ac-muted">
          共 {annotations.length} 个标注事件 · 点击任一标注查看完整链路追溯
        </span>
      </div>

      {annotations.length === 0 ? (
        <p className="ac-note">
          当前独立查看筛选条件下暂无开平仓信号、风控拦截或成交事件。
        </p>
      ) : (
        <>
          <div className="ac-trace-chart-wrap">
            <svg
              viewBox="0 0 1000 100"
              preserveAspectRatio="none"
              className="ac-trace-svg"
              aria-hidden="true"
            >
              {[20, 50, 80].map((y) => (
                <line
                  key={y}
                  x1="0"
                  x2="1000"
                  y1={y}
                  y2={y}
                  stroke="var(--line)"
                  strokeDasharray="4 6"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              {priceLinePoints && (
                <polyline
                  points={priceLinePoints}
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {annotations.map((ev) => (
                <circle
                  key={ev.id}
                  cx={ev.chartX}
                  cy={ev.chartY}
                  r={active?.id === ev.id ? 5 : 3.5}
                  fill={
                    ev.kind === 'risk_block'
                      ? 'var(--color-down)'
                      : ev.kind === 'fill'
                        ? 'var(--color-up)'
                        : 'var(--accent)'
                  }
                />
              ))}
            </svg>
            <div
              className="ac-trace-markers"
              role="group"
              aria-label="图表事件标注点"
            >
              {annotations.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  className="ac-trace-pin"
                  data-kind={ev.kind}
                  aria-pressed={active?.id === ev.id}
                  onClick={() => setSelectedId(ev.id)}
                  title={`${ev.kindLabel} · ${ev.symbol} · ${ev.trackingId}`}
                >
                  {ev.kindLabel} · {ev.symbol}
                </button>
              ))}
            </div>
          </div>

          <div
            className="ac-scroll"
            role="region"
            aria-label="标注事件时间线表"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">事件类型 / 追溯</th>
                  <th scope="col">时间 UTC</th>
                  <th scope="col">子账户 / 归属</th>
                  <th scope="col">策略版本</th>
                  <th scope="col">标的 / 方向</th>
                  <th scope="col">数量</th>
                  <th scope="col">价格</th>
                  <th scope="col">手续费 / 滑点</th>
                  <th scope="col">逐笔盈亏或状态</th>
                </tr>
              </thead>
              <tbody>
                {annotations.map((ev) => (
                  <tr key={ev.id} data-selected={active?.id === ev.id}>
                    <th scope="row">
                      <button
                        type="button"
                        className="ac-link"
                        aria-pressed={active?.id === ev.id}
                        onClick={() => setSelectedId(ev.id)}
                      >
                        {ev.kindLabel}（{ev.trackingId}）
                      </button>
                    </th>
                    <td>{ev.isoTime.slice(0, 19).replace('T', ' ')}</td>
                    <td>{ev.subAccountId}</td>
                    <td>{ev.strategyVersion ?? '—'}</td>
                    <td>
                      {ev.symbol} · {ev.side}
                    </td>
                    <td className="ac-amount">{ev.quantityText}</td>
                    <td className="ac-amount">{ev.priceText ?? '—'}</td>
                    <td className="ac-amount">
                      {ev.feeText} / {ev.slippageText}
                    </td>
                    <td>{ev.blockReason ?? ev.pnlText}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {active && (
            <div
              className="ac-trace-drawer"
              role="region"
              aria-label="选中标注追溯详情"
            >
              <div className="ac-row">
                <strong>
                  追溯详情：{active.kindLabel} · {active.symbol}
                </strong>
                <code>tracking_id: {active.trackingId}</code>
              </div>
              <dl className="ac-detail-grid">
                <div className="ac-metric">
                  <dt>事件时间戳（UTC）</dt>
                  <dd>{active.isoTime}</dd>
                </div>
                <div className="ac-metric">
                  <dt>所属账户 / 子账户</dt>
                  <dd>
                    {active.entityId} ({active.environment}) /{' '}
                    {active.subAccountId}
                  </dd>
                </div>
                <div className="ac-metric">
                  <dt>绑定策略版本</dt>
                  <dd>
                    {active.strategyVersion ?? '无策略绑定（外部或实体级）'}
                  </dd>
                </div>
                <div className="ac-metric">
                  <dt>生效风控规则版本</dt>
                  <dd>{active.riskRuleVersion}</dd>
                </div>
                <div className="ac-metric">
                  <dt>输入与委托摘要</dt>
                  <dd>{active.inputSummary}</dd>
                </div>
                <div className="ac-metric">
                  <dt>价格 / 费用 / 滑点</dt>
                  <dd>
                    价格 {active.priceText ?? '未知'} · 费用 {active.feeText} ·
                    滑点 {active.slippageText}
                  </dd>
                </div>
                <div className="ac-metric">
                  <dt>拦截原因或盈亏归属</dt>
                  <dd>{active.blockReason ?? active.pnlText}</dd>
                </div>
              </dl>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function SubaccountAttributionPanel({
  entities,
  detailsByEntity,
  failedDetails = {},
  onEnsureEntityDetail,
  executionTargetBadge,
  onDailyDenied,
}: {
  entities: readonly EntityAccountView[];
  failedDetails?: Record<string, () => void>;
  detailsByEntity: Readonly<Record<string, EntityAccountDetail | undefined>>;
  onEnsureEntityDetail?: (entityId: string) => void;
  executionTargetBadge?: string;
  onDailyDenied?: () => void;
}) {
  const viewport = useViewportTiers();
  const firstEntityId = entities[0]?.account_id ?? '';
  const [primaryTarget, setPrimaryTarget] = useState<ViewingTargetSpec>({
    entityId: firstEntityId,
    subAccountId: '',
    strategyVersion: '',
    symbol: '',
    fromDate: '',
    toDate: '',
  });
  const [compareEnabled, setCompareEnabled] = useState(false);
  const [compareTarget, setCompareTarget] = useState<ViewingTargetSpec>({
    entityId: entities[1]?.account_id ?? firstEntityId,
    subAccountId: '',
    strategyVersion: '',
    symbol: '',
    fromDate: '',
    toDate: '',
  });
  const [presets, setPresets] = useState<SavedViewingPreset[]>(() =>
    loadSavedPresets(),
  );
  const [presetName, setPresetName] = useState('');

  const resolvedPrimaryEntityId = entities.some(
    (e) => e.account_id === primaryTarget.entityId,
  )
    ? primaryTarget.entityId
    : firstEntityId;
  const resolvedCompareEntityId = entities.some(
    (e) => e.account_id === compareTarget.entityId,
  )
    ? compareTarget.entityId
    : (entities[1]?.account_id ?? firstEntityId);

  const primaryDetail = resolvedPrimaryEntityId
    ? detailsByEntity[resolvedPrimaryEntityId]
    : undefined;
  const compareDetail =
    compareEnabled && resolvedCompareEntityId
      ? detailsByEntity[resolvedCompareEntityId]
      : undefined;

  const primaryProjected = primaryDetail
    ? projectDetailForViewingTarget(primaryDetail, {
        ...primaryTarget,
        entityId: resolvedPrimaryEntityId,
      })
    : null;
  const compareProjected =
    compareEnabled && compareDetail
      ? projectDetailForViewingTarget(compareDetail, {
          ...compareTarget,
          entityId: resolvedCompareEntityId,
        })
      : null;

  function updatePrimary(patch: Partial<ViewingTargetSpec>) {
    const next = {
      ...(primaryProjected?.target ?? primaryTarget),
      entityId: resolvedPrimaryEntityId,
      ...patch,
    };
    if (patch.entityId && patch.entityId !== resolvedPrimaryEntityId) {
      next.subAccountId = '';
      next.strategyVersion = '';
      next.symbol = '';
      onEnsureEntityDetail?.(patch.entityId);
    }
    setPrimaryTarget(next);
  }

  function updateCompare(patch: Partial<ViewingTargetSpec>) {
    const next = {
      ...(compareProjected?.target ?? compareTarget),
      entityId: resolvedCompareEntityId,
      ...patch,
    };
    if (patch.entityId && patch.entityId !== resolvedCompareEntityId) {
      next.subAccountId = '';
      next.strategyVersion = '';
      next.symbol = '';
      onEnsureEntityDetail?.(patch.entityId);
    }
    setCompareTarget(next);
  }

  function savePreset() {
    const clean = presetName.trim();
    if (!clean) return;
    const item: SavedViewingPreset = {
      id: `preset-${Date.now()}`,
      name: clean,
      target: {
        ...(primaryProjected?.target ?? primaryTarget),
        entityId: resolvedPrimaryEntityId,
      },
    };
    const next = [item, ...presets.filter((p) => p.name !== clean)].slice(
      0,
      12,
    );
    setPresets(next);
    persistPresets(next);
    setPresetName('');
  }

  function deletePreset(id: string) {
    const next = presets.filter((p) => p.id !== id);
    setPresets(next);
    persistPresets(next);
  }

  return (
    <section
      {...viewport}
      className="ac-panel"
      aria-label="独立查看对象收益归因与追溯"
    >
      <div className="ac-row">
        <div>
          <h3>独立查看对象选择器、五桶收益归因与开平仓追溯</h3>
          <p className="ac-muted">
            只读视角隔离：切换此处的观察实体账户、虚拟子账户、策略版本、标的或日期区间，绝不会修改任何后台执行目标或绑定状态。
            {executionTargetBadge ? `（${executionTargetBadge}）` : ''}
          </p>
        </div>
        <button
          type="button"
          aria-pressed={compareEnabled}
          onClick={() => {
            const next = !compareEnabled;
            setCompareEnabled(next);
            if (next && resolvedCompareEntityId) {
              onEnsureEntityDetail?.(resolvedCompareEntityId);
            }
          }}
        >
          {compareEnabled ? '关闭双对象并排对比' : '开启双对象并排对比'}
        </button>
      </div>

      <div className="ac-filters" role="group" aria-label="主观察对象筛选">
        <label>
          观察实体账户
          <select
            aria-label="观察实体账户"
            value={resolvedPrimaryEntityId}
            onChange={(e) => updatePrimary({ entityId: e.currentTarget.value })}
          >
            {entities.map((ent) => (
              <option key={ent.account_id} value={ent.account_id}>
                {ent.account_id} ({ent.environment.toUpperCase()} ·{' '}
                {ent.currency})
              </option>
            ))}
          </select>
        </label>
        <label>
          观察虚拟子账户
          <select
            aria-label="观察虚拟子账户"
            value={
              primaryProjected?.target.subAccountId ??
              primaryTarget.subAccountId
            }
            onChange={(e) =>
              updatePrimary({ subAccountId: e.currentTarget.value })
            }
          >
            <option value="">全部子账户汇总（不重复累加）</option>
            {(
              primaryProjected?.availableSubAccounts ??
              entities
                .find((e) => e.account_id === resolvedPrimaryEntityId)
                ?.sub_accounts.map((s) => s.sub_account_id) ??
              []
            ).map((subId) => (
              <option key={subId} value={subId}>
                {subId}
              </option>
            ))}
            <option value={EXTERNAL_UNASSIGNED_KEY}>
              external_unassigned（外部手工及未归属）
            </option>
          </select>
        </label>
        <label>
          观察策略版本
          <select
            aria-label="观察策略版本"
            value={
              primaryProjected?.target.strategyVersion ??
              primaryTarget.strategyVersion
            }
            onChange={(e) =>
              updatePrimary({ strategyVersion: e.currentTarget.value })
            }
          >
            <option value="">全部策略版本</option>
            {(primaryProjected?.availableStrategies ?? []).map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </label>
        <label>
          观察标的
          <select
            aria-label="观察标的"
            value={primaryProjected?.target.symbol ?? primaryTarget.symbol}
            onChange={(e) => updatePrimary({ symbol: e.currentTarget.value })}
          >
            <option value="">全部标的</option>
            {(primaryProjected?.availableSymbols ?? []).map((sym) => (
              <option key={sym} value={sym}>
                {sym}
              </option>
            ))}
          </select>
        </label>
        <label>
          观察起始日
          <input
            type="date"
            aria-label="观察起始日"
            value={primaryTarget.fromDate}
            onChange={(e) => updatePrimary({ fromDate: e.currentTarget.value })}
          />
        </label>
        <label>
          观察截止日
          <input
            type="date"
            aria-label="观察截止日"
            value={primaryTarget.toDate}
            onChange={(e) => updatePrimary({ toDate: e.currentTarget.value })}
          />
        </label>
      </div>

      <div className="ac-filters" role="group" aria-label="观察视角预设管理">
        <label>
          视角预设名称
          <input
            aria-label="视角预设名称"
            value={presetName}
            maxLength={40}
            placeholder="例如：Paper日内Alpha复盘"
            onChange={(e) => setPresetName(e.currentTarget.value)}
          />
        </label>
        <button
          type="button"
          disabled={!presetName.trim()}
          onClick={savePreset}
        >
          保存视角预设
        </button>
        {presets.map((p) => (
          <span key={p.id} className="ac-preset-chip">
            <button
              type="button"
              onClick={() => {
                onEnsureEntityDetail?.(p.target.entityId);
                setPrimaryTarget(p.target);
              }}
            >
              套用预设：{p.name}
            </button>
            <button
              type="button"
              aria-label={`删除预设 ${p.name}`}
              onClick={() => deletePreset(p.id)}
            >
              ×
            </button>
          </span>
        ))}
      </div>

      {compareEnabled && (
        <div className="ac-filters" role="group" aria-label="对比观察对象筛选">
          <label>
            对比实体账户
            <select
              aria-label="对比实体账户"
              value={resolvedCompareEntityId}
              onChange={(e) =>
                updateCompare({ entityId: e.currentTarget.value })
              }
            >
              {entities.map((ent) => (
                <option key={ent.account_id} value={ent.account_id}>
                  {ent.account_id} ({ent.environment.toUpperCase()} ·{' '}
                  {ent.currency})
                </option>
              ))}
            </select>
          </label>
          <label>
            对比虚拟子账户
            <select
              aria-label="对比虚拟子账户"
              value={
                compareProjected?.target.subAccountId ??
                compareTarget.subAccountId
              }
              onChange={(e) =>
                updateCompare({ subAccountId: e.currentTarget.value })
              }
            >
              <option value="">全部子账户汇总</option>
              {(
                compareProjected?.availableSubAccounts ??
                entities
                  .find((e) => e.account_id === resolvedCompareEntityId)
                  ?.sub_accounts.map((s) => s.sub_account_id) ??
                []
              ).map((subId) => (
                <option key={subId} value={subId}>
                  {subId}
                </option>
              ))}
              <option value={EXTERNAL_UNASSIGNED_KEY}>
                external_unassigned（外部手工及未归属）
              </option>
            </select>
          </label>
        </div>
      )}

      {Object.hasOwn(failedDetails, resolvedPrimaryEntityId) ? (
        <p>当前观察对象归因明细暂不可用</p>
      ) : !primaryProjected ? (
        <p className="ac-note" role="status">
          正在加载所选观察对象的五桶归因与追溯明细…
        </p>
      ) : (
        <>
          <div className={compareEnabled ? 'ac-compare-grid' : ''}>
            <TargetSummaryCard
              heading="观察对象 A"
              projected={primaryProjected}
            />
            {compareEnabled &&
              (compareProjected ? (
                <TargetSummaryCard
                  heading="对比观察对象 B"
                  projected={compareProjected}
                />
              ) : (
                <div className="ac-panel">
                  <p className="ac-note">
                    {Object.hasOwn(failedDetails, resolvedCompareEntityId)
                      ? '对比观察对象明细暂不可用'
                      : '正在读取对比观察对象明细…'}
                  </p>
                </div>
              ))}
          </div>
          {primaryDetail &&
            (onDailyDenied && primaryDetail.daily_attribution_series?.length ? (
              <PagedDailyAttribution
                key={JSON.stringify([
                  primaryDetail.entity.account_id,
                  primaryProjected.target.subAccountId,
                ])}
                detail={primaryDetail}
                target={primaryProjected.target}
                onDenied={onDailyDenied}
              />
            ) : (
              <DailyAttribution
                detail={primaryDetail}
                target={primaryProjected.target}
              />
            ))}
          <TimelineChartAndTrace projected={primaryProjected} />
        </>
      )}
    </section>
  );
}
