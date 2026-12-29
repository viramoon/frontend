import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { AnalysisChart } from '../components/AnalysisChart';
import { ResearchCapacityPanel } from '../features/research/ResearchCapacityPanel';
import { useViewportTiers } from '../hooks/useViewportTiers';

function display() {
  const panels = new Map<Element, (width: number) => void>();
  const listeners = new Map<string, () => void>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      target?: Element;
      constructor(private callback: ResizeObserverCallback) {}
      observe(target: Element) {
        this.target = target;
        panels.set(target, (width) => {
          const entry = {
            target,
            contentRect: { width },
          } as ResizeObserverEntry;
          this.callback([entry], this as unknown as ResizeObserver);
        });
      }
      disconnect() {
        if (this.target) panels.delete(this.target);
      }
    },
  );
  let current = 1;
  vi.stubGlobal('devicePixelRatio', current);
  const query = (ratio: number) => `(resolution: ${ratio}dppx)`;
  vi.stubGlobal('matchMedia', (selector: string) => ({
    addEventListener(type: string, fn: () => void) {
      expect(type).toBe('change');
      expect(listeners.size).toBe(0);
      listeners.set(selector, fn);
    },
    removeEventListener(type: string, fn: () => void) {
      expect(type).toBe('change');
      expect(listeners.get(selector)).toBe(fn);
      listeners.delete(selector);
    },
  }));
  return {
    panels,
    listeners,
    resize(element: Element, width: number) {
      act(() => panels.get(element)!(width));
    },
    move(ratio: number) {
      vi.stubGlobal('devicePixelRatio', ratio);
      act(() => listeners.get(query(current))!());
      current = ratio;
      expect([...listeners.keys()]).toEqual([query(current)]);
    },
  };
}

function Panel() {
  const tiers = useViewportTiers();
  return <main {...tiers} />;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('measures each canvas independently and re-arms one shared resolution listener at every change', () => {
  const { resize, panels, listeners, move } = display();
  const storage = vi.spyOn(Storage.prototype, 'setItem');
  const view = render(
    <>
      <Panel />
      <AnalysisChart title="读数" points={[]} />
    </>,
  );
  const panel = screen.getByRole('main');
  const chart = screen.getByRole('figure');
  resize(panel, 3840);
  expect(panel).toHaveAttribute('data-viewport-tier', '4k');
  for (const [width, expected] of [
    [0, 'unmeasured'],
    [320, 'compact'],
    [767.5, 'compact'],
    [768, 'standard'],
    [1440, 'wide'],
    [2439, 'wide'],
    [2440, 'ultrawide'],
    [3200, '4k'],
    [3560, '4k'],
  ] as const) {
    resize(chart, width);
    expect(chart).toHaveAttribute('data-viewport-tier', expected);
  }
  for (const [ratio, expected] of [
    [1.25, 'scaled'],
    [1.5, 'scaled'],
    [2, 'high'],
    [3, 'ultra'],
    [0.8, 'reduced'],
    [1, 'standard'],
  ] as const) {
    move(ratio);
    expect(panel).toHaveAttribute('data-dpr-tier', expected);
    expect(chart).toHaveAttribute('data-dpr-tier', expected);
  }
  view.rerender(<Panel />);
  expect(panels.size).toBe(1);
  expect(listeners.size).toBe(1);
  view.unmount();
  expect(panels.size).toBe(0);
  expect(listeners.size).toBe(0);
  expect(storage).not.toHaveBeenCalled();
});

it('does not read the DOM during server rendering and degrades without observers', () => {
  vi.stubGlobal('window', undefined);
  const html = renderToString(<Panel />);
  expect(html).toContain('data-viewport-tier="unmeasured"');
  expect(html).toContain('data-dpr-tier="standard"');
  vi.unstubAllGlobals();
  vi.stubGlobal('ResizeObserver', undefined);
  vi.stubGlobal('matchMedia', undefined);
  vi.stubGlobal('devicePixelRatio', Number.NaN);
  const view = render(<Panel />);
  const panel = screen.getByRole('main');
  expect(panel).toHaveAttribute('data-dpr-tier', 'standard');
  vi.spyOn(panel, 'clientWidth', 'get').mockReturnValue(2450);
  vi.stubGlobal('devicePixelRatio', 2);
  act(() => {
    window.dispatchEvent(new Event('resize'));
  });
  expect(panel).toHaveAttribute('data-viewport-tier', 'ultrawide');
  expect(panel).toHaveAttribute('data-dpr-tier', 'high');
  view.unmount();
});

it('keeps the standalone capacity panel at one read with no storage writes across screens', async () => {
  const { resize, move, panels, listeners } = display();
  const storage = vi.spyOn(Storage.prototype, 'setItem');
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    calls.push(request.method + ' ' + request.url);
    return Response.json({
      state: 'current',
      observed_at: new Date().toISOString(),
      dispatcher: {
        status: 'running',
        active_colab_sessions: 1,
        max_colab_sessions: 3,
        remaining_daily_cu: '0.0000000000000001',
        low_cu_alert: true,
        available_tiers: ['L4'],
        reaped_orphans: 0,
        online_research_nodes: 0,
      },
      nodes: [],
    });
  });
  const client = new QueryClient();
  const view = render(
    <QueryClientProvider client={client}>
      <ResearchCapacityPanel />
    </QueryClientProvider>,
  );
  const panel = screen.getByRole('region', { name: 'Colab 与研究节点算力' });
  await screen.findByText('0.0000000000000001');
  resize(panel, 3560);
  move(2);
  resize(panel, 350);
  move(1.25);
  expect(panel).toHaveAttribute('data-viewport-tier', 'compact');
  expect(panel).toHaveAttribute('data-dpr-tier', 'scaled');
  expect(calls).toEqual([
    'GET ' + location.origin + '/api/v1/research/capacity',
  ]);
  view.unmount();
  expect(storage).not.toHaveBeenCalled();
  expect(panels.size).toBe(0);
  expect(listeners.size).toBe(0);
});
