import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminWriteSignal, requestStatus } from '../../api/adminWeb';
import { changeLabExecution, readLabExecution } from '../../api/strategyLabWeb';
import { OperationError } from '../../domain/operations';
import {
  executionChannels,
  executionStates,
  executionPhases,
  receiptStates,
  receiptTime,
  canStartExecution,
  sameExecution,
  type Execution,
  type BoundExecution,
  type ExecutionReceipt,
} from '../../domain/research/labExecution';
import {
  executionHref,
  labHref,
  labRef,
  type LabCatalog,
  type LabRun,
} from '../../domain/research/strategyLab';
import './lab-execution.css';

function denied(error: unknown) {
  return (
    [401, 403].includes(requestStatus(error) ?? 0) ||
    (error instanceof OperationError && error.code === 'forbidden')
  );
}
function errorMessage(error: unknown) {
  switch (requestStatus(error)) {
    case 409:
      return '绑定、授权或执行窗口已变化。请刷新状态并重新确认。';
    case 404:
    case 503:
      return '执行服务暂不可用。请核对主机上的执行配置与进程。';
    case 429:
      return '执行服务繁忙，请稍后刷新状态。';
    case 422:
      return '绑定版本未通过执行校验。请核对主机配置。';
    default:
      return '未能核实执行状态。请刷新后核对主机记录，避免重复操作。';
  }
}
function statusHint(state: Execution) {
  if (state.status === 'unbound')
    return '请在主机上为单个交易窗口核准策略版本、回测编号与执行通道。完成后刷新状态。';
  if (state.status === 'reconcile_required')
    return '需人工核对持仓及未决委托。请在对应账户完成对账，停止执行不会替你平仓。';
  if (state.status === 'blocked')
    return '主机已拦截执行。请核对风控、授权和运行记录，排查原因后再处理。';
  if (state.status === 'executed')
    return state.enabled
      ? '持仓监测开关已开启。页面未提供进程心跳，请核对主机调度和实际回执。'
      : '本窗口已处理，包括无需调仓的情况。请核对实际回执。';
  if (state.enabled)
    return '执行已启动，等待主机调度及授权检查。启动成功不代表委托已发出或成交。';
  if (state.last_receipt)
    return '当前绑定已有执行记录。重新执行前请核对回执并在主机上核准新的窗口。';
  if (!state.ready)
    return '当前窗口未就绪或已结束。请核对主机上的绑定、时间窗和授权。';
  return '请先核对当前绑定。启动仅作用于该版本与交易窗口，主机仍会检查授权和风险限制。';
}
function LastReceipt({ receipt }: { receipt: ExecutionReceipt | null }) {
  return (
    <section className="lab-panel lab-last-receipt">
      <h3>最近执行回执</h3>
      {receipt ? (
        <>
          <div className="lab-heading">
            <strong>{receiptStates[receipt.status]}</strong>
            <span>{executionPhases[receipt.phase]}</span>
          </div>
          <dl className="lab-facts">
            <div>
              <dt>交易日</dt>
              <dd>{receipt.date}</dd>
            </div>
            <div>
              <dt>回执时间 · UTC</dt>
              <dd>
                <time
                  dateTime={receiptTime(receipt.at_ns)}
                  title={receipt.at_ns}
                >
                  {receiptTime(receipt.at_ns).replace('T', ' ').slice(0, -1)}
                </time>
              </dd>
            </div>
          </dl>
          {receipt.status === 'pending' && (
            <p className="lab-disabled">
              委托结果尚未确认。请核对账户与主机记录，避免重复操作。
            </p>
          )}
        </>
      ) : (
        <p className="lab-muted">
          尚无执行回执。回测与本地信号均不计为执行记录。
        </p>
      )}
    </section>
  );
}
type Props = {
  catalog?: LabCatalog;
  requested: string | undefined;
  recent: LabRun | undefined;
  revoke: () => void;
};
type Confirm = { action: 'start' | 'stop'; target: BoundExecution };
function matches(state: Execution | undefined, confirm: Confirm) {
  return (
    !!state &&
    state.status !== 'unbound' &&
    sameExecution(state, confirm.target) &&
    state.binding_revision === confirm.target.binding_revision &&
    (confirm.action === 'start' ? canStartExecution(state) : state.enabled)
  );
}
export function LabExecution({ catalog, requested, recent, revoke }: Props) {
  const [confirm, setConfirm] = useState<Confirm>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ revision: string; text: string }>();
  const [error, setError] = useState('');
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  const query = useQuery({
    queryKey: ['research', 'web', 'strategy-lab', 'execution'],
    queryFn: ({ signal }) => readLabExecution(signal),
    retry: false,
    gcTime: 0,
    refetchInterval: busy ? false : 15_000,
    refetchOnWindowFocus: !busy,
  });
  useEffect(() => {
    if (denied(query.error)) revoke();
  }, [query.error, revoke]);
  const state = query.isError ? undefined : query.data;
  const bound = state?.status === 'unbound' ? undefined : state;
  const strategy =
    bound &&
    catalog?.strategies.find(
      (s) => s.id === bound.strategy_id && s.version === bound.version,
    );
  const ref = strategy && labRef('strategy', strategy);
  const mismatch =
    requested !== undefined &&
    (!ref || requested !== ref || recent?.run_id !== bound?.run_id);
  const action = bound?.enabled ? 'stop' : 'start';
  const canChange =
    bound &&
    !mismatch &&
    (bound.enabled || (!!strategy && canStartExecution(bound)));
  const confirming = confirm && matches(bound, confirm) && canChange;
  function reset() {
    setNotice(undefined);
    setConfirm(undefined);
    setError('');
  }
  async function submit() {
    if (
      !confirm ||
      !confirming ||
      !bound ||
      current.current ||
      query.isFetching
    )
      return;
    const controller = new AbortController();
    current.current = controller;
    const signal = AbortSignal.any([controller.signal, adminWriteSignal()]);
    setBusy(true);
    reset();
    try {
      const snapshot = await readLabExecution(signal);
      signal.throwIfAborted();
      if (!matches(snapshot, confirm)) {
        setError('主机绑定或执行状态已改变。本次未提交，请重新核对。');
        await query.refetch();
        return;
      }
      const saved = await changeLabExecution(
        confirm.action,
        confirm.target,
        signal,
      );
      signal.throwIfAborted();
      const checked = await query.refetch();
      signal.throwIfAborted();
      const actual = checked.data;
      if (
        checked.isError ||
        !actual ||
        actual.status === 'unbound' ||
        !sameExecution(actual, saved) ||
        actual.binding_revision !== saved.binding_revision ||
        actual.enabled !== saved.enabled
      ) {
        setError('主机状态与本次操作回执不一致，请刷新并核对执行记录。');
        return;
      }
      setNotice({
        revision: saved.binding_revision,
        text: saved.enabled
          ? '启动已确认，后续结果请查看执行回执。'
          : '已确认停止后续执行。请核对持仓与未决委托。',
      });
    } catch (e) {
      if (signal.aborted) return;
      if (denied(e)) revoke();
      else {
        setError(errorMessage(e));
        await query.refetch();
      }
    } finally {
      current.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <section className="lab-execution" aria-labelledby="lab-execution-title">
      <header className="lab-heading">
        <div>
          <h2 id="lab-execution-title">执行设置与回执</h2>
          <p className="lab-muted">
            仅控制主机已核准的模拟执行。此处不能授予实盘权限。启停本地信号不会更改执行状态。
          </p>
        </div>
        <button
          type="button"
          disabled={query.isFetching || busy}
          onClick={() => {
            reset();
            void query.refetch();
          }}
        >
          刷新执行状态
        </button>
      </header>
      {query.isError ? (
        <p className="lab-panel" role="alert">
          {errorMessage(query.error)}
        </p>
      ) : !state ? (
        <p role="status">正在核对执行绑定…</p>
      ) : (
        <>
          <div className="lab-execution-grid">
            <section className="lab-panel lab-binding">
              <div className="lab-heading">
                <h3>主机执行绑定</h3>
                <span className={state.enabled ? 'lab-success' : 'lab-muted'}>
                  {state.enabled ? '执行开关已开' : '执行开关已关'}
                </span>
              </div>
              {bound ? (
                <>
                  <dl className="lab-facts">
                    <div>
                      <dt>执行通道</dt>
                      <dd>{executionChannels[bound.channel]}</dd>
                    </div>
                    <div>
                      <dt>策略版本</dt>
                      <dd>
                        {strategy && ref ? (
                          <Link to={labHref(ref)}>
                            {strategy.title} · v{strategy.version} ↗
                          </Link>
                        ) : (
                          bound.strategy_id + ' · v' + bound.version
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>回测编号</dt>
                      <dd>
                        <code>{bound.run_id}</code>
                      </dd>
                    </div>
                    <div>
                      <dt>绑定修订号</dt>
                      <dd>
                        <code title={bound.binding_revision}>
                          {bound.binding_revision.slice(0, 12)}
                        </code>
                      </dd>
                    </div>
                  </dl>
                  {mismatch ? (
                    <p className="lab-disabled">
                      本次查看的回测与主机绑定不一致。
                      <Link to={executionHref()}>单独核对主机绑定 →</Link>
                    </p>
                  ) : !strategy ? (
                    <p className="lab-disabled">
                      目录中缺少绑定的策略版本，暂不能启动。
                    </p>
                  ) : bound.run_id === recent?.run_id ? (
                    <p className="lab-success">与本次回测一致</p>
                  ) : null}
                  <p className="lab-muted">
                    策略、通道及授权由主机配置。页面不能更换账户、修改交易额度或放宽风控。
                  </p>
                </>
              ) : (
                <p className="lab-muted">未收到主机核准的执行绑定。</p>
              )}
            </section>
            <section className="lab-panel lab-execution-status">
              <h3>执行状态</h3>
              <strong
                className={
                  state.status === 'blocked' ||
                  state.status === 'reconcile_required'
                    ? 'lab-attention'
                    : ''
                }
              >
                {executionStates[state.status]}
              </strong>
              <p>{statusHint(state)}</p>
              {error && <p role="alert">{error}</p>}
              {notice && notice.revision === bound?.binding_revision && (
                <p role="status">{notice.text}</p>
              )}
              {confirm && !confirming && (
                <p className="lab-disabled" role="status">
                  执行状态已变化，请重新确认。
                </p>
              )}
              {busy ? (
                <p role="status">正在核对主机状态…</p>
              ) : (
                canChange &&
                bound &&
                (confirming ? (
                  <div className="lab-activation">
                    <div role="group" aria-label="确认执行设置">
                      <p>
                        {action === 'start' ? '启动' : '停止'}「
                        {strategy?.title ?? bound.strategy_id}」v{bound.version}{' '}
                        · {executionChannels[bound.channel]}？
                      </p>
                      <code>{bound.run_id}</code>
                      <p className="lab-muted">
                        {action === 'start'
                          ? '主机可在获准窗口内按策略执行模拟交易。'
                          : '停止后续执行不会自动撤单或平仓，已有持仓和未决委托须人工核对。'}
                      </p>
                      <div className="lab-actions">
                        <button type="button" onClick={reset}>
                          取消
                        </button>
                        <button
                          className="lab-primary"
                          type="button"
                          disabled={query.isFetching}
                          onClick={() => void submit()}
                        >
                          {action === 'start' ? '确认启动执行' : '确认停止执行'}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={action === 'start' ? 'lab-primary' : ''}
                    disabled={query.isFetching}
                    onClick={() => {
                      reset();
                      setConfirm({ action, target: bound });
                    }}
                  >
                    {action === 'start' ? '启动策略执行' : '停止策略执行'}
                  </button>
                ))
              )}
              <p className="lab-muted">
                页面可见时每 15
                秒核对一次状态。开关仅记录设置，无法证明执行进程在线。关闭页面不会停止执行。
              </p>
            </section>
            <LastReceipt receipt={state.last_receipt} />
          </div>
        </>
      )}
    </section>
  );
}
