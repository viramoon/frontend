import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import './causal-lineage-bar.css';

export type CausalStageLink = {
  label: string;
  to: string;
};

export type CausalStageSpec = {
  stageLabel: string;
  title: string;
  detail?: string;
  to?: string;
  links?: readonly CausalStageLink[];
};

export function CausalLineageBar({
  ariaLabel,
  chainName,
  upstream,
  focus,
  downstream,
  expanded,
  onToggle,
  expandLabel = '展开深度血缘',
  collapseLabel = '收起深度血缘',
  children,
}: {
  ariaLabel: string;
  chainName: string;
  upstream: CausalStageSpec;
  focus: CausalStageSpec;
  downstream: CausalStageSpec;
  expanded?: boolean;
  onToggle?: (next: boolean) => void;
  expandLabel?: string;
  collapseLabel?: string;
  children?: ReactNode;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = expanded !== undefined && onToggle !== undefined;
  const isOpen = isControlled ? expanded : internalOpen;
  const handleToggle = () => {
    const next = !isOpen;
    if (isControlled) onToggle(next);
    else setInternalOpen(next);
  };
  const hasExpandable = Boolean(children || isControlled);

  return (
    <section className="causal-vein-shell" aria-label={ariaLabel}>
      <div className="causal-vein-bar">
        <span className="causal-vein-tag">{chainName}</span>
        <div className="causal-vein-stages">
          <div className="causal-stage" data-role="upstream">
            <small>{upstream.stageLabel}</small>
            <div className="causal-stage-main">
              {upstream.to ? (
                <Link to={upstream.to}>{upstream.title}</Link>
              ) : (
                <strong>{upstream.title}</strong>
              )}
              {upstream.detail && <span>{upstream.detail}</span>}
            </div>
            {upstream.links && upstream.links.length > 0 && (
              <div className="causal-stage-links">
                {upstream.links.map((item) => (
                  <Link key={`${item.to}:${item.label}`} to={item.to}>
                    {item.label}
                  </Link>
                ))}
              </div>
            )}
          </div>

          <span className="causal-arrow" aria-hidden="true">
            →
          </span>

          <div className="causal-stage" data-role="focus">
            <small>{focus.stageLabel}</small>
            <div className="causal-stage-main">
              {focus.to ? (
                <Link to={focus.to}>{focus.title}</Link>
              ) : (
                <strong>{focus.title}</strong>
              )}
              {focus.detail && (
                <span className="causal-mono">{focus.detail}</span>
              )}
            </div>
          </div>

          <span className="causal-arrow" aria-hidden="true">
            →
          </span>

          <div className="causal-stage" data-role="downstream">
            <small>{downstream.stageLabel}</small>
            <div className="causal-stage-main">
              {downstream.to ? (
                <Link to={downstream.to}>{downstream.title}</Link>
              ) : (
                <strong>{downstream.title}</strong>
              )}
              {downstream.detail && <span>{downstream.detail}</span>}
            </div>
            {downstream.links && downstream.links.length > 0 && (
              <div className="causal-stage-links">
                {downstream.links.map((item) => (
                  <Link key={`${item.to}:${item.label}`} to={item.to}>
                    {item.label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
        {hasExpandable && (
          <button
            type="button"
            className="causal-vein-toggle"
            aria-expanded={isOpen}
            onClick={handleToggle}
          >
            {isOpen ? collapseLabel : expandLabel}
          </button>
        )}
      </div>
      {isOpen && children && <div className="causal-vein-deep">{children}</div>}
    </section>
  );
}
