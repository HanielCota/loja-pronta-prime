import { expect, test } from 'bun:test';
import { canManagePresenceVisibility } from './presence-visibility';

const owner = { email: 'beedfialho@gmail.com', emailVerified: true, role: 'admin' };

test('presence visibility requires the designated email, confirmed, and an admin role', () => {
  expect(canManagePresenceVisibility(owner)).toBe(true);
  expect(
    canManagePresenceVisibility({ ...owner, email: ' BEEDFIALHO@gmail.com ', role: 'user,admin' }),
  ).toBe(true);
  expect(canManagePresenceVisibility({ ...owner, email: 'other@example.invalid' })).toBe(false);
  expect(canManagePresenceVisibility({ ...owner, role: 'user' })).toBe(false);
  expect(canManagePresenceVisibility({ email: owner.email, emailVerified: true })).toBe(false);
});

test('presence visibility refuses the designated email while it is not confirmed', () => {
  expect(canManagePresenceVisibility({ ...owner, emailVerified: false })).toBe(false);
  expect(canManagePresenceVisibility({ ...owner, emailVerified: null })).toBe(false);
  expect(canManagePresenceVisibility({ email: owner.email, role: 'admin' })).toBe(false);
});
