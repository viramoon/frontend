import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { localGrant } from '../../api/localGrant';
import { readChannelPermit } from '../../api/channelPermit';
import {
  readSubaccountEntityDetail,
  submitSubaccountExecutionMode,
} from '../../api/subaccountsWeb';
import {
  boundStrategy,
  childConfirmation,
} from '../../domain/accountStrategies';
import {
  ENVIRONMENT_LABELS,
  executionModeLabel,
  isLiveGrantPersistent,
  summarizeTradeAuthorization,
} from '../../domain/subaccountAttribution';
import { Indicator } from './AccountUI';
import {
  confirmationFor,
  executionBlock,
  findChild,
  modeApplied,
  readAfterWrite,
  requireCurrent,
  requireReadback,
  sameStrategy,
  sameTarget,
  targetKey,
  type AccountControlProps,
} from './accountControl';

type Mode = 'disabled' | 'signal_only' | 'execution_enabled';

export function ExecutionModeControl(props: AccountControlProps) {
  const { entity, sub, catalog } = props;
  const key =
    targetKey(entity, sub) +
    (executionBlock(entity, sub, catalog, props.standalone) ?? '');
  return <ModeForm key={key} {...props} />;
}

function ModeForm({
  entity,
  sub,
  catalog,
  readCatalog,
  write,
  notify,
  busy,
  replay,
  standalone,
}: AccountControlProps) {
  const [mode, setMode] = useState<Mode>('disabled');
  const risk = sub ? sub.risk_profile : entity.risk_profile;
  const blocked = executionBlock(entity, sub, catalog, standalone);
  const persistentLive = isLiveGrantPersistent(entity);
  const authSummary = summarizeTradeAuthorization(entity);
  const [reference, setReference] = useState('');
  const [operator, setOperator] = useState('local_admin');
  const [ttl, setTtl] = useState('60');
  const [expiry, setExpiry] = useState('');
  const needsGrant =
    standalone && entity.environment === 'live' && !persistentLive;
  const binding = sub && childConfirmation(sub);
  const target =
    sub && binding ? { ...binding, sub_account_id: sub.sub_account_id } : null;
  const id = entity.account_id;
  const label = id + (sub ? ' / ' + sub.sub_account_id : '');
  const enabling = mode === 'execution_enabled';
  const permitQuery = useQuery({
    queryKey: [
      'portfolio',
      'web',
      'channel-permit',
      entity.environment,
      id,
      target,
    ],
    queryFn: ({ signal }) =>
      readChannelPermit(entity.environment, id, signal, target),
    enabled: enabling && !replay && !blocked && !standalone,
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchInterval: 10_000,
  });
  const permit =
    permitQuery.isSuccess && !permitQuery.isFetching && !permitQuery.isPaused
      ? permitQuery.data
      : null;

  const grant =
    enabling && needsGrant
      ? localGrant({ reference, operator, ttl, expiry })
      : null;
  const authorized = standalone ? !needsGrant || !!grant : !!permit;
  function change() {
    if (busy || (enabling && (blocked || !authorized || replay))) return;
    // A failed attempt cannot leave an active confirmation behind.
    if (enabling) {
      setMode('disabled');
      setReference('');
      setExpiry('');
    }
    void write(
      enabling ? '核对预检摘要开启委托' : '切换至' + executionModeLabel(mode),
      id,
      enabling ? 'arm' : 'mode',
      async (key, signal) => {
        let confirmation = null;
        if (enabling) {
          const [{ entity: latest }, fresh, authorization] = await Promise.all([
            readSubaccountEntityDetail(id, signal),
            readCatalog(signal),
            standalone
              ? null
              : readChannelPermit(entity.environment, id, signal, target),
          ]);
          signal.throwIfAborted();
          requireCurrent(sameTarget(entity, sub, latest));
          if (!standalone) {
            requireCurrent(
              permit &&
                authorization &&
                authorization.reference === permit.reference &&
                authorization.issuedNs === permit.issuedNs &&
                authorization.expiresNs === permit.expiresNs &&
                authorization.persistent === permit.persistent &&
                (authorization.persistent ||
                  !authorization.expiresNs ||
                  BigInt(authorization.expiresNs) >
                    BigInt(Date.now()) * 1_000_000n),
            );
          } else if (needsGrant) {
            requireCurrent(
              grant && grant.end > BigInt(Date.now()) * 1_000_000n,
            );
          }
          if (sub) {
            const approved = boundStrategy(catalog, sub);
            requireCurrent(
              approved && sameStrategy(approved, boundStrategy(fresh, sub)),
            );
          }
          confirmation = confirmationFor(
            latest,
            sub && findChild(latest, sub.sub_account_id),
            fresh,
            authorization?.reference ?? grant?.reference ?? null,
            standalone,
          );
        }
        const result = await submitSubaccountExecutionMode(
          id,
          {
            mode,
            sub_account_id: sub?.sub_account_id ?? null,
            operator: 'web_admin',
            confirmation:
              confirmation && grant
                ? { ...confirmation, expires_ns: grant.expiresNs }
                : confirmation,
            ...(grant ? { live_grant: grant.request } : {}),
          },
          key,
          signal,
        );
        signal.throwIfAborted();
        requireReadback(modeApplied(entity, sub, mode, result));
        const { entity: observed } = await readAfterWrite(id, signal);
        signal.throwIfAborted();
        requireReadback(modeApplied(entity, sub, mode, observed));
        notify(
          (enabling ? '已核对预检摘要并开启 ' : '已核对 ') +
            label +
            ' 的委托开关 · ' +
            executionModeLabel(sub ? mode : observed.execution_mode) +
            (enabling
              ? '。实际发单和成交请核对运行回执与账本。'
              : '。关闭后立即阻止新增委托，不会自动撤单或平仓，请单独核对已有挂单与持仓。'),
        );
      },
    );
  }

  const currentRawMode = sub ? sub.execution_mode : entity.execution_mode;
  const currentEnabled = sub ? sub.execution_enabled : entity.execution_enabled;
  const currentToneMode: Mode =
    currentRawMode === 'execution_enabled' && currentEnabled
      ? 'execution_enabled'
      : currentRawMode === 'signal_only' ||
          (currentRawMode === 'execution_enabled' && !currentEnabled)
        ? 'signal_only'
        : 'disabled';
  const currentLabel = executionModeLabel(currentRawMode, currentEnabled);
  const targetLabel = executionModeLabel(mode);

  return (
    <div
      className="ac-admin-box ac-strategy"
      role="region"
      aria-label="配置、信号与委托三分离控制"
      data-env={entity.environment}
    >
      <p className="ac-muted">
        开启委托只改变所选目标。实体和子账户的开关须分别确认。Paper 与 Live
        交易授权独立保存；Live
        持久交易授权无固定到期时间，登录会话过期不影响持久授权，重启或重连后恢复委托前仍须核验账号、风控与对账。
      </p>
      <div className="ac-mode-posture" aria-hidden="true">
        <span className="ac-mode-scope">
          {sub
            ? `子账户 ${sub.sub_account_id}（实体级：${executionModeLabel(entity.execution_mode, entity.execution_enabled)}）`
            : `实体账户级 ${id}`}
        </span>
        <span className="ac-mode-capsule" data-mode={currentToneMode}>
          当前生效：{currentLabel}
        </span>
        <span className="ac-mode-arrow">→</span>
        <span
          className="ac-mode-capsule"
          data-mode={mode}
          data-pending={currentToneMode !== mode ? 'true' : undefined}
        >
          待切换目标：{targetLabel}
        </span>
      </div>
      <div className="ac-toggle" role="group" aria-label="目标执行模式">
        {(
          [
            ['disabled', '已关闭（disabled）'],
            ['signal_only', '仅运行信号（signal_only）'],
            ['execution_enabled', '开启委托（需核对预检摘要）'],
          ] as const
        ).map(([value, text]) => (
          <button
            key={value}
            type="button"
            data-mode-option={value}
            disabled={busy}
            aria-pressed={mode === value}
            onClick={() => setMode(value)}
          >
            {text}
          </button>
        ))}
      </div>
      {enabling ? (
        <div
          className="ac-precheck-card ac-strategy"
          role="region"
          aria-label="开启委托预检确认摘要卡"
          data-env={entity.environment}
        >
          <h4>开启委托前预检摘要确认卡</h4>
          <dl className="ac-detail-grid">
            <Indicator name="目标交易环境">
              {ENVIRONMENT_LABELS[entity.environment]}
            </Indicator>
            <Indicator name="交易授权状态">{authSummary.authLabel}</Indicator>
            <Indicator name="脱敏实体账户别名">{id}</Indicator>
            <Indicator name="目标虚拟子账户">
              {sub?.sub_account_id ?? '实体账户级'}
            </Indicator>
            {sub && (
              <Indicator
                name="绑定策略版本"
                caption={'修订 ' + sub.binding_revision}
              >
                {sub.strategy_version_ref ?? '未绑定'}
              </Indicator>
            )}
            <Indicator name="核验/分配本金">
              {sub?.allocated_capital ?? entity.verified_capital}{' '}
              {entity.currency}
            </Indicator>
            {risk && (
              <>
                <Indicator name="生效风控版本">
                  {risk.risk_profile_id}@v{risk.version}
                </Indicator>
                <Indicator name="单笔 / 总敞口上限">
                  {risk.max_order_notional} / {risk.max_gross_exposure}{' '}
                  {entity.currency}
                </Indicator>
                <Indicator name="日亏损 / 回撤熔断">
                  {risk.max_daily_loss} {entity.currency} /{' '}
                  {risk.max_drawdown_bps} bps
                </Indicator>
              </>
            )}
          </dl>
          {sub && (
            <p>
              策略摘要 <code>{sub.strategy_digest ?? '缺失'}</code>
            </p>
          )}
          {risk && (
            <p>
              风控摘要 <code>{risk.digest}</code>
            </p>
          )}
          {replay ? (
            <p>合成回放不读取主机许可，不能开启委托。</p>
          ) : (
            <>
              {blocked && (
                <p className="ac-alert" role="alert">
                  {blocked}
                </p>
              )}
              {!blocked &&
                standalone &&
                entity.environment === 'live' &&
                persistentLive && (
                  <p role="status">
                    当前 Live 通道已开启持久交易授权（无固定到期时间，无需填写 8
                    小时有效时长或到期纳秒）。登录会话过期不影响持久交易授权。
                  </p>
                )}
              {!blocked && needsGrant && (
                <div className="ac-filters">
                  <label>
                    本机临时实盘授权引用
                    <input
                      aria-label="本机临时实盘授权引用"
                      value={reference}
                      maxLength={79}
                      autoComplete="off"
                      onChange={(e) => setReference(e.currentTarget.value)}
                    />
                  </label>
                  <label>
                    授权签发人
                    <input
                      aria-label="授权签发人"
                      maxLength={64}
                      value={operator}
                      onChange={(e) => setOperator(e.currentTarget.value)}
                    />
                  </label>
                  <label>
                    授权有效时长（1–480 分钟）
                    <input
                      aria-label="授权有效时长"
                      inputMode="numeric"
                      value={ttl}
                      onChange={(e) => setTtl(e.currentTarget.value)}
                    />
                  </label>
                  <label>
                    到期纳秒（可选）
                    <input
                      aria-label="上游签发到期纳秒"
                      inputMode="numeric"
                      value={expiry}
                      onChange={(e) => setExpiry(e.currentTarget.value)}
                    />
                  </label>
                  <p>
                    限独立本机服务使用。只填临时引用，禁止输入账户凭据。授权与本次确认一并提交。
                  </p>
                  {!grant && (
                    <p>
                      请核对许可引用、签发人、时长和有效期。浏览器须支持精确的纳秒整数传输。
                    </p>
                  )}
                </div>
              )}
              {!blocked && !standalone && (
                <p role="status">
                  {permit
                    ? entity.environment === 'live' && permit.persistent
                      ? '主机持久交易授权已核验 · ' +
                        label +
                        ' · 已开启（持久，无固定到期）'
                      : permit.expiry
                        ? '主机旧短期许可已核验 · ' +
                          label +
                          ' · 到期 ' +
                          permit.expiry +
                          '（不会静默升级为持久授权）'
                        : '主机许可已核验 · ' + label
                    : permitQuery.isFetching
                      ? '正在核验主机许可…'
                      : '尚未核实本通道、账户与绑定的主机许可。'}
                </p>
              )}
              <div className="ac-row">
                {!standalone && !replay && (
                  <a href="/manage/production/#channels">打开生产机授权</a>
                )}
                <button
                  type="button"
                  className="ac-primary"
                  disabled={busy || !!blocked || !authorized}
                  onClick={change}
                >
                  核对预检摘要并确认开启委托
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <>
          <p className="ac-muted" role="note">
            {authSummary.closeBoundaryNote}
          </p>
          <div className="ac-row">
            <button
              type="button"
              className="ac-primary"
              disabled={busy}
              onClick={change}
            >
              确认切换为{executionModeLabel(mode)}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
