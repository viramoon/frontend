import '@testing-library/jest-dom/vitest';
import { createHash, webcrypto } from 'node:crypto';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WebRequestError } from '../api';
import {
  checkedCurve,
  curveRequest,
  CurvePermissionChanged,
  validRoundEvidence,
  type CurveEvidence,
  type CurveReader,
  type CurveSelection,
} from '../api/labCurveEvidence';
import {
  trialCoverage,
  validEquityCurve,
  validTrialPath,
  type CurveRound,
  type CurveTrial,
} from '../domain/research/labCurves';
import {
  validModelEvidence,
  type ModelEvidence,
} from '../domain/research/labDiagnostics';
import type { LabPoint } from '../domain/research/strategyLab';
import { AdminSessionContext } from '../hooks/useAdminProduct';
import { StudyCurve } from '../features/research/LabCurves';
import { LabDiagnostics } from '../features/research/LabDiagnostics';

beforeEach(() => vi.stubGlobal('crypto', webcrypto));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function digest(value: unknown) {
  const sorted = JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((key) => [key, v[key]]),
        )
      : v,
  );
  return createHash('sha256')
    .update(sorted + '\n')
    .digest('hex');
}
const benchmark = '0.000000000000000000000000000000000003';
const strategy = '-0.000000000000000000000000000000000004';
function fixture(restricted = false, minute = false, size = 6) {
  const points: LabPoint[] = Array.from({ length: size }, (_, i) => {
    const stamp = new Date(
      Date.UTC(2026, 0, 1, 0, 0) + i * (minute ? 60000 : 86400000),
    ).toISOString();
    return {
      date: stamp.slice(0, 10),
      ...(minute ? { at: stamp.slice(0, 19) + '.000000007Z' } : {}),
      total_return: i === 1 ? strategy : i === size - 1 ? '0.03' : '0',
      drawdown: i === 1 ? '0.02' : '0',
      benchmark_return: i === 0 ? '0' : benchmark,
    };
  });
  const split = size / 2;
  const first = points[0],
    boundary = points[split],
    end = points[size - 1];
  const data = {
    start: first.date,
    end: end.date,
    validation_start: boundary.date,
    frequency: minute ? '1m' : '1d',
    ...(minute
      ? { start_at: first.at, end_at: end.at, validation_start_at: boundary.at }
      : { first_signal: points[split - 1].date }),
  };
  const preview = [first, points[split - 1], boundary, end];
  const trial: CurveTrial = {
    label: '分组验证（合成）',
    holding_bars: 5,
    missing_signals: 1,
    missing_labels: 1,
    replayable: false,
    result: {
      metrics: {
        total_return: '0.03',
        sharpe: null,
        annual_return: null,
        max_drawdown: null,
        p95_drawdown: null,
        trades: 0,
      },
      training_periods: split - 1,
      validation_periods: size - split,
      validation_start: boundary.date,
      equity_curve: preview,
    },
    curve_digest: digest(points),
    curve: preview,
    funnel: { periods: size - split, passed_gates: 0, funded: 0 },
    segments: [
      {
        start: boundary.date,
        end: end.date,
        ...(minute ? { start_at: boundary.at, end_at: end.at } : {}),
        trades: 0,
        total_return: '0.03',
      },
    ],
  };
  const record = {
    number: 3,
    verdict: 'retain',
    data,
    trials: [trial],
    plan_digests: ['c'.repeat(64)],
  };
  const round: CurveRound = { ...record, digest: digest(record) };
  const study = 'synth-curve';
  const detail: CurveEvidence = {
    schema: 'strategy-curve.v1',
    study,
    number: 3,
    digest: round.digest,
    trial: 0,
    label: trial.label,
    curve_digest: digest(points),
    curve: points,
    validation_start: boundary.date,
    original_points: size,
    ...(minute ? { validation_start_at: boundary.at } : {}),
  };
  if (restricted) {
    for (const point of points) delete point.benchmark_return;
    round.projection_digest = digest(round);
    detail.projection_digest = digest(detail);
  }
  return { selection: { study, round, index: 0 }, round, trial, detail };
}

