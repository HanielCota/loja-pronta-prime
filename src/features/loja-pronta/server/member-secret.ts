import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { env } from '@/config/env';

let encryptionKey: Buffer | undefined;

function key(): Buffer {
  encryptionKey ??= Buffer.from(
    hkdfSync(
      'sha256',
      env.BETTER_AUTH_SECRET,
      'loja-pronta-prime',
      'assisted-delivery-member-v1',
      32,
    ),
  );
  return encryptionKey;
}

/** Bind the ciphertext to the account and shop without changing existing ciphertexts. */
function owner(userId: string, shopId: string) {
  return Buffer.from(`assisted-delivery:${userId}:${shopId}`);
}

export function encryptMemberPassword(value: string, userId: string, shopId: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(owner(userId, shopId));
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64url')).join('.');
}

export function decryptMemberPassword(value: string, userId: string, shopId: string): string {
  const [iv, tag, encrypted, extra] = value.split('.', 4);
  if (
    !iv ||
    !tag ||
    !encrypted ||
    extra !== undefined ||
    !/^[A-Za-z0-9_-]{16}$/.test(iv) ||
    !/^[A-Za-z0-9_-]{22}$/.test(tag) ||
    !/^[A-Za-z0-9_-]{1,256}$/.test(encrypted)
  ) {
    throw new Error('Invalid encrypted member password');
  }

  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'), {
    authTagLength: 16,
  });
  decipher.setAAD(owner(userId, shopId));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}
