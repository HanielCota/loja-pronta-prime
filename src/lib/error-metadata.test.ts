import { expect, test } from 'bun:test';
import { errorMetadata } from './error-metadata';

test('keeps provider error codes and status without inspecting the message or cause', () => {
  const error = Object.assign(new Error('Could not save private-bucket/path'), {
    name: 'S3ServiceException',
    Code: 'AccessDenied',
    $metadata: { httpStatusCode: 403, requestId: 'request-id' },
    cause: new Error('private-provider-response'),
  });
  expect(errorMetadata(error)).toEqual({
    kind: 'S3ServiceException',
    code: 'AccessDenied',
    status: 403,
  });
});

test('drops free-form fields and invalid status values', () => {
  for (const statusCode of [NaN, Infinity, 0, 400.5, 600, '500']) {
    expect(
      errorMetadata({ name: 'Error from https://example.invalid', code: 'x\nprivate', statusCode }),
    ).toEqual({ kind: 'UnknownError' });
  }
});
