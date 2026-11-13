const ERROR_NAME = /^[A-Za-z][A-Za-z0-9_:]{0,63}$/;
const ERROR_CODE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** Retain bounded diagnostic fields without serializing messages, queries, or provider responses. */
export function errorMetadata(error: unknown): { kind: string; code?: string; status?: number } {
  if (typeof error !== 'object' || error === null) {
    return { kind: typeof error };
  }

  const details = error as {
    name?: unknown;
    code?: unknown;
    Code?: unknown;
    status?: unknown;
    statusCode?: unknown;
    $metadata?: { httpStatusCode?: unknown };
  };
  const kind =
    typeof details.name === 'string' && ERROR_NAME.test(details.name)
      ? details.name
      : 'UnknownError';
  const candidateCode = details.code ?? details.Code;
  const code =
    typeof candidateCode === 'string' && ERROR_CODE.test(candidateCode) ? candidateCode : undefined;
  const candidateStatus = details.statusCode ?? details.$metadata?.httpStatusCode ?? details.status;
  const status =
    typeof candidateStatus === 'number' &&
    Number.isInteger(candidateStatus) &&
    candidateStatus >= 100 &&
    candidateStatus <= 599
      ? candidateStatus
      : undefined;
  return { kind, ...(code ? { code } : {}), ...(status ? { status } : {}) };
}
