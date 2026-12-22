import { privateOptions } from './adminWeb';
import { WebRequestError } from './index';
import { researchLibrary } from './generated/sdk.gen';
import type {
  ResearchLibrary,
  LibraryCard,
  LibraryColumn,
  LibrarySource,
} from './generated/types.gen';
import {
  cost,
  isTemplate,
  nanos,
  scopeKeys,
  validScope,
} from '../domain/research/studyEvents';

const bytes = new TextEncoder();
export function missingCell(value: string, column?: LibraryColumn) {
  return !value.trim() || column?.missing.includes(value) === true;
}

function text(v: unknown, max = 16384): v is string {
  return (
    typeof v === 'string' &&
    v.length <= max &&
    (v.length * 3 <= max || bytes.encode(v).length <= max)
  );
}
function label(v: unknown, max = 512) {
  return text(v, max) && v.trim().length > 0;
}
function hash(v: unknown) {
  return typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
}
function colNumber(label: string) {
  let result = 0;
  for (const c of label) result = result * 26 + c.charCodeAt(0) - 64;
  return result;
}
export function region(locator: string) {
  const match =
    /^([A-Z]{1,4})([1-9]\d{0,7}):([A-Z]{1,4})([1-9]\d{0,7})@(0|[1-9]\d{0,7})$/.exec(
      locator,
    );
  if (!match) return null;
  return {
    left: colNumber(match[1]),
    first: Number(match[2]),
    right: colNumber(match[3]),
    last: Number(match[4]),
    header: Number(match[5]),
  };
}

function validCard(
  c: LibraryCard,
  sources: Map<string, LibrarySource>,
  end: bigint,
) {
  if (
    !isTemplate(c.template) ||
    !nanos(c.as_of_ns) ||
    BigInt(c.as_of_ns) > end ||
    !text(c.research_id, 48) ||
    !/^[a-z][a-z0-9-]{0,47}$/.test(c.research_id) ||
    !Number.isSafeInteger(c.version) ||
    c.version < 1 ||
    c.version > 1000000 ||
    !cost(c.cost_bps) ||
    !hash(c.card_digest) ||
    !['historical', 'awaiting_data', 'refuted'].includes(c.status) ||
    ![
      c.hypothesis,
      c.formula,
      c.baseline,
      c.calendar,
      c.cutoffs,
      c.freeze_rule,
    ].every((x) => label(x, 2048)) ||
    ![c.counterexamples, c.data_gaps].every(
      (items) =>
        Array.isArray(items) &&
        items.length <= 48 &&
        items.every((x) => label(x, 1024)),
    ) ||
    !c.counterexamples.length ||
    (c.status === 'awaiting_data' && !c.data_gaps.length)
  )
    return false;
  const ids = new Set<string>();
  for (const list of [c.documents, c.tables]) {
    if (!Array.isArray(list) || !list.length || list.length > 100) return false;
    for (const id of list) {
      const source = sources.get(id);
      if (
        !source ||
        ids.has(id) ||
        (source.role === 'body') !== (list === c.documents) ||
        BigInt(source.cutoff_ns) > BigInt(c.as_of_ns)
      )
        return false;
      ids.add(id);
    }
  }
  const scope = c.study_scope;
  if (scope == null) return c.study_ready == null;
  return (
    scope.verification === 'verified' &&
    Object.keys(scope).length === scopeKeys.length &&
    validScope(c.template, scope, false, c.baseline) &&
    (c.study_ready == null || typeof c.study_ready === 'boolean')
  );
}

function validEvidence(data: ResearchLibrary) {
  const { sources, cards, valid_until: until } = data;
  if (data.version === 1)
    return sources == null && cards == null && until == null;
  if (
    !Array.isArray(sources) ||
    sources.length !== data.documents.length + data.tables.length ||
    !Array.isArray(cards) ||
    !cards.length ||
    cards.length > 100 ||
    !text(until, 40) ||
    !(
      Date.parse(until) > Date.now() &&
      Date.parse(until) > Date.parse(data.published_at)
    ) ||
    (data.stale_reason != null && !text(data.stale_reason, 64))
  )
    return false;
  const end = BigInt(Date.parse(data.as_of) + 86400000) * 1000000n - 1n;
  const byId = new Map<string, LibrarySource>();
  for (const s of sources) {
    if (
      byId.has(s.entry_id) ||
      !hash(s.scope) ||
      !hash(s.export_sha256) ||
      !hash(s.digest) ||
      !label(s.revision, 160) ||
      !label(s.locator) ||
      !nanos(s.cutoff_ns) ||
      BigInt(s.cutoff_ns) > end ||
      !Array.isArray(s.columns)
    )
      return false;
    byId.set(s.entry_id, s);
  }
  for (const d of data.documents) {
    const s = byId.get(d.id);
    if (
      !s ||
      s.role !== 'body' ||
      s.columns.length ||
      s.locator !== 'sections:1-' + d.sections.length
    )
      return false;
  }
  for (const t of data.tables) {
    const s = byId.get(t.id);
    if (
      !s ||
      !['guide', 'view', 'data'].includes(s.role) ||
      s.columns.length !== t.columns.length
    )
      return false;
    const r = region(s.locator);
    if (
      !r ||
      r.last - r.first + 1 !== t.rows.length ||
      r.right - r.left + 1 !== t.columns.length ||
      r.header >= r.first ||
      (!r.header && s.role !== 'guide')
    )
      return false;
    if (
      !s.columns.every(
        (c, i) =>
          c.name === t.columns[i] &&
          label(c.label) &&
          label(c.unit, 64) &&
          text(c.zone, 64) &&
          ['text', 'identifier', 'date', 'percent', 'decimal'].includes(
            c.kind,
          ) &&
          Array.isArray(c.missing) &&
          c.missing.length <= 12 &&
          c.missing.every((x) => text(x, 64)),
      )
    )
      return false;
  }
  return (
    new Set(cards.map((c) => c.research_id)).size === cards.length &&
    cards.every((c) => validCard(c, byId, end))
  );
}

