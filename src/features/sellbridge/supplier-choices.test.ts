import { expect, test } from 'bun:test';
import { resolveSavedSupplierChoices } from './supplier-choices';

test('counts old selections of the same model once and keeps unrecognized products removable', () => {
  const pink = { id: 'pink', title: 'Bolsa rosa' };
  const black = { id: 'black', title: 'Bolsa preta' };
  const old = { id: 'old', title: 'Produto indisponível' };
  const bag = { id: 'bag', title: 'Bolsa', hasVariations: true };

  expect(
    resolveSavedSupplierChoices(
      [pink, black, old],
      [
        { requestedId: pink.id, product: bag },
        { requestedId: black.id, product: bag },
      ],
    ),
  ).toEqual([bag, old]);
});
