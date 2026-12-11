import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { hasAdminProduct } from '../api/adminWeb';
import { InstrumentSearch } from '../app/routes/InstrumentSearch';
import { OperationError } from '../domain/operations';

vi.mock('../api/adminWeb', () => ({ hasAdminProduct: vi.fn() }));
vi.mock('../app/routes/MarketSession', () => ({
  useSearchMarket: (enabled: boolean) =>
    enabled
      ? {
          web: { catalog: 'ready' },
          searchInstruments: [
            { id: 'AAPL.XNAS', name: '合成标的', product: '合成股票' },
          ],
        }
      : undefined,
}));

function Address() {
  const { pathname, search } = useLocation();
  return <output aria-label="当前地址">{pathname + search}</output>;
}

afterEach(cleanup);

it('removes cached instrument results after access is revoked while retaining the screen command', async () => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.setAttribute('open', '');
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.removeAttribute('open');
      },
    },
  });
  vi.mocked(hasAdminProduct)
    .mockResolvedValueOnce(true)
    .mockRejectedValue(new OperationError('forbidden'));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <InstrumentSearch replay={false} />
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole('button', { name: '搜索标的' }));
  expect(
    await screen.findByRole('option', { name: /AAPL\.XNAS/ }),
  ).toBeVisible();
  await act(() =>
    client.invalidateQueries({
      queryKey: ['u4-access', 'restricted_market_data'],
    }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '无权搜索行情标的',
  );
  expect(client.getQueryData(['u4-access', 'restricted_market_data'])).toBe(
    true,
  );
  expect(
    screen.queryByRole('option', { name: /AAPL\.XNAS/ }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  await user.type(
    screen.getByRole('searchbox', { name: '命令' }),
    'screen{Enter}',
  );
  expect(screen.getByLabelText('当前地址')).toHaveTextContent(
    '/factors?view=screener',
  );
});
