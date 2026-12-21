import { describe, expect, test } from 'bun:test';
import {
  invalidSelectionHref,
  selectionContextSchema,
  selectionIntentSchema,
} from './selection-context';

const supplierId = '0190f6a2-7c3e-7a10-8f00-000000000001';
const productId = '0190f6a2-7c3e-7a10-8f00-000000000002';
const valid = {
  area: 'loja-pronta',
  supplierId,
  supplierPage: 1,
  productPage: 2,
  version: 0,
} as const;

describe('contexto da seleção de fornecedor', () => {
  test('aceita o contexto que a página monta', () => {
    expect(selectionContextSchema.safeParse(valid).success).toBe(true);
    expect(
      selectionContextSchema.safeParse({
        ...valid,
        pageProductIds: [productId],
        removalAliases: [[productId, supplierId]],
      }).success,
    ).toBe(true);
  });

  test('recusa área, IDs, páginas e versão fora do formato', () => {
    for (const changed of [
      { area: 'admin' },
      { supplierId: '../../outro' },
      { supplierPage: 0 },
      { productPage: 1.5 },
      { productPage: 10_001 },
      { version: -1 },
      { pageProductIds: ['nao-e-uuid'] },
      { removalAliases: [[productId]] },
      { pageProductIds: Array.from({ length: 101 }, () => productId) },
      { extra: true },
    ]) {
      expect(selectionContextSchema.safeParse({ ...valid, ...changed }).success).toBe(false);
    }
    expect(selectionContextSchema.safeParse(null).success).toBe(false);
  });

  test('só as três intenções do formulário', () => {
    expect(selectionIntentSchema.safeParse('remove').success).toBe(true);
    expect(selectionIntentSchema.safeParse('delete').success).toBe(false);
  });

  test('pedido inválido volta ao catálogo da área com o aviso de revisar', () => {
    expect(invalidSelectionHref({ area: 'sll' })).toBe(
      '/sll/recursos/fornecedores?selecao=invalid',
    );
    expect(invalidSelectionHref({ area: 'loja-pronta', supplierId: 'x' })).toBe(
      '/loja-pronta/fornecedores?selecao=invalid',
    );
    expect(invalidSelectionHref('lixo')).toBe('/loja-pronta/fornecedores?selecao=invalid');
  });
});
