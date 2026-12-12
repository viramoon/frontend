import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/routes/AppRoutes';
import { fixtureAdapter } from '../features/market/fixtureAdapter';
import { MarketTerminal } from '../features/market/MarketTerminal';
import { hasReading, type BookSource } from '../domain/market/marketData';
import { hasQuote, marketFixtures } from '../features/market/marketFixture';
import { OrderBookLadder } from '../features/market/OrderBookLadder';
import type { BookEvent } from '../domain/market/orderBook';

const watchlist = () =>
  within(screen.getByRole('complementary', { name: '自选列表' }));
const quotes = () =>
  within(screen.getByRole('complementary', { name: '报价与来源' }));
const chart = () =>
  within(screen.getByRole('region', { name: '主 K 线与成交量' }));
const depth = () => within(quotes().getByRole('region', { name: '盘口深度' }));
const budget = () => within(quotes().getByRole('region', { name: '模拟额度' }));
const choose = (name: string) =>
  fireEvent.click(
    watchlist().getByRole('button', {
      name: (label) => label.startsWith(name),
    }),
  );

async function mountTrading() {
  render(
    <MemoryRouter initialEntries={['/trading']}>
      <AppRoutes marketReplay />
    </MemoryRouter>,
  );
  await screen.findByRole('region', { name: '行情终端' });
}

