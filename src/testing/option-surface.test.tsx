import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { LineageMetrics } from '../components/LineageMetrics';
import { OptionSurface } from '../components/OptionSurface';
import { optionSurface } from '../domain/research/optionSurface';
import type { LineageNeighborView } from '../domain/research/lineage';

afterEach(cleanup);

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
