import { expect, test } from 'bun:test';
import { canManagePresenceVisibility } from './presence-visibility';

const owners = ['dona@example.invalid'];

test('presence visibility requires a listed platform owner with a verified email and admin role', () => {
  expect(
    canManagePresenceVisibility(
      { email: 'dona@example.invalid', emailVerified: true, role: 'admin' },
      owners,
    ),
  ).toBe(true);
  expect(
    canManagePresenceVisibility(
      { email: ' DONA@example.invalid ', emailVerified: true, role: 'user,admin' },
      owners,
    ),
  ).toBe(true);
  expect(
    canManagePresenceVisibility(
      { email: 'other@example.invalid', emailVerified: true, role: 'admin' },
      owners,
    ),
  ).toBe(false);
  expect(
    canManagePresenceVisibility(
      { email: 'dona@example.invalid', emailVerified: false, role: 'admin' },
      owners,
    ),
  ).toBe(false);
  expect(
    canManagePresenceVisibility({ email: 'dona@example.invalid', role: 'admin' }, owners),
  ).toBe(false);
  expect(
    canManagePresenceVisibility(
      { email: 'dona@example.invalid', emailVerified: true, role: 'user' },
      owners,
    ),
  ).toBe(false);
  expect(
    canManagePresenceVisibility({ email: 'dona@example.invalid', emailVerified: true }, owners),
  ).toBe(false);
});

test('an empty owner list hides the control from everyone', () => {
  expect(
    canManagePresenceVisibility(
      { email: 'dona@example.invalid', emailVerified: true, role: 'admin' },
      [],
    ),
  ).toBe(false);
});
