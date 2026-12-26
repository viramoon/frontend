import type { LibraryCard } from './generated/types.gen';
import { compatibleBaselines, scopeKeys } from '../domain/research/studyEvents';
import type { AnyStudySpec } from '../domain/research/studies';

export type CardRef = Pick<
  LibraryCard,
  'research_id' | 'version' | 'card_digest'
>;
export function reference({
  research_id,
  version,
  card_digest,
}: CardRef): CardRef {
  return { research_id, version, card_digest };
}
export function sameCard(a: CardRef, b: CardRef) {
  return (
    a.research_id === b.research_id &&
    a.version === b.version &&
    a.card_digest === b.card_digest
  );
}
export function matchesCard(c: LibraryCard, s: AnyStudySpec) {
  return (
    s.schema === 'research.v3' &&
    sameCard(c, s) &&
    c.template === s.template &&
    c.as_of_ns === s.as_of_ns &&
    c.cost_bps === s.cost_bps &&
    compatibleBaselines(s.template, c.baseline).includes(s.baseline) &&
    (!c.study_scope || scopeKeys.every((k) => c.study_scope?.[k] === s[k]))
  );
}
