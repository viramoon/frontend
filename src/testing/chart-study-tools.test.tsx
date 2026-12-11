import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  alignChartStudyPoints,
  chartStudySelection,
  customChartStudy,
  type ChartStudy,
  type StudyDefinition,
} from '../domain/market/chartStudies';
import type { IndicatorPoint } from '../domain/market/chart';
import { ChartStudyTools } from '../features/market/ChartStudyTools';

afterEach(cleanup);

const fixture: StudyDefinition = {
  id: 'indicator.synthetic_flow@1.0.0',
  label: '合成流量',
  description: '比较两段合成序列',
  parameters: [
    { name: 'period', rule: { type: 'period', min: 2, max: 2520 } },
    { name: 'field', rule: { type: 'text_literal', value: 'close' } },
  ],
  defaults: { period: 14, field: 'close' },
  pane: 'separate',
  outputs: ['value', 'signal'],
};

it('selects the catalog version and configured parameters for the same chart request', async () => {
  const readCatalog = vi.fn(async () => [fixture]);
  const onChange = vi.fn();
  function Harness() {
    const [selected, setSelected] = useState<readonly ChartStudy[]>([]);
    return (
      <ChartStudyTools
        readCatalog={readCatalog}
        presets
        selected={selected}
        onChange={(next) => {
          setSelected(next);
          onChange(chartStudySelection(true, next));
        }}
      />
    );
  }
  render(<Harness />);
  expect(readCatalog).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '指标工具箱' }));
  const select = await screen.findByRole('combobox', { name: '技术指标' });
  fireEvent.change(select, { target: { value: fixture.id } });
  const parameter = screen.getByRole('spinbutton', { name: '周期' });
  expect(parameter).toHaveValue(14);
  expect(parameter).toHaveAttribute('min', '2');
  fireEvent.change(parameter, { target: { value: '21' } });
  const submit = screen.getByRole('button', { name: '添加指标' });
  fireEvent.click(submit);
  const request = onChange.mock.calls[0][0] as readonly ChartStudy[];
  expect(request[0].use).toBe('indicator.sma@1.0.0');
  expect(request.at(-1)).toMatchObject({
    use: fixture.id,
    params: { period: 21, field: 'close' },
    pane: 4,
    lines: [{ field: 'value' }, { field: 'signal' }],
  });

  fireEvent.click(submit);
  expect(onChange).toHaveBeenCalledOnce();
  expect(screen.getByRole('status')).toHaveTextContent(
    '该指标和参数已在图表中',
  );
  fireEvent.click(screen.getByRole('button', { name: '移除 合成流量 (21)' }));
  expect(onChange).toHaveBeenLastCalledWith(true);
});

it('can retry a failed private catalog read', async () => {
  const readCatalog = vi.fn(async () => [fixture]);
  readCatalog.mockRejectedValueOnce(new Error('synthetic'));
  render(
    <ChartStudyTools
      readCatalog={readCatalog}
      presets={false}
      selected={[]}
      onChange={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: '指标工具箱' }));
  const retry = await screen.findByRole('button', { name: '重试' });
  fireEvent.click(retry);
  expect(
    await screen.findByRole('option', { name: fixture.label }),
  ).toHaveValue(fixture.id);
  expect(readCatalog).toHaveBeenCalledTimes(2);
});

it('keeps the chart selection intact when fast and slow periods are out of order', async () => {
  const readCatalog = vi.fn(
    async (): Promise<readonly StudyDefinition[]> => [
      {
        ...fixture,
        parameters: [
          { name: 'fast_period', rule: { type: 'period', min: 1, max: 2520 } },
          { name: 'slow_period', rule: { type: 'period', min: 2, max: 2520 } },
        ],
        defaults: { fast_period: 6, slow_period: 12 },
      },
    ],
  );
  const onChange = vi.fn();
  render(
    <ChartStudyTools
      readCatalog={readCatalog}
      presets
      selected={[]}
      onChange={onChange}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: '指标工具箱' }));
  const select = await screen.findByRole('combobox', { name: '技术指标' });
  fireEvent.change(select, { target: { value: fixture.id } });
  fireEvent.change(screen.getByRole('spinbutton', { name: '快线周期' }), {
    target: { value: '13' },
  });
  fireEvent.click(screen.getByRole('button', { name: '添加指标' }));
  expect(screen.getByRole('status')).toHaveTextContent(
    '快线周期须小于慢线周期',
  );
  expect(onChange).not.toHaveBeenCalled();
});

it('plots Ichimoku on observed bars and leaves displaced or provisional gaps empty', () => {
  const study = customChartStudy(
    {
      ...fixture,
      id: 'indicator.ichimoku@1.0.0',
      pane: 'price',
      outputs: ['tenkan', 'kijun', 'senkou_a', 'senkou_b', 'chikou'],
    },
    { period: 14 },
    0,
  );
  const points: IndicatorPoint[] = Array.from({ length: 80 }, (_, row) =>
    row < 51
      ? { status: 'warmup' }
      : {
          status: 'ready',
          values: study.lines.map((_, column) => `${row}.${column}`),
        },
  );
  const plot = alignChartStudyPoints(points, study.lines, 79);
  expect(plot).toHaveLength(points.length);
  expect(plot[52]).toEqual({
    status: 'ready',
    values: ['52.0', '52.1', null, null, '78.4'],
  });
  expect(plot[53]).toEqual({
    status: 'ready',
    values: ['53.0', '53.1', null, null, null],
  });
  expect(plot[77]).toEqual({
    status: 'ready',
    values: ['77.0', '77.1', '51.2', '51.3', null],
  });
  expect(alignChartStudyPoints(points, study.lines)[53]).toEqual({
    status: 'ready',
    values: ['53.0', '53.1', null, null, '79.4'],
  });
  expect(points[53]).toEqual({
    status: 'ready',
    values: ['53.0', '53.1', '53.2', '53.3', '53.4'],
  });
});
