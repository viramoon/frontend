import { useMemo, useState } from 'react';
import { observeChannelAfterPause } from '../../api/channelPermit';
import type { StrategySwitchView } from '../../api/generated/types.gen';
import {
  readSubaccountEntityDetail,
  submitSubaccountStrategySwitch,
} from '../../api/subaccountsWeb';
import {
  matchesBinding,
  pendingStrategy,
  selectedStrategy,
  strategyIdentity,
  childConfirmation,
  versionRef,
  type AccountStrategy,
  type StrategyIdentity,
} from '../../domain/accountStrategies';
import {
  switchStateLabel,
  type DomainEntityDetail,
  type DomainVirtualSubAccount,
} from '../../domain/subaccountAttribution';
import { assets } from './AccountUI';
import { quantityUnit } from './HoldingUnits';
import { StrategyPicker } from './StrategyPicker';
import {
  findChild,
  readAfterWrite,
  requireCurrent,
  requireReadback,
  sameStrategy,
  sameTarget,
  switchBegun,
  switchComplete,
  targetKey,
  type AccountControlProps,
} from './accountControl';

type HandoffMode = 'retain_legacy' | 'transfer_to_new_binding';
type HandoffProps = AccountControlProps & {
  sub: DomainVirtualSubAccount;
  detail?: DomainEntityDetail;
  requested?: StrategyIdentity;
};

export function StrategyHandoff(props: HandoffProps) {
  const { entity, sub } = props;
  // Entering the pausing state must retain the observed begin receipt. Any
  // change of account, version or revision must discard it.
  const key = JSON.stringify([
    entity.environment,
    entity.account_id,
    sub.sub_account_id,
    sub.strategy_version_ref,
    sub.strategy_digest,
    sub.binding_revision,
  ]);
  return <HandoffForm {...props} key={key} />;
}

function positions(sub: DomainVirtualSubAccount) {
  // Recheck what will be handed over, independently of fluctuating marks.
  return {
    rows: sub.positions
      .map((position) => ({
        symbol: position.symbol,
        asset: position.asset,
        currency: position.currency,
        quantity: position.quantity,
        quantity_unit: position.quantity_unit ?? null,
        multiplier: position.multiplier ?? null,
        cost_basis: position.cost_basis,
      }))
      .sort(
        (a, b) =>
          a.symbol.localeCompare(b.symbol) ||
          a.asset.localeCompare(b.asset) ||
          a.currency.localeCompare(b.currency),
      ),
    legacy: Object.entries(sub.legacy_positions).sort(([a], [b]) =>
      a.localeCompare(b),
    ),
  };
}

