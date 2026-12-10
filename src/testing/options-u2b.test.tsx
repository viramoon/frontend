import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';
import { OptionsTerminal } from '../features/options/OptionsTerminal';
import type { OptionsReading } from '../features/options/optionsData';
import { optionsFixtureAdapter } from '../features/options/optionsFixture';
import { decimalKeys } from '../features/options/decimal';

function mount(page: 'flow' | 'exposure') {
  return render(
    <MemoryRouter initialEntries={[`/options/${page}`]}>
      <AppRoutes marketReplay />
    </MemoryRouter>,
  );
}

const summary = () =>
  within(screen.getByRole('region', { name: '期权数据摘要' }));
const results = () => within(screen.getByRole('table', { name: '流水结果' }));
const flowRow = (cell: HTMLElement) => within(cell.closest('tr')!);
const flowRows = () =>
  results()
    .getAllByRole('row')
    .filter((row) => within(row).queryByRole('button', { name: '证据' }));
const choose = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name }), {
    target: { value },
  });

function row(table: string, label: string) {
  const view = within(screen.getByRole('table', { name: table }));
  const header = view.getByRole('rowheader', { name: label });
  return within(header.closest('tr')!)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);
}

function strike(label: string) {
  const chart = within(screen.getByRole('region', { name: '按行权价（USD）' }));
  return chart.getByRole('listitem', { name: `行权价 ${label}` });
}

