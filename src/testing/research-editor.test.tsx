import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ResearchAdapter, RunRequest } from '../domain/research/adapter';
import { fixtureResearch } from '../features/research/fixtureAdapter';
import { bundles, datasets } from '../features/research/fixtures/catalog';
import { RunWorkbench } from '../features/research/RunWorkbench';
import { StrategyWorkbench } from '../features/research/StrategyWorkbench';
import { useRunSubmission } from '../features/research/useRunSubmission';
import { maxYamlBytes } from '../features/research/yamlValidation';

const sample = bundles[0];
const dataset = datasets[0];
const clients: QueryClient[] = [];
const accepted = vi.fn();
const fetch = vi.fn(() => {
  throw new Error('Editor tests use only synthetic adapters');
});

function Screen({
  adapter,
  runs,
}: {
  adapter: ResearchAdapter;
  runs: boolean;
}) {
  const submission = useRunSubmission(adapter, accepted);
  return runs ? (
    <RunWorkbench adapter={adapter} submission={submission} />
  ) : (
    <StrategyWorkbench adapter={adapter} submission={submission} />
  );
}

function mount(adapter: ResearchAdapter, runs = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={[runs ? '/backtests?run=fixture-first' : '/strategies']}
      >
        <Screen adapter={adapter} runs={runs} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  sessionStorage.clear();
  fetch.mockClear();
  accepted.mockClear();
  vi.stubGlobal('fetch', fetch);
});

afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  expect(fetch).not.toHaveBeenCalled();
});

it('checks inline byte length and focuses the reported line and column while preserving file upload', async () => {
  const user = userEvent.setup();
  const compile = vi.fn<ResearchAdapter['compile']>().mockResolvedValue({
    kind: 'invalid',
    diagnostics: [
      {
        code: 'SYNTHETIC_YAML_ERROR',
        message: '检查该示例字符。',
        location: { line: 2, column: 2 },
      },
    ],
  });
  mount({ ...fixtureResearch, compile });
  expect(await screen.findByLabelText('上传 YAML')).toBeEnabled();
  await user.click(screen.getByText('在线编辑 YAML'));
  const editor = screen.getByRole<HTMLTextAreaElement>('textbox', {
    name: '策略 YAML',
  });
  const validate = screen.getByRole('button', { name: '校验并预览编辑内容' });
  expect(validate).toBeDisabled();
  fireEvent.change(editor, {
    target: { value: '研'.repeat(Math.floor(maxYamlBytes / 3) + 1) },
  });
  await user.click(validate);
  expect(await screen.findByRole('alert')).toHaveTextContent('FILE_TOO_LARGE');
  expect(compile).not.toHaveBeenCalled();

  const draft = '# 合成\n😀x: bad';
  fireEvent.change(editor, { target: { value: draft } });
  await user.click(validate);
  expect(compile).toHaveBeenCalledWith({ kind: 'yaml', content: draft });
  const position = await screen.findByRole('button', {
    name: '定位第 2 行，第 2 列',
  });
  await user.click(position);
  expect(editor).toHaveFocus();
  expect(editor).toHaveAttribute('aria-invalid', 'true');
  expect(editor.value.slice(editor.selectionStart, editor.selectionEnd)).toBe(
    'x',
  );
});

it('uses the same web registration gate for online YAML and invalidates preview on edit', async () => {
  const user = userEvent.setup();
  const compile = vi.fn<ResearchAdapter['compile']>().mockResolvedValue({
    kind: 'compiled',
    plan: sample.plan,
  });
  const register = vi
    .fn<NonNullable<ResearchAdapter['register']>>()
    .mockResolvedValue(sample.plan.revision);
  const submit = vi.fn<ResearchAdapter['submit']>();
  mount({ ...fixtureResearch, source: 'web', compile, register, submit });
  await user.click(await screen.findByText('在线编辑 YAML'));
  const editor = screen.getByRole('textbox', { name: '策略 YAML' });
  const validate = screen.getByRole('button', { name: '校验并预览编辑内容' });
  fireEvent.change(editor, { target: { value: sample.yaml } });
  await user.click(validate);
  expect(compile).toHaveBeenLastCalledWith({
    kind: 'yaml',
    content: sample.yaml,
  });
  expect(
    await screen.findByRole('button', { name: '登记已校验的版本' }),
  ).toBeEnabled();
  expect(
    screen.queryByRole('button', { name: '提交配置回测' }),
  ).not.toBeInTheDocument();

  const revised = `${sample.yaml}\n# 合成备注`;
  fireEvent.change(editor, { target: { value: revised } });
  expect(
    screen.queryByRole('button', { name: '登记已校验的版本' }),
  ).not.toBeInTheDocument();
  await user.click(validate);
  await user.click(
    await screen.findByRole('button', { name: '登记已校验的版本' }),
  );
  expect(register).toHaveBeenCalledWith(revised);
  expect(await screen.findByText('策略版本已登记。')).toBeVisible();
  expect(screen.getByRole('button', { name: '提交配置回测' })).toBeDisabled();
  expect(submit).not.toHaveBeenCalled();
  expect(sessionStorage.length).toBe(0);
});

