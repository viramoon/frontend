import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAdminLogin } from './useAdminLogin';
import { checkAdminSession, closeAdminSession } from '../../api/adminWeb';
import { guestBoardEnabled } from '../../api/guest';
import type { Product } from '../../api/generated/types.gen';
import { useAdminSession } from '../../hooks/useAdminProduct';
import { routeRegistry, terminalHref } from './registry';

const productLabels: Record<Product, string> = {
  system: '系统概览',
  backtests: '回测读取',
  market_status: '行情状态',
  backtest_submission: '回测提交',
  integrations: '接口与恢复',
  restricted_market_data: '受限行情',
  notifications: '通知告警',
  strategy_research: '策略研究',
  portfolio: '账户组合',
};

type CapsuleState =
  | 'admin'
  | 'guest'
  | 'unknown'
  | 'offline'
  | 'signing-out'
  | 'sign-out-failed'
  | 'closed';

const stateText: Record<CapsuleState, string> = {
  admin: '管理员在线',
  guest: '访客',
  unknown: '会话未核对',
  offline: '网络离线',
  'signing-out': '正在退出',
  'sign-out-failed': '退出未确认',
  closed: '已退出',
};

/**
 * Global session and capability capsule. It only reflects checks that pages
 * have already made; a capabilities read starts solely from an explicit user
 * action, so first-screen request whitelists stay unchanged.
 */
export function SessionCapsule({ replay }: { replay: boolean }) {
  const session = useAdminSession();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [check, setCheck] = useState<'idle' | 'pending' | 'failed'>('idle');
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const { pending, error, login } = useAdminLogin('capsule');
  const products = session?.products;
  const signOut = session?.signOut;
  const state: CapsuleState =
    signOut === 'pending'
      ? 'signing-out'
      : signOut === 'failed'
        ? 'sign-out-failed'
        : signOut === 'closed'
          ? 'closed'
          : session?.offline
            ? 'offline'
            : products?.length
              ? 'admin'
              : products
                ? 'guest'
                : 'unknown';

  useEffect(() => setOpen(false), [location.key]);

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  function verify() {
    const controller = new AbortController();
    setCheck('pending');
    checkAdminSession(controller.signal).then(
      () => setCheck('idle'),
      () => {
        if (!controller.signal.aborted) setCheck('failed');
      },
    );
    return controller;
  }

  const pendingPanelFocus = useRef(false);

  useEffect(() => {
    if (!open || !pendingPanelFocus.current) return;
    pendingPanelFocus.current = false;
    root.current
      ?.querySelector<HTMLElement>(
        '#session-capsule-panel :is(a, button:not(:disabled), input:not(:disabled))',
      )
      ?.focus();
  }, [open]);

  function toggle() {
    const next = !open;
    setOpen(next);
    // Opening the capsule is an explicit request to see the grants. Replay
    // previews never verify on their own.
    if (next && !replay && state === 'unknown') verify();
  }

  const dashboard = terminalHref(routeRegistry.dashboard.path, location.search);

  return (
    <div className="session-capsule" ref={root} data-state={state}>
      <button
        ref={trigger}
        type="button"
        className="session-capsule-trigger"
        aria-expanded={open}
        aria-controls="session-capsule-panel"
        aria-label={`会话与权限 · ${stateText[state]}`}
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (open) {
              root.current
                ?.querySelector<HTMLElement>(
                  '#session-capsule-panel :is(a, button:not(:disabled), input:not(:disabled))',
                )
                ?.focus();
            } else {
              pendingPanelFocus.current = true;
              setOpen(true);
              if (!replay && state === 'unknown') verify();
            }
          }
        }}
      >
        <span className="session-dot" aria-hidden="true" />
        {/* Drawn from data attributes so the capsule never duplicates a
            page's own status text; the accessible name is the aria-label. */}
        <span
          className="session-capsule-label"
          aria-hidden="true"
          data-label={state === 'admin' ? '管理员' : stateText[state]}
        />
        {state === 'admin' && (
          <span
            className="session-capsule-count"
            aria-hidden="true"
            data-count={products?.length}
          />
        )}
      </button>
      <div
        className="session-capsule-panel"
        id="session-capsule-panel"
        role="group"
        aria-label="会话与权限详情"
        hidden={!open}
      >
        {open && (
          <>
            <p className="session-capsule-heading">
              <span className="session-dot" aria-hidden="true" />
              {stateText[state]}
            </p>
            {state === 'admin' && (
              <>
                {guestBoardEnabled() && (
                  <Link
                    className="session-publication-link"
                    to="/settings/publication"
                    onClick={() => setOpen(false)}
                  >
                    管理游客公开范围
                  </Link>
                )}
                <ul className="session-grants" aria-label="已获准能力">
                  {products?.map((product) => (
                    <li key={product}>{productLabels[product] ?? product}</li>
                  ))}
                </ul>
                <p className="session-note">
                  私有视图按以上能力逐项点亮；退出后本页私有内容立即撤下。
                </p>
                <button
                  type="button"
                  className="refresh session-signout"
                  onClick={() => void closeAdminSession()}
                >
                  安全退出管理员会话
                </button>
              </>
            )}
            {state === 'signing-out' && (
              <p role="status">私有内容已隐藏，正在核对退出结果…</p>
            )}
            {state === 'sign-out-failed' && (
              <>
                <p role="alert">
                  无法确认服务端会话已退出，私有内容保持隐藏。请恢复连接后重试。
                </p>
                <button
                  type="button"
                  className="refresh"
                  disabled={session?.offline}
                  onClick={() => void closeAdminSession()}
                >
                  重试安全退出
                </button>
              </>
            )}
            {state === 'offline' && (
              <p role="status">恢复连接后将重新核对管理员会话。</p>
            )}
            {(state === 'guest' ||
              state === 'unknown' ||
              state === 'closed') && (
              <>
                {state === 'unknown' && check === 'pending' && (
                  <p role="status">正在核对会话权限…</p>
                )}
                {state === 'unknown' && check === 'failed' && (
                  <p role="alert">会话权限暂时无法核对。</p>
                )}
                {replay ? (
                  <p className="session-note">
                    当前为合成回放预览，接入管理员会话不会改变回放数据。
                  </p>
                ) : (
                  <p className="session-note">
                    接入后按已获准能力解锁受限行情、账户、研究与运维视图。
                  </p>
                )}
                <form
                  className="session-login"
                  onSubmit={login}
                  autoComplete="off"
                >
                  <label>
                    管理员令牌
                    <input
                      type="password"
                      name="token"
                      autoComplete="new-password"
                      required
                      disabled={pending}
                    />
                  </label>
                  <button type="submit" className="refresh" disabled={pending}>
                    接入管理员会话
                  </button>
                </form>
                {error && <p role="alert">{error}</p>}
                <p role="status" className="session-note">
                  {pending && '正在建立会话…'}
                </p>
                {!replay && (
                  <Link
                    className="session-replay-link"
                    to={`${routeRegistry.dashboard.path}?market=replay`}
                  >
                    先看合成回放预览 ↗
                  </Link>
                )}
                {replay && (
                  <Link className="session-replay-link" to={dashboard}>
                    回到回放仪表盘
                  </Link>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
