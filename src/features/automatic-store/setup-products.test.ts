import { describe, expect, test } from 'bun:test';
import { buildSetupProducts, type SupplierChoice } from './setup-products';

const allowed = { variationsAllowed: true };
const longText = 'Mantém a bebida gelada por horas';

function choice(id: string, extra: Partial<SupplierChoice> = {}): SupplierChoice {
  return {
    requestedId: id,
    id,
    title: `Produto ${id} completo`,
    description: longText,
    suggestedPriceCents: 1990,
    ...extra,
  };
}

describe('buildSetupProducts', () => {
  test('uses the supplier title, description and suggested price', () => {
    const products = buildSetupProducts(
      [{ id: 'p1', title: 'Copo antigo' }],
      [choice('p1', { title: 'Copo térmico inox', suggestedPriceCents: 4990 })],
      allowed,
    );

    expect(products).toEqual([
      { productId: 'p1', title: 'Copo térmico inox', description: longText, priceCents: 4990 },
    ]);
  });

  test('sends the current product ID when the template keeps an old one', () => {
    const products = buildSetupProducts(
      [
        { id: 'old-a', title: 'A' },
        { id: 'old-b', title: 'B' },
      ],
      [
        choice('model', { requestedId: 'old-a' }),
        // A second old combination of the same product: sent once.
        choice('model', { requestedId: 'old-b' }),
      ],
      allowed,
    );

    expect(products.map((product) => product.productId)).toEqual(['model']);
  });

  test('leaves out products with variations while grouped publishing is off', () => {
    const choices = [choice('p1', { hasVariations: true }), choice('p2')];
    const template = [
      { id: 'p1', title: 'A' },
      { id: 'p2', title: 'B' },
    ];

    expect(
      buildSetupProducts(template, choices, { variationsAllowed: false }).map((p) => p.productId),
    ).toEqual(['p2']);
    expect(buildSetupProducts(template, choices, allowed).map((p) => p.productId)).toEqual([
      'p1',
      'p2',
    ]);
  });

  test('leaves out products without a price or missing from the supplier', () => {
    const products = buildSetupProducts(
      [
        { id: 'p1', title: 'A' },
        { id: 'p2', title: 'B' },
        { id: 'p3', title: 'C' },
        { id: 'p4', title: 'D' },
      ],
      [
        choice('p1', { suggestedPriceCents: null }),
        choice('p2', { suggestedPriceCents: 0 }),
        choice('p4'),
      ],
      allowed,
    );

    expect(products.map((product) => product.productId)).toEqual(['p4']);
  });

  test('cuts long titles and falls back to the title for an empty description', () => {
    const [product] = buildSetupProducts(
      [{ id: 'p1', title: 'x' }],
      [choice('p1', { title: 'T'.repeat(80), description: '  ' })],
      allowed,
    );

    expect(product?.title).toHaveLength(60);
    expect(product?.description).toBe('T'.repeat(60));
  });

  test('joins title and description when each is too short alone', () => {
    const [product] = buildSetupProducts(
      [{ id: 'p1', title: 'x' }],
      [choice('p1', { title: 'Copo térmico', description: 'Inox 500ml' })],
      allowed,
    );

    expect(product?.description).toBe('Copo térmico. Inox 500ml');
  });

  test('takes emojis out of the description', () => {
    const [product] = buildSetupProducts(
      [{ id: 'p1', title: 'x' }],
      [choice('p1', { title: 'Copo térmico 🔥', description: '✨ Mantém a bebida gelada' })],
      allowed,
    );

    expect(product?.title).toBe('Copo térmico 🔥');
    expect(product?.description).toBe('Mantém a bebida gelada');
  });

  test('leaves out products the store setup would refuse', () => {
    const products = buildSetupProducts(
      [
        { id: 'p1', title: 'x' },
        { id: 'p2', title: 'x' },
      ],
      [choice('p1', { title: 'Copo' }), choice('p2', { title: 'Copo térmico', description: '' })],
      allowed,
    );

    expect(products).toEqual([]);
  });
});
