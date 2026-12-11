import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { ChartBar } from '../domain/market/chart';
import type { MarketInstrument } from '../domain/market/marketData';
import {
  compareWatchlistRatios,
  watchlistRadarMetrics,
  type WatchlistRadarSeries,
} from '../domain/market/watchlistRadar';
import { readPreferences } from '../features/market/marketPreferences';
import { MarketWatchlist } from '../features/market/MarketWatchlist';

function bar(hour: number, close: string, volume: string): ChartBar {
  return {
    time: `2026-12-01T${String(hour).padStart(2, '0')}:00:00Z`,
    open: close,
    high: close,
    low: close,
    close,
    volume,
  };
}

const series = (
  bars: readonly ChartBar[],
  freshness: WatchlistRadarSeries['freshness'] = 'current',
): WatchlistRadarSeries => ({ bars, freshness, source: '合成小时线' });

afterEach(cleanup);

it('orders exact fractions, skips previews and does not bridge missing bars', () => {
  const from = bar(7, '9007199254740993.001000000001', '1.000000000001');
  const lesser = bar(8, '9007199254740993.001000000002', '1.000000000002');
  const greater = bar(8, '9007199254740993.001000000003', '1.000000000003');
  const preview = { ...bar(9, '9', '9'), provisional: true };
  const one = watchlistRadarMetrics(series([from, lesser, preview]));
  const two = watchlistRadarMetrics(series([from, greater]));
  expect(one.latest).toBe(lesser);
  expect(compareWatchlistRatios(one.change, two.change)).toBe(1);
  expect(compareWatchlistRatios(one.volumeRatio, two.volumeRatio)).toBe(1);
  expect(
    watchlistRadarMetrics(series([from, { ...lesser, time: preview.time }])),
  ).toEqual({
    bars: [{ ...lesser, time: preview.time }],
    latest: { ...lesser, time: preview.time },
  });
  expect(
    watchlistRadarMetrics(series([from, greater], 'unknown')).change,
  ).toBeUndefined();
});

it('sorts radar rows by available metrics while leaving stale and missing instruments visible', async () => {
  const ids = ['FIRST-SYNTH.XNAS', 'SECOND-SYNTH.XNAS', 'STALE-SYNTH.XNAS'];
  const missing = 'MISSING-SYNTH.XNAS';
  const instruments: MarketInstrument[] = ids.map((id) => ({
    id,
    name: id,
    product: '合成',
    kind: 'nasdaq',
    currency: 'USD',
    timeZone: 'UTC',
    quantityUnit: '股',
  }));
  const changeGroup = vi.fn();
  const firstClose = '123.000000000000000001';
  const data = new Map([
    [ids[0], series([bar(7, '100', '10'), bar(8, firstClose, '11')])],
    [ids[1], series([bar(7, '100', '10'), bar(8, '110', '30')])],
    [ids[2], series([bar(7, '100', '10'), bar(8, '999', '999')], 'stale')],
  ]);
  render(
    <MarketWatchlist
      instruments={instruments}
      prefs={{
        ...readPreferences(instruments),
        saved: [...ids, missing],
        onlySaved: true,
      }}
      query=""
      saveDisabled={false}
      group={{
        id: 'default',
        status: 'ready',
        change: changeGroup,
        retry: () => {},
      }}
      readQuote={() => ({ availability: 'empty' })}
      readRadar={({ id }) => data.get(id)}
      onQueryChange={() => {}}
      onSelect={() => {}}
      onPreferencesChange={() => {}}
    />,
  );

  const list = within(screen.getByRole('list'));
  const names = () =>
    list
      .getAllByRole('listitem')
      .map((row) => row.querySelector('strong')!.textContent);
  const sort = screen.getByRole('combobox', { name: '排序' });
  expect(names()).toEqual([...ids, missing]);
  fireEvent.change(sort, { target: { value: 'change' } });
  expect(names()).toEqual([...ids, missing]);
  expect(list.getByText(`1h 收盘 ${firstClose}`)).toBeVisible();
  expect(list.getByText('1h +23.00%')).toBeVisible();
  expect(list.getByText('1h 陈旧')).toBeVisible();
  expect(list.getByText('目录无可用行情')).toBeVisible();
  expect(screen.getByRole('option', { name: '因子得分未接入' })).toBeDisabled();
  fireEvent.change(sort, { target: { value: 'volumeRatio' } });
  expect(names()).toEqual([ids[1], ids[0], ids[2], missing]);
  expect(list.getByText('量比 3.00×')).toBeVisible();
  expect(list.getAllByText('1h 涨跌幅、量比缺失')).toHaveLength(2);

  const user = userEvent.setup();
  const groups = within(screen.getByRole('tablist', { name: '自选分组' }));
  groups.getByRole('tab', { name: '默认自选' }).focus();
  await user.keyboard('{ArrowRight}');
  expect(groups.getByRole('tab', { name: '美股观察' })).toHaveFocus();
  expect(changeGroup).not.toHaveBeenCalled();
  await user.keyboard('{Enter}');
  expect(changeGroup).toHaveBeenCalledWith('us-stocks');
});
