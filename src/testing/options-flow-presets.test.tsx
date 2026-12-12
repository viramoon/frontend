import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Flow } from '../features/options/web/Flow';
import { readFlowWindow } from '../features/options/web/flowWindows';

const access = {
  source: 'ibkr',
  product: 'opra',
  license: 'fixture.synthetic',
  display_live: true,
  record_local: false,
  derive_non_display: false,
  backup_personal_drive: false,
};

function mount(
  contractId: string,
  page?: (offset: number) => { at: string; next: number | null },
) {
  const read = vi.fn(async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);
    const verified = pathname.endsWith('/verification');
    const data = page?.(Number(searchParams.get('offset')));
    const at = data?.at ?? searchParams.get('end');
    return Response.json({
      con_id: Number(searchParams.get('con_id')),
      start: searchParams.get('start'),
      end: searchParams.get('end'),
      access,
      next_offset: data?.next ?? null,
      ...(verified
        ? {
            verified_at: at,
            counts: {
              verified: 0,
              unknown: 0,
              unavailable_intervals: 0,
              pending_intervals: 0,
            },
            trades: [],
            issues: [],
            observation_coverage: null,
          }
        : { as_of: at, items: [] }),
    });
  });
  vi.stubGlobal('fetch', read);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  function view(value: string) {
    return (
      <QueryClientProvider client={client}>
        <Flow contractId={value} onContractChange={() => undefined} />
      </QueryClientProvider>
    );
  }
  const rendered = render(view(contractId));
  return {
    read,
    setContract: (value: string) => rendered.rerender(view(value)),
  };
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('applies only the supported UTC window and mode, without reading before a contract is available', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-19T14:00:27Z'));
  const { read, setContract } = mount('');
  fireEvent.click(screen.getByRole('button', { name: '近 1 小时 · 观察' }));
  expect(screen.getByLabelText('开始时间（UTC）')).toHaveValue(
    '2026-11-19T13:00',
  );
  expect(screen.getByLabelText('结束时间（UTC，不含）')).toHaveValue(
    '2026-11-19T14:00',
  );
  expect(read).not.toHaveBeenCalled();

  setContract('9001');
  fireEvent.click(screen.getByRole('button', { name: '上一日（UTC）· 观察' }));
  expect(await screen.findByText('所选区间暂无观察线索')).toBeVisible();
  expect(read).toHaveBeenCalledTimes(1);
  const { pathname, searchParams } = new URL(read.mock.calls[0][0].url);
  expect(pathname).toBe('/api/v1/options/flow/observations');
  expect(Object.fromEntries(searchParams)).toEqual({
    con_id: '9001',
    start: '2026-11-18T00:00:00.000Z',
    end: '2026-11-19T00:00:00.000Z',
    offset: '0',
    limit: '20',
  });

  fireEvent.change(screen.getByLabelText('流水类型'), {
    target: { value: 'verified' },
  });
  expect(screen.getByRole('alert')).toHaveTextContent('同一美东日期');
  fireEvent.click(screen.getByRole('button', { name: '读取流水' }));
  expect(read).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText('开始时间（UTC）'), {
    target: { value: '2026-11-18T15:00:01' },
  });
  fireEvent.change(screen.getByLabelText('结束时间（UTC，不含）'), {
    target: { value: '2026-11-18T16:00' },
  });
  fireEvent.click(screen.getByRole('button', { name: '读取流水' }));
  expect(await screen.findByText('所选区间暂无核验成交')).toBeVisible();
  expect(read).toHaveBeenCalledTimes(2);
  const report = new URL(read.mock.calls[1][0].url);
  expect(report.pathname).toBe('/api/v1/options/flow/verification');
  expect(Object.fromEntries(report.searchParams)).toEqual({
    con_id: '9001',
    start: '2026-11-18T15:00:01.000Z',
    end: '2026-11-18T16:00:00.000Z',
    offset: '0',
    limit: '20',
  });
});

it('persists only the named filter settings and applies them to the newly selected contract', async () => {
  const first = mount('9001');
  fireEvent.click(screen.getByText('管理自定义预设'));
  fireEvent.change(screen.getByLabelText('预设名称'), {
    target: { value: '合成复盘' },
  });
  fireEvent.change(screen.getByLabelText('开始时间（UTC）'), {
    target: { value: '2026-11-19T13:00' },
  });
  fireEvent.change(screen.getByLabelText('结束时间（UTC，不含）'), {
    target: { value: '2026-11-19T14:00' },
  });
  fireEvent.click(screen.getByRole('button', { name: '保存当前筛选' }));
  expect(screen.getByText('已保存流水预设。')).toBeVisible();
  expect(first.read).not.toHaveBeenCalled();
  expect(
    JSON.parse(
      window.localStorage.getItem('fertile.options.flow-presets.v1') ?? 'null',
    ),
  ).toEqual([
    {
      name: '合成复盘',
      window: {
        start: '2026-11-19T13:00',
        end: '2026-11-19T14:00',
        verified: false,
      },
    },
  ]);

  cleanup();
  const second = mount('9002');
  fireEvent.click(screen.getByRole('button', { name: '合成复盘' }));
  expect(await screen.findByText('所选区间暂无观察线索')).toBeVisible();
  await waitFor(() => expect(second.read).toHaveBeenCalledTimes(1));
  const request = new URL(second.read.mock.calls[0][0].url);
  expect(request.pathname).toBe('/api/v1/options/flow/observations');
  expect(request.searchParams.get('con_id')).toBe('9002');
});

it.each([
  ['2026-11-19T04:59:59', '2026-11-19T05:00'],
  ['2026-07-19T03:59:59', '2026-07-19T04:00'],
])(
  'checks Eastern midnight for a half-open verification starting at %s',
  (start, end) => {
    expect(readFlowWindow({ start, end, verified: true })).toBeDefined();
    expect(
      readFlowWindow({ start, end: end + ':01', verified: true }),
    ).toBeUndefined();
    expect(
      readFlowWindow({ start, end: end + ':01', verified: false }),
    ).toBeDefined();
  },
);

it.each(['observed', 'verified'])(
  'restarts %s flow from the first page when the publication changes',
  async (mode) => {
    const offsets: number[] = [];
    const { read } = mount('9001', (offset) => {
      offsets.push(offset);
      return {
        at:
          offsets.length <= 2 ? '2026-11-19T14:00:00Z' : '2026-11-19T14:10:00Z',
        next: offset < 40 ? offset + 20 : null,
      };
    });
    fireEvent.change(screen.getByLabelText('流水类型'), {
      target: { value: mode },
    });
    fireEvent.change(screen.getByLabelText('开始时间（UTC）'), {
      target: { value: '2026-11-19T13:00' },
    });
    fireEvent.change(screen.getByLabelText('结束时间（UTC，不含）'), {
      target: { value: '2026-11-19T14:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: '读取流水' }));
    fireEvent.click(await screen.findByRole('button', { name: '下一页流水' }));
    expect(
      await screen.findByRole('button', { name: '流水首页' }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '下一页流水' }));
    expect(await screen.findByText(/流水快照已更新/)).toBeVisible();
    expect(
      await screen.findByRole('button', { name: '下一页流水' }),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: '流水首页' })).toBeNull();
    expect(offsets).toEqual([0, 20, 40, 0]);
    expect(
      read.mock.calls.every(([request]) =>
        request.url.includes(
          mode === 'verified' ? '/verification?' : '/observations?',
        ),
      ),
    ).toBe(true);
  },
);
