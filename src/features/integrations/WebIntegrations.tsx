import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { guestBoardEnabled } from '../../api/guest';
import type {
  CatalogEntry,
  MarketResult,
  Settings,
  TestEvidence,
  TestView,
} from '../../api/generated/types.gen';
import type {
  ManagedChange,
  ManagedIntegration,
  WebIntegrationsAdapter,
} from '../../api/integrationsWeb';
import { CausalLineageBar } from '../../components/CausalLineageBar';
import {
  attemptLabels,
  OperationsReadState,
  UtcTime,
  useOperation,
} from '../../components/OperationsStates';
import { extractReplayParams } from '../../domain/market/symbolNavigation';

import { ProductionPanel } from './ProductionPanel';
import { useProductionStatus } from '../../hooks/useProductionStatus';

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

const marketResults: Record<MarketResult, string> = {
  verified: '已验证',
  market_closed: '收盘待验',
  delayed: '延迟行情',
  frozen: '冻结行情',
  no_permission: '权限失败',
  lines_full: '行情额度已满',
  source_unavailable: '行情源不可用',
  disabled: '按部署配置关闭',
  adapter_unavailable: '生产者适配器不可用（adapter_unavailable）',
  observation_pending: '等待行情观测',
  timed_out: '测试超时',
  invalid_configuration: '配置不符合要求',
  invalid_response: '生产者响应无效',
  unsafe_broker_session: '券商会话未通过 paper 只读检查',
  evidence_incomplete: '测试证据不完整',
  stale_observation: '行情观测已过期',
  replay_only: '仅有回放证据',
};

const testStatuses: Record<TestView['status'], string> = {
  pending: '正在测试',
  passed: '测试通过',
  failed: '测试失败',
  unavailable: '测试不可用',
  superseded: '测试已被替换',
};

const versionStates = {
  draft: '草稿',
  candidate: '候选',
  active: '活动',
  disabled: '已停用',
};

function settingsFor(
  entry: CatalogEntry,
  value: FormDataEntryValue | null,
): Settings | null {
  const symbol = entry.symbols.find((item) => item === value);
  if (symbol) return { symbol };
  const profile = entry.profiles.find((item) => item === value);
  return profile ? { profile } : null;
}

function SettingsPicker({
  entry,
  current,
  disabled,
}: {
  entry: CatalogEntry;
  current?: string;
  disabled: boolean;
}) {
  const values = entry.symbols.length ? entry.symbols : entry.profiles;
  return (
    <label>
      {entry.symbols.length ? '标的' : '部署配置槽'}
      <select
        name="settings"
        defaultValue={current ?? values[0]}
        disabled={disabled}
        required
      >
        {values.map((value) => (
          <option key={value}>{value}</option>
        ))}
      </select>
    </label>
  );
}

const adapterResults: Record<string, string> = {
  missing_credential: '缺少凭据',
  unsupported: '当前环境不支持该适配器探测',
  deadline_exceeded: '适配器探测超时',
};

const localProbeResults: Record<string, string> = {
  verified: '本机验证通过',
  not_configured: '本机未配置',
  invalid_file: '文件格式无效',
  hash_mismatch: '摘要校验不匹配',
  invalid_producer_response: '生产者响应无效',
  tool_unavailable: '本机校验工具不可用',
  validation_failed: '校验未通过',
  remote_failed: '远端读回失败',
  round_trip_mismatch: '加密往返读回不一致',
  cleanup_failed: '探针临时文件清理失败',
  deadline_exceeded: '本机验证超时',
};

const authKindLabels: Record<CatalogEntry['auth_kind'], string> = {
  none: '免凭据（公共或本机受管）',
  api_token: '只写 API 令牌（回显脱敏为 ••••••••）',
};

const feeClassLabels: Record<CatalogEntry['fee_class'], string> = {
  free: '免费 / 已含许可',
  unavailable: '需另行配置商业授权',
};

const testMethodLabels: Record<CatalogEntry['test_method'], string> = {
  public_market_sample: '公共行情抽样验证',
  authorized_read: '受权只读探测',
  paper_market_sample: 'IBKR Paper 只读行情抽样',
  file_validation: '本地文件与摘要核验',
  test_email: '测试邮件投递',
  encrypted_local_round_trip: '本地加密往返与清理演练',
};

