import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { WebRequestError } from '../api';
import {
  correlationGrid,
  matrixUri,
  type CorrelationReader,
  type MatrixWindow,
} from '../domain/research/correlations';
import { objectRefHref } from '../domain/research/lineage';
import { FactorCatalog } from '../features/research/FactorCatalog';
import { fixtureResearch } from '../features/research/fixtureAdapter';

afterEach(cleanup);

const reference = {
  kind: 'factor_corr_matrix',
  id: 'alpha/us',
  version: 'rev-7',
  digest: 'sha256:' + 'a'.repeat(64),
};
const expected =
  'fertile://factor_corr_matrix/alpha/us@rev-7#' + reference.digest;
const axis = (i: number) => ({
  kind: 'factor_definition',
  id: 'factor/price_' + i,
  version: '2.0.0',
  digest: 'sha256:' + 'b'.repeat(64),
});
const first = { rowStart: 0, columnStart: 0, limit: 32 };
const observed = '-0.00000000000000000000000000000001';
function page(
  { rowStart, columnStart, limit }: MatrixWindow = first,
  factorCount = 2,
) {
  const axisSlice = (start: number) =>
    Array.from({ length: Math.min(limit, factorCount - start) }, (_, i) =>
      axis(start + i),
    );
  return {
    reference,
    factorCount,
    rowStart,
    columnStart,
    rows: axisSlice(rowStart),
    columns: axisSlice(columnStart),
    cells: [
      {
        row: rowStart,
        column: columnStart,
        correlation: rowStart === columnStart ? '1.0000' : observed,
      },
      ...(columnStart + 1 < factorCount
        ? [{ row: rowStart, column: columnStart + 1, correlation: observed }]
        : []),
    ],
  };
}

function mount(read: CorrelationReader, ref = reference) {
  const listFactors = vi.fn(fixtureResearch.listFactors);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={[objectRefHref(ref, 'factors', { replay: true })]}
      >
        <FactorCatalog
          adapter={{
            ...fixtureResearch,
            listFactors,
            factorCorrelations: read,
          }}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return listFactors;
}

it('reads a single pinned block only on demand, keeping a keyboard-scrollable sparse table and exact links', async () => {
  const read = vi.fn<CorrelationReader>(async () => page());
  const list = mount(read);
  expect(screen.getByText(expected)).toBeVisible();
  expect(read).not.toHaveBeenCalled();
  expect(list).not.toHaveBeenCalled();
  const user = userEvent.setup();
  screen.getByRole('button', { name: '读取相关系数' }).focus();
  await user.keyboard('{Enter}');
  const region = await screen.findByRole('region', { name: '因子相关系数' });
  region.focus();
  expect(region).toHaveFocus();
  expect(read).toHaveBeenCalledExactlyOnceWith(
    expected,
    first,
    expect.any(AbortSignal),
  );
  const table = within(region);
  expect(table.getByText(observed)).toHaveAttribute('data-column', '1');
  expect(table.getByText('1.0000')).toHaveAttribute('data-row', '0');
  expect(table.getByText('下三角')).toBeVisible();
  expect(table.getByText('未提供')).toBeVisible();
  expect(table.getAllByRole('link')[0]).toHaveAttribute(
    'href',
    objectRefHref(axis(0), 'factors', { replay: true }),
  );
  fireEvent.click(screen.getByText('收起矩阵'));
  expect(screen.queryByText(observed)).toBeNull();
});

it('keeps exact global offsets in a short last block, dropping the prior table if access is withdrawn', async () => {
  const read = vi.fn<CorrelationReader>(async (_, selection) => {
    if (selection.rowStart === 32) throw new WebRequestError(403, 'private');
    return page(selection, 33);
  });
  mount(read);
  fireEvent.click(screen.getByText('读取相关系数'));
  fireEvent.click(await screen.findByText('下一组列'));
  expect(await screen.findByText('第 1–32 行，第 33–33 列')).toBeVisible();
  expect(screen.getByText(observed)).toHaveAttribute('data-column', '32');
  fireEvent.click(screen.getByText('下一组行'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '没有读取此矩阵的权限',
  );
  expect(screen.queryByText('private')).toBeNull();
  expect(screen.queryByRole('table')).toBeNull();
  expect(read.mock.calls.map(([, window]) => window)).toEqual([
    first,
    { ...first, columnStart: 32 },
    { ...first, rowStart: 32, columnStart: 32 },
  ]);
});

it('rejects mutable, incomplete and ambiguous identities before reading any coefficient', () => {
  const load = vi.fn<CorrelationReader>();
  mount(load, { ...reference, digest: '' });
  expect(screen.getByRole('alert')).toHaveTextContent('完整摘要');
  expect(load).not.toHaveBeenCalled();
  for (const invalid of [
    { id: 'a/../b' },
    { version: 'latest' },
    { version: '1.0.0-latest' },
    { version: '0' },
    { digest: reference.digest.slice(7) },
    { kind: 'factor_definition' },
  ]) {
    expect(matrixUri({ ...reference, ...invalid })).toBeNull();
  }
});

it('does not infer missing cells or accept conflicting axes, repeated cells or rounded values outside the unit interval', () => {
  const valid = page();
  const [diagonal, other] = valid.cells;
  expect(
    correlationGrid(reference, first, { ...valid, cells: [] })?.values.every(
      (row) => !row.size,
    ),
  ).toBe(true);
  for (const invalid of [
    { reference: { ...reference, digest: 'sha256:' + 'f'.repeat(64) } },
    { columns: [axis(0), axis(0)] },
    { rows: [axis(0), { ...axis(1), version: '2.0.1' }] },
    { cells: [diagonal, diagonal] },
    { cells: [other, diagonal] },
    { rowStart: 1 },
    { columns: [axis(0)] },
    {
      cells: [
        { ...diagonal, correlation: '0.99999999999999999999999999999999' },
      ],
    },
    {
      cells: [{ ...other, correlation: '1.00000000000000000000000000000001' }],
    },
    { cells: [{ ...other, column: 2 }] },
    { cells: [{ ...other, row: 1, column: 0 }] },
  ])
    expect(
      correlationGrid(reference, first, { ...valid, ...invalid }),
    ).toBeNull();
});

it('sends the immutable URI once through the same-origin generated correlation client', async () => {
  const { webResearch } = await import('../api/researchWeb');
  const calls: URL[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    expect(request.method).toBe('GET');
    expect(request.cache).toBe('no-store');
    const url = new URL(request.url);
    calls.push(url);
    const { reference, factorCount, rowStart, columnStart, ...slice } = page();
    return Response.json({
      ...slice,
      corr_matrix_ref: reference,
      factor_count: factorCount,
      row_start: rowStart,
      column_start: columnStart,
    });
  });
  try {
    mount(webResearch.factorCorrelations!);
    expect(calls).toHaveLength(0);
    fireEvent.click(screen.getByText('读取相关系数'));
    expect(await screen.findByText(observed)).toBeVisible();
    expect(calls).toHaveLength(1);
    expect(calls[0].pathname).toBe('/api/v1/factors/correlations');
    expect(Object.fromEntries(calls[0].searchParams)).toEqual({
      corr_matrix_ref: expected,
      row_start: '0',
      column_start: '0',
      limit: '32',
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
