import { expect, mock, test } from 'bun:test';
import { DeleteObjectsCommand, type ListObjectsV2Command } from '@aws-sdk/client-s3';
import * as s3 from '@aws-sdk/client-s3';
import { rejection } from '../support/rejection';

type StorageCommand = ListObjectsV2Command | DeleteObjectsCommand;
const send = mock(async (_command: StorageCommand): Promise<unknown> => undefined);
mock.module('@aws-sdk/client-s3', () => ({
  ...s3,
  S3Client: class {
    send = send;
  },
}));
const { storage } = await import('@/server/storage');

test('bulk storage cleanup detects per-object failures in a successful S3 response', async () => {
  const prefix = 'logos/test-student/';
  send.mockResolvedValueOnce({ Contents: [{ Key: `${prefix}first.png` }] });
  send.mockResolvedValueOnce({ Errors: [{ Key: `${prefix}first.png`, Code: 'AccessDenied' }] });

  const failure = await rejection(storage().removeAll(prefix));
  expect(failure).toMatchObject({ message: 'Storage could not delete 1 object(s)' });
  expect(send.mock.calls[1]?.[0]).toBeInstanceOf(DeleteObjectsCommand);
});

test('bulk deletion deduplicates requests and returns only identified failures', async () => {
  send.mockClear();
  const first = 'support/test/first.pdf';
  const second = 'support/test/second.pdf';
  send.mockResolvedValueOnce({
    Errors: [
      { Key: first, Code: 'AccessDenied' },
      { Key: second, Code: 'NoSuchKey' },
    ],
  });
  expect(await storage().removeMany([first, first, second])).toEqual(new Set([first]));
  expect(send.mock.calls[0]?.[0].input).toMatchObject({
    Delete: { Objects: [{ Key: first }, { Key: second }], Quiet: true },
  });

  send.mockResolvedValueOnce({ Errors: [{ Code: 'AccessDenied' }] });
  expect(await rejection(storage().removeMany([first]))).toMatchObject({
    message: 'Storage returned an unidentified deletion failure',
  });
});

test('prefix cleanup terminates when pagination cycles through earlier tokens', async () => {
  send.mockClear();
  for (const token of ['first', 'second', 'first']) {
    send.mockResolvedValueOnce({ IsTruncated: true, NextContinuationToken: token });
  }

  expect(await rejection(storage().removeAll('logos/test-student/'))).toMatchObject({
    message: 'Storage listing did not provide the next page',
  });
  expect(send).toHaveBeenCalledTimes(3);
});

test('bulk storage cleanup follows valid pages and rejects keys outside its requested prefix', async () => {
  send.mockClear();
  const prefix = 'logos/test-student/';
  send.mockResolvedValueOnce({
    Contents: [{ Key: `${prefix}first.png` }],
    IsTruncated: true,
    NextContinuationToken: 'next-page',
  });
  send.mockResolvedValueOnce({});
  send.mockResolvedValueOnce({ Contents: [{ Key: 'logos/another-student/other.png' }] });

  const failure = await rejection(storage().removeAll(prefix));
  expect(failure).toMatchObject({
    message: 'Storage listing returned an object outside the requested prefix',
  });
  expect(send.mock.calls).toHaveLength(3);
  expect(send.mock.calls[2]?.[0].input).toMatchObject({
    Prefix: prefix,
    ContinuationToken: 'next-page',
  });
});
