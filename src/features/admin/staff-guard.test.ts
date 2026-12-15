import { describe, expect, test } from 'bun:test';
import {
  OWNER_ACCOUNT_LOCKED,
  OWNER_ONLY_STAFF_CHANGE,
  mustReverifyEmail,
  staffChangeRefusal,
} from './staff-guard';

const owners = ['dono@example.test'];
const owner = { email: 'dono@example.test', emailVerified: true, role: 'admin' };
const admin = { email: 'admin@example.test', emailVerified: true, role: 'admin' };
const agent = { email: 'atendente@example.test', emailVerified: true, role: 'support_agent' };
const student = { email: 'aluna@example.test', emailVerified: true, role: 'user' };

describe('staffChangeRefusal', () => {
  test('um admin comum não muda outro admin', () => {
    expect(staffChangeRefusal(admin, { ...admin, email: 'b@example.test' }, owners)).toBe(
      OWNER_ONLY_STAFF_CHANGE,
    );
  });

  test('um admin comum não muda o dono', () => {
    expect(staffChangeRefusal(admin, owner, owners)).toBe(OWNER_ACCOUNT_LOCKED);
  });

  test('um admin comum não muda atendentes nem torna alguém admin', () => {
    expect(staffChangeRefusal(admin, agent, owners)).toBe(OWNER_ONLY_STAFF_CHANGE);
    expect(staffChangeRefusal(admin, student, owners, { promoting: true })).toBe(
      OWNER_ONLY_STAFF_CHANGE,
    );
  });

  test('um admin comum continua cuidando das alunas', () => {
    expect(staffChangeRefusal(admin, student, owners)).toBeNull();
  });

  test('o dono muda a equipe, mas não outro dono', () => {
    expect(staffChangeRefusal(owner, admin, owners)).toBeNull();
    expect(staffChangeRefusal(owner, student, owners, { promoting: true })).toBeNull();
    expect(
      staffChangeRefusal(owner, { ...owner, email: 'outro@example.test' }, [
        ...owners,
        'outro@example.test',
      ]),
    ).toBe(OWNER_ACCOUNT_LOCKED);
  });

  test('dono com e-mail não confirmado não vale como dono', () => {
    expect(staffChangeRefusal({ ...owner, emailVerified: false }, admin, owners)).toBe(
      OWNER_ONLY_STAFF_CHANGE,
    );
  });

  test('cada um salva a própria conta, inclusive o dono', () => {
    expect(staffChangeRefusal(owner, owner, owners, { self: true })).toBeNull();
    expect(staffChangeRefusal(admin, admin, owners, { self: true })).toBeNull();
  });

  test('qualquer admin contém uma conta da equipe, mas não a de um dono', () => {
    expect(staffChangeRefusal(admin, agent, owners, { containment: true })).toBeNull();
    expect(staffChangeRefusal(admin, admin, [], { containment: true })).toBeNull();
    expect(staffChangeRefusal(admin, owner, owners, { containment: true })).toBe(
      OWNER_ACCOUNT_LOCKED,
    );
  });

  test('sem donos configurados, ninguém mexe na equipe', () => {
    expect(staffChangeRefusal(owner, admin, [])).toBe(OWNER_ONLY_STAFF_CHANGE);
  });
});

describe('mustReverifyEmail', () => {
  test('só a equipe precisa confirmar o e-mail novo', () => {
    expect(mustReverifyEmail(admin, true)).toBe(true);
    expect(mustReverifyEmail(agent, true)).toBe(true);
    expect(mustReverifyEmail(student, true)).toBe(false);
    expect(mustReverifyEmail(admin, false)).toBe(false);
  });
});
