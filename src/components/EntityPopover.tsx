import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import {
  buildSymbolDestinationHref,
  extractReplayParams,
} from '../domain/market/symbolNavigation';
import {
  defaultTargetForKind,
  formatObjectRefShort,
  objectKindLabels,
  objectRefHref,
  parseStrategyRefString,
  reviewJournalPrefillHref,
  strategyRefVerificationHref,
  subaccountPrepareBindHref,
  type ObjectRefView,
} from '../domain/research/lineage';
import './entity-popover.css';

export type EntityMenuAction =
  | { kind: 'link'; key: string; label: string; to: string }
  | {
      kind: 'button';
      key: string;
      label: string;
      onSelect: () => void;
      disabled?: boolean;
    };

export function EntityCapsule({
  label,
  kindTag,
  primaryTo,
  onPrimaryClick,
  ariaLabel = `${label} 上下文菜单`,
  actions,
}: {
  label: string;
  kindTag?: string;
  primaryTo?: string;
  onPrimaryClick?: () => void;
  ariaLabel?: string;
  actions: readonly EntityMenuAction[];
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const openFocusEdgeRef = useRef<'first' | 'last'>('first');
  const [position, setPosition] = useState<{ left: number; top: number }>();

  useEffect(() => {
    if (!position) return;
    const items = menu.current?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), a[href]',
    );
    const targetItem =
      openFocusEdgeRef.current === 'last' && items?.length
        ? items[items.length - 1]
        : items?.[0];
    targetItem?.focus();
    const close = () => setPosition(undefined);
    const dismiss = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !menu.current?.contains(event.target) &&
        !trigger.current?.contains(event.target)
      ) {
        close();
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close();
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [position]);

  function open(edge: 'first' | 'last' = 'first') {
    const bounds = trigger.current?.getBoundingClientRect();
    if (!bounds) return;
    openFocusEdgeRef.current = edge;
    setPosition({
      left: Math.max(8, Math.min(bounds.left, window.innerWidth - 252)),
      top: Math.max(8, Math.min(bounds.bottom + 4, window.innerHeight - 300)),
    });
  }

  function onMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return;
    }
    const items = Array.from(
      menu.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href]',
      ) ?? [],
    );
    if (!items.length) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'Home') {
      items[0]?.focus();
    } else if (event.key === 'End') {
      items[items.length - 1]?.focus();
    } else if (event.key === 'ArrowDown') {
      items[current < 0 ? 0 : (current + 1) % items.length]?.focus();
    } else {
      items[current <= 0 ? items.length - 1 : current - 1]?.focus();
    }
  }

  return (
    <span
      className="entity-capsule"
      onContextMenu={(event) => {
        if (!actions.length) return;
        event.preventDefault();
        event.stopPropagation();
        open('first');
      }}
    >
      {kindTag && <span className="entity-capsule-tag">{kindTag}</span>}
      {onPrimaryClick ? (
        <button
          type="button"
          className="entity-capsule-primary"
          onClick={(event) => {
            event.stopPropagation();
            onPrimaryClick();
          }}
        >
          {label}
        </button>
      ) : primaryTo ? (
        <Link
          className="entity-capsule-link"
          to={primaryTo}
          onClick={(event) => event.stopPropagation()}
        >
          {label}
        </Link>
      ) : (
        <code className="entity-capsule-text">{label}</code>
      )}
      {actions.length > 0 && (
        <button
          ref={trigger}
          type="button"
          className="entity-capsule-trigger"
          aria-label={ariaLabel}
          aria-expanded={!!position}
          aria-controls={position ? id : undefined}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              event.stopPropagation();
              if (!position) open('first');
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              event.stopPropagation();
              if (!position) open('last');
            }
          }}
          onClick={(event) => {
            event.stopPropagation();
            if (position) setPosition(undefined);
            else open('first');
          }}
        >
          <span aria-hidden="true">▾</span>
        </button>
      )}
      {position &&
        createPortal(
          <div
            ref={menu}
            id={id}
            role="group"
            className="entity-popover-menu"
            style={position}
            aria-label={ariaLabel}
            onKeyDown={onMenuKeyDown}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="entity-popover-head" aria-hidden="true">
              {kindTag && <span className="entity-capsule-tag">{kindTag}</span>}
              <code className="entity-popover-title">{label}</code>
            </div>
            {actions.map((action) =>
              action.kind === 'link' ? (
                <Link
                  key={action.key}
                  to={action.to}
                  onClick={() => setPosition(undefined)}
                >
                  {action.label}
                </Link>
              ) : (
                <button
                  key={action.key}
                  type="button"
                  disabled={action.disabled}
                  onClick={() => {
                    action.onSelect();
                    setPosition(undefined);
                  }}
                >
                  {action.label}
                </button>
              ),
            )}
          </div>,
          document.body,
        )}
    </span>
  );
}

