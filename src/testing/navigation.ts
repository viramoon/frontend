import { screen, within } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';

export async function openNavigationGroup(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  const navigation = within(screen.getByRole('navigation', { name: '主导航' }));
  const group = navigation.getByRole('button', { name });
  if (group.getAttribute('aria-expanded') !== 'true') await user.click(group);
  return navigation;
}

export async function visitOperationsPage(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  const navigation = await openNavigationGroup(user, '数据链路与运维');
  await user.click(navigation.getByRole('link', { name }));
}