function TestEvidenceDetails({ evidence }: { evidence: TestEvidence }) {
  if (evidence.kind === 'smtp') return <p>{attemptLabels[evidence.details]}</p>;
  if (evidence.kind === 'adapter') {
    return <p>{adapterResults[evidence.details] ?? evidence.details}</p>;
  }
  if (evidence.kind === 'local') {
    const { result, drive, research, strategy } = evidence.details;
    return (
      <>
        <p>{localProbeResults[result] ?? result}</p>
        {drive && (
          <dl className="operations-fields">
            <dt>本地 Drive 演练模式</dt>
            <dd>{drive.mode}</dd>
            <dt>加密往返核验</dt>
            <dd>{drive.encrypted_round_trip ? '已通过' : '未通过'}</dd>
            <dt>探针清理状态</dt>
            <dd>{drive.cleaned_up ? '已清理' : '未完成清理'}</dd>
            {drive.available_bytes != null && (
              <>
                <dt>远端可用字节</dt>
                <dd>
                  <code>{drive.available_bytes}</code>
                </dd>
              </>
            )}
          </dl>
        )}
        {research && (
          <dl className="operations-fields">
            <dt>研究文件标的 / 日历</dt>
            <dd>
              {research.instrument} · {research.calendar}
            </dd>
            <dt>研究会话区间 / 观测数</dt>
            <dd>
              {research.first_session} 至 {research.last_session} ·{' '}
              {research.observations} 条 · 许可 {research.license}
            </dd>
            <dt>源文件摘要</dt>
            <dd>
              <code title={research.source_sha256}>
                {research.source_sha256.slice(0, 16)}…
              </code>
            </dd>
          </dl>
        )}
        {strategy && (
          <dl className="operations-fields">
            <dt>策略计划版本 / 执行模型</dt>
            <dd>
              {strategy.plan_version} · <code>{strategy.execution_model}</code>
            </dd>
            <dt>袖套 / 因子 / 模块数</dt>
            <dd>
              {strategy.sleeves} / {strategy.factors} / {strategy.modules}
            </dd>
            <dt>编译内容摘要</dt>
            <dd>
              <code title={strategy.content_sha256}>
                {strategy.content_sha256.slice(0, 16)}…
              </code>
            </dd>
          </dl>
        )}
      </>
    );
  }
  const { result, observation } = evidence.details;
  const paper =
    observation?.details.kind === 'ibkr_paper'
      ? observation.details.data
      : null;
  const crypto =
    observation?.details.kind === 'crypto_market'
      ? observation.details.data
      : null;
  return (
    <>
      <p>{marketResults[result]}</p>
      {observation && (
        <p>
          行情观测 <UtcTime value={observation.observed_at} />
          {observation.origin ? ` · 来源 ${observation.origin}` : ''}
        </p>
      )}
      {paper && (
        <dl className="operations-fields">
          <dt>IBKR paper 只读</dt>
          <dd>
            {paper.paper_endpoint && paper.paper_account && paper.read_only
              ? '已验证'
              : '未通过验证'}
          </dd>
          <dt>独立行情 Client ID</dt>
          <dd>{paper.unique_market_data_client ? '已隔离' : '未隔离'}</dd>
          <dt>股票行情类型</dt>
          <dd>{paper.stock_l1_market_data_type ?? '未知'}</dd>
          <dt>期权行情类型</dt>
          <dd>{paper.option_l1_market_data_type ?? '未知'}</dd>
          {paper.option_contract_id != null && (
            <>
              <dt>抽样期权 ConId</dt>
              <dd>{paper.option_contract_id}</dd>
            </>
          )}
          <dt>期权 OI / Greeks</dt>
          <dd>
            {paper.option_open_interest ? '有观测' : '无观测'} /{' '}
            {paper.option_greeks ? '有观测' : '无观测'}
          </dd>
          <dt>Nasdaq 深度回调</dt>
          <dd>{paper.nasdaq_depth_callback ? '有观测' : '无观测'}</dd>
          <dt>剩余行情行 / 深度行</dt>
          <dd>
            {paper.remaining_l1_lines ?? '未知'} /{' '}
            {paper.remaining_depth_lines ?? '未知'}
          </dd>
        </dl>
      )}
      {crypto && (
        <dl className="operations-fields">
          <dt>加密行情快照 / 元数据</dt>
          <dd>
            {crypto.snapshot ? '快照已就绪' : '无快照'} /{' '}
            {crypto.metadata ? '元数据已核对' : '无元数据'}
          </dd>
          <dt>价格精度小数位</dt>
          <dd>{crypto.price_precision ?? '未知'}</dd>
          <dt>最新行情事件时间</dt>
          <dd>
            <UtcTime value={crypto.event_at ?? null} />
          </dd>
        </dl>
      )}
    </>
  );
}