it.each([false, true])(
  'validates the entire reviewed preview at 1500 points, restricted=%s',
  async (restricted) => {
    const { selection, round, trial, detail } = fixture(restricted, true, 1500);
    expect(validTrialPath(trial, round.data)).toBe(true);
    expect(trialCoverage(trial, round.data)).toEqual({ missing: 1, labels: 1 });
    expect(
      trialCoverage({ ...trial, replayable: true }, round.data),
    ).toBeNull();
    expect(await validRoundEvidence(round)).toBe(true);
    expect(await checkedCurve(selection, detail)).toEqual(detail.curve);
    expect(
      await validRoundEvidence({ ...round, plan_digests: ['f'.repeat(64)] }),
    ).toBe(false);
    expect(
      validTrialPath({ ...trial, curve: trial.curve.slice(1) }, round.data),
    ).toBe(false);
    expect(
      validTrialPath(trial, { ...round.data, validation_start_at: undefined }),
    ).toBe(false);
    expect(
      validTrialPath(
        {
          ...trial,
          segments: [{ ...trial.segments[0], start_at: round.data.start_at }],
        },
        round.data,
      ),
    ).toBe(false);
    expect(
      validEquityCurve(detail.curve.slice(1), trial.result, round.data),
    ).toBe(false);
    expect(validEquityCurve(detail.curve, trial.result, round.data)).toBe(true);
  },
);

it('requires immutable provenance, every preview value, the training boundary and a reviewed verdict', async () => {
  const { selection, detail, trial, round } = fixture();
  expect(curveRequest(selection)).toEqual({
    study: selection.study,
    number: 3,
    digest: round.digest,
    trial: 0,
  });
  for (const verdict of ['aborted', 'pending'])
    expect(
      curveRequest({ ...selection, round: { ...round, verdict } }),
    ).toBeNull();
  expect(curveRequest({ ...selection, index: 1 })).toBeNull();
  expect(curveRequest({ ...selection, study: '../other' })).toBeNull();
  expect(validEquityCurve(detail.curve, trial.result)).toBe(true);
  for (const change of [
    { label: 'different' },
    { study: 'different' },
    { number: 2 },
    { trial: 1 },
    { digest: '0'.repeat(64) },
    { curve_digest: 'a'.repeat(64) },
    { original_points: 8 },
    { validation_start: '2026-01-05' },
    {
      curve: detail.curve.map((p, i) =>
        i === 1 ? { ...p, total_return: '0' } : p,
      ),
    },
  ]) {
    await expect(
      checkedCurve(selection, { ...detail, ...change }),
    ).rejects.toThrow();
  }
  const tampered = trial.curve.map((p, i) =>
    i === 1 ? { ...p, drawdown: '0.012' } : p,
  );
  await expect(
    checkedCurve(
      {
        ...selection,
        round: { ...round, trials: [{ ...trial, curve: tampered }] },
      },
      detail,
    ),
  ).rejects.toThrow();
  expect(validTrialPath({ ...trial, curve: tampered }, round.data)).toBe(false);
  expect(
    validTrialPath(trial, { ...round.data, first_signal: round.data.start }),
  ).toBe(false);
});

it('rejects a changed projection and drops all nested benchmark values', async () => {
  const full = fixture(),
    limited = fixture(true);
  expect(limited.round.digest).toBe(full.round.digest);
  expect(limited.detail.curve_digest).toBe(full.detail.curve_digest);
  await expect(
    checkedCurve(full.selection, limited.detail),
  ).rejects.toBeInstanceOf(CurvePermissionChanged);
  await expect(
    checkedCurve(limited.selection, full.detail),
  ).rejects.toBeInstanceOf(CurvePermissionChanged);
  await expect(
    checkedCurve(limited.selection, {
      ...limited.detail,
      projection_digest: '0'.repeat(64),
    }),
  ).rejects.toThrow();
  const hidden = {
    ...limited.round,
    trials: [{ ...limited.trial, result: full.trial.result }],
  };
  delete hidden.projection_digest;
  hidden.projection_digest = digest(hidden);
  expect(await validRoundEvidence(hidden)).toBe(false);
});

