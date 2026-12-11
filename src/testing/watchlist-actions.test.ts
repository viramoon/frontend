import { beforeEach, expect, it, vi } from 'vitest';
import { updateWatchlist } from '../api/market/watchlistActions';
import { adminMutationHeaders, requestStatus } from '../api/adminWeb';
import { getWatchlist, putWatchlist } from '../api/generated/sdk.gen';
import { OperationError } from '../domain/operations';

vi.mock('../api/adminWeb', () => ({
  adminMutationHeaders: vi.fn(),
  privateOptions: {},
  requestStatus: vi.fn(),
}));
vi.mock('../api/generated/sdk.gen', () => ({
  getWatchlist: vi.fn(),
  putWatchlist: vi.fn(),
}));

const id = 'strategy-momentum-top-five';
const first = 'AAPL.XNAS';
const added = 'NVDA.XNAS';
const mockRead = vi.mocked(getWatchlist);
const mockWrite = vi.mocked(putWatchlist);
const mockAuth = vi.mocked(adminMutationHeaders);
function snapshot(revision: number, instruments: string[]) {
  return { data: { id, revision, instrument_ids: instruments } } as Awaited<
    ReturnType<typeof getWatchlist>
  >;
}

beforeEach(() => {
  vi.resetAllMocks();
  mockAuth.mockResolvedValue({
    Origin: 'https://frontend.invalid',
    'X-CSRF-Token': 'synthetic-token',
  });
});

it('appends deduplicated items against the latest revision and skips repeated identical writes', async () => {
  mockRead
    .mockResolvedValueOnce(snapshot(4, [first]))
    .mockResolvedValueOnce(snapshot(5, [first, added]));
  mockWrite.mockResolvedValue(
    snapshot(5, [first, added]) as Awaited<ReturnType<typeof putWatchlist>>,
  );
  const append = (items: readonly string[]) => [...items, added, added];
  await expect(updateWatchlist(id, append)).resolves.toBe('saved');
  expect(mockAuth).toHaveBeenCalledWith('restricted_market_data');
  expect(mockWrite).toHaveBeenCalledWith(
    expect.objectContaining({
      path: { id },
      body: { revision: 4, instrument_ids: [first, added] },
    }),
  );
  await expect(updateWatchlist(id, append)).resolves.toBe('saved');
  expect(mockWrite).toHaveBeenCalledTimes(1);
});

it('does not retry across a competing revision or write for an unauthorized session', async () => {
  mockRead.mockResolvedValue(snapshot(4, [first]));
  const conflict = new Error('version conflict');
  mockWrite.mockRejectedValue(conflict);
  vi.mocked(requestStatus).mockImplementation((error) =>
    error === conflict ? 409 : undefined,
  );
  await expect(updateWatchlist(id, () => [added])).rejects.toThrow(
    '其他页面更新',
  );
  expect(mockWrite).toHaveBeenCalledTimes(1);
  mockRead.mockClear();
  mockWrite.mockClear();
  mockAuth.mockRejectedValue(new OperationError('forbidden'));
  await expect(updateWatchlist(id, () => [added])).rejects.toThrow('无权');
  expect(mockRead).not.toHaveBeenCalled();
  expect(mockWrite).not.toHaveBeenCalled();
});

it('reads back a saved revision when subscription forwarding does not confirm', async () => {
  mockRead
    .mockResolvedValueOnce(snapshot(0, []))
    .mockResolvedValueOnce(snapshot(1, [added]));
  mockWrite.mockRejectedValue(new Error('synthetic forwarding timeout'));
  vi.mocked(requestStatus).mockReturnValue(504);
  await expect(updateWatchlist(id, () => [added])).resolves.toBe(
    'subscription-unconfirmed',
  );
  expect(mockRead).toHaveBeenCalledTimes(2);
  expect(mockWrite).toHaveBeenCalledTimes(1);
});

it('distinguishes saved items rejected by finance from a disabled collector', async () => {
  mockRead.mockResolvedValue(snapshot(0, []));
  const data = { id, revision: 1, instrument_ids: [added] };
  mockWrite.mockResolvedValueOnce({
    data: { ...data, unsupported_instrument_ids: [added] },
    error: undefined,
  });
  await expect(updateWatchlist(id, () => [added])).resolves.toBe(
    'subscription-rejected',
  );
  mockWrite.mockResolvedValueOnce({
    data,
    error: undefined,
    response: new Response(null, {
      headers: { 'X-Finance-Subscription-State': 'disabled' },
    }),
  });
  await expect(updateWatchlist(id, () => [added])).resolves.toBe(
    'subscription-disabled',
  );
});
