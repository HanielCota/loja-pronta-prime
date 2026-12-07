import { unstable_cache } from 'next/cache';
import { inArray } from 'drizzle-orm';
import { DATABASE_CACHE_SCOPE } from '@/server/cache-context';
import { db } from '@/server/db';
import { supportContacts } from '@/server/db/schema';
import { SUPPORT_CONTACTS, type SupportPhones } from '../contacts';

export const SUPPORT_CONTACTS_TAG = 'support-contacts';

export const getSupportPhones = unstable_cache(
  async (): Promise<SupportPhones> => {
    const rows = await db
      .select({ topic: supportContacts.topic, phone: supportContacts.phone })
      .from(supportContacts)
      .where(
        inArray(
          supportContacts.topic,
          SUPPORT_CONTACTS.map(({ id }) => id),
        ),
      );
    return Object.fromEntries(
      SUPPORT_CONTACTS.map(({ id }) => [id, rows.find((row) => row.topic === id)?.phone ?? '']),
    ) as SupportPhones;
  },
  [SUPPORT_CONTACTS_TAG, DATABASE_CACHE_SCOPE],
  { tags: [SUPPORT_CONTACTS_TAG], revalidate: 60 },
);
