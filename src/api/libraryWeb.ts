import { privateOptions } from './adminWeb';
import { WebRequestError } from './index';
import { researchLibrary } from './generated/sdk.gen';
import type { ResearchLibrary } from './generated/types.gen';

function text(v: unknown) {
  return typeof v === 'string';
}

function matrix(rows: string[][], width: number) {
  return (
    Array.isArray(rows) &&
    rows.every((r) => Array.isArray(r) && r.length === width && r.every(text))
  );
}

function validSnapshot(data: ResearchLibrary) {
  const seen = new Set<string>();
  function item(id: string, title: string, kind: string) {
    if (!text(id) || !/^[a-z0-9][a-z0-9._-]{0,95}$/i.test(id) || seen.has(id))
      return false;
    seen.add(id);
    return text(title) && (kind === 'kol' || kind === 'strategy');
  }
  return (
    data.version === 1 &&
    /^\d{4}-\d{2}-\d{2}$/.test(data.as_of) &&
    Number.isFinite(Date.parse(data.published_at)) &&
    Array.isArray(data.documents) &&
    Array.isArray(data.tables) &&
    data.documents.every(
      (d) =>
        item(d.id, d.title, d.kind) &&
        /^https:\/\/docs\.google\.com\/document\/d\/[\w-]+\/edit$/.test(
          d.source_url,
        ) &&
        Array.isArray(d.sections) &&
        d.sections.length &&
        d.sections.every(
          (s) =>
            text(s.heading) &&
            text(s.body) &&
            matrix(s.table, s.table[0]?.length ?? 0),
        ),
    ) &&
    data.tables.every(
      (t) =>
        item(t.id, t.title, t.kind) &&
        /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]+\/edit(?:#gid=\d+)?$/.test(
          t.source_url,
        ) &&
        text(t.description) &&
        Array.isArray(t.columns) &&
        t.columns.length &&
        t.columns.every(text) &&
        new Set(t.columns).size === t.columns.length &&
        matrix(t.rows, t.columns.length) &&
        [t.date_column, t.category_column].every(
          (c) => c == null || t.columns.includes(c),
        ),
    )
  );
}

export async function readLibrary(signal: AbortSignal) {
  try {
    const { data } = await researchLibrary({ ...privateOptions, signal });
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
