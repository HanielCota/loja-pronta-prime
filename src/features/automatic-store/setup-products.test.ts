import { describe, expect, test } from 'bun:test';
import { buildSetupProducts } from './setup-products';

describe('buildSetupProducts', () => {
  test('uses the supplier title, description and suggested price', () => {
    const products = buildSetupProducts(
      [{ id: 'p1', title: 'Copo antigo' }],
      [
        {
          id: 'p1',
          title: 'Copo térmico',
          description: 'Mantém gelado',
          suggestedPriceCents: 4990,
        },
      ],
    );

    expect(products).toEqual([
      { productId: 'p1', title: 'Copo térmico', description: 'Mantém gelado', priceCents: 4990 },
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
        { id: 'p1', title: 'A', suggestedPriceCents: null },
        { id: 'p2', title: 'B', suggestedPriceCents: 0 },
        { id: 'p4', title: 'D', suggestedPriceCents: 1990 },
      ],
    );

    expect(products.map((product) => product.productId)).toEqual(['p4']);
  });

  test('falls back to the title when the description is empty and cuts long titles', () => {
    const [product] = buildSetupProducts(
      [{ id: 'p1', title: 'x' }],
      [{ id: 'p1', title: 'T'.repeat(80), description: '  ', suggestedPriceCents: 100 }],
    );

    expect(product?.title).toHaveLength(60);
    expect(product?.description).toBe('T'.repeat(80));
  });
});
