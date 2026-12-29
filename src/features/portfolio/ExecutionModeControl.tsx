import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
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
} from '../../domain/subaccountAttribution';
import { Indicator } from './AccountUI';
import {
  confirmationFor,
  executionBlock,
  findChild,
  modeApplied,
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
    targetKey(entity, sub) + (executionBlock(entity, sub, catalog) ?? '');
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
}: AccountControlProps) {
  const [mode, setMode] = useState<Mode>('disabled');
  const risk = sub ? sub.risk_profile : entity.risk_profile;
  const blocked = executionBlock(entity, sub, catalog);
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
    enabled: enabling && !replay && !blocked,
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchInterval: 10_000,
  });
  const permit =
    permitQuery.isSuccess && !permitQuery.isFetching && !permitQuery.isPaused
      ? permitQuery.data
      : null;

  function change() {
    if (busy || (enabling && (blocked || !permit))) return;
    // A failed attempt cannot leave an active confirmation behind.
    if (enabling) setMode('disabled');
    void write(
      enabling ? '核对预检摘要开启委托' : '切换至' + executionModeLabel(mode),
      id,
      enabling ? 'arm' : 'mode',
      async (key, signal) => {
        let confirmation = null;
        if (enabling) {
          const [{ entity: latest }, fresh, authorization] = await Promise.all([
            readSubaccountEntityDetail(id, signal),
            sub ? readCatalog(signal) : undefined,
            readChannelPermit(entity.environment, id, signal, target),
          ]);
          signal.throwIfAborted();
          requireCurrent(
            permit &&
              authorization &&
              authorization.reference === permit.reference &&
              authorization.expiry === permit.expiry &&
              (!authorization.expiry ||
                Date.parse(authorization.expiry) > Date.now()) &&
              sameTarget(entity, sub, latest),
          );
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
            authorization.reference,
          );
        }
        const result = await submitSubaccountExecutionMode(
          id,
          {
            mode,
            sub_account_id: sub?.sub_account_id ?? null,
            operator: 'web_admin',
            confirmation,
            live_grant: null,
          },
          key,
          signal,
        );
        signal.throwIfAborted();
        requireReadback(modeApplied(entity, sub, mode, result));
        const { entity: observed } = await readSubaccountEntityDetail(
          id,
          signal,
        );
        signal.throwIfAborted();
        requireReadback(modeApplied(entity, sub, mode, observed));
        notify(
          '已核对 ' +
            label +
            ' 的委托开关 · ' +
            executionModeLabel(sub ? mode : observed.execution_mode) +
            (enabling
              ? '。实际发单和成交请核对运行回执与账本。'
              : '。未自动撤单或平仓。'),
        );
      },
    );
  }

  return (
    <div
      className="ac-admin-box ac-strategy"
      role="region"
      aria-label="配置、信号与委托三分离控制"
    >
      <p className="ac-muted">
        开启委托只改变所选目标。实体和子账户的开关须分别确认。Live
        另需本机短期许可，重启后不会自动恢复。
      </p>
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
        >
          <h4>开启委托前预检摘要确认卡</h4>
          <dl className="ac-detail-grid">
            <Indicator name="目标交易环境">
              {ENVIRONMENT_LABELS[entity.environment]}
            </Indicator>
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
              {!blocked && (
                <p role="status">
                  {permit
                    ? '主机许可已核验 · ' +
                      label +
                      (permit.expiry ? ' · 到期 ' + permit.expiry : '')
                    : permitQuery.isFetching
                      ? '正在核验主机许可…'
                      : '尚未核实本通道、账户与绑定的主机许可。'}
                </p>
              )}
              <div className="ac-row">
                <a href="/manage/production/">打开生产机授权</a>
                <button
                  type="button"
                  className="ac-primary"
                  disabled={busy || !!blocked || !permit}
                  onClick={change}
                >
                  核对预检摘要并确认开启委托
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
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
      )}
    </div>
  );
}