const request: RunRequest = {
  revision: sample.plan.revision,
  datasetId: dataset.id,
  ...dataset.windows[1],
};

function runsAdapter() {
  const first = { id: 'fixture-first', request, status: 'succeeded' as const };
  const second = {
    id: 'fixture-second',
    request: { ...request, ...dataset.windows[0] },
    status: 'succeeded' as const,
  };
  return {
    ...fixtureResearch,
    compile: vi.fn(fixtureResearch.compile),
    submit: vi
      .fn<ResearchAdapter['submit']>()
      .mockResolvedValue({ id: 'fixture-next' }),
    listRuns: async () => [first, second],
    run: async (id: string) => {
      const run = [first, second].find((item) => item.id === id);
      return run ? { ...run, result: null } : null;
    },
  };
}

it('clones the original window without submission, compares existing input parameters, and submits only after the user acts', async () => {
  const user = userEvent.setup();
  const adapter = runsAdapter();
  mount(adapter, true);
  await user.click(
    await screen.findByRole('checkbox', { name: '加入比较 fixture-first' }),
  );
  await user.click(
    await screen.findByRole('checkbox', { name: '加入比较 fixture-second' }),
  );
  const comparison = within(
    await screen.findByRole('region', { name: '已有作业绩效表' }),
  ).getByRole('table');
  const windows = within(comparison).getByRole('rowheader', {
    name: '请求时间窗（结束日不含）',
  });
  await waitFor(() => {
    expect(windows.closest('tr')).toHaveTextContent(
      `${request.start} 至 ${request.end}`,
    );
    expect(windows.closest('tr')).toHaveTextContent(
      `${dataset.windows[0].start} 至 ${dataset.windows[0].end}`,
    );
  });
  expect(adapter.compile).not.toHaveBeenCalled();

  await user.click(
    await screen.findByRole('button', { name: '复制参数并调整' }),
  );
  const select = await screen.findByLabelText('时间窗（结束日不含）');
  expect(select).toHaveValue('1');
  expect(adapter.compile).toHaveBeenCalledWith({
    kind: 'registered',
    selection: { id: request.revision.id, version: request.revision.version },
  });
  expect(adapter.submit).not.toHaveBeenCalled();

  await user.selectOptions(select, '0');
  await user.click(screen.getByRole('button', { name: '运行示例回测' }));
  await waitFor(() => expect(accepted).toHaveBeenCalledWith('fixture-next'));
  expect(adapter.submit).toHaveBeenCalledWith(
    { ...request, ...dataset.windows[0] },
    expect.any(String),
  );
});

it('withholds clone submission if the revalidated immutable strategy does not match', async () => {
  const user = userEvent.setup();
  const adapter = runsAdapter();
  adapter.compile.mockResolvedValue({
    kind: 'compiled',
    plan: {
      ...sample.plan,
      revision: { ...request.revision, contentSha256: '0'.repeat(64) },
    },
  });
  mount(adapter, true);
  await user.click(
    await screen.findByRole('button', { name: '复制参数并调整' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    '与原作业版本不一致',
  );
  expect(
    screen.queryByRole('button', { name: '运行示例回测' }),
  ).not.toBeInTheDocument();
  expect(adapter.submit).not.toHaveBeenCalled();
});

it('prefills the original web window and enforces the shared half-open date validation', async () => {
  const user = userEvent.setup();
  const source = runsAdapter();
  const adapter: ResearchAdapter = {
    ...source,
    source: 'web',
    register: vi.fn(),
  };
  mount(adapter, true);
  await user.click(
    await screen.findByRole('button', { name: '复制参数并调整' }),
  );
  const start = await screen.findByLabelText('开始日（UTC）');
  const end = screen.getByLabelText('结束日（UTC，不含）');
  const submit = screen.getByRole('button', { name: '提交配置回测' });
  expect(start).toHaveValue(request.start);
  expect(end).toHaveValue(request.end);
  expect(submit).toBeEnabled();
  expect(source.submit).not.toHaveBeenCalled();

  fireEvent.change(end, { target: { value: request.start } });
  expect(submit).toBeDisabled();
  const adjustedEnd = dataset.windows[0].end;
  fireEvent.change(end, { target: { value: adjustedEnd } });
  await user.click(submit);
  await waitFor(() => expect(accepted).toHaveBeenCalledWith('fixture-next'));
  expect(source.submit).toHaveBeenCalledWith(
    { ...request, datasetId: sample.plan.bars, end: adjustedEnd },
    expect.any(String),
  );
});