function HandoffForm({
  entity,
  sub,
  catalog,
  readCatalog,
  standalone,
  write,
  busy,
  notify,
  requested,
  detail,
}: HandoffProps) {
  const staged = pendingStrategy(sub);
  const [candidate, select] = useState(staged ?? requested);
  const [review, setReview] = useState<{
    identity: object;
    mode: HandoffMode;
  }>();
  const [pending, setPending] = useState<{
    choice: AccountStrategy;
    receipt: StrategySwitchView;
  }>();
  const choice = selectedStrategy(catalog, candidate);
  const account = entity.account_id;
  const id = sub.sub_account_id;
  const switching =
    sub.switch_state !== 'steady' ||
    sub.pending_strategy_ref != null ||
    sub.pending_strategy_digest != null;
  const verified =
    staged &&
    pending &&
    sameStrategy(pending.choice, choice) &&
    staged.strategy_digest === pending.receipt.pending_strategy_digest &&
    switchBegun(entity, sub, pending.choice, pending.receipt) &&
    sub.pending_strategy_ref === pending.receipt.pending_strategy_ref &&
    sub.execution_enabled === false &&
    sub.execution_mode === 'pausing_old_binding';
  const current =
    detail && sameTarget(entity, sub, detail.entity)
      ? findChild(detail.entity, id)
      : undefined;
  const inFlight =
    current && detail
      ? detail.active_reservations.filter((r) => r.sub_account_id === id).length
      : undefined;
  const holdings = current ? positions(current) : undefined;
  // A refreshed snapshot may return to the previous values after losing
  // approval or observing a new reservation. Never revive the old radio choice.
  const snapshot = JSON.stringify([
    targetKey(entity, sub),
    staged,
    holdings,
    inFlight,
    !!verified,
  ]);
  const identity = useMemo(() => ({ snapshot }), [snapshot]);
  const mode = review?.identity === identity ? review.mode : undefined;
  const setMode = (value?: HandoffMode) =>
    setReview(value && { identity, mode: value });
  const canBegin =
    !!choice &&
    !switching &&
    !!childConfirmation(sub) &&
    !matchesBinding(sub, choice);
  const canComplete =
    verified &&
    mode &&
    pending.receipt.handoff_options.includes(mode) &&
    inFlight === 0;

  function submit(action: 'begin' | 'complete' | 'abort') {
    if (
      busy ||
      (action === 'begin'
        ? !canBegin
        : action === 'complete'
          ? !canComplete
          : !staged)
    )
      return;
    const next = action === 'complete' ? pending?.choice : choice;
    const exact = action === 'abort' ? staged : next;
    if (!exact) return;
    if (action !== 'begin') setMode(undefined);
    const label = {
      begin: '暂停旧绑定新单',
      complete: '完成策略交接',
      abort: '中止策略切换',
    }[action];
    void write(label, account, 'sw-' + action, async (key, signal) => {
      const [latest, fresh] = await Promise.all([
        readSubaccountEntityDetail(account, signal),
        action !== 'abort' ? readCatalog(signal) : undefined,
      ]);
      signal.throwIfAborted();
      requireCurrent(sameTarget(entity, sub, latest.entity));
      if (action !== 'abort')
        requireCurrent(
          next && sameStrategy(next, selectedStrategy(fresh, next)),
        );
      if (action === 'complete') {
        const latestChild = findChild(latest.entity, id);
        requireCurrent(
          next &&
            latestChild &&
            JSON.stringify(positions(latestChild)) ===
              JSON.stringify(holdings) &&
            sub.pending_strategy_ref === versionRef(next) &&
            sub.pending_strategy_digest === next.strategy_digest &&
            !latest.active_reservations.some((r) => r.sub_account_id === id),
        );
      }
      const request = {
        sub_account_id: id,
        action,
        operator: 'web_admin',
        binding_revision: sub.binding_revision,
        new_strategy: strategyIdentity(exact),
        handoff_mode: action === 'complete' ? mode : null,
      };
      const receipt = await submitSubaccountStrategySwitch(
        account,
        request,
        key,
        signal,
      );
      signal.throwIfAborted();
      if (action === 'begin') {
        requireReadback(next && switchBegun(entity, sub, next, receipt));
        // The host pins switch_state. Its next status poll retires the old
        // permit and can disable the parent. Observe that transition before
        // refreshing the ledger, never by resubmitting begin or enabling orders.
        let warning = standalone ? '' : '交接后须重新核对主机许可和两级开关。';
        if (
          !standalone &&
          (entity.execution_enabled || entity.live_authorized)
        ) {
          const observed = await observeChannelAfterPause(
            entity.environment,
            account,
            signal,
          );
          signal.throwIfAborted();
          if (!observed)
            warning = '主机状态暂时无法读取，请核实通道和账户开关。';
        }
        setPending({ choice: next, receipt });
        setMode(undefined);
        notify(
          '已暂停 ' +
            id +
            ' 旧策略新增委托，请核对在途单与残余持仓后确认交接。' +
            warning,
        );
        return;
      }
      const { entity: after } = await readAfterWrite(account, signal);
      signal.throwIfAborted();
      if (action === 'complete') {
        requireReadback(
          next && switchComplete(entity, sub, next, receipt, after),
        );
        notify(
          '已完成 ' +
            id +
            ' 策略交接。修订 ' +
            receipt.binding_revision +
            '，当前仅运行信号。',
        );
      } else {
        const updated = findChild(after, id);
        const expectedMode = sub.strategy_version_ref
          ? 'signal_only'
          : 'disabled';
        requireReadback(
          receipt.account_id === account &&
            after.account_id === account &&
            after.environment === entity.environment &&
            receipt.execution_mode === expectedMode &&
            updated?.execution_mode === expectedMode &&
            receipt.sub_account_id === id &&
            !receipt.execution_enabled &&
            receipt.switch_state === 'steady' &&
            updated?.switch_state === 'steady' &&
            updated.execution_enabled === false &&
            updated.pending_strategy_ref == null &&
            updated.pending_strategy_digest == null &&
            receipt.pending_strategy_digest == null &&
            receipt.pending_strategy_ref == null &&
            receipt.active_strategy_ref === sub.strategy_version_ref &&
            receipt.binding_revision === sub.binding_revision + 1 &&
            updated.binding_revision === receipt.binding_revision &&
            updated.strategy_digest === sub.strategy_digest &&
            updated.strategy_version_ref === sub.strategy_version_ref,
        );
        notify('已中止 ' + id + ' 策略切换，委托未开启。');
      }
      setPending(undefined);
      setMode(undefined);
    });
  }

  const handoffStep: 1 | 2 | 3 = !switching ? 1 : canComplete ? 3 : 2;

  return (
    <div
      className="ac-admin-box ac-strategy"
      role="region"
      aria-label="安全策略切换向导"
      data-env={entity.environment}
    >
      <ol className="ac-handoff-stepper" aria-hidden="true">
        <li data-step-state={handoffStep > 1 ? 'done' : 'active'}>
          <span>1</span> 稳态选定新版本
        </li>
        <li
          data-step-state={
            handoffStep > 2 ? 'done' : handoffStep === 2 ? 'active' : 'pending'
          }
        >
          <span>2</span> 暂停新单核对仓位
        </li>
        <li data-step-state={handoffStep === 3 ? 'active' : 'pending'}>
          <span>3</span> 确认持仓交接切入仅信号
        </li>
      </ol>
      <p className="ac-muted">
        先暂停旧绑定的新单，核对在途订单和残余持仓。交接保留当日风控占用，完成后仅运行信号。
      </p>
      {!sub.strategy_version_ref && <p>尚无已绑定策略，请先办理初次绑定。</p>}
      <StrategyPicker
        catalog={catalog}
        value={candidate}
        onSelect={select}
        switching
        disabled={switching || busy}
      />
      {choice && matchesBinding(sub, choice) && <p>该完整版本已绑定。</p>}
      <div className="ac-row">
        <button
          type="button"
          onClick={() => submit('begin')}
          disabled={busy || !canBegin}
        >
          1. 暂停旧绑定新单并检查仓位
        </button>
      </div>
      {switching && staged && (
        <p>
          待交接版本 <code>{versionRef(staged)}</code> ·{' '}
          <code>{staged.strategy_digest}</code>
        </p>
      )}
      {switching &&
        (verified ? (
          <section
            className="ac-precheck-card"
            aria-label="策略切换在途与残余仓位检查摘要"
            data-env={entity.environment}
          >
            <strong>
              切换状态 · {switchStateLabel(sub.switch_state)} · 修订{' '}
              {sub.binding_revision}
            </strong>
            <p>
              当前在途订单 ·{' '}
              {inFlight === undefined ? '尚未核实' : inFlight + ' 笔'}
            </p>
            <p>
              暂停时残余持仓 ·{' '}
              {Object.entries(pending.receipt.residual_positions)
                .map(([symbol, qty]) => symbol + ' ' + qty)
                .join('、') || '无'}
            </p>
            <p>
              账本当前持仓 ·{' '}
              {holdings
                ? holdings.rows
                    .map(
                      (row) =>
                        row.symbol +
                        ' ' +
                        (assets[row.asset] ?? row.asset) +
                        ' ' +
                        row.quantity +
                        ' ' +
                        quantityUnit(row.asset, row.quantity_unit) +
                        ' · 乘数 ' +
                        (row.multiplier ?? '未提供') +
                        ' · 成本 ' +
                        row.cost_basis +
                        ' ' +
                        row.currency,
                    )
                    .join('、') || '无'
                : '尚未核实'}
            </p>
            {holdings && holdings.legacy.length > 0 && (
              <p>
                已隔离的旧仓 ·{' '}
                {holdings.legacy
                  .map(([symbol, qty]) => symbol + ' ' + qty)
                  .join('、')}
              </p>
            )}
            <p>
              当日已用风控预算 · {pending.receipt.daily_orders_used} 笔 /{' '}
              {pending.receipt.daily_buy_notional_used} {entity.currency}
            </p>
            <p className="ac-muted">
              预览仅反映最近一次回读。提交时按服务端最新账本处理仓位，价格和数量均未锁定。
            </p>
            <div
              className="ac-filters"
              role="radiogroup"
              aria-label="残余持仓交接方式"
            >
              <label className="ac-check-inline">
                <input
                  type="radio"
                  name="handoff_mode"
                  disabled={
                    busy ||
                    inFlight !== 0 ||
                    !pending.receipt.handoff_options.includes('retain_legacy')
                  }
                  checked={mode === 'retain_legacy'}
                  onChange={() => setMode('retain_legacy')}
                />
                保留原归属（旧仓隔离保留）
              </label>
              <label className="ac-check-inline">
                <input
                  type="radio"
                  name="handoff_mode"
                  disabled={
                    busy ||
                    inFlight !== 0 ||
                    !pending.receipt.handoff_options.includes(
                      'transfer_to_new_binding',
                    )
                  }
                  checked={mode === 'transfer_to_new_binding'}
                  onChange={() => setMode('transfer_to_new_binding')}
                />
                显式交接转移（移交新策略管理）
              </label>
            </div>
          </section>
        ) : (
          <p className="ac-alert" role="alert">
            无法确认当前批准记录与本次交接回执一致。请核对账本和交易控制记录，必要时中止后重新选择。
          </p>
        ))}
      <div className="ac-row">
        <button
          type="button"
          className="ac-primary"
          onClick={() => submit('complete')}
          disabled={busy || !canComplete}
        >
          2. 确认交接并切入仅运行信号
        </button>
        <button
          type="button"
          disabled={busy || !staged}
          onClick={() => submit('abort')}
        >
          中止切换
        </button>
      </div>
    </div>
  );
}
