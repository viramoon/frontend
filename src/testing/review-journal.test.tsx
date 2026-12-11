import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import { ReviewJournal } from '../features/review/ReviewJournal';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function mount() {
  return render(
    <MemoryRouter>
      <ReviewJournal />
    </MemoryRouter>,
  );
}

it('persists each reference type and opens the exact stored run ID', async () => {
  const user = userEvent.setup();
  const view = mount();
  expect(screen.getByText('暂无复盘记录。')).toBeVisible();
  const form = within(screen.getByRole('form', { name: '新增复盘' }));

  for (const [kind, label, reference] of [
    ['market', '标的 ID', 'SYNTH.TEST'],
    ['run', '回测 Run ID', '9007199254740993'],
    ['fill', '模拟成交引用', 'synthetic-fill-9'],
  ]) {
    await user.type(form.getByLabelText('标题'), `合成复盘 ${kind}`);
    await user.type(form.getByLabelText('复盘内容'), '离线合成记录');
    await user.selectOptions(form.getByLabelText('关联类型'), kind);
    await user.type(form.getByLabelText(label), reference);
    if (kind === 'market')
      await user.type(
        form.getByLabelText('快照时间（本地）'),
        '2026-01-02T03:04',
      );
    await user.click(form.getByRole('button', { name: '保存复盘' }));
    expect(await screen.findByRole('status')).toHaveTextContent('已保存复盘');
  }

  view.unmount();
  mount();
  expect(screen.getAllByRole('article')).toHaveLength(3);
  expect(
    screen.getByRole('link', { name: '9007199254740993' }),
  ).toHaveAttribute('href', '/backtests?run=9007199254740993');
  expect(screen.getByText('synthetic-fill-9')).toBeVisible();
  expect(screen.getByText('SYNTH.TEST')).toBeVisible();
});