function legacyMarket(connector: string) {
  return connector === 'licensed_options' || connector === 'ibkr_paper';
}

function LegacyMarketCleanup({
  integration,
  adapter,
  refresh,
}: {
  integration: ManagedIntegration;
  adapter: WebIntegrationsAdapter;
  refresh: () => Promise<unknown>;
}) {
  const { pending, error, run } = useOperation(refresh);
  const { active, latest, connector, revision } = integration;
  const credential = latest.credential ?? active?.credential;
  if (!active && !credential) return null;
  const title =
    connector === 'licensed_options' ? '旧期权令牌' : '旧模拟行情抽样';
  return (
    <section className="operations-card" aria-label={title}>
      <h2>{title}</h2>
      <p className="operations-source">
        仅清理旧集成，保留生产机凭据和交易设置。修订 {revision}
      </p>
      {active && (
        <p>
          活动版本 v{active.version} · {active.settings.symbol}
        </p>
      )}
      {credential && (
        <p>
          凭据更新时间 <UtcTime value={credential.rotatedAt} />
        </p>
      )}
      <div className="operations-actions">
        {active && (
          <button
            type="button"
            className="refresh"
            disabled={pending}
            onClick={() =>
              void run(() => adapter.change(integration, { kind: 'disable' }))
            }
          >
            停用旧集成
          </button>
        )}
        {credential && (
          <button
            type="button"
            className="refresh"
            disabled={pending}
            onClick={() =>
              void run(() =>
                adapter.change(integration, { kind: 'clearCredential' }),
              )
            }
          >
            撤销旧凭据
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="operations-feedback">
          {error}
        </p>
      )}
    </section>
  );
}

type PromoStepState = 'done' | 'current' | 'pending';

function promotionSteps(
  latestState: ManagedIntegration['latest']['state'],
  testStatus: TestView['status'] | undefined,
  canActivate: boolean,
  hasActive: boolean,
): readonly { label: string; state: PromoStepState }[] {
  const activeDone: PromoStepState = hasActive ? 'done' : 'pending';
  if (latestState === 'active') {
    return [
      { label: '① 草稿', state: 'done' },
      { label: '② 候选测试', state: 'done' },
      { label: '③ 通过待启用', state: 'done' },
      { label: '④ 活动生效', state: hasActive ? 'current' : 'pending' },
    ];
  }
  if (latestState === 'candidate') {
    if (canActivate) {
      return [
        { label: '① 草稿', state: 'done' },
        { label: '② 候选测试', state: 'done' },
        { label: '③ 通过待启用', state: 'current' },
        { label: '④ 活动生效', state: activeDone },
      ];
    }
    return [
      { label: '① 草稿', state: 'done' },
      {
        label: '② 候选测试',
        state: testStatus === 'passed' ? 'done' : 'current',
      },
      { label: '③ 通过待启用', state: 'pending' },
      { label: '④ 活动生效', state: activeDone },
    ];
  }
  if (latestState === 'draft') {
    return [
      { label: '① 草稿', state: 'current' },
      { label: '② 候选测试', state: 'pending' },
      { label: '③ 通过待启用', state: 'pending' },
      { label: '④ 活动生效', state: activeDone },
    ];
  }
  return [
    { label: '① 草稿', state: 'pending' },
    { label: '② 候选测试', state: 'pending' },
    { label: '③ 通过待启用', state: 'pending' },
    { label: '④ 活动生效', state: activeDone },
  ];
}