function validSnapshot(data: ResearchLibrary) {
  const seen = new Set<string>();
  let slots = 240000;
  function matrix(rows: string[][], width: number) {
    return (
      Array.isArray(rows) &&
      width >= 1 &&
      width <= 48 &&
      rows.length <= 20000 &&
      (slots -= rows.length * width) >= 0 &&
      rows.every(
        (r) =>
          Array.isArray(r) && r.length === width && r.every((x) => text(x)),
      )
    );
  }
  function item(id: string, title: string, kind: string) {
    if (!text(id) || !/^[a-z0-9][a-z0-9._-]{0,95}$/i.test(id) || seen.has(id))
      return false;
    seen.add(id);
    return label(title) && (kind === 'kol' || kind === 'strategy');
  }
  const docUrl =
    data.version === 2
      ? /^https:\/\/docs\.google\.com\/document\/d\/[\w-]{1,160}\/edit\?tab=[A-Za-z0-9][\w.-]{0,95}$/
      : /^https:\/\/docs\.google\.com\/document\/d\/[\w-]{1,160}\/edit$/;
  const sheetUrl =
    /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]{1,160}\/edit(?:#gid=(\d+))?$/;
  return (
    (data.version === 1 || data.version === 2) &&
    text(data.as_of, 10) &&
    /^\d{4}-\d{2}-\d{2}$/.test(data.as_of) &&
    Number.isFinite(Date.parse(data.as_of)) &&
    text(data.published_at, 40) &&
    Number.isFinite(Date.parse(data.published_at)) &&
    Array.isArray(data.documents) &&
    data.documents.length <= 100 &&
    Array.isArray(data.tables) &&
    data.tables.length <= 100 &&
    data.documents.every(
      (d) =>
        item(d.id, d.title, d.kind) &&
        text(d.source_url) &&
        docUrl.test(d.source_url) &&
        Array.isArray(d.sections) &&
        d.sections.length > 0 &&
        d.sections.length <= 200 &&
        d.sections.every(
          (s) =>
            label(s.heading) &&
            text(s.body, 131072) &&
            Array.isArray(s.table) &&
            (s.table.length
              ? matrix(s.table, s.table[0].length) &&
                s.table[0].every((x) => label(x))
              : !!s.body.trim()),
        ),
    ) &&
    data.tables.every((t) => {
      const match = text(t.source_url) && sheetUrl.exec(t.source_url);
      return (
        item(t.id, t.title, t.kind) &&
        match &&
        (match[1] == null
          ? data.version === 1
          : Number(match[1]) <= 4294967295) &&
        text(t.description, 2048) &&
        Array.isArray(t.columns) &&
        t.columns.every((c) => label(c)) &&
        new Set(t.columns).size === t.columns.length &&
        matrix(t.rows, t.columns.length) &&
        [t.date_column, t.category_column].every(
          (c) => c == null || t.columns.includes(c),
        )
      );
    }) &&
    validEvidence(data) &&
    // The server adds these two fields after enforcing the publication limit.
    bytes.encode(
      JSON.stringify(data, (key, v) =>
        key === 'study_ready' || key === 'stale_reason' ? undefined : v,
      ),
    ).length <=
      6 * 1024 * 1024
  );
}
export async function readLibrary(signal: AbortSignal) {
  try {
    const { data } = await researchLibrary({
      ...privateOptions,
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
    signal.throwIfAborted();
    if (!validSnapshot(data)) throw new Error('Invalid research library');
    return data;
  } catch (error) {
    if (
      error instanceof WebRequestError &&
      error.status === 503 &&
      error.code === 'library_unconfigured'
    )
      return null;
    throw error;
  }
}
