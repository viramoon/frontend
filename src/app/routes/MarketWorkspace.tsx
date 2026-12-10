import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import './market-workspace.css';

const labels = {
  market: '行情图表',
  book: '订单簿',
  flow: '期权流水',
  exposure: '做市商 GEX',
};
type Panel = keyof typeof labels;
type Layout = { order: Panel[]; wide: Panel[] };
const panels = Object.keys(labels) as Panel[];
const initialLayout: Layout = { order: panels, wide: [] };
const storageKey = 'fertile.market-workspace.v1';

function validPanels(value: unknown): value is Panel[] {
  return (
    Array.isArray(value) &&
    value.every((id: unknown) => panels.some((panel) => panel === id)) &&
    new Set(value).size === value.length
  );
}

function readLayout(): Layout {
  try {
    const stored = JSON.parse(
      localStorage.getItem(storageKey) ?? 'null',
    ) as Partial<Layout> | null;
    if (
      stored &&
      validPanels(stored.order) &&
      stored.order.length === panels.length &&
      validPanels(stored.wide)
    ) {
      return { order: stored.order, wide: stored.wide };
    }
  } catch {
    // Storage may be disabled or contain preferences written by an old page.
  }
  return initialLayout;
}

export function MarketWorkspace({
  content,
}: {
  content: Record<Panel, ReactNode>;
}) {
  const [layout, setLayout] = useState(readLayout);
  const [announcement, setAnnouncement] = useState('');
  const movingControl = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(layout));
    } catch {
      // The current page still works with in-memory preferences.
    }
  }, [layout]);

  useLayoutEffect(() => {
    movingControl.current?.focus();
    movingControl.current = null;
  }, [layout.order]);

  function move(index: number, direction: -1 | 1, control: HTMLButtonElement) {
    const destination = index + direction;
    if (destination < 0 || destination >= layout.order.length) return;
    const order = [...layout.order];
    const id = order[index];
    [order[index], order[destination]] = [order[destination], id];
    movingControl.current = control;
    setLayout({ ...layout, order });
    setAnnouncement(`${labels[id]}已移到第 ${destination + 1} 位。`);
  }

  return (
    <>
      <div className="market-workspace-actions">
        <button
          className="refresh"
          type="button"
          onClick={() => {
            setLayout(initialLayout);
            setAnnouncement('已恢复默认面板布局。');
          }}
        >
          恢复默认布局
        </button>
        <output className="market-workspace-status" aria-live="polite">
          {announcement}
        </output>
      </div>
      <div className="market-workspace-layout">
        {layout.order.map((id, index) => {
          const titleId = `workspace-panel-${id}`;
          const expanded = layout.wide.includes(id);
          return (
            <section
              key={id}
              aria-labelledby={titleId}
              className="market-workspace-panel"
              data-wide={expanded}
            >
              <header className="market-workspace-panel-head">
                <h2 id={titleId}>{labels[id]}</h2>
                <div
                  className="market-workspace-controls"
                  role="group"
                  aria-label={`${labels[id]}布局`}
                >
                  <button
                    type="button"
                    className="market-workspace-width"
                    aria-label={`${labels[id]}通栏显示`}
                    aria-pressed={expanded}
                    onClick={() => {
                      const wide = expanded
                        ? layout.wide.filter((panel) => panel !== id)
                        : [...layout.wide, id];
                      setLayout({ ...layout, wide });
                    }}
                  >
                    通栏
                  </button>
                  <button
                    type="button"
                    aria-label={`上移${labels[id]}`}
                    aria-disabled={index === 0}
                    onClick={(event) => move(index, -1, event.currentTarget)}
                  >
                    上移
                  </button>
                  <button
                    type="button"
                    aria-label={`下移${labels[id]}`}
                    aria-disabled={index === layout.order.length - 1}
                    onClick={(event) => move(index, 1, event.currentTarget)}
                  >
                    下移
                  </button>
                </div>
              </header>
              <div className="market-workspace-content">{content[id]}</div>
            </section>
          );
        })}
      </div>
    </>
  );
}
