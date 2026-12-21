'use server';

import { isFeatureEnabled } from '@/config/feature-flags';
import { runAsStudent } from '@/features/staff/server/impersonation';
import { z } from 'zod';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { eq, and, isNotNull } from 'drizzle-orm';
import sharp from 'sharp';
import { db } from '@/server/db';
import { storeBrand } from '@/server/db/schema';
import { brandPublicationEnabled } from '@/features/brand/server/publication-settings';
import { brandFingerprint } from '@/features/brand/server/fingerprint';
import { queueApprovedBrand } from '@/features/brand/server/publication';
import { requireProductAction } from '@/features/products/server/access';
import { canUseShopee, shopeeApplicationId } from '@/features/shopee/authorization';
import {
  currentShopeeMember,
  guardShopeeWrites,
  readShopeeAccess,
} from '@/features/shopee/server/connection';
import { uploadShopeeImage } from '@/features/shopee/server/resources';
import { assertAssistantAccess } from './metrics';
import { readListingAttributes } from './change-options';
import {
  queueListingChanges,
  reconcileStoreChange,
  finishClonedVariations,
  retryStoreBrand,
  retryStoreListing,
} from './store-changes';
import { readCloneOffer, newCloneTemplate } from './listing-clones';
import { mapLimited } from '@/lib/map-limited';

const CLONE_READ_CONCURRENCY = 5;

export async function sendStoreBrand(): Promise<void> {
  return runAsStudent('sendStoreBrand', async () => {
    const { userId, session } = await requireProductAction('loja-pronta');
    let saved = false;
    try {
      await queueApprovedBrand(userId, undefined, undefined, session.session.id);
      saved = true;
    } catch (error) {
      console.error('[brand] Could not prepare publication.', {
        errorKind: error instanceof Error ? error.name : typeof error,
      });
    }
    revalidatePath('/loja-pronta/produtos');
    redirect(`/loja-pronta/produtos?resultado=${saved ? 'brand-queued' : 'brand-unavailable'}`);
  });
}

