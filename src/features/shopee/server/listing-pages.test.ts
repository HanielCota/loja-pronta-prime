import { expect, test } from 'bun:test';
import { shopeeConfigurationSchema } from '../authorization';
import { readShopeeListingPages } from './listing-pages';

const config = shopeeConfigurationSchema.parse({
  SHOPEE_PARTNER_ID: '123',
  SHOPEE_PARTNER_KEY: 'test-key',
  SHOPEE_TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32),
  SHOPEE_ENVIRONMENT: 'live',
});
const access = { shopId: 1, accessToken: 'test-access' };

function transport(page: (offset: number) => unknown) {
  return ((input: URL) => {
    const offset = input.searchParams.get('offset');
    expect(offset).not.toBeNull();
    return Promise.resolve(Response.json({ error: '', response: page(Number(offset)) }));
  }) as typeof fetch;
}

async function listingIds(fetcher: typeof fetch) {
  const ids: number[] = [];
  for await (const page of readShopeeListingPages(config, access, 'NORMAL', fetcher)) {
    ids.push(...page);
  }

  return ids;
}

test('counts each ID once and accepts a fully covered traversal', async () => {
  const offsets: number[] = [];
  const ids = await listingIds(
    transport((offset) => {
      offsets.push(offset);
      if (offset === 0) {
        return {
          item: [{ item_id: 7 }, { item_id: 7 }],
          has_next_page: true,
          next_offset: 4,
          total_count: 2,
        };
      }

      return { item: [{ item_id: 7 }, { item_id: 8 }], has_next_page: false };
    }),
  );
  expect(offsets).toEqual([0, 4]);
  expect(ids).toEqual([7, 8]);
});

test('rejects a repeated or backward cursor before yielding the page', async () => {
  for (const next of [1, 0]) {
    const offsets: number[] = [];
    await expect(
      listingIds(
        transport((offset) => {
          offsets.push(offset);
          return {
            item: [{ item_id: 7 }],
            has_next_page: true,
            next_offset: offset === 0 ? 1 : next,
          };
        }),
      ),
    ).rejects.toMatchObject({ reason: 'response' });
    expect(offsets).toEqual([0, 1]);
  }
});

test('does not accept a terminal page below an earlier advertised total', async () => {
  await expect(
    listingIds(
      transport((offset) => ({
        item: [{ item_id: 7 }],
        has_next_page: offset === 0,
        next_offset: offset === 0 ? 1 : 0,
        total_count: offset === 0 ? 2 : 1,
      })),
    ),
  ).rejects.toMatchObject({ reason: 'response' });
});

test('accepts a terminal page at the limit and rejects a traversal that still has more pages', async () => {
  for (const hasMore of [false, true]) {
    let calls = 0;
    const result = listingIds(
      transport((offset) => {
        calls++;
        return {
          item: [{ item_id: offset + 1 }],
          has_next_page: hasMore || offset < 99,
          next_offset: offset + 1,
        };
      }),
    );
    if (hasMore) {
      await expect(result).rejects.toMatchObject({ reason: 'response' });
    } else {
      expect(await result).toHaveLength(100);
    }

    expect(calls).toBe(100);
  }
});
