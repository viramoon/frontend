import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  readResearchLineage,
  readRadarOptionOverlay,
} from '../api/researchLineageWeb';
import { LineageMetrics } from '../components/LineageMetrics';
import { OptionSurface } from '../components/OptionSurface';
import { SeriesSurface } from '../components/SeriesSurface';
import { denseSeries } from './syntheticSeries';
import { optionSurface } from '../domain/research/optionSurface';
import type { LineageNeighborView } from '../domain/research/lineage';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function surface() {
  const termStructure = Array.from({ length: 128 }, (_, i) => ({
    expiry: new Date(Date.UTC(2026, 0, i + 2)).toISOString().slice(0, 10),
    atmStrike: '100.00000000000000000000000000000001',
    atmIv: '0.' + String(i + 1).padStart(32, '0'),
  }));
  const smilePoints = termStructure.flatMap((term) =>
    Array.from({ length: 64 }, (_, i) => ({
      expiry: term.expiry,
      strike: '100.' + String((i - (i % 2)) / 2 + 1).padStart(32, '0'),
      right: i % 2 ? 'P' : 'C',
      iv: i === 0 ? term.atmIv : '0.10000000000000000000000000000001',
    })),
  );
  return { sessionDate: '2026-01-02', termStructure, smilePoints };
}

it('retains all 128 expiries and 64 quotes for each, including those beyond a truncated chain', () => {
  const snapshot = surface();
  const groups = optionSurface(snapshot)?.groups;
  expect(groups?.size).toBe(128);
  expect([...groups!.values()].every((rows) => rows.length === 64)).toBe(true);
  const last = snapshot.termStructure[127];
  render(<OptionSurface snapshot={snapshot} />);
  expect(screen.getByText(snapshot.termStructure[0].atmIv)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '末页' }));
  expect(screen.getByText(last.atmIv)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '波动率微笑' }));
  fireEvent.change(screen.getByLabelText('微笑到期日'), {
    target: { value: last.expiry },
  });
  const quotes = within(screen.getByRole('region', { name: '波动率微笑读数' }));
  expect(quotes.getByText(last.atmIv)).toBeVisible();
  expect(quotes.getAllByText(snapshot.smilePoints.at(-1)!.strike)).toHaveLength(
    2,
  );
  expect(quotes.getAllByText('Call')).toHaveLength(32);
  expect(quotes.getAllByText('Put')).toHaveLength(32);
});

it('enforces both expiry and quote limits even on sparse snapshots', () => {
  const { sessionDate, termStructure, smilePoints } = surface();
  const extra = { ...smilePoints[0], expiry: '2027-01-01' };
  const marks = [...smilePoints.filter((_, i) => i % 64 === 0), extra];
  expect(marks).toHaveLength(129);
  expect(optionSurface({ sessionDate, smilePoints: marks })).toBeNull();
  expect(
    optionSurface({
      sessionDate,
      termStructure: [
        ...termStructure,
        { ...termStructure[0], expiry: extra.expiry },
      ],
    }),
  ).toBeNull();
  expect(
    optionSurface({ sessionDate, smilePoints: [...smilePoints, extra] }),
  ).toBeNull();
  for (const iv of ['0', '-1', '9'.repeat(49), '0.' + '9'.repeat(33)]) {
    expect(
      optionSurface({ sessionDate, smilePoints: [{ ...extra, iv }] }),
    ).toBeNull();
  }
});

