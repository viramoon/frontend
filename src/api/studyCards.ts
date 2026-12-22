import type { LibraryCard, ResearchLibrary } from './generated/types.gen';
import {
  compatibleBaselines,
  isTemplate,
  minSyntheticCutoff,
  scopeKeys,
  simulationScope,
  validScope,
} from '../domain/research/studyEvents';
import {
  freshExample,
  type StudySpec,
  type EventStudy,
} from '../domain/research/studies';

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
export function matchesCard(c: LibraryCard, s: StudySpec) {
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
export function unavailable(
  library: ResearchLibrary,
  c: LibraryCard,
  simulation: boolean,
) {
  if (!isTemplate(c.template)) return '当前版本不支持该模板。';
  if (!library.valid_until || Date.parse(library.valid_until) <= Date.now())
    return '阅读许可已到期。';
  if (library.stale_reason) return '最近刷新失败，暂停新计划。';
  if (!compatibleBaselines(c.template, c.baseline).length)
    return '研究卡没有相容基准。';
  if (simulation) {
    if (
      BigInt(c.as_of_ns) < minSyntheticCutoff ||
      (c.study_scope &&
        !validScope(c.template, c.study_scope, true, c.baseline))
    )
      return '时点、窗口或切分超出合成数据范围。';
    return '';
  }
  if (c.status === 'refuted') return '已记录反证，不能提交真实研究。';
  if (c.status !== 'historical' || c.data_gaps.length)
    return '待补齐数据，不能提交真实研究。';
  if (!c.study_scope) return '旧卡缺少核准映射，不能提交真实研究。';
  const inputs = library.sources?.filter(
    (s) => s.role === 'data' && c.tables.includes(s.entry_id),
  );
  if (
    !inputs?.length ||
    !inputs.every((s) =>
      library.tables
        .find((t) => t.id === s.entry_id)
        ?.rows.some((row) =>
          row.some((v, i) => v.trim() && !s.columns[i].missing.includes(v)),
        ),
    )
  )
    return '缺少可计算的原表数据。';
  return c.study_ready === true ? '' : '原表派生许可不足或服务尚未核准映射。';
}
export function permitted(
  library: ResearchLibrary | null | undefined,
  s: StudySpec,
) {
  if (s.schema === 'research.v2') return true;
  const card = library?.cards?.find((c) => matchesCard(c, s));
  return Boolean(
    library &&
      card &&
      !unavailable(library, card, s.snapshot === 'synthetic') &&
      (s.snapshot === 'synthetic' ||
        (!/^0+$/.test(s.snapshot) &&
          library.valid_until &&
          s.expires_at * 1000 <= Date.parse(library.valid_until))),
  );
}
export function fromCard(
  library: ResearchLibrary,
  c: LibraryCard,
  simulation: boolean,
): EventStudy | undefined {
  if (!isTemplate(c.template) || unavailable(library, c, simulation)) return;
  const scope = c.study_scope ?? simulationScope(c.template);
  const example = freshExample([], Date.now());
  const lookbacks = example.lookbacks.filter((n) => n <= scope.train - 3);
  return {
    ...example,
    ...scope,
    ...reference(c),
    schema: 'research.v3',
    template: c.template,
    cost_bps: c.cost_bps,
    as_of_ns: c.as_of_ns,
    snapshot: simulation ? 'synthetic' : '',
    expires_at:
      !simulation && library.valid_until
        ? Math.min(example.expires_at, Date.parse(library.valid_until) / 1000)
        : example.expires_at,
    lookbacks,
    trials: lookbacks.length,
    batch_size: Math.min(lookbacks.length, 2),
  };
}
