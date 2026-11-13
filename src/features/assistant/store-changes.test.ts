import { expect, test } from 'bun:test';
import { changeMatches, listingChangeSchema } from './store-changes';

test('confere o conteúdo efetivo antes de conciliar uma resposta perdida', () => {
  expect(
    changeMatches(
      { item_name: 'Novo', description: 'Descrição' },
      { item_id: 12, item_name: 'Novo' },
    ),
  ).toBe(true);
  expect(changeMatches({ item_name: 'Antigo' }, { item_id: 12, item_name: 'Novo' })).toBe(false);
  expect(
    changeMatches(
      { image: { image_id_list: ['one'] } },
      { item_id: 12, image: { image_id_list: ['two'] } },
    ),
  ).toBe(false);
});
test('não cria uma escrita vazia ou permite mudar preço por um campo não previsto', () => {
  expect(listingChangeSchema.safeParse({ item_id: 1 }).success).toBe(false);
  expect(listingChangeSchema.safeParse({ item_id: 1, price: 999 }).success).toBe(false);
});

test('listing confirmation compares attribute fields independently of JSON key order', () => {
  const expected = {
    item_id: 12,
    category_id: 10,
    attribute_list: [
      { attribute_value_list: [{ original_value_name: 'Cotton', value_id: 1 }], attribute_id: 2 },
    ],
  };
  const actual = {
    category_id: 10,
    attribute_list: [
      {
        attribute_id: 2,
        attribute_value_list: [
          { value_id: 1, original_value_name: 'Cotton', display_name: 'Cotton' },
        ],
      },
    ],
  };
  expect(changeMatches(actual, expected)).toBe(true);
  expect(changeMatches({ ...actual, attribute_list: null }, expected)).toBe(false);
});