it('discards stale readings when the requested expiry changes without another read', () => {
  const { sessionDate, smilePoints } = surface();
  const first = smilePoints[0];
  const last = smilePoints[127 * 64];
  const snapshot = { sessionDate, smilePoints: [first, last] };
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const view = render(<OptionSurface snapshot={snapshot} />);
  const select = screen.getByRole('combobox');
  fireEvent.change(select, { target: { value: last.expiry } });
  expect(select).toHaveValue(last.expiry);
  expect(screen.getByText(last.iv)).toBeVisible();
  view.rerender(
    <OptionSurface snapshot={snapshot} requestedExpiry={first.expiry} />,
  );
  expect(screen.getByRole('alert')).toBeVisible();
  expect(screen.queryByText(last.iv)).toBeNull();
  view.rerender(
    <OptionSurface
      snapshot={{ sessionDate, smilePoints: [first] }}
      requestedExpiry={first.expiry}
    />,
  );
  expect(screen.getByRole('combobox')).toHaveValue(first.expiry);
  expect(screen.getByText(first.iv)).toBeVisible();
  expect(screen.queryByText(last.iv)).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it('rejects missing ATM witnesses, stale dates, inverted strikes, duplicate rights and cross-expiry leakage', () => {
  const { sessionDate, termStructure, smilePoints } = surface();
  const first = smilePoints[0],
    second = smilePoints[1];
  const small = {
    sessionDate,
    termStructure: [termStructure[0]],
    smilePoints: [first, second],
  };
  expect(optionSurface(small, first.expiry)).toBeTruthy();
  expect(optionSurface(small, termStructure[1].expiry)).toBeNull();
  for (const bad of [
    { ...small, sessionDate: '2026-01-03' },
    { ...small, termStructure: [{ ...termStructure[0], atmIv: '0.2' }] },
    { ...small, smilePoints: [first, first] },
    { ...small, smilePoints: [second, first] },
    {
      ...small,
      smilePoints: [
        first,
        { ...second, strike: '100.00000000000000000000000000000000' },
      ],
    },
    { ...small, smilePoints: [first, { ...second, iv: '1e-8' }] },
    { ...small, smilePoints: [first, { ...second, right: 'X' }] },
    {
      ...small,
      smilePoints: [...smilePoints.slice(0, 64), { ...first, strike: '101' }],
    },
  ])
    expect(optionSurface(bad)).toBeNull();
  const view = render(<OptionSurface snapshot={{ sessionDate }} />);
  expect(view.container).toBeEmptyDOMElement();
  view.rerender(
    <OptionSurface snapshot={{ sessionDate, smilePoints: [first] }} />,
  );
  expect(screen.getByRole('button', { name: '期限结构' })).toBeDisabled();
  expect(screen.getByText(first.iv)).toBeVisible();
});

it('exposes only approved development neighbor readings with exact scores, zero gaps and signed weights', () => {
  const item: LineageNeighborView = {
    objectRef: {
      kind: 'factor_definition',
      id: 'trend',
      version: '1',
      digest: 'sha256:' + 'a'.repeat(64),
    },
    title: null,
    category: 'factors',
    qualityStatus: 'verified',
    reviewState: 'approved',
    distance: 1,
    relation: 'depends_on',
    visibilityPartition: 'dev',
    displayAllowed: true,
    taintedLicense: false,
    primaryMetric: 'rank_ic',
    validationScore: '0.99999999999999999999999999999999',
    deflatedScore: '0.00',
    gapCount: 0,
    combinationWeight: '-0.000000000000000001',
  };
  const view = render(<LineageMetrics item={item} />);
  for (const value of [
    'rank_ic',
    item.validationScore!,
    item.deflatedScore!,
    '0',
    item.combinationWeight!,
  ])
    expect(screen.getByText(value)).toBeVisible();
  for (const blocked of [
    { visibilityPartition: 'holdout' },
    { visibilityPartition: undefined },
    { displayAllowed: false },
    { taintedLicense: true },
    { reviewState: 'revoked' },
    { qualityStatus: 'rejected' },
    { gapCount: -1 },
    { relation: 'produced_output' },
    { validationScore: '1e-9' },
  ]) {
    view.rerender(<LineageMetrics item={{ ...item, ...blocked }} />);
    expect(view.container).toBeEmptyDOMElement();
  }
});

it('uses the generated option overlay for the requested minute and all published expiries irrespective of the chain page', async () => {
  const response = denseSeries();
  const sessionDate = response.session_date;
  const termStructure = response.term_structure.map((p) => ({
    expiry: p.expiry,
    atmStrike: p.atm_strike,
    atmIv: p.atm_iv,
    contractId: p.contract_id,
  }));
  const smilePoints = response.smile_points.map((p) => ({
    listingRoot: p.listing_root,
    contractId: p.contract_id,
    expiry: p.expiry,
    strike: p.strike,
    right: p.right,
    iv: p.iv,
  }));
  const query = {
    symbol: 'TEST',
    session_date: sessionDate,
    minute: 580,
    max_contracts: 1,
  };
  const urls: URL[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    urls.push(new URL(request.url));
    return Response.json(response);
  });
  const result = await readRadarOptionOverlay(query);
  expect(urls[0].pathname).toBe('/api/v1/market/radar/option-overlay');
  expect(Object.fromEntries(urls[0].searchParams)).toEqual({
    symbol: 'TEST',
    session_date: sessionDate,
    minute: '580',
    max_contracts: '1',
    listing_root: 'TEST',
    underlying_id: 'TEST',
    asset_class: 'equity',
  });
  expect(result.chain).toHaveLength(1);
  expect(result.activitySummary.callPremium).toBeNull();
  expect(result.activitySummary.putPremium).toBeNull();
  expect(result.termStructure).toEqual(termStructure);
  expect(result.smilePoints).toHaveLength(8192);
  expect(result.smilePoints?.at(-1)).toEqual(smilePoints.at(-1));
  expect(result.smile).toEqual(smilePoints);
  expect(result.smilePoints).toBe(result.smile);
  expect(result.terms).toHaveLength(128);
  render(<SeriesSurface data={result} />);
  expect(screen.getAllByRole('img')).toHaveLength(2);
  expect(screen.getAllByRole('combobox')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: '期限结构' }));
  fireEvent.click(screen.getByRole('button', { name: '末页' }));
  const last = termStructure[127];
  expect(screen.getByText(last.contractId, { selector: 'td' })).toBeVisible();
  expect(screen.getByText(last.atmIv, { selector: 'td' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '波动率微笑' }));
  fireEvent.change(screen.getByLabelText('观察到期日'), {
    target: { value: last.expiry },
  });
  const quotes = within(screen.getByRole('region', { name: '波动率微笑读数' }));
  expect(quotes.getAllByRole('row')).toHaveLength(65);
  expect(quotes.getByText('TEST:2026-05-09:100032:P')).toBeVisible();
  expect(quotes.getByText(last.atmIv)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '全部观测' }));
  expect(screen.getByLabelText('观察到期日')).toHaveValue(last.expiry);
  expect(urls).toHaveLength(1);
  for (const change of [
    { minute: 581 },
    { symbol: 'OTHER' },
    { expiry: termStructure[0].expiry },
  ])
    await expect(
      readRadarOptionOverlay({ ...query, ...change }),
    ).rejects.toThrow('Invalid point-in-time');
});

