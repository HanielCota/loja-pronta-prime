import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { allowedRemoteUrl, isPublicAddress } from '../remote-address';

export async function downloadPublicFile(
  value: string,
  hosts: string[],
  limit: number,
  token?: string,
) {
  const url = allowedRemoteUrl(value, hosts);
  const addresses = await lookup(url.hostname, { all: true });
  const [pinned] = addresses;
  if (!pinned || addresses.some((row) => !isPublicAddress(row.address))) {
    throw new Error('Remote destination is not allowed.');
  }

  return new Promise<{ bytes: Buffer; contentType: string }>((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'GET',
        headers: { Accept: '*/*', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        // Use a fresh socket and keep Node in single-address lookup mode for the validated IP.
        agent: false,
        family: pinned.family,
        lookup: (_hostname, _options, callback) => callback(null, pinned.address, pinned.family),
      },
      (response) => {
        response.once('error', () => reject(new Error('Remote file response was interrupted.')));
        if (
          response.statusCode !== 200 ||
          Number(response.headers['content-length'] ?? 0) > limit
        ) {
          response.destroy();
          reject(new Error('Remote file is unavailable.'));
          return;
        }

        let size = 0;
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > limit) {
            reject(new Error('Remote file exceeds the size limit.'));
            req.destroy();
            return;
          }

          chunks.push(chunk);
        });
        response.once('end', () =>
          resolve({
            bytes: Buffer.concat(chunks),
            contentType: String(response.headers['content-type'] ?? ''),
          }),
        );
      },
    );
    const timer = setTimeout(() => {
      reject(new Error('Remote file download timed out.'));
      req.destroy();
    }, 20_000);
    req.once('close', () => clearTimeout(timer));
    req.once('error', () => reject(new Error('Remote file download failed.')));
    req.end();
  });
}