export async function submitListingChanges(form: FormData): Promise<void> {
  return runAsStudent('submitListingChanges', async () => {
    const { userId, session } = await requireProductAction('sll');
    const actor = { userId, sessionId: session.session.id };
    const selected = z
      .array(z.coerce.number().int().positive().safe())
      .min(1)
      .max(50)
      .safeParse(form.getAll('itemId'));
    if (
      !selected.success ||
      new Set(selected.data).size !== selected.data.length ||
      form.get('confirmed') !== 'true'
    )
      redirect('/sll/anuncios?resultado=invalid');
    let saved = false;
    try {
      const config = await assertAssistantAccess(userId, 'sll');
      if (!isFeatureEnabled('SHOPEE_PUBLICATION_ENABLED'))
        throw new Error('Alterações indisponíveis.');
      const access = await readShopeeAccess(userId, config);
      const cloneMode = form.get('mode') === 'clone';
      const offers = new Map<number, Awaited<ReturnType<typeof readCloneOffer>>>();
      const intentId = cloneMode ? z.uuid().parse(form.get('cloneIntent')) : '';
      if (cloneMode) {
        if (!isFeatureEnabled('SHOPEE_DUPLICATION_ENABLED'))
          throw new Error('Experimentos indisponíveis.');
        const expected = new Map(
          form
            .getAll('cloneOffer')
            .map((value) =>
              z
                .tuple([z.number(), z.string().regex(/^[a-f0-9]{64}$/)])
                .parse(JSON.parse(String(value))),
            ),
        );
        // Até 5 leituras da Shopee ao mesmo tempo: 50 itens em sequência levavam de 30 a 50 s.
        // Uma oferta que mudou ainda cancela tudo antes de gravar.
        await mapLimited(selected.data, CLONE_READ_CONCURRENCY, async (itemId) => {
          const offer = await readCloneOffer(config, access, userId, itemId);
          if (expected.get(itemId) !== offer.fingerprint)
            throw new Error('A oferta mudou. Confira os valores novamente.');
          offers.set(itemId, offer);
        });
      }
      const title = z
        .string()
        .trim()
        .max(120)
        .parse(String(form.get('title') ?? ''));
      const description = z
        .string()
        .trim()
        .max(3000)
        .parse(String(form.get('description') ?? ''));
      const category = String(form.get('categoryId') ?? '');
      const categoryId = category
        ? z.coerce.number().int().positive().safe().parse(category)
        : undefined;
      const attributes = categoryId
        ? (await readListingAttributes(config, access, categoryId)).flatMap((attribute) => {
            const value = String(form.get(`attribute-${attribute.attribute_id}`) ?? '').trim();
            if (!value) {
              if (attribute.is_mandatory) throw new Error('Atributo obrigatório.');
              return [];
            }
            const allowed = attribute.attribute_value_list.find(
              (row) => String(row.value_id) === value,
            );
            if (attribute.attribute_value_list.length && !allowed)
              throw new Error('Atributo inválido.');
            return [
              {
                attribute_id: attribute.attribute_id,
                attribute_value_list: [
                  {
                    value_id: allowed?.value_id ?? 0,
                    original_value_name:
                      allowed?.original_value_name ?? z.string().max(500).parse(value),
                  },
                ],
              },
            ];
          })
        : [];
      const file = form.get('image');
      let imageId: string | undefined;
      if (file instanceof File && file.size) {
        if (file.size > 5_000_000 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
          throw new Error('Imagem inválida.');
        const image = sharp(Buffer.from(await file.arrayBuffer()), {
          limitInputPixels: 40_000_000,
        });
        // O tipo do arquivo vem do navegador: confere o formato real (e uma página só, sem GIF
        // animado ou TIFF de várias páginas) antes de mandar pra Shopee.
        const { format, pages = 1 } = await image.metadata();
        if (!format || !['png', 'jpeg', 'webp'].includes(format) || pages !== 1)
          throw new Error('Imagem inválida.');
        const bytes = await image
          .rotate()
          .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
          .flatten({ background: '#ffffff' })
          .jpeg({ quality: 88 })
          .toBuffer();
        imageId = await uploadShopeeImage(
          config,
          access,
          bytes,
          guardShopeeWrites(userId, config, access, fetch, (connection) =>
            connection.transaction(async (tx) => {
              const account = await currentShopeeMember(tx, actor, 'sll');
              return Boolean(
                account &&
                canUseShopee(config, userId, account.role) &&
                isFeatureEnabled('SHOPEE_PUBLICATION_ENABLED') &&
                (!cloneMode || isFeatureEnabled('SHOPEE_DUPLICATION_ENABLED')),
              );
            }),
          ),
        );
      }
      if (cloneMode && (!title || !categoryId || !imageId))
        throw new Error('O experimento exige novo título, categoria e imagem.');
      const requests = selected.data.map((itemId) => {
        const changes = {
          ...(title ? { item_name: title } : {}),
          ...(description ? { description } : {}),
          ...(categoryId ? { category_id: categoryId, attribute_list: attributes } : {}),
          ...(imageId ? { image: { image_id_list: [imageId] } } : {}),
        };
        const offer = offers.get(itemId);
        if (cloneMode && offer?.payload.category_id === categoryId)
          throw new Error('Escolha outra categoria para o experimento.');
        return cloneMode
          ? {
              item_id: itemId,
              sourceFingerprint: offer!.fingerprint,
              template: newCloneTemplate(offer!, changes, intentId),
            }
          : { item_id: itemId, ...changes };
      });
      const destination = {
        applicationId: shopeeApplicationId(config),
        shopId: access.shopId,
        authorizationId: access.authorizationId,
      };
      await queueListingChanges(actor, cloneMode ? 'clone' : 'edit', requests, destination);
      saved = true;
    } catch (error) {
      console.error('[assistant] Could not prepare listing changes.', {
        errorKind: error instanceof Error ? error.name : typeof error,
      });
    }
    revalidatePath('/sll/anuncios');
    redirect(`/sll/anuncios?resultado=${saved ? 'queued' : 'unavailable'}`);
  });
}

export async function checkStoreChange(form: FormData): Promise<void> {
  return runAsStudent('checkStoreChange', async () => {
    const { userId, session } = await requireProductAction('sll');
    const parsed = z.uuid().safeParse(form.get('jobId'));
    if (parsed.success) {
      try {
        await reconcileStoreChange(userId, parsed.data, undefined, session.session.id, 'listing');
      } catch (error) {
        logStoreActionFailure('check-listing', parsed.data, error);
      }
    }

    revalidatePath('/sll/anuncios');
  });
}

export async function checkBrandChange(form: FormData): Promise<void> {
  return runAsStudent('checkBrandChange', async () => {
    const { userId, session } = await requireProductAction('loja-pronta');
    const parsed = z.uuid().safeParse(form.get('jobId'));
    if (parsed.success) {
      try {
        await reconcileStoreChange(userId, parsed.data, undefined, session.session.id, 'brand');
      } catch (error) {
        logStoreActionFailure('check-brand', parsed.data, error);
      }
    }

    revalidatePath('/loja-pronta/produtos');
  });
}

export async function retryStoreChange(form: FormData): Promise<void> {
  return runAsStudent('retryStoreChange', async () => {
    const { userId, session } = await requireProductAction('sll');
    const parsed = z.uuid().safeParse(form.get('jobId'));
    if (!parsed.success) {
      return;
    }

    const retried = await retryStoreListing(userId, parsed.data, session.session.id);
    revalidatePath('/sll/anuncios');
    if (!retried) {
      redirect('/sll/anuncios?resultado=unavailable');
    }
  });
}

export async function finishStoreExperiment(form: FormData): Promise<void> {
  return runAsStudent('finishStoreExperiment', async () => {
    const { userId, session } = await requireProductAction('sll');
    const parsed = z.uuid().safeParse(form.get('jobId'));
    if (parsed.success) {
      try {
        await finishClonedVariations(userId, parsed.data, undefined, session.session.id);
      } catch (error) {
        logStoreActionFailure('activate-clone', parsed.data, error);
      }
    }

    revalidatePath('/sll/anuncios');
  });
}

export async function retryBrandPublication(form: FormData): Promise<void> {
  return runAsStudent('retryBrandPublication', async () => {
    const { userId, session } = await requireProductAction('loja-pronta');
    const parsed = z.uuid().safeParse(form.get('jobId'));
    if (!parsed.success || !brandPublicationEnabled()) return;
    if (!(await retryStoreBrand(userId, parsed.data, session.session.id))) {
      await queueApprovedBrand(userId, undefined, undefined, session.session.id).catch(
        (error: unknown) => {
          console.error('[brand] Could not prepare a new publication.', {
            errorKind: error instanceof Error ? error.name : typeof error,
          });
        },
      );
    }

    revalidatePath('/loja-pronta/produtos');
  });
}

function logStoreActionFailure(operation: string, jobId: string, error: unknown) {
  console.error('[store-change] Could not check the store change.', {
    operation,
    jobId,
    errorKind: error instanceof Error ? error.name : typeof error,
  });
}

/** Existing completed journeys may authorize publication without reopening locked editing steps. */
export async function confirmSavedBrand(form: FormData): Promise<void> {
  return runAsStudent('confirmSavedBrand', async () => {
    const { userId, session } = await requireProductAction('loja-pronta');
    const [brand] = await db.select().from(storeBrand).where(eq(storeBrand.userId, userId));
    const path = '/loja-pronta/marca/publication';
    if (
      !brand?.completedAt ||
      !brand.name ||
      !brand.logoImage ||
      !brand.description ||
      form.get('confirmed') !== 'true' ||
      form.get('fingerprint') !== brandFingerprint(brand)
    )
      redirect(`${path}?resultado=changed`);
    const { name, logoImage, description } = brand;
    const approved = await db.transaction(async (tx) => {
      if (
        !(await currentShopeeMember(tx, { userId, sessionId: session.session.id }, 'loja-pronta'))
      ) {
        return false;
      }

      const [updated] = await tx
        .update(storeBrand)
        .set({ publicationFingerprint: brandFingerprint(brand) })
        .where(
          and(
            eq(storeBrand.userId, userId),
            eq(storeBrand.name, name),
            eq(storeBrand.logoImage, logoImage),
            eq(storeBrand.description, description),
            isNotNull(storeBrand.completedAt),
          ),
        )
        .returning({ userId: storeBrand.userId });
      return Boolean(updated);
    });
    if (!approved) {
      redirect(`${path}?resultado=changed`);
    }

    revalidatePath('/loja-pronta/produtos');
    redirect('/loja-pronta/produtos?resultado=brand-approved');
  });
}
