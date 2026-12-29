import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { readResearchCapacity } from '../api/researchLineageWeb';
import { planHref } from '../domain/research/studies';
import { planBindings } from '../domain/research/studyRuntime';
import { ActivePlanBindings } from '../features/research/ActivePlanBindings';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const timestamp = 1_800_000_000;
const binding = {
  plan_digest: 'b'.repeat(64),
  active_venue_tier: 'L4',
  lease_expires_at: timestamp + 4,
  shard_count: 2,
};
const slots = {
  active_plans: [
    binding,
    { ...binding, active_venue_tier: 'T4', lease_expires_at: timestamp + 7 },
  ],
};

it('preserves concurrent tiers and removes expired assignments without another capacity read', () => {
  vi.useFakeTimers();
  vi.setSystemTime(timestamp * 1000);
  const rows = planBindings(slots, timestamp, { slots: 4 })!;
  expect(rows).toHaveLength(2);
  const requests = vi.fn();
  vi.stubGlobal('fetch', requests);
  const view = render(
    <MemoryRouter>
      <ActivePlanBindings
        label="算力"
        rows={rows}
        validUntil={(timestamp + 6) * 1000}
      />
    </MemoryRouter>,
  );
  expect(screen.getByText('L4')).toBeVisible();
  expect(screen.getByText('T4')).toBeVisible();
  expect(screen.getAllByRole('link')[0]).toHaveAttribute(
    'href',
    planHref(binding.plan_digest),
  );
  act(() => vi.advanceTimersByTime(4000));
  expect(screen.queryByText('L4')).toBeNull();
  expect(screen.getByText('T4')).toBeVisible();
  act(() => vi.advanceTimersByTime(2000));
  expect(screen.queryByText('T4')).toBeNull();
  view.unmount();
  expect(requests).not.toHaveBeenCalled();
});

it('drops venue bindings outside the available slots or verified hardware tier', () => {
  expect(planBindings(slots, timestamp, { slots: 3 })).toBeUndefined();
  expect(planBindings(slots, timestamp, { tier: 'L4' })).toBeUndefined();
  expect(planBindings(slots, timestamp + 8, { slots: 4 })).toEqual([]);
  expect(
    planBindings(
      { active_plans: [{ ...binding, shard_count: 33 }] },
      timestamp,
      {},
    ),
  ).toBeUndefined();
  expect(
    planBindings(
      { active_plans: [{ ...binding, plan_digest: 'invalid' }] },
      timestamp,
      {},
    ),
  ).toBeUndefined();
});

it('requires recent capacity and hardware evidence before exposing plan identities', async () => {
  const now = Math.floor(Date.now() / 1000);
  const active_plans = [{ ...binding, lease_expires_at: now + 20 }];
  const stamp = (delta: number) => new Date((now + delta) * 1000).toISOString();
  const node = {
    state: 'running',
    gpu_tier: 'L4',
    verification_mode: 'hardware_verified',
    verified_at: stamp(-1),
    expires_at: stamp(400),
    active_plans,
  };
  const data = {
    state: 'current',
    observed_at: stamp(-1),
    dispatcher: { status: 'running', active_colab_sessions: 2, active_plans },
    nodes: [
      node,
      { ...node, verification_mode: 'simulated_verification' },
      { ...node, verified_at: stamp(-301) },
      { ...node, expires_at: stamp(-1) },
    ],
  };
  vi.stubGlobal('fetch', async () => Response.json(data));
  const first = await readResearchCapacity();
  expect(first.dispatcher.activePlans).toHaveLength(1);
  expect(first.nodes.map((n) => n.activePlans?.length ?? 0)).toEqual([
    1, 0, 0, 0,
  ]);
  data.observed_at = stamp(-301);
  const stale = await readResearchCapacity();
  expect(stale.dispatcher.activePlans).toBeUndefined();
  expect(stale.nodes[0].activePlans).toBeUndefined();
});