export function ObjectRefCapsule({
  objectRef,
  label,
  replay = false,
  onInspectLineage,
}: {
  objectRef: ObjectRefView;
  label?: string;
  replay?: boolean;
  onInspectLineage?: (ref: ObjectRefView) => void;
}) {
  const defaultTarget = defaultTargetForKind(objectRef.kind);
  const primaryTo = objectRefHref(objectRef, defaultTarget, { replay });
  const display = label ?? formatObjectRefShort(objectRef);
  const actions: EntityMenuAction[] = [];

  if (onInspectLineage) {
    actions.push({
      kind: 'button',
      key: 'inspect-lineage',
      label: '聚焦此对象全血缘',
      onSelect: () => onInspectLineage(objectRef),
    });
  }
  actions.push(
    {
      kind: 'link',
      key: 'factors',
      label: '在因子工作台打开 ↗',
      to: objectRefHref(objectRef, 'factors', { replay }),
    },
    {
      kind: 'link',
      key: 'strategies',
      label: '在策略与计划打开 ↗',
      to: objectRefHref(objectRef, 'strategies', { replay }),
    },
    {
      kind: 'link',
      key: 'backtests',
      label: '在配置回测打开 ↗',
      to: objectRefHref(objectRef, 'backtests', { replay }),
    },
    {
      kind: 'link',
      key: 'library',
      label: '在研究资料库核对 ↗',
      to: objectRefHref(objectRef, 'library', { replay }),
    },
  );
  if (
    objectRef.kind === 'strategy_template' ||
    objectRef.kind === 'strategy_binding' ||
    objectRef.kind === 'paper_strategy'
  ) {
    actions.push({
      kind: 'link',
      key: 'subaccount-bind',
      label: '去子账户准备绑定 ↗',
      to: subaccountPrepareBindHref({
        strategyId: objectRef.id,
        paper: objectRef.kind === 'paper_strategy',
        version: objectRef.version,
        digest: objectRef.digest,
      }),
    });
  }

  return (
    <EntityCapsule
      label={display}
      kindTag={objectKindLabels[objectRef.kind]}
      primaryTo={primaryTo}
      ariaLabel={`${display} 投研对象操作`}
      actions={actions}
    />
  );
}

