import { compareDecimals } from '../decimal';
import { pinnedObject, sameObjectRef, type ObjectRefView } from './lineage';
import { researchDecimal } from './readings';

export type MatrixWindow = {
  rowStart: number;
  columnStart: number;
  limit: number;
};
export type CorrelationSlice = {
  reference: ObjectRefView;
  factorCount: number;
  rowStart: number;
  columnStart: number;
  rows: readonly ObjectRefView[];
  columns: readonly ObjectRefView[];
  cells: readonly { row: number; column: number; correlation: string }[];
};

export type CorrelationReader = (
  uri: string,
  window: MatrixWindow,
  signal: AbortSignal,
) => Promise<CorrelationSlice>;

export function matrixUri(reference: ObjectRefView) {
  return pinnedObject(reference) && reference.kind === 'factor_corr_matrix'
    ? 'fertile://factor_corr_matrix/' +
        reference.id +
        '@' +
        reference.version +
        '#' +
        reference.digest
    : null;
}

// Global indices on the two axes must designate the same immutable object.
// Keep the upper triangle sparse. Neither a self-correlation nor a mirror
// cell can be inferred in the absence of a published observation.
export function correlationGrid(
  reference: ObjectRefView,
  window: MatrixWindow,
  page: CorrelationSlice,
) {
  const { rowStart, columnStart, limit } = window;
  const { factorCount, rows, columns, cells } = page;
  if (
    !matrixUri(reference) ||
    !page.reference ||
    !sameObjectRef(reference, page.reference) ||
    ![factorCount, rowStart, columnStart, limit].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= 0xffffffff,
    ) ||
    limit < 1 ||
    limit > 64 ||
    rowStart >= factorCount ||
    columnStart >= factorCount ||
    page.rowStart !== rowStart ||
    page.columnStart !== columnStart ||
    !Array.isArray(rows) ||
    !Array.isArray(columns) ||
    !Array.isArray(cells) ||
    rows.length !== Math.min(limit, factorCount - rowStart) ||
    columns.length !== Math.min(limit, factorCount - columnStart) ||
    cells.length > rows.length * columns.length
  )
    return null;
  const axes = new Map<number, ObjectRefView>();
  const names = new Map<string, number>();
  for (const [start, refs] of [
    [rowStart, rows],
    [columnStart, columns],
  ] as const) {
    for (const [offset, ref] of refs.entries()) {
      if (
        !pinnedObject(ref) ||
        !['factor_definition', 'factor_panel'].includes(ref.kind)
      )
        return null;
      const index = start + offset;
      const key = ref.kind + ':' + ref.id + '@' + ref.version;
      const prior = axes.get(index);
      if (
        (prior && !sameObjectRef(prior, ref)) ||
        (names.has(key) && names.get(key) !== index)
      )
        return null;
      axes.set(index, ref);
      names.set(key, index);
    }
  }
  const values = rows.map(() => new Map<number, string>());
  let lastRow = -1,
    lastColumn = -1;
  for (const cell of cells) {
    if (!cell) return null;
    const { row, column, correlation } = cell;
    if (
      !Number.isSafeInteger(row) ||
      !Number.isSafeInteger(column) ||
      row < rowStart ||
      row >= rowStart + rows.length ||
      column < columnStart ||
      column >= columnStart + columns.length ||
      row > column ||
      row < lastRow ||
      (row === lastRow && column <= lastColumn) ||
      !researchDecimal(correlation) ||
      compareDecimals(correlation, '-1') === -1 ||
      compareDecimals(correlation, '1') === 1 ||
      (row === column && compareDecimals(correlation, '1') !== 0)
    )
      return null;
    values[row - rowStart].set(column, correlation);
    lastRow = row;
    lastColumn = column;
  }
  return { rows, columns, factorCount, values };
}
