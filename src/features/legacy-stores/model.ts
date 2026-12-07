import { z } from 'zod';

// Keep the original field names and values so every imported record remains traceable.
const customer = z
  .object({
    id: z.guid(),
    nome: z.string().nullable(),
    email: z.string(),
    telefone: z.string().nullable(),
  })
  .passthrough();
const store = z
  .object({
    id: z.guid(),
    cliente_id: z.guid(),
    nome: z.string().nullable(),
    descricao: z.string().nullable(),
    shopee_shop_id: z.string().nullable(),
    shopee_nome: z.string().nullable(),
    loja_shopee_vinculada_id: z.guid().nullable(),
    situacao_entrega: z.string().nullable(),
    pendencias: z.array(z.string()).nullable(),
  })
  .passthrough();
const product = z
  .object({
    id: z.guid(),
    loja_id: z.guid(),
    titulo: z.string().nullable(),
    descricao: z.string().nullable(),
    preco_final: z.number().finite(),
    shopee_item_id: z.string().nullable(),
    situacao_publicacao: z.string().nullable(),
    situacao_anuncio_shopee: z.string().nullable(),
  })
  .passthrough();
const purchase = z
  .object({
    transacao_id: z.string().min(1),
    cliente_id: z.guid().nullable(),
    loja_id: z.guid().nullable(),
  })
  .passthrough();

export type LegacyCustomer = z.infer<typeof customer>;
export type LegacyStore = z.infer<typeof store>;
export type LegacyProduct = z.infer<typeof product>;
export type LegacyPurchase = z.infer<typeof purchase>;

export const legacySnapshotSchema = z.object({
  customers: z.array(customer),
  stores: z.array(store),
  products: z.array(product),
  purchases: z.array(purchase),
});
export type LegacySnapshot = z.infer<typeof legacySnapshotSchema>;

export function normalizeLegacyEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function validateLegacySnapshot(input: unknown): LegacySnapshot {
  const snapshot = legacySnapshotSchema.parse(input);
  const customers = new Set(snapshot.customers.map(({ id }) => id.toLowerCase()));
  const stores = new Map(
    snapshot.stores.map(({ id, cliente_id }) => [id.toLowerCase(), cliente_id.toLowerCase()]),
  );
  const emails = new Set<string>();
  if (
    customers.size !== snapshot.customers.length ||
    stores.size !== snapshot.stores.length ||
    new Set(snapshot.products.map(({ id }) => id.toLowerCase())).size !==
      snapshot.products.length ||
    new Set(snapshot.purchases.map(({ transacao_id }) => transacao_id)).size !==
      snapshot.purchases.length
  ) {
    throw new Error('Duplicate legacy record identifier.');
  }

  for (const row of snapshot.customers) {
    const email = normalizeLegacyEmail(row.email);
    if (!z.email().safeParse(email).success || emails.has(email)) {
      throw new Error('Invalid or duplicate legacy email.');
    }

    emails.add(email);
  }

  const referenced = new Set(stores.values());
  for (const row of snapshot.stores) {
    const owner = row.cliente_id.toLowerCase();
    if (!customers.has(owner)) {
      throw new Error('Legacy store owner is missing.');
    }

    const linkedStore = row.loja_shopee_vinculada_id?.toLowerCase();
    if (linkedStore && stores.get(linkedStore) !== owner) {
      throw new Error('Linked legacy store has a different or missing owner.');
    }
  }

  for (const row of snapshot.products) {
    if (!stores.has(row.loja_id.toLowerCase())) {
      throw new Error('Legacy product store is missing.');
    }
  }

  for (const row of snapshot.purchases) {
    const owner = row.cliente_id?.toLowerCase();
    if (owner && !customers.has(owner)) {
      throw new Error('Legacy purchase customer is missing.');
    }

    if (owner) {
      referenced.add(owner);
    }

    const storeOwner = row.loja_id ? stores.get(row.loja_id.toLowerCase()) : undefined;
    if (row.loja_id && (!storeOwner || (owner && storeOwner !== owner))) {
      throw new Error('Legacy purchase store owner does not match.');
    }
  }

  if (referenced.size !== customers.size) {
    throw new Error('Legacy customer has no store or purchase reference.');
  }

  return snapshot;
}

export function legacyDeliveryLabel(status: string | null): string {
  return (
    (
      {
        entrega_registrada: 'Entrega registrada',
        entrega_parcial_registrada: 'Entrega parcial registrada',
        sem_entrega_registrada: 'Sem entrega registrada',
      } as Record<string, string>
    )[status ?? ''] ?? 'Situação da entrega não informada'
  );
}

export function legacyShopUrl(shopId: string | null): string | null {
  return shopId && /^\d{1,20}$/.test(shopId) ? `https://shopee.com.br/shop/${shopId}` : null;
}

export function legacyPublicationLabel(status: string | null): string {
  return (
    (
      {
        publicado: 'Publicado',
        nao_publicado: 'Não publicado',
        requer_conferencia: 'Precisa de conferência',
        publicacao_em_andamento: 'Publicação em andamento',
      } as Record<string, string>
    )[status ?? ''] ?? 'Não informado'
  );
}

export function legacyListingLabel(status: string | null): string {
  return (
    (
      {
        NORMAL: 'Ativo',
        REVIEWING: 'Em análise',
        SELLER_DELETE: 'Excluído pela vendedora',
        UNLIST: 'Oculto',
        SHOPEE_DELETE: 'Excluído pela Shopee',
        BANNED: 'Bloqueado',
      } as Record<string, string>
    )[status ?? ''] ?? 'Não informado'
  );
}

export function legacyPendingLabel(code: string): string {
  return (
    (
      {
        confirmacao_de_entrega_nao_identificada: 'Não foi encontrada uma confirmação de entrega.',
        produtos_nao_identificados: 'Não foram encontrados produtos nos registros salvos.',
        vinculo_shopee_nao_identificado: 'Não foi encontrada uma ligação com a loja na Shopee.',
        produtos_sem_publicacao: 'Alguns produtos estão sem publicação registrada.',
        publicacao_requer_conferencia: 'A publicação dos produtos precisa de conferência.',
        vinculo_shopee_requer_conferencia: 'A ligação com a loja na Shopee precisa de conferência.',
        vinculo_transacao_requer_conferencia:
          'A ligação com a referência da compra precisa de conferência.',
      } as Record<string, string>
    )[code] ?? 'Uma pendência salva precisa de conferência.'
  );
}

export function legacyProductUrl(shopId: string | null, itemId: string | null): string | null {
  return legacyShopUrl(shopId) && itemId && /^\d{1,20}$/.test(itemId)
    ? `https://shopee.com.br/product/${shopId}/${itemId}`
    : null;
}