function strikeValues(label: string) {
  return within(strike(label))
    .getAllByRole('definition')
    .map((cell) => cell.textContent);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('U2b 期权终端', () => {
  it('labels replay flow with the collection date and exposure panels as price-volume', async () => {
    const flow = mount('flow');
    await screen.findByRole('table', { name: '流水结果' });
    for (const name of ['观察与核验记录', '未订阅时间段']) {
      const panel = within(screen.getByRole('region', { name }));
      const label = panel.getByText('数据类别 · 订单簿细节').parentElement!;
      expect(label).toHaveTextContent('订单簿细节（自 2026-11-19 起）');
      expect(within(label).getByText('2026-11-19')).toHaveAttribute(
        'datetime',
        '2026-11-19',
      );
    }
    choose('标的', 'QQQ');
    expect(await screen.findByText('暂无期权流水数据')).toBeVisible();
    expect(screen.queryByText('数据类别 · 订单簿细节')).toBeNull();
    flow.unmount();

    mount('exposure');
    await screen.findByRole('region', { name: 'GEX 分布' });
    for (const name of [
      'GEX 分布',
      '覆盖与输入时间',
      'Gamma flip',
      '合约级输入',
    ]) {
      const panel = within(screen.getByRole('region', { name }));
      expect(panel.getByText('数据类别 · 价量历史')).toBeVisible();
    }
  });

  it.each(['flow', 'exposure'] as const)(
    'shows observations, verification, hypothesis, source inputs and OI date together on /options/%s without network or orders',
    async (page) => {
      const fetch = vi.fn();
      const socket = vi.fn();
      const events = vi.fn();
      vi.stubGlobal('fetch', fetch);
      vi.stubGlobal('WebSocket', socket);
      vi.stubGlobal('EventSource', events);
      const { container } = mount(page);

      await screen.findByRole('region', { name: '期权数据摘要' });
      const view = summary();
      expect(view.getByText('Fixture · 示例数据')).toBeVisible();
      expect(view.getByText('回放')).toBeVisible();
      expect(view.getByText('实时观察 · 待核验')).toBeVisible();
      expect(view.getByText('2 条线索')).toBeVisible();
      expect(view.getByText('历史逐笔 · 已核验')).toBeVisible();
      expect(view.getByText('5 笔 · 含 2 笔方向未知')).toBeVisible();
      expect(view.getByText('1 个时间段')).toBeVisible();
      expect(view.getByText('假设')).toBeVisible();
      expect(view.getByText('实测项')).toBeVisible();
      expect(view.getByText('OI 等源输入 · 合成回放值')).toBeVisible();
      expect(view.getByText('OI 基准日')).toBeVisible();
      expect(view.getByText('2026-11-18')).toHaveAttribute(
        'datetime',
        '2026-11-18',
      );
      expect(container.querySelector('[data-fixture-seed]')).toHaveAttribute(
        'data-fixture-seed',
        'options-terminal-v1:1801',
      );
      expect(
        screen.queryByRole('button', { name: /下单|提交订单|买入|卖出/ }),
      ).toBeNull();
      expect(fetch).not.toHaveBeenCalled();
      expect(socket).not.toHaveBeenCalled();
      expect(events).not.toHaveBeenCalled();
    },
  );

  it('keeps a cumulative volume clue and a quote anomaly separate from single-trade evidence', async () => {
    mount('flow');
    await screen.findByRole('table', { name: '流水结果' });
    choose('记录类型', 'observation');

    expect(results().getAllByText('观察 · 待核验')).toHaveLength(2);
    const volume = results().getByText('累计放量');
    const quote = results().getByText('报价异动');
    expect(
      flowRow(volume).getByRole('cell', { name: '90250 估计' }),
    ).toBeVisible();
    expect(flowRow(quote).getByRole('cell', { name: '— 估计' })).toBeVisible();

    fireEvent.click(flowRow(volume).getByRole('button', { name: '证据' }));
    const evidence = within(screen.getByLabelText('证据 sim-volume'));
    expect(evidence.getByText('轮换订阅 · 局部观察')).toBeVisible();
    expect(evidence.getByText('475 张')).toBeVisible();
    expect(evidence.getByText(/单笔规模未知/)).toBeVisible();
    expect(evidence.queryByText('成交')).toBeNull();
  });

  it('shows paired quote provenance, distinct same-second prints, and only suspected sweep or block labels', async () => {
    mount('flow');
    await screen.findByRole('table', { name: '流水结果' });
    choose('记录类型', 'historical');
    choose('置信度', 'high');

    const samePrice = results().getAllByText('64030');
    expect(samePrice).toHaveLength(2);
    const firstRow = flowRow(samePrice[0]);
    expect(firstRow.getByText('疑似 block')).toBeVisible();
    expect(firstRow.getByText('大额权利金')).toBeVisible();
    fireEvent.click(firstRow.getByRole('button', { name: '证据' }));
    const first = within(screen.getByLabelText('证据 sim-verified-1'));
    expect(first.getByText('1.9 USD × 337 张 × 100 乘数')).toBeVisible();
    expect(first.getByText('成交时间')).toBeVisible();
    expect(first.getByText('取得时间')).toBeVisible();
    expect(first.getByText('2026-11-19 15:28:00 UTC')).toBeVisible();
    expect(first.getByText('SIM-SINGLE · 单腿')).toBeVisible();
    expect(first.getByText('fixture-conditions-v1')).toBeVisible();
    expect(first.getByText(/疑似 block、疑似机构规模/)).toBeVisible();
    const secondRow = flowRow(samePrice[1]);
    expect(secondRow.getByText('疑似 sweep')).toBeVisible();
    fireEvent.click(secondRow.getByRole('button', { name: '证据' }));
    const second = within(screen.getByLabelText('证据 sim-verified-2'));
    expect(second.getByText(/疑似 sweep · 缺少可确认关联的证据/)).toBeVisible();
    expect(
      results().getByRole('row', {
        name: /单腿.*推测主动卖/,
      }),
    ).toBeVisible();
  });

  it('exposes missing or stale quotes, explicit multi-leg conditions, corrections and cancellations', async () => {
    mount('flow');
    await screen.findByRole('table', { name: '流水结果' });
    choose('记录类型', 'unknown');
    expect(results().getAllByText('历史逐笔 · 已核验')).toHaveLength(2);
    fireEvent.click(
      within(
        results().getByRole('row', { name: /明确多腿.*方向未知/ }),
      ).getByRole('button', { name: '证据' }),
    );
    const complex = within(screen.getByLabelText('证据 sim-complex-2'));
    expect(complex.getByText('无可用报价')).toBeVisible();
    expect(complex.getByText('SIM-COMPLEX · 明确多腿')).toBeVisible();
    expect(complex.getByText('已更正 · 关联 sim-complex-1')).toBeVisible();

    fireEvent.click(
      within(
        results().getByRole('row', { name: /未映射或缺失.*方向未知/ }),
      ).getByRole('button', { name: '证据' }),
    );
    const stale = within(screen.getByLabelText('证据 sim-stale'));
    expect(stale.getByText(/报价陈旧/)).toBeVisible();
    expect(stale.getByText('1.9 USD × 11 张 × 50 乘数')).toBeVisible();
    expect(results().getByRole('cell', { name: '1045' })).toBeVisible();

    choose('记录类型', 'canceled');
    const canceled = results().getByText('历史记录 · 已取消');
    expect(flowRow(canceled).getByRole('cell', { name: '—' })).toBeVisible();
    fireEvent.click(flowRow(canceled).getByRole('button', { name: '证据' }));
    expect(
      screen.getByText('已取消 · 关联 sim-canceled-original'),
    ).toBeVisible();
    expect(results().queryByText('历史逐笔 · 已核验')).toBeNull();
  });

  it('filters by trade condition independently of other filters', async () => {
    mount('flow');
    await screen.findByRole('table', { name: '流水结果' });
    choose('成交条件', 'complex');

    const rows = flowRows();
    expect(rows).toHaveLength(1);
    expect(
      within(rows[0]).getByRole('cell', { name: '明确多腿' }),
    ).toBeVisible();
    expect(
      within(rows[0]).getByRole('cell', { name: '方向未知' }),
    ).toBeVisible();
  });

  it('filters by confidence independently of other filters', async () => {
    mount('flow');
    await screen.findByRole('table', { name: '流水结果' });
    choose('置信度', 'high');

    expect(flowRows()).toHaveLength(3);
    expect(results().getAllByText('64030')).toHaveLength(2);
    expect(results().getByRole('cell', { name: '4940' })).toBeVisible();
  });

  it('combines expiry, 0DTE, condition, confidence and exact premium filters', async () => {
    mount('flow');
    await screen.findByRole('table', { name: '流水结果' });

    choose('成交条件', 'single');
    choose('置信度', 'high');
    choose('到期日', '2026-11-19');
    choose('期限分组', 'zero');
    expect(results().getAllByText('历史逐笔 · 已核验')).toHaveLength(1);
    expect(results().getByRole('cell', { name: '4940' })).toBeVisible();

    const premium = screen.getByRole('textbox', {
      name: '最低权利金额（USD）',
    });
    fireEvent.change(premium, { target: { value: '4940.0000000000000001' } });
    expect(screen.getByText('当前筛选无匹配记录')).toBeVisible();
    fireEvent.change(premium, { target: { value: '4940.0000000000000000' } });
    expect(results().getByRole('cell', { name: '4940' })).toBeVisible();
    fireEvent.change(premium, { target: { value: '1e5' } });
    expect(screen.getByRole('alert')).toHaveTextContent('请输入非负十进制金额');
    expect(premium).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(premium, { target: { value: '' } });
    choose('期限分组', 'later');
    expect(screen.getByText('当前筛选无匹配记录')).toBeVisible();
  });

  it('shows unfillable gaps outside the record filters and distinguishes a truly empty flow', async () => {
    mount('flow');
    await screen.findByRole('table', { name: '流水结果' });
    choose('记录类型', 'observation');
    const gaps = within(screen.getByRole('region', { name: '未订阅时间段' }));
    expect(gaps.getByText('无法回补逐笔')).toBeVisible();
    expect(gaps.getByText(/仅有分钟 bar/)).toBeVisible();
    expect(gaps.getByText('待核验回补能力')).toBeVisible();
    expect(gaps.getByText('2026-11-19 15:05:00 UTC')).toBeVisible();

    choose('标的', 'QQQ');
    expect(await screen.findByText('暂无期权流水数据')).toBeVisible();
    expect(summary().getByText('暂无 OI 数据')).toBeVisible();
    expect(screen.queryByText('无法回补逐笔')).toBeNull();
    expect(screen.queryByText('当前筛选无匹配记录')).toBeNull();
  });

  it('renders precise signed strike and expiry buckets, walls and separate 0DTE values', async () => {
    mount('exposure');
    const figure = await screen.findByRole('region', {
      name: '按行权价（USD）',
    });
    const chart = within(figure);
    const walls = within(screen.getByLabelText('Wall 行权价（USD）'));

    expect(chart.queryByRole('table')).toBeNull();
    expect(
      chart
        .getAllByRole('listitem', { name: /^行权价 / })
        .map((item) => item.getAttribute('aria-label')),
    ).toEqual(['行权价 312', '行权价 314', '行权价 316']);
    expect(chart.getByText('现价').parentElement).toHaveTextContent(
      '现价 314.78',
    );
    expect(chart.getByText('绝对 wall').parentElement).toHaveTextContent(
      '绝对 wall 316',
    );
    expect(strikeValues('316')).toEqual([
      '981462.666343566',
      '67949.027422542',
    ]);
    expect(strike('316').querySelector('.gamma-bar-fill')).toHaveStyle({
      width: '100%',
    });
    expect(strikeValues('314')).toEqual(['0', '0']);
    expect(strike('314').querySelector('.gamma-bar')).toHaveAttribute(
      'data-sign',
      'neutral',
    );
    expect(row('按到期日', '2026-11-19 · 0DTE')).toEqual(['426291.204603206']);
    expect(row('按到期日', '2026-11-27')).toEqual(['913513.638921024']);
    expect(
      walls.getAllByRole('definition').map((item) => item.textContent),
    ).toEqual(['316', '无', '无']);

    choose('敞口情景', 'dealerShort');
    expect(strikeValues('316')).toEqual([
      '-981462.666343566',
      '-67949.027422542',
    ]);
    expect(strike('316').querySelector('.gamma-bar')).toHaveAttribute(
      'data-sign',
      'negative',
    );
    expect(chart.getByText('负值 wall').parentElement).toHaveTextContent(
      '负值 wall 316',
    );
    expect(
      walls.getAllByRole('definition').map((item) => item.textContent),
    ).toEqual(['316', '无', '316']);
    choose('敞口情景', 'dealerLong');
    expect(strikeValues('316')).toEqual([
      '981462.666343566',
      '67949.027422542',
    ]);
    expect(strike('316').querySelector('.gamma-bar')).toHaveAttribute(
      'data-sign',
      'positive',
    );
    expect(
      walls.getAllByRole('definition').map((item) => item.textContent),
    ).toEqual(['316', '316', '无']);
    choose('敞口情景', 'callPositive');
    expect(strikeValues('312')).toEqual([
      '-358342.177180664',
      '-358342.177180664',
    ]);
    expect(strikeValues('316')).toEqual([
      '620667.108700518',
      '67949.027422542',
    ]);
    expect(chart.getByText('Gamma flip').parentElement).toHaveTextContent(
      'Gamma flip 314.25',
    );
    expect(
      walls.getAllByRole('definition').map((item) => item.textContent),
    ).toEqual(['316', '316', '312']);
    expect(
      screen.getByText(/模型 options-gex-fixture-v1 · 标的价格 314.78 USD/),
    ).toBeVisible();
  });

  it('distinguishes an unevaluated flip, a no-crossing grid, a crossing and no exposure data', async () => {
    mount('exposure');
    expect(await screen.findByText('未评估 flip')).toBeVisible();
    choose('敞口情景', 'dealerShort');
    const flip = within(screen.getByRole('region', { name: 'Gamma flip' }));
    expect(flip.getByText('此情景无 flip')).toBeVisible();
    expect(flip.getByText('309 至 319，步长 1')).toBeVisible();
    expect(flip.getByText('合成合约 IV 固定')).toBeVisible();
    expect(flip.getByText('0.04 / 0.01')).toBeVisible();
    choose('敞口情景', 'callPositive');
    expect(flip.getByText('314.25')).toBeVisible();
    expect(flip.queryByText('此情景无 flip')).toBeNull();
    expect(
      flip.getByText('后端情景网格的过零点（当前为合成样例）'),
    ).toBeVisible();
    expect(flip.getByText('合成线性网格 v1')).toBeVisible();
    fireEvent.click(flip.getByText('查看情景网格点'));
    expect(row('情景网格点', '314')).toEqual(['-250']);
    expect(row('情景网格点', '315')).toEqual(['750']);

    choose('标的', 'QQQ');
    expect(await screen.findByText('暂无期权敞口数据')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Gamma flip' })).toBeNull();
  });

  it.each(['SPY', 'AAPL'])(
    'verifies %s flip outcomes against the supplied scenario grid',
    async (symbol) => {
      const { exposure } = await optionsFixtureAdapter.read(
        symbol,
        new AbortController().signal,
      );
      if (exposure.kind !== 'ready') throw new Error('Expected exposure data');
      const { absolute, dealerShort, dealerLong, callPositive } =
        exposure.scenarios;
      expect(absolute.flip.kind).toBe('not_evaluated');

      for (const [series, sign] of [
        [dealerShort, -1n],
        [dealerLong, 1n],
      ] as const) {
        const { flip } = series;
        if (flip.kind !== 'none')
          throw new Error('Expected a grid without a root');
        expect(flip.grid.points).toHaveLength(11);
        expect(
          flip.grid.points.every(
            ({ exposure }) => BigInt(exposure) * sign > 0n,
          ),
        ).toBe(true);
      }

      const { flip } = callPositive;
      if (flip.kind !== 'crossings')
        throw new Error('Expected a signed crossing');
      const { points, from, to, step } = flip.grid;
      expect(points).toHaveLength(11);
      expect(points.at(-1)?.spot).toBe(to);
      expect(points.map(({ spot }) => BigInt(spot))).toEqual(
        Array.from(
          { length: 11 },
          (_, index) => BigInt(from) + BigInt(step) * BigInt(index),
        ),
      );
      const brackets = points.slice(0, -1).flatMap((left, index) => {
        const right = points[index + 1];
        return BigInt(left.exposure) * BigInt(right.exposure) < 0n
          ? [[left, right]]
          : [];
      });
      expect(brackets).toHaveLength(1);
      expect(flip.spots).toHaveLength(1);
      const [[left, right]] = brackets;
      const [lower, upper, root] = decimalKeys([
        left.spot,
        right.spot,
        flip.spots[0],
      ]);
      expect(root).toBeGreaterThan(lower);
      expect(root).toBeLessThan(upper);
      expect(
        BigInt(left.exposure) * (upper - root) +
          BigInt(right.exposure) * (root - lower),
      ).toBe(0n);
    },
  );

  it('keeps an unknown OI denominator and date separate from a known zero', async () => {
    mount('exposure');
    const coverage = within(
      await screen.findByRole('region', { name: '覆盖与输入时间' }),
    );
    expect(coverage.getByText('局部估算')).toBeVisible();
    expect(coverage.getByText('5 / 7')).toBeVisible();
    expect(coverage.getByText('2410 / 未知')).toBeVisible();
    expect(coverage.getByText('缺 OI 1 份；缺 IV 与 gamma 2 份')).toBeVisible();
    expect(coverage.getAllByText('2026-11-19 15:04:00 UTC')).toHaveLength(2);
    const name = '合约级 OI、IV 与 gamma';
    expect(row(name, 'SPY-SIM-5 · Call')).toEqual([
      '314',
      '2026-11-19 · 0DTE',
      '100',
      '0',
      '0.2926',
      '0.006951',
    ]);
    expect(row(name, 'SPY-SIM-6 · Put')).toEqual([
      '318',
      '2026-11-27',
      '100',
      '—',
      '—',
      '—',
    ]);

    choose('标的', 'AAPL');
    expect(await screen.findByText('日期未证实')).toBeVisible();
    const nextCoverage = within(
      screen.getByRole('region', { name: '覆盖与输入时间' }),
    );
    expect(nextCoverage.getByText('2410 / 2535')).toBeVisible();
    expect(nextCoverage.getAllByText('2026-11-19 15:04:00 UTC')).toHaveLength(
      2,
    );
    expect(summary().queryByText('2026-11-18')).toBeNull();
  });

  it('ignores a late snapshot for the previous symbol and aborts its read', async () => {
    const response = await optionsFixtureAdapter.read(
      'SPY',
      new AbortController().signal,
    );
    let oldSignal: AbortSignal | undefined;
    let resolveOld!: (value: OptionsReading) => void;
    const read = vi.fn((symbol: string, signal: AbortSignal) => {
      if (symbol !== 'SPY') return optionsFixtureAdapter.read(symbol, signal);
      oldSignal = signal;
      return new Promise<OptionsReading>((resolve) => {
        resolveOld = resolve;
      });
    });
    render(
      <OptionsTerminal
        page="flow"
        adapter={{ ...optionsFixtureAdapter, read }}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('正在读取期权数据');
    choose('标的', 'AAPL');
    expect(await screen.findByText('日期未证实')).toBeVisible();
    expect(oldSignal?.aborted).toBe(true);
    await act(async () => resolveOld(response));
    expect(summary().getByText('日期未证实')).toBeVisible();
    expect(summary().queryByText('2026-11-18')).toBeNull();
  });

  it('distinguishes adapter errors from absent data and retries the selected symbol', async () => {
    const read = vi
      .fn(optionsFixtureAdapter.read)
      .mockRejectedValueOnce(new Error('fixture failure'));
    render(
      <OptionsTerminal
        page="exposure"
        adapter={{ ...optionsFixtureAdapter, read }}
      />,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '期权数据读取失败',
    );
    expect(screen.queryByText('暂无期权敞口数据')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重新读取' }));
    expect(
      await screen.findByRole('table', { name: '按到期日' }),
    ).toBeVisible();
    expect(read.mock.calls.map(([symbol]) => symbol)).toEqual(['SPY', 'SPY']);
  });
});
