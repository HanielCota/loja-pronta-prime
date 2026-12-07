import { expect, test } from 'bun:test';
import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { databaseErrorMetadata } from './error';

test('extracts only SQLSTATE from direct and Drizzle-wrapped PostgreSQL errors', () => {
  const cause = new DatabaseError('private PostgreSQL message', 0, 'error');
  cause.code = '55P03';
  cause.detail = 'private query result';
  const wrapped = new DrizzleQueryError(
    'select private_column from private_table',
    ['private parameter'],
    cause,
  );
  expect(databaseErrorMetadata(cause)).toEqual({ sqlState: '55P03' });
  expect(databaseErrorMetadata(wrapped)).toEqual({ sqlState: '55P03' });

  for (const code of ['55P03\n', 'unexpected', '', undefined]) {
    cause.code = code;
    expect(databaseErrorMetadata(wrapped)).toEqual({ sqlState: undefined });
  }

  expect(databaseErrorMetadata({ code: '55P03' })).toBeUndefined();
  expect(
    databaseErrorMetadata(new DrizzleQueryError('select $1', [], new Error('private'))),
  ).toBeUndefined();
});