function mount(selection: CurveSelection, read: CurveReader) {
  const onAccessChange = vi.fn();
  const client = new QueryClient();
  const view = (selected: CurveSelection, generation = 1) => (
    <QueryClientProvider client={client}>
      <AdminSessionContext.Provider
        value={{ generation, products: ['strategy_research'], offline: false }}
      >
        <StudyCurve
          selection={selected}
          read={read}
          onAccessChange={onAccessChange}
        />
      </AdminSessionContext.Provider>
    </QueryClientProvider>
  );
  const root = render(view(selection));
  return {
    client,
    onAccessChange,
    change: (selected: CurveSelection, generation = 1) =>
      root.rerender(view(selected, generation)),
    unmount: root.unmount,
  };
}
const expand = () =>
  fireEvent.click(screen.getByRole('button', { name: '读取曲线明细' }));
const values = () =>
  within(screen.getByRole('region', { name: '全期收益与回撤原值' }));

it('fetches only on request, drops old data across grants and logins and removes the query after unmount', async () => {
  const full = fixture(),
    limited = fixture(true);
  const read = vi
    .fn<CurveReader>()
    .mockResolvedValueOnce(full.detail)
    .mockResolvedValueOnce(limited.detail);
  const { client, change, unmount } = mount(full.selection, read);
  expect(read).not.toHaveBeenCalled();
  expect(values().queryByText(strategy)).toBeNull();
  expect(values().getByText('买入持有基准')).toBeVisible();
  expand();
  expect(await screen.findByText(strategy)).toBeVisible();
  expect(read).toHaveBeenCalledWith(
    curveRequest(full.selection),
    expect.any(AbortSignal),
  );
  change(limited.selection);
  expect(screen.queryByText(strategy)).toBeNull();
  expect(screen.queryByText('买入持有基准')).toBeNull();
  expect(screen.queryByText(benchmark)).toBeNull();
  expect(screen.getByText(/未展示逐点基准/)).toBeVisible();
  expand();
  expect(await screen.findByText(strategy)).toBeVisible();
  expect(screen.queryByText('买入持有基准')).toBeNull();
  change(limited.selection, 2);
  expect(screen.queryByText(strategy)).toBeNull();
  expect(read).toHaveBeenCalledTimes(2);
  unmount();
  await waitFor(() => expect(client.getQueryCache().getAll()).toHaveLength(0));
});

it('cancels an obsolete detail read when switching study', async () => {
  const full = fixture();
  const read = vi.fn<CurveReader>(() => new Promise(() => {}));
  const { change } = mount(full.selection, read);
  expand();
  const signal = read.mock.calls[0][1];
  change({ ...full.selection, study: 'different' });
  expect(signal.aborted).toBe(true);
  expect(read).toHaveBeenCalledTimes(1);
});

it.each([401, 403, 404, 409, 422, 503])(
  'handles curve read status %i without disclosing error bodies',
  async (status) => {
    const { selection } = fixture();
    const { onAccessChange } = mount(selection, async () => {
      throw new WebRequestError(status, 'private reason');
    });
    expand();
    if ([401, 403, 409, 422].includes(status)) {
      await waitFor(() =>
        expect(onAccessChange).toHaveBeenCalledWith(
          status === 401 || status === 403,
        ),
      );
      expect(screen.queryByText('买入持有基准')).toBeNull();
      expect(
        screen.queryByRole('region', { name: '全期收益与回撤原值' }),
      ).toBeNull();
    } else {
      expect(await screen.findByText(/保留已核对的预览/)).toBeVisible();
      expect(values().getByText('买入持有基准')).toBeVisible();
      expect(onAccessChange).not.toHaveBeenCalled();
    }
    expect(screen.queryByText('private reason')).toBeNull();
  },
);

