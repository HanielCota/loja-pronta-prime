import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { env } from '@/config/env';

// A derivação é fixa por processo: calcular uma vez evita refazê-la a cada aviso da Hotmart.
let encryptionKey: Buffer | undefined;

function key(): Buffer {
  // Derive a separate encryption key from the required application secret.
  encryptionKey ??= Buffer.from(
    hkdfSync('sha256', env.BETTER_AUTH_SECRET, 'loja-pronta-prime', 'hotmart-hottok-v1', 32),
  );
  return encryptionKey;
}

export function encryptHottok(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64url')).join('.');
}

export function decryptHottok(value: string): string {
  const [iv, tag, encrypted] = value.split('.');
  if (!iv || !tag || !encrypted) {
    throw new Error('Invalid stored Hotmart token.');
  }

  // Tamanho da etiqueta fixo: sem ele, uma etiqueta truncada guardada no banco ainda passaria.
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'), {
    authTagLength: 16,
  });
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/** Compara os resumos de tamanho fixo: o tempo da comparação não revela o tamanho do token. */
export function verifyHottok(received: string | null, expected: string): boolean {
  if (!received) {
    return false;
  }

  return timingSafeEqual(digest(received), digest(expected));
}
