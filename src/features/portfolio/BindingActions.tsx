import { useState } from 'react';
import type {
  GatewayRiskProfileSpec,
  SubAccountBindingResponse,
} from '../../api/generated/types.gen';
import {
  readSubaccountEntityDetail,
  submitSubaccountBinding,
} from '../../api/subaccountsWeb';
import {
  matchesBinding,
  selectedStrategy,
  strategyIdentity,
  type StrategyIdentity,
} from '../../domain/accountStrategies';
import { StrategyPicker } from './AccountStrategyPanel';
import {
  bindingApplied,
  bindingReceiptMatches,
  requireCurrent,
  requireReadback,
  sameStrategy,
  sameTarget,
  targetKey,
  type AccountControlProps,
} from './accountControl';

type BindingProps = AccountControlProps & {
  level: 'entity' | 'sub_account';
  profile: GatewayRiskProfileSpec | null;
  requested?: StrategyIdentity;
  switchInstead: (requested: StrategyIdentity) => void;
};

export function BindingActions(props: BindingProps) {
  const { entity, sub, level } = props;
  return <BindingForm {...props} key={targetKey(entity, sub) + level} />;
}

function BindingForm(props: BindingProps) {
  const { sub, level, requested, busy, catalog, profile, switchInstead } =
    props;
  const [candidate, select] = useState(requested);
  const [riskOnly, setRiskOnly] = useState(false);
  const wantsStrategy = level === 'sub_account' && !riskOnly;
  const choice = wantsStrategy
    ? selectedStrategy(catalog, candidate)
    : undefined;
  const mustSwitch = !!(
    choice &&
    sub?.strategy_version_ref &&
    !matchesBinding(sub, choice)
  );
  const allowed =
    !!profile &&
    (level === 'entity' || !!sub) &&
    (!wantsStrategy ||
      (!!choice &&
        sub?.switch_state === 'steady' &&
        sub.pending_strategy_ref == null &&
        sub.pending_strategy_digest == null &&
        !mustSwitch));

  return (
    <>
      {level === 'sub_account' && (
        <>
          <label className="ac-check-inline">
            <input
              type="checkbox"
              checked={riskOnly}
              disabled={busy}
              onChange={(event) => setRiskOnly(event.currentTarget.checked)}
            />
            仅更新子账户风控，保留当前策略绑定
          </label>
          {wantsStrategy && (
            <StrategyPicker
              value={candidate}
              catalog={catalog}
              onSelect={select}
              disabled={busy}
            />
          )}
          {mustSwitch && choice && (
            <div className="ac-row">
              <p>该子账户已有其他参数版本。请通过安全切换向导交接。</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => switchInstead(strategyIdentity(choice))}
              >
                带入安全切换向导
              </button>
            </div>
          )}
        </>
      )}
      <BindingReview
        {...props}
        allowed={allowed}
        requested={choice}
        key={JSON.stringify([choice, profile, riskOnly])}
      />
    </>
  );
}

function BindingReview({
  entity,
  sub,
  level,
  busy,
  profile,
  requested,
  catalog,
  readCatalog,
  write,
  notify,
  allowed,
}: BindingProps & { allowed: boolean }) {
  const [preview, setPreview] = useState<SubAccountBindingResponse>();
  const choice = selectedStrategy(catalog, requested);
  const canSave =
    preview?.valid &&
    !preview.applied &&
    !preview.dominance_violations.length &&
    !preview.state_breaches.length;
  function submit(dry: boolean) {
    if (busy || !allowed || !profile || (!dry && !canSave)) return;
    const id = entity.account_id;
    const body = {
      target: level,
      sub_account_id: level === 'entity' ? null : sub?.sub_account_id,
      operator: 'web_admin',
      dry_run: dry,
      risk_profile: profile,
      strategy: choice ? strategyIdentity(choice) : null,
    };
    setPreview(undefined);
    void write(
      dry ? '风控与策略预检' : '确认绑定风控与策略',
      id,
      dry ? 'bind-dry' : 'bind',
      async (key, signal) => {
        const [latest, fresh] = await Promise.all([
          readSubaccountEntityDetail(id, signal),
          choice ? readCatalog(signal) : undefined,
        ]);
        signal.throwIfAborted();
        requireCurrent(
          sameTarget(entity, sub, latest.entity) &&
            (!choice || sameStrategy(choice, selectedStrategy(fresh, choice))),
        );
        const receipt = await submitSubaccountBinding(id, body, key, signal);
        signal.throwIfAborted();
        requireReadback(bindingReceiptMatches(id, body, receipt));
        if (dry) {
          setPreview(receipt);
          return;
        }
        const { entity: after } = await readSubaccountEntityDetail(id, signal);
        signal.throwIfAborted();
        requireReadback(
          receipt.risk_profile_digest === preview?.risk_profile_digest &&
            bindingApplied(entity, body, receipt, after),
        );
        notify('绑定已回读核验。请单独核对账户开关与许可。');
      },
    );
  }
  return (
    <>
      {preview && (
        <div
          className={canSave ? 'ac-note ac-strategy' : 'ac-alert ac-strategy'}
          role={canSave ? 'status' : 'alert'}
        >
          <strong>
            {canSave ? '绑定预检结果 · 支配校验通过' : '绑定预检未通过'}
          </strong>
          {!!preview.dominance_violations.length && (
            <p>{preview.dominance_violations.join('、')}</p>
          )}
          {!!preview.state_breaches.length && (
            <p>{preview.state_breaches.join('、')}</p>
          )}
          <p>
            风控摘要 <code>{preview.risk_profile_digest}</code>
          </p>
        </div>
      )}
      <div className="ac-row">
        <button
          type="button"
          disabled={busy || !allowed}
          onClick={() => submit(true)}
        >
          预检校验（dry_run）
        </button>
        <button
          type="button"
          className="ac-primary"
          disabled={busy || !allowed || !canSave}
          onClick={() => submit(false)}
        >
          确认保存绑定
        </button>
      </div>
    </>
  );
}
