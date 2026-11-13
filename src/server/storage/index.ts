import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { env } from '@/config/env';
import { CONNECTION_TIMEOUT_MS, REQUEST_TIMEOUT_MS, uploadTimeoutMs } from './timeouts';

/**
 * Store application files in an S3-compatible bucket. Callers pass server-generated keys such as
 * `logos/<student>/<id>.png`.
 */
export type Storage = {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  /** Return the file or `null` if it is missing. */
  get(key: string): Promise<Uint8Array | null>;
  /**
   * Stream the whole file or the range requested by the browser for seeking. Return `null`
   * if the object is missing. A signal can abort the request before the response opens.
   */
  stream(key: string, range?: string, signal?: AbortSignal): Promise<StoredStream | null>;
  /** Delete a file. Missing objects count as success. */
  remove(key: string): Promise<void>;
  /** Delete up to 1,000 distinct keys and return the keys the provider could not delete. */
  removeMany(keys: readonly string[], signal?: AbortSignal): Promise<ReadonlySet<string>>;
  /** Delete objects beneath a specific prefix, such as `logos/<student>/`. */
  removeAll(prefix: string): Promise<void>;
  /** Verify access with the configured credentials and throw on failure. */
  check(signal?: AbortSignal): Promise<void>;
};

export type StoredStream = {
  body: ReadableStream<Uint8Array>;
  /**
   * Length of this segment in bytes. Omit it when the provider does not report a length so the
   * HTTP response does not announce an empty body.
   */
  length: number | undefined;
  /** The range for a partial response, for example `bytes 0-999/5000`. */
  contentRange: string | undefined;
  contentType: string | undefined;
};

/** Allow simple relative keys and reject parent traversal. */
const KEY = /^(?!\/)(?!.*\.\.)[\w./-]{1,200}$/;

function assertKey(key: string) {
  if (!KEY.test(key)) {
    throw new Error('Invalid storage object key');
  }
}

function s3Storage(): Storage {
  const Bucket = env.S3_BUCKET;
  const client = new S3Client({
    region: env.S3_REGION,
    ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}),
    forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true',
    credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
    // Bound the time until the response starts. Uploads get a size-dependent timeout.
    requestHandler: {
      connectionTimeout: CONNECTION_TIMEOUT_MS,
      requestTimeout: REQUEST_TIMEOUT_MS,
      throwOnRequestTimeout: true,
    },
  });
  async function removeMany(keys: readonly string[], signal?: AbortSignal) {
    if (keys.length > 1000) {
      throw new RangeError('A storage delete batch supports up to 1,000 keys');
    }

    const requested = new Set(keys);
    for (const key of requested) {
      assertKey(key);
    }

    const failed = new Set<string>();
    if (requested.size === 0) {
      return failed;
    }

    const result = await client.send(
      new DeleteObjectsCommand({
        Bucket,
        Delete: { Objects: Array.from(requested, (Key) => ({ Key })), Quiet: true },
      }),
      signal ? { abortSignal: signal } : undefined,
    );
    for (const error of result.Errors ?? []) {
      if (!error.Key || !requested.has(error.Key)) {
        throw new Error('Storage returned an unidentified deletion failure');
      }

      if (error.Code !== 'NoSuchKey') {
        failed.add(error.Key);
      }
    }

    return failed;
  }

  return {
    async put(key, body, contentType) {
      assertKey(key);
      await client.send(
        new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: contentType }),
        // The provider can wait for the entire upload before responding.
        { requestTimeout: uploadTimeoutMs(body.byteLength) },
      );
    },
    async get(key) {
      assertKey(key);
      try {
        const object = await client.send(new GetObjectCommand({ Bucket, Key: key }));
        return object.Body ? await object.Body.transformToByteArray() : null;
      } catch (error) {
        if (error instanceof NoSuchKey) return null;
        throw error;
      }
    },
    async stream(key, range, signal) {
      assertKey(key);
      try {
        const object = await client.send(
          new GetObjectCommand({ Bucket, Key: key, ...(range ? { Range: range } : {}) }),
          signal ? { abortSignal: signal } : undefined,
        );
        if (!object.Body) return null;
        return {
          body: object.Body.transformToWebStream(),
          length: object.ContentLength,
          contentRange: object.ContentRange,
          contentType: object.ContentType,
        };
      } catch (error) {
        if (error instanceof NoSuchKey) return null;
        throw error;
      }
    },
    async remove(key) {
      assertKey(key);
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },
    removeMany,
    async check(signal) {
      await client.send(
        new HeadBucketCommand({ Bucket }),
        signal ? { abortSignal: signal } : undefined,
      );
    },
    async removeAll(prefix) {
      // Require a nested directory prefix to keep the deletion scoped.
      assertKey(prefix);
      if (!prefix.endsWith('/') || prefix.split('/').length < 3) {
        throw new Error('Invalid storage object prefix');
      }

      let ContinuationToken: string | undefined;
      const seenTokens = new Set<string>();
      do {
        const page = await client.send(
          new ListObjectsV2Command({ Bucket, Prefix: prefix, ContinuationToken }),
        );
        const next = page.IsTruncated ? page.NextContinuationToken : undefined;
        if (page.IsTruncated && (!next || seenTokens.has(next))) {
          throw new Error('Storage listing did not provide the next page');
        }

        if (next) {
          seenTokens.add(next);
        }

        const keys: string[] = [];
        for (const { Key: key } of page.Contents ?? []) {
          if (!key?.startsWith(prefix)) {
            throw new Error('Storage listing returned an object outside the requested prefix');
          }

          keys.push(key);
        }

        const failed = await removeMany(keys);
        if (failed.size > 0) {
          throw new Error(`Storage could not delete ${failed.size} object(s)`);
        }

        ContinuationToken = next;
      } while (ContinuationToken);
    },
  };
}

let instance: Storage | undefined;

/** Reuse the configured bucket client within this process. */
export function storage(): Storage {
  instance ??= s3Storage();
  return instance;
}