function ManagedCard({
  integration,
  entry,
  adapter,
  refresh,
}: {
  integration: ManagedIntegration;
  entry: CatalogEntry | undefined;
  adapter: WebIntegrationsAdapter;
  refresh: () => Promise<unknown>;
}) {
  const { id, latest, active, lastTestId, rollbackVersions } = integration;
  const { pending, error, message, run } = useOperation(refresh);
  const test = useQuery({
    queryKey: ['u4', 'web', 'integration-test', id, lastTestId],
    queryFn: ({ signal }) => adapter.test(id, lastTestId!, signal),
    enabled: Boolean(lastTestId),
    refetchInterval: (query) =>
      query.state.data?.status === 'pending' ? 1000 : false,
  });
  const result = test.isSuccess ? test.data : undefined;
  const canActivate =
    result?.status === 'passed' &&
    result.config_version === latest.version &&
    latest.state === 'candidate' &&
    active?.version !== latest.version;
  const draftSettings =
    latest.settings.symbol ?? latest.settings.profile ?? undefined;
  const title = `integration-${id}`;
  const canConfigure =
    entry && (entry.symbols.length > 0 || entry.profiles.length > 0);
  const canUseCredential = entry?.credential_fields.includes('api_token');

  function apply(change: ManagedChange, success: string) {
    return run(() => adapter.change(integration, change), success);
  }

  function replaceCredential(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem(
      'credential',
    ) as HTMLInputElement;
    const secret = input.value;
    input.value = '';
    void apply({ kind: 'replaceCredential', secret }, '已生成新的候选草稿。');
  }

  return (
    <section className="operations-card" aria-labelledby={title}>
      <h2 id={title}>{entry?.title ?? integration.connector}</h2>
      <div className="operations-promo-stepper" aria-hidden="true">
        {promotionSteps(
          latest.state,
          result?.status,
          canActivate,
          Boolean(active),
        ).map((step) => (
          <span
            key={step.label}
            className="operations-promo-step"
            data-step-state={step.state}
          >
            {step.label}
          </span>
        ))}
      </div>
      <dl className="operations-fields">
        <dt>活动版本</dt>
        <dd>
          {active
            ? `v${active.version} · ${active.settings.symbol ?? active.settings.profile ?? '—'}`
            : '暂无活动版本'}
        </dd>
        <dt>当前版本</dt>
        <dd>
          v{latest.version} · {versionStates[latest.state]} ·{' '}
          {draftSettings ?? '—'}
        </dd>
        <dt>修订</dt>
        <dd>{integration.revision}</dd>
        {canUseCredential && (
          <>
            <dt>当前凭据</dt>
            <dd>
              {latest.credential ? (
                <>
                  •••••••• · v{latest.credential.version} ·{' '}
                  <UtcTime value={latest.credential.rotatedAt} />
                </>
              ) : (
                '未配置'
              )}
            </dd>
            {active?.credential &&
              active.credential.version !== latest.credential?.version && (
                <>
                  <dt>活动版本凭据</dt>
                  <dd>
                    •••••••• · v{active.credential.version} ·{' '}
                    <UtcTime value={active.credential.rotatedAt} />
                  </dd>
                </>
              )}
          </>
        )}
      </dl>
      {entry && (
        <details className="operations-catalog-details">
          <summary>连接器目录规格与元数据</summary>
          <dl className="operations-fields">
            <dt>连接器代号 / 授权产品</dt>
            <dd>
              <code>{entry.connector}</code> · <code>{entry.product}</code>
            </dd>
            <dt>鉴权方式</dt>
            <dd>{authKindLabels[entry.auth_kind]}</dd>
            <dt>费用级别 / 自动补数</dt>
            <dd>
              {feeClassLabels[entry.fee_class]} ·{' '}
              {entry.auto_backfill ? '支持自动回补' : '不自动回补'}
            </dd>
            <dt>测试方法</dt>
            <dd>{testMethodLabels[entry.test_method]}</dd>
            {entry.file_types.length > 0 && (
              <>
                <dt>支持文件类型</dt>
                <dd>{entry.file_types.join(', ')}</dd>
              </>
            )}
            {entry.settings_fields.length > 0 && (
              <>
                <dt>可配置字段</dt>
                <dd>{entry.settings_fields.join(', ')}</dd>
              </>
            )}
            {entry.credential_fields.length > 0 && (
              <>
                <dt>凭据槽位</dt>
                <dd>{entry.credential_fields.join(', ')}</dd>
              </>
            )}
          </dl>
        </details>
      )}
      {canConfigure && (
        <form
          key={latest.version}
          className="operations-actions"
          onSubmit={(event) => {
            event.preventDefault();
            const settings = settingsFor(
              entry,
              new FormData(event.currentTarget).get('settings'),
            );
            if (settings)
              void apply({ kind: 'configure', settings }, '已保存草稿。');
          }}
        >
          <SettingsPicker
            entry={entry}
            current={draftSettings}
            disabled={pending}
          />
          <button type="submit" className="refresh" disabled={pending}>
            保存草稿
          </button>
        </form>
      )}
      {canUseCredential && (
        <form
          className="operations-actions"
          onSubmit={replaceCredential}
          autoComplete="off"
        >
          <label>
            替换凭据
            <input
              type="password"
              autoComplete="new-password"
              name="credential"
              required
              minLength={16}
              maxLength={4096}
              disabled={pending}
            />
          </label>
          <button type="submit" className="refresh" disabled={pending}>
            保存替换
          </button>
          <button
            type="reset"
            className="refresh"
            disabled={pending || !latest.credential}
            onClick={() =>
              void apply({ kind: 'clearCredential' }, '凭据已清除。')
            }
          >
            清除凭据
          </button>
        </form>
      )}
      <h3>候选测试证据</h3>
      {!lastTestId ? (
        <p>暂无测试记录。</p>
      ) : result ? (
        <>
          <p>
            v{result.config_version} · {testStatuses[result.status]} ·{' '}
            <UtcTime value={result.finished_at ?? result.started_at} />
          </p>
          {result.evidence && (
            <TestEvidenceDetails evidence={result.evidence} />
          )}
        </>
      ) : (
        <OperationsReadState
          failed={test.isError}
          retry={() => void test.refetch()}
        />
      )}
      {entry?.test_available === false && <p>当前配置的测试不可用。</p>}
      <div className="operations-actions">
        <button
          type="button"
          className="refresh"
          disabled={
            pending || !entry?.test_available || result?.status === 'pending'
          }
          onClick={() => void apply({ kind: 'test' }, '已请求测试候选。')}
        >
          测试候选
        </button>
        <button
          type="button"
          className="refresh"
          disabled={pending || !canActivate}
          onClick={() => {
            if (result && canActivate)
              void apply(
                { kind: 'activate', testId: result.id },
                '候选版本已启用。',
              );
          }}
        >
          启用候选
        </button>
        <button
          type="button"
          className="refresh"
          disabled={pending || !active}
          onClick={() => void apply({ kind: 'disable' }, '集成已停用。')}
        >
          停用
        </button>
      </div>
      {rollbackVersions.length > 0 && (
        <form
          className="operations-actions"
          onSubmit={(event) => {
            event.preventDefault();
            const version = Number(
              new FormData(event.currentTarget).get('version'),
            );
            if (rollbackVersions.includes(version))
              void apply({ kind: 'rollback', version }, '已回滚到所选配置。');
          }}
        >
          <label>
            可回滚版本
            <select name="version" disabled={pending}>
              {rollbackVersions.map((version) => (
                <option key={version} value={version}>
                  v{version}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="refresh" disabled={pending}>
            回滚配置
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="operations-feedback">
          {error}
        </p>
      )}
      <div role="status">{pending ? '正在更新…' : message}</div>
    </section>
  );
}

function NewIntegration({
  catalog,
  adapter,
  refresh,
}: {
  catalog: readonly CatalogEntry[];
  adapter: WebIntegrationsAdapter;
  refresh: () => Promise<unknown>;
}) {
  const [connector, setConnector] = useState('');
  const { pending, error, message, run } = useOperation(refresh);
  const available = catalog.filter(
    (entry) => entry.symbols.length || entry.profiles.length,
  );
  const entry =
    available.find((item) => item.connector === connector) ?? available[0];
  return (
    <section className="operations-card" aria-labelledby="new-integration">
      <h2 id="new-integration">新建配置</h2>
      {entry ? (
        <form
          className="operations-actions"
          onSubmit={(event) => {
            event.preventDefault();
            const settings = settingsFor(
              entry,
              new FormData(event.currentTarget).get('settings'),
            );
            if (settings)
              void run(
                () => adapter.create(entry.connector, settings),
                '已创建草稿。',
              );
          }}
        >
          <label>
            接口类型
            <select
              value={entry.connector}
              onChange={(event) => setConnector(event.target.value)}
              disabled={pending}
            >
              {available.map((item) => (
                <option key={item.connector} value={item.connector}>
                  {item.title}
                </option>
              ))}
            </select>
          </label>
          <SettingsPicker
            key={entry.connector}
            entry={entry}
            disabled={pending}
          />
          <button type="submit" className="refresh" disabled={pending}>
            创建草稿
          </button>
        </form>
      ) : (
        <p>暂无可配置的接口。</p>
      )}
      {error && (
        <p role="alert" className="operations-feedback">
          {error}
        </p>
      )}
      <div role="status">{pending ? '正在创建…' : message}</div>
    </section>
  );
}

export function WebIntegrations({
  adapter,
}: {
  adapter: WebIntegrationsAdapter;
}) {
  const { search } = useLocation();
  const production = useProductionStatus(adapter);
  const list = useQuery({
    queryKey: ['u4', 'web', 'integrations'],
    queryFn: ({ signal }) => adapter.list(signal),
    staleTime: 0,
  });
  // A pre-upgrade server can still advertise both entries. Only an explicitly
  // unmanaged development instance can offer the old test workflow.
  const unmanaged =
    production.isSuccess &&
    production.data.state === 'unmanaged' &&
    !production.data.sameSiteManagement &&
    !guestBoardEnabled();
  const catalog = (list.data?.catalog ?? []).filter(
    (entry) => unmanaged || !legacyMarket(entry.connector),
  );
  return (
    <section className="operations-page" aria-labelledby="integrations-title">
      <div className="operations-header-row">
        <h1 id="integrations-title">接口设置</h1>
        <nav className="operations-nav-links" aria-label="接口设置关联页面">
          <Link
            to={replayHref('/system', search)}
            className="operations-nav-link"
          >
            查看系统运行与恢复水位 ↗
          </Link>
          <Link
            to={replayHref('/alerts', search)}
            className="operations-nav-link"
          >
            查看活动告警 ↗
          </Link>
        </nav>
      </div>
      <CausalLineageBar
        ariaLabel="数据采集供给链"
        chainName="数据采集供给链"
        upstream={{
          stageLabel: '上游输入 / 来源',
          title: '外部数据源与生产机服务',
          detail: 'Databento · ThetaData · IBKR',
        }}
        focus={{
          stageLabel: '当前聚焦对象',
          title: '生产机三级水位与接口草稿',
        }}
        downstream={{
          stageLabel: '下游消费 / 去向',
          title: '系统恢复与空洞排查',
          to: replayHref('/system', search),
          links: [
            {
              label: '分钟空洞图 ↗',
              to: replayHref('/market/coverage', search),
            },
            { label: '活动告警 ↗', to: replayHref('/alerts', search) },
          ],
        }}
      />
      <ProductionPanel snapshot={production} />
      {list.isSuccess ? (
        <div className="operations-grid">
          <NewIntegration
            catalog={catalog}
            adapter={adapter}
            refresh={list.refetch}
          />
          {list.data.items.map((item) => {
            const entry = catalog.find((e) => e.connector === item.connector);
            const props = { integration: item, adapter, refresh: list.refetch };
            if (!entry && legacyMarket(item.connector)) {
              if (production.isPending) return null;
              return <LegacyMarketCleanup key={item.id} {...props} />;
            }
            return <ManagedCard key={item.id} entry={entry} {...props} />;
          })}
        </div>
      ) : (
        <OperationsReadState
          failed={list.isError}
          retry={() => void list.refetch()}
        />
      )}
    </section>
  );
}