export function StrategyRefCapsule({
  strategyRef,
  approvedPlanDigest,
  paper,
  digest,
  label,
  replay = false,
  accountId,
  subAccountId,
}: {
  strategyRef: string;
  approvedPlanDigest?: string | null;
  paper?: boolean;
  digest?: string | null;
  label?: string;
  replay?: boolean;
  accountId?: string;
  subAccountId?: string;
}) {
  const parsed = parseStrategyRefString(strategyRef, digest);
  if (!parsed) {
    return <code>{label ?? strategyRef}</code>;
  }
  const isPaper = paper ?? parsed.isPaper;
  const primaryTo = strategyRefVerificationHref(strategyRef, {
    forcePaper: isPaper,
    digest,
    replay,
  });
  const objRef: ObjectRefView = {
    kind: isPaper ? 'paper_strategy' : 'strategy_template',
    id: parsed.id,
    version: parsed.version,
    digest: parsed.digest,
  };
  const display = label ?? `${parsed.id}@${parsed.version}`;
  const actions: EntityMenuAction[] = [
    {
      kind: 'link',
      key: 'daily-detail',
      label: '核验日线策略详情 ↗',
      to: strategyRefVerificationHref(`${parsed.id}@${parsed.version}`, {
        digest,
        replay,
        forcePaper: false,
      }),
    },
    {
      kind: 'link',
      key: 'paper-detail',
      label: '核验 Paper 分钟策略 ↗',
      to: strategyRefVerificationHref(strategyRef, {
        digest,
        forcePaper: true,
      }),
    },
    {
      kind: 'link',
      key: 'lineage',
      label: '查看策略对象血缘 ↗',
      to: objectRefHref(objRef, 'strategies', { replay }),
    },
    {
      kind: 'link',
      key: 'backtests',
      label: '查看关联配置回测 ↗',
      to: objectRefHref(objRef, 'backtests', { replay }),
    },
    {
      kind: 'link',
      key: 'prepare-bind',
      label: '去子账户准备绑定 ↗',
      to: subaccountPrepareBindHref({
        strategyId: parsed.id,
        paper: isPaper && !approvedPlanDigest,
        version: parsed.version,
        digest: approvedPlanDigest ?? parsed.digest,
        accountId,
        subAccountId,
      }),
    },
  ];

  return (
    <EntityCapsule
      label={display}
      primaryTo={primaryTo}
      ariaLabel={`${display} 策略版本操作`}
      actions={actions}
    />
  );
}

export function BacktestRunActions({
  runOrJobId,
  instrument,
  isHistoricalJob = false,
  titleHint,
}: {
  runOrJobId: string;
  instrument?: string | null;
  isHistoricalJob?: boolean;
  titleHint?: string;
}) {
  const location = useLocation();
  const replayParams = extractReplayParams(location.search);
  const marketReplay = replayParams.get('market') === 'replay';
  const targetInstrument = instrument?.trim() || 'SPY.ARCA';
  const jobIdParam = runOrJobId;

  const dashboardOverlayHref = buildSymbolDestinationHref(
    'chart',
    targetInstrument,
    location.search,
    {
      replay: marketReplay,
      backtestJobId: jobIdParam,
    },
  );
  const tradingOverlayHref = buildSymbolDestinationHref(
    'trading',
    targetInstrument,
    location.search,
    {
      replay: marketReplay,
      backtestJobId: jobIdParam,
    },
  );
  const reviewHref = reviewJournalPrefillHref({
    kind: isHistoricalJob ? 'job' : 'run',
    reference: runOrJobId,
    title:
      titleHint ??
      (isHistoricalJob
        ? `历史回测作业 #${runOrJobId} 复盘`
        : `配置策略回测 ${runOrJobId} 复盘`),
    instrument: instrument ?? undefined,
  });

  return (
    <div
      className="backtest-run-actions"
      role="group"
      aria-label="回测跨模块动作"
    >
      <Link className="entity-action-pill" to={dashboardOverlayHref}>
        在行情终端 K 线叠加成交 ↗
      </Link>
      <Link className="entity-action-pill" to={reviewHref}>
        带参预填写入复盘日志 ↗
      </Link>
      <EntityCapsule
        label="更多去向"
        primaryTo={tradingOverlayHref}
        ariaLabel={`回测 ${runOrJobId} 更多操作`}
        actions={[
          {
            kind: 'link',
            key: 'dashboard-kline',
            label: '在仪表盘主 K 线叠加成交 ↗',
            to: dashboardOverlayHref,
          },
          {
            kind: 'link',
            key: 'trading-kline',
            label: '在交易页 K 线+盘口同屏查看 ↗',
            to: tradingOverlayHref,
          },
          {
            kind: 'link',
            key: 'prefill-review',
            label: '带参预填写入复盘日志 ↗',
            to: reviewHref,
          },
        ]}
      />
    </div>
  );
}
