/** Replace one journey video and optionally its WebVTT captions. */
import { open } from 'node:fs/promises';
import { CAPTIONS_MAX_BYTES, isVideoSlot, VIDEO_MAX_BYTES, VIDEOS } from '@/config/videos';
import { saveVideo } from '@/features/videos/server/videos';
import { db } from '@/server/db';

async function readLocalFile(path: string, limit: number): Promise<Buffer> {
  const file = await open(path, 'r');
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > limit) {
      throw new Error('Expected a regular file within the size limit.');
    }

    const bytes = Buffer.allocUnsafe(info.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset);
      if (bytesRead === 0) {
        throw new Error('The file changed during the read.');
      }

      offset += bytesRead;
    }

    const extra = Buffer.alloc(1);
    if ((await file.read(extra, 0, 1)).bytesRead > 0) {
      throw new Error('The file changed during the read.');
    }

    return bytes;
  } finally {
    await file.close();
  }
}

async function main() {
  const [slot, file, captions] = process.argv.slice(2);
  if (!slot || !file || !isVideoSlot(slot)) {
    console.error(
      'Usage: bun run dev:video <slot> <file.mp4 | file.webm> [captions.vtt]',
      Object.keys(VIDEOS).join(', '),
    );
    process.exitCode = 1;
    return;
  }

  const text = captions
    ? new TextDecoder('utf-8', { fatal: true }).decode(
        await readLocalFile(captions, CAPTIONS_MAX_BYTES + 3),
      )
    : undefined;
  const saved = await saveVideo(slot, await readLocalFile(file, VIDEO_MAX_BYTES), text);
  if (!saved.ok) {
    console.error(saved.error);
    process.exitCode = 1;
    return;
  }

  console.info('Video updated.', { slot, replacedCaptions: captions !== undefined });
}

try {
  await main();
} catch (error) {
  console.error('[video] Publication failed.', {
    errorKind: error instanceof Error ? error.name : typeof error,
    fileErrorCode:
      error instanceof Error && 'code' in error && typeof error.code === 'string'
        ? error.code
        : undefined,
  });
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