it.each([409, 422])(
  'keeps an already restricted preview on %i without requesting an identical projection',
  async (status) => {
    const { selection } = fixture(true);
    const { onAccessChange } = mount(selection, async () => {
      throw new WebRequestError(status, 'private reason');
    });
    expand();
    expect(await screen.findByText(/保留已核对的预览/)).toBeVisible();
    expect(screen.queryByText('买入持有基准')).toBeNull();
    expect(screen.queryByText('private reason')).toBeNull();
    expect(onAccessChange).not.toHaveBeenCalled();
  },
);

it('requires a fresh study read when access changes between the reviewed preview and detail', async () => {
  const { selection } = fixture();
  const { onAccessChange } = mount(selection, async () => fixture(true).detail);
  expand();
  await waitFor(() => expect(onAccessChange).toHaveBeenCalledWith(false));
  expect(screen.queryByText('买入持有基准')).toBeNull();
});

it('keeps signed feature effects, per-output calibration and optional validation as recorded', () => {
  const model: ModelEvidence = {
    inputs: ['price'],
    outputs: [
      { name: 'forecast_return', unit: 'ratio' },
      { name: 'volatility', unit: 'ratio' },
    ],
    validation_loss: '0.01',
    loss_curve: [
      { epoch: 1, train_loss: '0.03' },
      { epoch: 2, train_loss: '0.02', validation_loss: '0.01' },
    ],
    feature_importance: [{ feature: 'price', importance: strategy }],
    calibration_bins: [
      {
        output: 'forecast_return',
        predicted: strategy,
        observed: '0.02',
        count: 3,
      },
      {
        output: 'volatility',
        predicted: '0',
        observed: benchmark,
        count: 500000,
      },
      {
        output: 'forecast_return',
        predicted: '0',
        observed: '-0.25',
        count: 1,
      },
    ],
  };
  expect(validModelEvidence(model)).toBe(true);
  expect(validModelEvidence({ ...model, validation_loss: '0.001' })).toBe(
    false,
  );
  expect(
    validModelEvidence({
      ...model,
      feature_importance: [{ feature: 'other', importance: strategy }],
    }),
  ).toBe(false);
  expect(
    validModelEvidence({
      ...model,
      calibration_bins: [
        ...model.calibration_bins!,
        model.calibration_bins![0],
      ],
    }),
  ).toBe(false);
  render(<LabDiagnostics model={model} />);
  expect(
    within(screen.getByRole('region', { name: '特征贡献' })).getByText(
      strategy,
    ),
  ).toBeVisible();
  expect(
    within(screen.getByRole('region', { name: '模型校准分桶' })).getByText(
      benchmark,
    ),
  ).toBeVisible();
  expect(
    within(screen.getByRole('region', { name: '逐轮损失原值' })).getByText(
      '不可用',
    ),
  ).toBeVisible();
});

it('rejects projections whose displayed evidence already matches the original archive', async () => {
  const { selection, round, trial, detail } = fixture(true);
  const { projection_digest, digest: archive, ...unchanged } = round;
  const displayed = { ...unchanged, digest: digest(unchanged) };
  expect(displayed.digest).not.toBe(archive);
  expect(projection_digest).toBeDefined();
  expect(
    await validRoundEvidence({
      ...displayed,
      projection_digest: digest(displayed),
    }),
  ).toBe(false);

  const curve_digest = digest(detail.curve);
  const evidence = { ...detail, curve_digest };
  delete evidence.projection_digest;
  await expect(
    checkedCurve(
      {
        ...selection,
        round: { ...round, trials: [{ ...trial, curve_digest }] },
      },
      { ...evidence, projection_digest: digest(evidence) },
    ),
  ).rejects.toThrow('Invalid curve projection');
});
