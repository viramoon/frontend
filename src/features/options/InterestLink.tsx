import { useContext } from 'react';
import { Link } from 'react-router-dom';
import { SymbolActionsContext } from '../../components/symbolActions';

export function InterestLink({
  instrument,
  underlyingConId,
  expiry,
  label,
  replay,
}: {
  instrument?: string;
  underlyingConId?: number;
  expiry?: string;
  label?: string;
  replay?: boolean;
}) {
  const actions = useContext(SymbolActionsContext);
  if (!actions) return null;
  return (
    <Link
      className="option-interest-link"
      to={actions.href('interest', instrument ?? '', {
        underlyingConId,
        expiry,
        replay,
      })}
    >
      {label ?? (expiry ? `查看 ${expiry} 持仓量` : '0DTE · 持仓量对比')}
    </Link>
  );
}