it('keeps validated neighbor metrics and exact gaps, excluding forbidden metadata and unrevealed holdout values before caching', async () => {
  const root = {
    kind: 'factor_definition',
    id: 'mix',
    version: '1',
    digest: 'sha256:' + 'a'.repeat(64),
  };
  const ref = { ...root, id: 'trend', digest: 'sha256:' + 'b'.repeat(64) };
  const envelope = {
    object_ref: root,
    quality_status: 'verified',
    visibility_partition: 'dev',
    review_state: 'approved',
    as_of_ns: 1,
    license: { display_allowed: true },
  };
  const score = '0.00000000000000000000000000000001';
  const metadata = {
    title: 'Approved',
    gap_spans: [
      {
        start: '2026-01-02T14:00:00.000000001Z',
        end: '2026-01-02T14:00:00.000000002Z',
        reason: 'market_closed',
      },
    ],
    data_gaps: [{ count: 2 }, { count: 1 }],
    validation_and_holdout: {
      primary_metric: 'rank_ic',
      validation_score: score,
      multiple_testing_deflated_score: '0.00',
      holdout_revealed: false,
      holdout_score: '0.859999',
    },
  };
  const neighbor = {
    object_ref: ref,
    envelope: { ...envelope, object_ref: ref },
    metadata,
    tainted_license: false,
    distance: 1,
    relation: 'depends_on',
    primary_metric: 'rank_ic',
    validation_score: score,
    deflated_score: '0.00',
    gap_count: 3,
    combination_weight: '-0.2',
  };
  let patch: object = {};
  vi.stubGlobal('fetch', async (request: Request) => {
    expect(new URL(request.url).pathname).toBe('/api/v1/research/lineage');
    return Response.json({
      root: {
        envelope,
        metadata,
        dependencies: [ref],
        outputs: [],
        consumers: [],
      },
      forward_dependencies: [{ ...neighbor, ...patch }],
      reverse_consumers: [],
      edges: [],
      integrity: {},
    });
  });
  const result = await readResearchLineage(root);
  expect(result.root.metadata?.gapSpans).toEqual(metadata.gap_spans);
  expect(result.root.metadata?.validationAndHoldout?.holdoutScore).toBeNull();
  expect(result.forwardDependencies[0]).toMatchObject({
    title: 'Approved',
    primaryMetric: 'rank_ic',
    validationScore: score,
    deflatedScore: '0.00',
    gapCount: 3,
    combinationWeight: '-0.2',
  });
  for (const change of [
    { license: { display_allowed: false } },
    { license: { display_allowed: true, expires_at_ns: 1 } },
    { object_ref: root },
    { visibility_partition: 'holdout' },
    { quality_status: 'rejected' },
    { review_state: 'revoked' },
  ]) {
    patch = { envelope: { ...neighbor.envelope, ...change } };
    const hidden = (await readResearchLineage(root)).forwardDependencies[0];
    expect(hidden).toMatchObject({ displayAllowed: false, title: null });
    for (const field of [
      'primaryMetric',
      'validationScore',
      'deflatedScore',
      'gapCount',
      'combinationWeight',
    ])
      expect(hidden).not.toHaveProperty(field);
  }
  for (const change of [
    { primary_metric: 'foreign' },
    { gap_count: 0 },
    { validation_score: '1' },
    { relation: 'produced_output' },
  ]) {
    patch = change;
    await expect(readResearchLineage(root)).rejects.toThrow(
      'Invalid lineage summary',
    );
  }
});

