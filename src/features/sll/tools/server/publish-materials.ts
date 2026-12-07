import { readFile } from 'node:fs/promises';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { storage, type Storage } from '@/server/storage';
import { openStorageStream } from '@/server/storage/open-stream';
import { REQUEST_TIMEOUT_MS } from '@/server/storage/timeouts';
import { validateDownloadFile } from '@/features/admin/media-validation';
import { TOOL_MATERIALS } from '../catalog';

type ToolMaterial = (typeof TOOL_MATERIALS)[number];

class ToolMaterialIntegrityError extends Error {
  override name = 'ToolMaterialIntegrityError';
}

async function verifyStoredMaterial(bucket: Storage, material: ToolMaterial, bytes: Buffer) {
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const current = await openStorageStream(bucket, material.storageKey, {
    signal,
    deadline: signal,
  });
  if (!current) {
    return false;
  }

  const mismatch = () =>
    new ToolMaterialIntegrityError(
      `Stored SLL material does not match the release: ${material.fileName}`,
    );
  const reader = current.body.getReader();
  const cancel = () => void reader.cancel().catch(() => {});
  signal.addEventListener('abort', cancel, { once: true });

  try {
    signal.throwIfAborted();
    if (current.length !== undefined && current.length !== bytes.byteLength) {
      throw mismatch();
    }

    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) {
        break;
      }

      const end = received + value.byteLength;
      if (
        end > bytes.byteLength ||
        bytes.compare(value, 0, value.byteLength, received, end) !== 0
      ) {
        throw mismatch();
      }

      received = end;
    }

    if (received !== bytes.byteLength) {
      throw mismatch();
    }

    return true;
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}

/** Verify or install bundled materials while coordinating startup processes on the same database. */
export async function publishToolMaterials(pool: Pool) {
  const client = await pool.connect();
  try {
    await drizzle(client).transaction(async (tx) => {
      await tx.execute(sql`set local lock_timeout = '30s'`);
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended('sll-tool-materials', 0))`,
      );

      const bucket = storage();
      for (const material of TOOL_MATERIALS) {
        const bytes = await readFile(`data/sll/tools/${material.fileName}`);
        if (!validateDownloadFile(material.fileName, bytes)) {
          throw new ToolMaterialIntegrityError(
            `Invalid bundled SLL material: ${material.fileName}`,
          );
        }

        if (await verifyStoredMaterial(bucket, material, bytes)) {
          continue;
        }

        await bucket.put(material.storageKey, bytes, material.contentType);
        if (!(await verifyStoredMaterial(bucket, material, bytes))) {
          throw new ToolMaterialIntegrityError(
            `Uploaded SLL material is missing: ${material.fileName}`,
          );
        }
      }
    });
  } finally {
    client.release();
  }
}
