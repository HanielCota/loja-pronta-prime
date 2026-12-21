'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireProductAction } from '@/features/products/server/access';
import { getSllPublishedResources } from '@/features/sll/server/catalog';
import { requireSllResourceAccess } from '@/features/sll/server/resource-access';
import { runAsStudent } from '@/features/staff/server/impersonation';
import { consumeAttempt } from '@/server/auth/rate-limit';
import {
  supplierCatalogHref,
  supplierCatalogPaths,
  supplierSelectionLimits,
  type SupplierCatalogArea,
} from '../catalog-links';
import {
  invalidSelectionHref,
  selectionContextSchema,
  selectionIntentSchema,
  type SelectionContext,
} from '../selection-context';
import { resolveSavedSupplierChoices } from '../supplier-choices';
import { SellBridgeError } from './client';
import { canCreateSellBridgeEntryLink, createSellBridgeEntryLink } from './entry-link';
import { readSupplierSelection, writeSupplierSelection } from './selection';
import { readGroupedSupplierSelections, readMemberSupplierCatalog } from './suppliers';

export type { SelectionContext };

function selectionHref(context: SelectionContext, status: string) {
  return supplierCatalogHref(
    supplierCatalogPaths[context.area],
    context.supplierPage,
    context.supplierId,
    context.productPage,
    status,
  );
}

async function requireSelectionAccess(area: SupplierCatalogArea) {
  if (area === 'sll') {
    const { session } = await requireSllResourceAccess(supplierCatalogPaths.sll);
    const resources = await getSllPublishedResources();

    if (!resources.some((resource) => resource.slug === 'sellbridge' && resource.destination)) {
      redirect('/sll/recursos');
    }

    return session.user.id;
  }

  const { userId } = await requireProductAction(area);
  return userId;
}

export async function saveSupplierSelection(
  rawContext: SelectionContext,
  rawIntent: 'choose' | 'products' | 'remove',
  formData: FormData,
) {
  return runAsStudent('saveSupplierSelection', async () => {
    // Os argumentos presos com `bind` também chegam do navegador: confere antes de usar.
    const parsedContext = selectionContextSchema.safeParse(rawContext);
    const parsedIntent = selectionIntentSchema.safeParse(rawIntent);
    if (!parsedContext.success || !parsedIntent.success) {
      redirect(invalidSelectionHref(rawContext));
    }

    const context = parsedContext.data;
    const intent = parsedIntent.data;
    const { area, supplierId, supplierPage, version } = context;
    const userId = await requireSelectionAccess(area);
    const previous = await readSupplierSelection(userId, area);
    const productIds = z
      .array(z.uuid())
      .max(supplierSelectionLimits[area])
      .safeParse(formData.getAll('product'));

    if ((previous?.version ?? 0) !== version) {
      redirect(selectionHref(context, 'changed'));
    }

    if (intent !== 'choose' && previous?.supplierId !== supplierId) {
      redirect(selectionHref(context, 'changed'));
    }

    if (!productIds.success) {
      redirect(selectionHref(context, 'limit'));
    }

    const selected = new Set(productIds.data);
    let products: NonNullable<typeof previous>['products'] = [];

    if (intent === 'remove') {
      const aliases = new Map(context.removalAliases);
      products = (previous?.products ?? []).filter(
        (product) => !selected.has(aliases.get(product.id) ?? product.id),
      );
    } else {
      if (!(await consumeAttempt('sellBridgePerUser', userId))) {
        redirect(selectionHref(context, 'busy'));
      }

      const grouped = area === 'loja-pronta';
      const previousProducts = previous?.products ?? [];
      const catalog = await readMemberSupplierCatalog({
        ...context,
        grouped,
        selectedIds: grouped && intent === 'products' ? previousProducts.map(({ id }) => id) : [],
      }).catch((error: unknown) => {
        if (error instanceof SellBridgeError) {
          redirect(selectionHref(context, 'busy'));
        }

        throw error;
      });

      if (catalog.kind !== 'products') {
        redirect(selectionHref(context, 'invalid'));
      }

      if (intent === 'choose' && previous?.supplierId === supplierId) {
        products = previous.products;
      }

      if (intent === 'products') {
        const displayed = new Set(context.pageProductIds);
        const checked = catalog.products.filter(
          (product) => displayed.has(product.id) && selected.has(product.id),
        );

        if (checked.length !== selected.size) {
          redirect(selectionHref(context, 'invalid'));
        }

        products = [
          ...resolveSavedSupplierChoices(previousProducts, catalog.selected).filter(
            (product) => !displayed.has(product.id),
          ),
          ...checked.map(({ id, title }) => ({ id, title })),
        ];
      }
    }

    if (products.length > supplierSelectionLimits[area]) {
      redirect(selectionHref(context, 'limit'));
    }

    const written = await writeSupplierSelection(
      {
        userId,
        area,
        supplierId,
        supplierPage,
        products: products.map(({ id, title }) => ({ id, title })),
      },
      version,
    );

    if (written) {
      revalidatePath(supplierCatalogPaths[area]);
    }

    redirect(selectionHref(context, written ? 'saved' : 'changed'));
  });
}

export async function continueSupplierSelection(rawContext: SelectionContext) {
  return runAsStudent('continueSupplierSelection', async () => {
    const parsedContext = selectionContextSchema.safeParse(rawContext);
    if (!parsedContext.success) {
      redirect(invalidSelectionHref(rawContext));
    }

    const context = parsedContext.data;
    const { area, supplierId, version } = context;
    const userId = await requireSelectionAccess(area);
    const selection = await readSupplierSelection(userId, area);

    if (
      selection?.version !== version ||
      selection.supplierId !== supplierId ||
      !selection.products.length
    ) {
      redirect(selectionHref(context, 'changed'));
    }

    if (!(await consumeAttempt('sellBridgeEntryPerUser', userId))) {
      redirect(selectionHref(context, 'busy'));
    }

    let productIds = selection.products.map(({ id }) => id);

    if (area === 'loja-pronta') {
      const resolved = await readGroupedSupplierSelections(supplierId, productIds).catch(
        (error: unknown) => {
          if (error instanceof SellBridgeError) {
            redirect(selectionHref(context, error.code === 'not_found' ? 'invalid' : 'busy'));
          }

          throw error;
        },
      );

      const resolvedById = new Map(
        resolved.selected.map(({ requestedId, product }) => [requestedId, product]),
      );
      const products = productIds.flatMap((id) => {
        const product = resolvedById.get(id);

        return product ? [product] : [];
      });

      if (products.length !== productIds.length) {
        redirect(selectionHref(context, 'invalid'));
      }

      if (
        !resolved.groupedShopeePublicationEnabled &&
        products.some(({ hasVariations }) => hasVariations)
      ) {
        redirect(selectionHref(context, 'variations'));
      }

      productIds = [...new Set(products.map(({ id }) => id))];
    }

    if (!(await canCreateSellBridgeEntryLink())) {
      redirect(selectionHref(context, 'pending'));
    }

    // The provider verifies that every ID still belongs to this open supplier and is active and approved.
    const destination = await createSellBridgeEntryLink({
      supplierId,
      productIds,
    }).catch((error: unknown) => {
      if (error instanceof SellBridgeError) {
        if (error.code === 'forbidden' || error.code === 'invalid_token') {
          redirect(selectionHref(context, 'pending'));
        }

        if (error.code === 'not_found' || error.status === 400 || error.status === 422) {
          redirect(selectionHref(context, 'invalid'));
        }

        redirect(selectionHref(context, 'busy'));
      }

      throw error;
    });

    redirect(destination);
  });
}