it('supports click-to-pin and ArrowLeft/ArrowRight/Escape keyboard inspection on SeriesSurface with a permanent readout slot', async () => {
  const response = denseSeries();
  vi.stubGlobal('fetch', async () => Response.json(response));
  const result = await readRadarOptionOverlay({
    symbol: 'TEST',
    session_date: response.session_date,
    minute: 580,
    max_contracts: 1,
  });
  const { container } = render(<SeriesSurface data={result} />);
  const termPlot = container.querySelector(
    '.series-plot[data-series="term"]',
  ) as HTMLElement;
  expect(termPlot).not.toBeNull();
  const readout = termPlot.querySelector(
    '.series-hover-readout',
  ) as HTMLElement;
  expect(readout).not.toBeNull();
  expect(readout.textContent).toContain('128 个实测点');

  fireEvent.keyDown(termPlot, { key: 'ArrowRight' });
  expect(readout).toHaveAttribute('data-pinned', 'true');
  expect(readout.textContent).toContain(result.terms[0].expiry);
  expect(readout.textContent).toContain('已锁定');

  fireEvent.keyDown(termPlot, { key: 'ArrowRight' });
  expect(readout.textContent).toContain(result.terms[1].expiry);

  fireEvent.keyDown(termPlot, { key: 'Escape' });
  expect(readout).not.toHaveAttribute('data-pinned');
  expect(readout.textContent).toContain('128 个实测点');

  const firstMarker = termPlot.querySelector('svg g') as SVGGElement;
  fireEvent.click(firstMarker);
  expect(readout).toHaveAttribute('data-pinned', 'true');
  fireEvent.click(firstMarker);
  expect(readout).not.toHaveAttribute('data-pinned');
});