const snapshot: BookEvent = {
  kind: 'snapshot',
  epoch: 1n,
  seq: 1n,
  asOf: '2026-11-18T12:00:00Z',
  bids: [{ price: '12000.000012', quantity: '9.0000100' }],
  asks: [],
};

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('U2a 行情终端', () => {
  it('updates opposite-side cumulative scale and depth when only bids change', () => {
    const inputs = {
      asks: [{ price: '3.001', quantity: '2' }],
      currency: 'USD',
      unit: 'shares',
      measure: 'cumulative' as const,
      setMeasure: vi.fn(),
    };
    const { rerender } = render(
      <OrderBookLadder {...inputs} bids={[{ price: '2', quantity: '4' }]} />,
    );
    const ask = () => screen.getByRole('row', { name: /^卖 1 / });
    const total = () => within(ask()).getAllByRole('cell').at(-1);
    expect(total()).toHaveTextContent(/^2$/);
    expect(ask().style.getPropertyValue('--book-depth')).toContain('50.00%');
    rerender(
      <OrderBookLadder
        {...inputs}
        bids={[{ price: '2', quantity: '8.000' }]}
      />,
    );
    expect(total()).toHaveTextContent(/^2\.000$/);
    expect(ask().style.getPropertyValue('--book-depth')).toContain('25.00%');
    expect(total()?.querySelector('[data-market-tick]')).toBeNull();
  });

  it('compares exact displayed price and quantity ticks, skipping equal values', () => {
    const bid = { price: '1.000000000000000011', quantity: '20.000' };
    const inputs = {
      bids: [bid],
      currency: 'USD',
      unit: 'USD',
      measure: 'quantity' as const,
      setMeasure: vi.fn(),
    };
    const { rerender } = render(
      <OrderBookLadder
        {...inputs}
        asks={[
          { price: '3.000000000000000021', quantity: '2.000000000000000019' },
        ]}
        latestPrice="2.000000000000000012"
      />,
    );
    expect(screen.getByText('2.000000000000000012 USD')).not.toHaveAttribute(
      'data-market-tick',
    );
    rerender(
      <OrderBookLadder
        {...inputs}
        bids={[{ ...bid, quantity: '20.0000' }]}
        asks={[
          { price: '3.000000000000000022', quantity: '2.000000000000000018' },
        ]}
        latestPrice="2.000000000000000013"
      />,
    );
    expect(screen.getByText('3.000000000000000022')).toHaveAttribute(
      'data-market-tick',
      'up',
    );
    expect(screen.getByText('2.000000000000000018')).toHaveAttribute(
      'data-market-tick',
      'down',
    );
    expect(screen.getByText('2.000000000000000013 USD')).toHaveAttribute(
      'data-market-tick',
      'up',
    );
    expect(screen.getByText('20.0000')).not.toHaveAttribute('data-market-tick');
  });

  it.each([
    { period: '1h', label: '1 小时' },
    { period: '4h', label: '4 小时' },
  ] as const)(
    'switches all nine US equities and three crypto assets with exact L1 and $period readings',
    ({ period, label }) => {
      render(<MarketTerminal adapter={fixtureAdapter} />);
      const selectedChart = chart();
      const selectedQuotes = quotes();
      const instruments = watchlist();
      fireEvent.click(selectedChart.getByRole('button', { name: label }));
      for (const id of [
        'QQQ.XNAS',
        'SPY.ARCA',
        'AAPL.XNAS',
        'MSFT.XNAS',
        'NVDA.XNAS',
        'AMZN.XNAS',
        'GOOGL.XNAS',
        'META.XNAS',
        'TSLA.XNAS',
        'BTC-USD',
        'ETH-USD',
        'SOL-USD',
      ]) {
        const fixture = marketFixtures.find((item) => item.id === id);
        if (!fixture || !hasQuote(fixture)) {
          throw new Error(`Missing quoted fixture for ${id}`);
        }
        const bars = fixture.bars[period];
        const closedBar = bars.at(-1);
        if (!closedBar) throw new Error(`Missing ${period} bars for ${id}`);

        const name = id === 'SPY.ARCA' ? 'SPY · Arca' : id;
        fireEvent.click(
          instruments.getByRole('button', {
            name: (label) => label.startsWith(name),
          }),
        );
        expect(selectedChart.getByRole('heading', { name: id })).toBeVisible();
        const l1 = selectedQuotes.getByRole('table', { name: 'L1 最优报价' });
        expect(l1).toBeVisible();
        expect(
          within(l1)
            .getAllByRole('cell')
            .map((cell) => cell.textContent),
          `${id} L1 bid and ask`,
        ).toEqual([
          fixture.quote.bid.price,
          fixture.quote.bid.quantity,
          fixture.quote.ask.price,
          fixture.quote.ask.quantity,
        ]);
        expect(
          selectedQuotes.getByText(fixture.quote.price, { exact: true }),
        ).toBeVisible();

        if (id === 'AAPL.XNAS') {
          // AAPL starts on the preview. Select the last closed bar for comparison.
          fireEvent.change(
            selectedChart.getByRole('slider', { name: 'K 线时间' }),
            {
              target: { value: String(bars.length - 1) },
            },
          );
        }
        const exact = selectedChart.getByLabelText('K 线精确读数');
        expect(exact).toBeVisible();
        expect(
          within(exact)
            .getAllByRole('definition')
            .map((value) => value.textContent),
          `${id} ${period} closed bar`,
        ).toEqual([
          closedBar.open,
          closedBar.high,
          closedBar.low,
          closedBar.close,
          closedBar.volume,
        ]);
      }
    },
  );

  it('shows only consolidated L1 for SPY and keeps order books separate from prints on the trading route', async () => {
    await mountTrading();
    expect(
      screen.getByRole('heading', { name: '交易', level: 1 }),
    ).toBeVisible();
    choose('AAPL.XNAS');
    expect(depth().getByText('AAPL.XNAS · Nasdaq 场所深度')).toBeVisible();
    expect(depth().getByText('数据类别 · 订单簿细节')).toBeVisible();
    expect(depth().getByText(/已返回买 4 档 \/ 卖 4 档/)).toBeVisible();
    expect(
      within(screen.getByRole('region', { name: '已成交记录' })).getByRole(
        'table',
        { name: '逐笔成交' },
      ),
    ).toBeVisible();
    choose('SPY · Arca');
    expect(quotes().getByText('SPY 仅启用美国综合 L1。')).toBeVisible();
    expect(quotes().getByRole('table', { name: 'L1 最优报价' })).toBeVisible();
    expect(screen.queryByRole('region', { name: '盘口深度' })).toBeNull();
    expect(screen.queryByRole('table', { name: '逐笔成交' })).toBeNull();
    expect(budget().getByText('Nasdaq 跟随 0/1 · 空闲')).toBeVisible();
    expect(
      budget().queryByRole('button', { name: /固定 Nasdaq 深度/ }),
    ).toBeNull();
  });

  it('distinguishes callbacks 2, 3 and 4 from independently stale data', () => {
    render(<MarketTerminal adapter={fixtureAdapter} />);
    for (const [id, label] of [
      ['MSFT.XNAS', 'marketDataType 2 · 冻结'],
      ['NVDA.XNAS', 'marketDataType 3 · 延迟'],
      ['AMZN.XNAS', 'marketDataType 4 · 延迟冻结'],
    ]) {
      choose(id);
      expect(quotes().getByText(label)).toBeVisible();
      expect(quotes().getByText('已更新')).toBeVisible();
      expect(quotes().queryByText('数据陈旧')).toBeNull();
    }
    choose('QQQ.XNAS');
    expect(quotes().getByText('marketDataType 3 · 延迟')).toBeVisible();
    expect(quotes().getByText('数据陈旧')).toBeVisible();
    expect(depth().getByText('盘口陈旧')).toBeVisible();
    expect(depth().queryByRole('table')).toBeNull();
  });

  it('immediately hides the old book on a gap and waits for a new snapshot', () => {
    render(<MarketTerminal adapter={fixtureAdapter} />);
    choose('AAPL.XNAS');
    const oldBestBid = within(
      depth().getByRole('row', { name: /^买 1 / }),
    ).getAllByRole('cell')[0].textContent;
    fireEvent.click(depth().getByRole('button', { name: '回放盘口断序' }));
    expect(depth().getByText(/盘口失同步/)).toBeVisible();
    expect(depth().queryByRole('table')).toBeNull();
    expect(depth().queryByRole('button', { name: '累计深度' })).toBeNull();
    expect(depth().queryByText('价差')).toBeNull();
    expect(quotes().getByRole('table', { name: 'L1 最优报价' })).toBeVisible();
    fireEvent.click(depth().getByRole('button', { name: '回放后续增量' }));
    expect(depth().queryByRole('table')).toBeNull();
    fireEvent.click(depth().getByRole('button', { name: '回放恢复快照' }));
    expect(depth().getByText(/已返回买 3 档 \/ 卖 4 档/)).toBeVisible();
    expect(
      within(depth().getByRole('row', { name: /^买 1 / })).getAllByRole(
        'cell',
      )[0].textContent,
    ).not.toBe(oldBestBid);
  });

  it('orders both sides around the spread and measures exact cumulative depth with the keyboard', async () => {
    const user = userEvent.setup();
    await mountTrading();
    choose('AAPL.XNAS');
    const book = within(depth().getByRole('table', { name: '场所订单簿' }));
    expect(
      book.getAllByRole('rowheader').map((row) => row.textContent),
    ).toEqual(['卖 4', '卖 3', '卖 2', '卖 1', '买 1', '买 2', '买 3', '买 4']);
    expect(book.getByText('价差').nextElementSibling).toHaveTextContent(
      '0.020000 USD',
    );
    expect(depth().getByRole('button', { name: '单档数量' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(book.queryByRole('columnheader', { name: '累计' })).toBeNull();

    const toggle = depth().getByRole('button', { name: '累计深度' });
    toggle.focus();
    await user.keyboard('{Enter}');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(book.getByRole('columnheader', { name: '累计' })).toBeVisible();
    const askTwo = book.getByRole('row', { name: /^卖 2 / });
    expect(
      within(askTwo)
        .getAllByRole('cell')
        .slice(1)
        .map((cell) => cell.textContent),
    ).toEqual(['240', '360']);
    expect(askTwo.style.getPropertyValue('--book-depth')).toBe(
      'max(1px, 30.00%)',
    );

    choose('BTC-USD');
    const cryptoBidTwo = depth().getByRole('row', { name: /^买 2 / });
    expect(
      within(cryptoBidTwo)
        .getAllByRole('cell')
        .slice(1)
        .map((cell) => cell.textContent),
    ).toEqual(['3.5782', '5.3673']);
  });

  it('disposes an old book subscription and discards late data when returning to a market', () => {
    const emitters: ((event: BookEvent) => void)[] = [];
    const unsubscribe = vi.fn();
    const source: BookSource = {
      instrument: 'AAPL.XNAS',
      venue: 'Nasdaq',
      timeliness: '回放',
      availableFrom: '2026-11-18',
      subscribe(emit) {
        emitters.push(emit);
        return unsubscribe;
      },
    };
    render(
      <MarketTerminal
        adapter={{
          ...fixtureAdapter,
          read(request) {
            const reading = fixtureAdapter.read(request);
            return hasReading(reading) && request.id === 'AAPL.XNAS'
              ? { ...reading, book: source }
              : reading;
          },
        }}
      />,
    );
    choose('AAPL.XNAS');
    act(() => emitters[0](snapshot));
    expect(depth().getByText('9.0000100')).toBeVisible();
    expect(depth().getByText('最优买').nextElementSibling).toHaveTextContent(
      '12000.000012 USD',
    );
    expect(depth().queryByText('最优卖')).toBeNull();
    expect(depth().queryByText('价差')).toBeNull();

    choose('MSFT.XNAS');
    expect(unsubscribe).toHaveBeenCalledOnce();
    choose('AAPL.XNAS');
    expect(depth().queryByRole('table')).toBeNull();
    act(() => emitters[0](snapshot));
    expect(depth().queryByRole('table')).toBeNull();
    act(() => emitters[1](snapshot));
    expect(depth().getByText('12000.000012')).toBeVisible();
    act(() => emitters[1]({ kind: 'unavailable', reason: '连接中断' }));
    expect(depth().queryByRole('table')).toBeNull();
    expect(depth().getByText('连接中断')).toBeVisible();
  });

  it('keeps Binance disabled by default and distinguishes venue, spot and perpetual fixtures', async () => {
    const fetch = vi.fn();
    const socket = vi.fn();
    const events = vi.fn();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('WebSocket', socket);
    vi.stubGlobal('EventSource', events);
    await mountTrading();

    const venue = screen.getByRole('combobox', { name: '加密场所与产品' });
    expect(venue).toHaveValue('hyperliquid-perp');
    expect(
      quotes().getByText('BTC-USD-PERP.HYPERLIQUID · 比特币'),
    ).toBeVisible();
    expect(
      quotes().getByRole('region', { name: '永续合约指标' }),
    ).toBeVisible();
    fireEvent.change(venue, { target: { value: 'binance-spot' } });
    expect(quotes().getByText('Binance 已由部署配置关闭')).toBeVisible();
    expect(quotes().queryByRole('table')).toBeNull();
    expect(quotes().queryByText(/BTC-USD-PERP\.HYPERLIQUID/)).toBeNull();
    fireEvent.click(
      screen.getByRole('checkbox', { name: '启用 Binance 合成回放' }),
    );
    expect(quotes().getByText('BTC-USDT.BINANCE · 比特币')).toBeVisible();
    expect(quotes().queryByRole('region', { name: '永续合约指标' })).toBeNull();
    const spotPrice = quotes().getByRole('table', {
      name: 'L1 最优报价',
    }).textContent;
    fireEvent.change(venue, { target: { value: 'binance-perp' } });
    expect(quotes().getByText('BTC-USDT-PERP.BINANCE · 比特币')).toBeVisible();
    expect(
      quotes().getByRole('region', { name: '永续合约指标' }),
    ).toBeVisible();
    expect(
      quotes().getByRole('table', { name: 'L1 最优报价' }).textContent,
    ).not.toBe(spotPrice);
    expect(
      screen.queryByRole('button', { name: /下单|提交订单|买入|卖出/ }),
    ).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(socket).not.toHaveBeenCalled();
    expect(events).not.toHaveBeenCalled();
  });

  it('shows a regional restriction separately from a disabled profile', () => {
    render(
      <MarketTerminal
        adapter={{
          ...fixtureAdapter,
          read(request) {
            return request.cryptoMarket === 'binance-spot'
              ? { availability: 'region_restricted' }
              : fixtureAdapter.read(request);
          },
        }}
      />,
    );
    fireEvent.change(
      chart().getByRole('combobox', { name: '加密场所与产品' }),
      {
        target: { value: 'binance-spot' },
      },
    );
    expect(quotes().getByText('Binance 区域限制（HTTP 451）')).toBeVisible();
    expect(quotes().queryByText('Binance 已由部署配置关闭')).toBeNull();
    expect(quotes().queryByRole('table')).toBeNull();
  });

  it('caps fixed Nasdaq focus at two and deduplicates the one following slot', () => {
    render(<MarketTerminal adapter={fixtureAdapter} />);
    choose('NVDA.XNAS');
    expect(budget().getByText('IBKR L1 预算 100 行')).toBeVisible();
    expect(
      budget().getByText('股票常驻 9 · 热点期权 16 · 期权轮换 45 · 余量 30'),
    ).toBeVisible();
    expect(budget().getByText('Nasdaq 跟随 1/1 · NVDA.XNAS')).toBeVisible();
    expect(
      budget().getByRole('button', { name: '固定 Nasdaq 深度' }),
    ).toBeDisabled();
    choose('MSFT.XNAS');
    expect(budget().getByText('Nasdaq 跟随 0/1 · 空闲')).toBeVisible();
    fireEvent.click(
      budget().getByRole('button', { name: '取消固定 Nasdaq 深度' }),
    );
    expect(budget().getByText('Nasdaq 跟随 1/1 · MSFT.XNAS')).toBeVisible();
    choose('NVDA.XNAS');
    fireEvent.click(budget().getByRole('button', { name: '固定 Nasdaq 深度' }));
    expect(
      budget().getByText('Nasdaq 固定 2/2 · AAPL.XNAS、NVDA.XNAS'),
    ).toBeVisible();
    expect(budget().getByText('Nasdaq 跟随 0/1 · 空闲')).toBeVisible();
  });

  it('persists saved instruments, the selected period and the market timezone', () => {
    const view = render(<MarketTerminal adapter={fixtureAdapter} />);
    choose('NVDA.XNAS');
    fireEvent.click(watchlist().getByRole('button', { name: '移出自选' }));
    fireEvent.click(watchlist().getByRole('checkbox', { name: '仅看已保存' }));
    fireEvent.click(chart().getByRole('button', { name: '4 小时' }));
    fireEvent.change(chart().getByRole('combobox', { name: '时间显示' }), {
      target: { value: 'market' },
    });
    view.unmount();

    render(<MarketTerminal adapter={fixtureAdapter} />);
    expect(chart().getByRole('heading', { name: 'NVDA.XNAS' })).toBeVisible();
    expect(chart().getByRole('button', { name: '4 小时' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(chart().getByText(/已返回 12 根闭合 K 线/)).toBeVisible();
    expect(
      quotes().getByText('2026-11-18 07:00:00 America/New_York'),
    ).toHaveAttribute('datetime', '2026-11-18T12:00:00Z');
    expect(
      watchlist().queryByRole('button', { name: /^NVDA\.XNAS/ }),
    ).toBeNull();
    fireEvent.click(watchlist().getByRole('button', { name: '保存到自选' }));
    expect(
      watchlist().getByRole('button', { name: /^NVDA\.XNAS/ }),
    ).toBeVisible();
  });

  it('shows history provenance, indicator columns and warmup on the selected bar', () => {
    render(<MarketTerminal adapter={fixtureAdapter} />);
    choose('AAPL.XNAS');
    expect(chart().getByText('数据类别 · 价量历史')).toBeVisible();
    expect(
      chart().getByText(
        /美国综合 · 合成回放 · 未复权 · 已返回 48 根闭合 K 线和 1 根预览/,
      ),
    ).toBeVisible();
    expect(chart().getByText('未闭合预览')).toBeVisible();
    const selector = chart().getByRole('combobox', { name: '指标' });
    expect(
      within(selector)
        .getAllByRole('option')
        .map(({ textContent }) => textContent),
    ).toEqual([
      '无',
      'SMA (5)',
      'EMA (8)',
      'Wilder RSI (7)',
      '布林带 (8)',
      'MACD (3, 6, 3)',
      'VWAP',
    ]);
    fireEvent.change(selector, { target: { value: 'indicator.macd@1.0.0' } });
    const exact = within(chart().getByLabelText('指标精确读数'));
    for (const column of ['MACD', '信号', '柱值'])
      expect(exact.getByText(column)).toBeVisible();
    expect(exact.getByText('0.000411')).toBeVisible();
    fireEvent.change(chart().getByRole('slider'), { target: { value: '0' } });
    expect(chart().getByText('预热中')).toBeVisible();
    expect(chart().queryByText('未闭合预览')).toBeNull();
  });
});
