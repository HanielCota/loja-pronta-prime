import { open } from 'node:fs/promises';

/** Lê no máximo um byte além do limite, mesmo se o arquivo crescer depois de aberto. */
export async function readSalesFile(filename: string, limit: number): Promise<Buffer> {
  const file = await open(filename, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > limit) {
      throw new Error('Invalid sales input file or size.');
    }

    const bytes = Buffer.allocUnsafe(stat.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await file.read(bytes, length, bytes.length - length, length);
      if (bytesRead === 0) {
        break;
      }

      length += bytesRead;
    }

    if (length !== stat.size) {
      throw new Error('Sales input changed while being read.');
    }

    return bytes.subarray(0, length);
  } finally {
    await file.close();
  }
}
