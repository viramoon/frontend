import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Exhibit } from '../api/labStudiesWeb';
import { Evidence } from '../features/research/LabEvidence';

const table: Exhibit = {
  title: '入场对照',
  description: '次源缺值规则已变。\n' + '长方案名 <b>未配对</b>。'.repeat(120),
  kind: 'table',
  columns: [{ name: '净差', unit: 'percent' }],
  rows: [['0.1234567890123456789']],
};

function layout() {
  const notes = new Map<Element, (lines: number) => void>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      target?: Element;
      constructor(private callback: ResizeObserverCallback) {}
      observe(target: Element) {
        if (!(target instanceof HTMLParagraphElement)) return;
        this.target = target;
        target.style.lineHeight = '20px';
        notes.set(target, (lines) => {
          const height = 20 * lines;
          Object.defineProperty(target, 'clientHeight', {
            configurable: true,
            value: height,
          });
          this.callback(
            [
              {
                target,
                contentRect: new DOMRectReadOnly(0, 0, 320, height),
                borderBoxSize: [],
                contentBoxSize: [],
                devicePixelContentBoxSize: [],
              },
            ],
            this,
          );
        });
      }
      unobserve(target: Element) {
        notes.delete(target);
      }
      disconnect() {
        if (this.target) notes.delete(this.target);
      }
    },
  );
  return notes;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('keeps the exact evidence and original unit setting when the note is toggled', () => {
  const notes = layout();
  const { container, unmount } = render(<Evidence block={table} index={1} />);
  const p = container.querySelector('p')!;
  act(() => notes.get(p)?.(120));
  const toggle = screen.getByRole('button', { name: /展开完整说明.*入场对照/ });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle).toHaveTextContent('120 行');
  expect(toggle).toHaveTextContent('预览 8 / 120 行');
  const region = document.getElementById(
    toggle.getAttribute('aria-controls')!,
  )!;
  expect(region.textContent).toBe(table.description);
  expect(region.querySelector('b')).toBeNull();
  const unit = screen.getByRole('combobox', { name: '入场对照比例单位' });
  fireEvent.change(unit, { target: { value: 'bps' } });
  const precision = screen.getByRole('checkbox', { name: '入场对照显示原值' });
  fireEvent.click(precision);
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(toggle).toHaveTextContent('收起说明');
  expect(region.textContent).toBe(table.description);
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(precision).toBeChecked();
  expect(screen.getByText(table.rows[0][0])).toBeVisible();
  fireEvent.click(precision);
  expect(unit).toHaveValue('bps');
  expect(unit).toBeEnabled();
  unmount();
  expect(notes.size).toBe(0);
});

it('measures wrapped lines on resize and does not carry expansion to a new note', () => {
  const notes = layout();
  const { container, rerender } = render(<Evidence block={table} index={1} />);
  const p = container.querySelector('p')!;
  const button = () =>
    screen.queryByRole('button', { name: /完整说明|收起说明/ });
  act(() => notes.get(p)?.(8));
  expect(button()).toBeNull();
  act(() => notes.get(p)?.(9));
  fireEvent.click(button()!);
  expect(button()).toHaveAttribute('aria-expanded', 'true');
  act(() => notes.get(p)?.(3));
  expect(button()).toBeNull();
  rerender(
    <Evidence
      block={{ ...table, description: '下一轮。' + table.description }}
      index={1}
    />,
  );
  act(() => notes.get(container.querySelector('p')!)?.(20));
  expect(button()).toHaveAttribute('aria-expanded', 'false');
});

it('leaves the whole description available without layout measurement', () => {
  vi.stubGlobal('ResizeObserver', undefined);
  const { container } = render(<Evidence block={table} index={1} />);
  expect(container.querySelector('p')?.textContent).toBe(table.description);
  expect(screen.queryByRole('button', { name: /完整说明/ })).toBeNull();
});
