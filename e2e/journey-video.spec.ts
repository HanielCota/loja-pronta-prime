import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { PRIVATE_MEDIA_CACHE } from '@/lib/storage-version';
import { auth } from '@/server/auth/auth';
import { storage } from '@/server/storage';
import { signIn } from './support/auth';
import { assertTestDatabase } from './support/cleanup';
import { closeDatabase, database, PASSWORD, studentEmail } from './support/students';

test.describe.configure({ mode: 'default' });

const token = randomUUID();
const email = () => studentEmail(`journey-video-${token}`);
const videoKey = `videos/test/${token}.webm`;
const captionsKey = `videos/test/${token}.vtt`;
let userId: string;
let videoSize: number;

test.beforeAll(async ({ browser }) => {
  assertTestDatabase();
  const recorder = await browser.newPage();
  let bytes: Buffer;
  try {
    const encoded = await recorder.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 32;
      canvas.height = 18;
      const context = canvas.getContext('2d')!;
      const capture = canvas.captureStream(10);
      const media = new MediaRecorder(capture, { mimeType: 'video/webm' });
      const chunks: Blob[] = [];
      const completed = new Promise<void>((resolve) => {
        media.ondataavailable = ({ data }) => chunks.push(data);
        media.onstop = () => resolve();
      });
      media.start();
      for (const shade of ['#000', '#333', '#666']) {
        context.fillStyle = shade;
        context.fillRect(0, 0, 32, 18);
        await new Promise((resolve) => setTimeout(resolve, 110));
      }

      media.stop();
      await completed;
      capture.getTracks().forEach((track) => track.stop());
      return btoa(String.fromCharCode(...new Uint8Array(await new Blob(chunks).arrayBuffer())));
    });
    bytes = Buffer.from(encoded, 'base64');
  } finally {
    await recorder.close();
  }

  videoSize = bytes.length;
  await Promise.all([
    storage().put(videoKey, bytes, 'video/webm'),
    storage().put(captionsKey, Buffer.from('WEBVTT\n\n00:00.000 --> 00:00.300\nTeste'), 'text/vtt'),
  ]);
  await database().query(
    "insert into videos (slot, key, content_type, size, captions_key) values ('orientacao', $1, 'video/webm', $2, $3), ('conta-na-shopee', $1, 'video/webm', $2, $3)",
    [videoKey, videoSize, captionsKey],
  );
  const { user } = await auth.api.createUser({
    body: {
      email: email(),
      password: PASSWORD,
      name: 'Aluna do vídeo',
      role: 'user',
      data: { emailVerified: true, mustChangePassword: false },
    },
  });
  userId = user.id;
  await database().query(
    "insert into student_products (user_id, product) values ($1, 'loja-pronta')",
    [userId],
  );
  await database().query(
    "insert into manual_product_grants (user_id, product) values ($1, 'loja-pronta')",
    [userId],
  );
  await database().query('insert into stores (user_id, phase) values ($1, 3)', [userId]);
  await database().query(
    "insert into store_onboarding (user_id, whatsapp, completed_at) values ($1, '11987654321', now())",
    [userId],
  );
});

test.afterAll(async () => {
  try {
    assertTestDatabase();
    await database().query('delete from videos where key = $1', [videoKey]);
    await Promise.all([storage().remove(videoKey), storage().remove(captionsKey)]);
  } finally {
    await closeDatabase();
  }
});

for (const mobile of [false, true]) {
  for (const theme of ['light', 'dark']) {
    test(`private journey players on ${mobile ? 'mobile' : 'desktop'} in ${theme} mode`, async ({
      page,
    }) => {
      await page.setViewportSize(
        mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      );
      await page.addInitScript((mode) => localStorage.setItem('theme', mode), theme);
      await signIn(page, email(), PASSWORD, '/loja-pronta/conversa/video');
      for (const [slot, title] of [
        ['orientacao', 'Vídeo de orientação'],
        ['conta-na-shopee', 'Como abrir sua conta de vendedora na Shopee'],
      ]) {
        if (slot === 'conta-na-shopee') {
          await page.goto('/loja-pronta/shopee');
        }

        const player = page.getByTitle(title!);
        const source = `/loja-pronta/videos/${slot}?v=access-${token}.webm`;
        const captions = `/loja-pronta/videos/${slot}?v=access-${token}.vtt&legenda=1`;
        await expect(player).toBeVisible();
        await expect(player).toHaveAttribute('src', source);
        await expect(player.locator('track')).toHaveAttribute('src', captions);
        await expect
          .poll(() => player.evaluate((video: HTMLVideoElement) => video.readyState))
          .toBeGreaterThanOrEqual(1);
        const responses = await page.evaluate(
          async ({ sourceUrl, captionsUrl }) => {
            const video = await fetch(sourceUrl, { headers: { Range: 'bytes=0-3' } });
            const track = await fetch(captionsUrl);
            return [
              video.status,
              video.headers.get('content-range'),
              video.headers.get('cache-control'),
              (await video.arrayBuffer()).byteLength,
              track.status,
              track.headers.get('cache-control'),
              (await track.text()).startsWith('WEBVTT'),
            ];
          },
          { sourceUrl: source, captionsUrl: captions },
        );
        expect(responses).toEqual([
          206,
          `bytes 0-3/${videoSize}`,
          PRIVATE_MEDIA_CACHE,
          4,
          200,
          PRIVATE_MEDIA_CACHE,
          true,
        ]);
      }

      await database().query(
        "delete from student_products where user_id = $1 and product = 'loja-pronta'",
        [userId],
      );
      try {
        const denied = await page.evaluate(async (path) => {
          const response = await fetch(path);
          return [response.status, response.headers.get('cache-control')];
        }, `/loja-pronta/videos/conta-na-shopee?v=access-${token}.webm`);
        expect(denied).toEqual([404, PRIVATE_MEDIA_CACHE]);
      } finally {
        await database().query(
          "insert into student_products (user_id, product) values ($1, 'loja-pronta')",
          [userId],
        );
      }
    });
  }
}
