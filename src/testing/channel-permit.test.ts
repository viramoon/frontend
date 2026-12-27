import { expect, it } from 'vitest';
import { currentPermit } from '../api/channelPermit';
const now = 1799000000000;
const channel = {
  configured: true,
  armed: true,
  simulated: false,
  targetAccountId: 'alpha',
};
const liveGrant = {
  accountId: 'alpha',
  reference: 'grant-live-' + 'a'.repeat(32),
  issuedNs: '1798999999000000000',
  expiresNs: '1799000001000000001',
};
it('isolates Paper and Live, targets, simulation and expiry', () => {
  expect(currentPermit(channel, 'paper', 'alpha', now)).toBeTruthy();
  expect(currentPermit(channel, 'live', 'alpha', now)).toBeNull();
  const live = { ...channel, liveGrant };
  expect(currentPermit(live, 'live', 'alpha', now)?.reference).toBe(
    liveGrant.reference,
  );
  expect(currentPermit(live, 'live', 'beta', now)).toBeNull();
  expect(
    currentPermit({ ...live, simulated: true }, 'live', 'alpha', now),
  ).toBeNull();
  expect(
    currentPermit({ ...live, armed: false }, 'live', 'alpha', now),
  ).toBeNull();
  expect(currentPermit(live, 'live', 'alpha', now + 1001)).toBeNull();
});
