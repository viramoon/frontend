import { createContext, useContext } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// The history entry gets only a transient key, never a private reference.
// Targets stay within this generation of the administrator's SPA session.
import type { StrategyIdentity } from '../domain/accountStrategies';
import type { CardRef } from '../api/studyCards';
export type ResearchTarget =
  | { page: 'binding'; strategy: StrategyIdentity }
  | { page: 'library'; card: CardRef; entry: string }
  | { page: 'plan'; card: CardRef }
  | { page: 'report'; report: string }
  | { page: 'factor'; report: string; factor: string };
export const ResearchLinks = createContext<Map<string, ResearchTarget> | null>(
  null,
);
export function useStudyLink() {
  const links = useContext(ResearchLinks);
  const { state } = useLocation();
  const navigate = useNavigate();
  const target = links?.get(state?.researchLink);
  function follow(next: ResearchTarget) {
    if (!links) return;
    const key = crypto.randomUUID();
    if (links.size >= 64) links.clear();
    links.set(key, next);
    const path =
      next.page === 'binding'
        ? '/portfolio?portfolio=subaccounts&tab=bind'
        : next.page === 'library'
          ? '/research-library'
          : next.page === 'factor'
            ? '/factors?view=screener'
            : '/strategies?library=studies';
    void navigate(path, { state: { researchLink: key } });
  }
  return { follow, target, lost: Boolean(state?.researchLink && !target) };
}
