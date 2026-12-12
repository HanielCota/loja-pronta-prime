import { describe, expect, test } from 'bun:test';
import {
  groupPickerProducts,
  splitVariantTitle,
  variantLabel,
  wholeGroupsOnPage,
} from './template-product-groups';

const item = (id: string, title: string, extra: { hasVariations?: boolean } = {}) => ({
  id,
  title,
  costCents: 2786,
  stock: 10,
  ...extra,
});

describe('splitVariantTitle', () => {
  test('separates colour and numeric size', () => {
    expect(splitVariantTitle('CHINELO KN SLIN - AZUL 38/39')).toEqual({
      base: 'CHINELO KN SLIN',
      color: 'AZUL',
      size: '38/39',
    });
    expect(splitVariantTitle('TENIS SPORT UNISSEX ESP - CINZA CLARO 44')).toEqual({
      base: 'TENIS SPORT UNISSEX ESP',
      color: 'CINZA CLARO',
      size: '44',
    });
  });

  test('keeps a colour-only suffix whole', () => {
    expect(splitVariantTitle('BOLSINHA INFANTIL FEMININA - ROSA BEBÊ')).toEqual({
      base: 'BOLSINHA INFANTIL FEMININA',
      color: 'ROSA BEBÊ',
      size: null,
    });
    expect(splitVariantTitle('TIARA BEBÊ KIT 3 PEÇAS - KIT 1 BRANCO/VERDE/AZUL').color).toBe(
      'KIT 1 BRANCO/VERDE/AZUL',
    );
  });

  test('reads letter sizes and size-only suffixes', () => {
    expect(splitVariantTitle('VESTIDO LINHO - VERDE GG')).toMatchObject({
      color: 'VERDE',
      size: 'GG',
    });
    expect(splitVariantTitle('BODY BASICO - M')).toMatchObject({ color: null, size: 'M' });
  });

  test('leaves a title without a separator alone', () => {
    expect(splitVariantTitle('Garrafa térmica 500 ml')).toEqual({
      base: 'Garrafa térmica 500 ml',
      color: null,
      size: null,
    });
    expect(splitVariantTitle(' - AZUL')).toMatchObject({ color: null, size: null });
  });
});

describe('groupPickerProducts', () => {
  test('groups variations by name in first-seen order', () => {
    const groups = groupPickerProducts([
      item('1', 'BOLSA DE MAO - BEGE'),
      item('2', 'BOLSA DE OMBRO - BEGE'),
      item('3', 'BOLSA DE MAO - PRETO'),
      item('4', 'Bolsa  de mao - Rosê'),
    ]);
    expect(groups.map((group) => [group.title, group.variants.map((v) => v.product.id)])).toEqual([
      ['BOLSA DE MAO', ['1', '3', '4']],
      ['BOLSA DE OMBRO', ['2']],
    ]);
  });

  test('keeps SellBridge-grouped and plain products on their own card', () => {
    const groups = groupPickerProducts([
      item('1', 'Camiseta - Azul', { hasVariations: true }),
      item('2', 'Camiseta - Azul', { hasVariations: true }),
      item('3', 'Garrafa'),
      item('4', 'Garrafa'),
    ]);
    expect(groups.map((group) => group.variants.length)).toEqual([1, 1, 1, 1]);
  });
});

const titles = (items: { title: string }[]) => items.map((entry) => entry.title);

describe('wholeGroupsOnPage', () => {
  test('completes the last product with the start of the next page', () => {
    const page = wholeGroupsOnPage({
      items: [item('1', 'A - AZUL 36'), item('2', 'B - AZUL 36'), item('3', 'B - AZUL 37')],
      previous: null,
      next: [item('4', 'B - PRETO 36'), item('5', 'C - AZUL')],
    });
    expect(titles(page)).toEqual(['A - AZUL 36', 'B - AZUL 36', 'B - AZUL 37', 'B - PRETO 36']);
  });

  test('drops what the previous page already showed', () => {
    const page = wholeGroupsOnPage({
      items: [item('4', 'B - PRETO 36'), item('5', 'C - AZUL')],
      previous: item('3', 'B - AZUL 37'),
      next: [],
    });
    expect(titles(page)).toEqual(['C - AZUL']);
  });

  test('a page that only continues an earlier product is empty', () => {
    expect(
      wholeGroupsOnPage({
        items: [item('4', 'B - PRETO 36')],
        previous: item('3', 'B - AZUL 37'),
        next: [item('5', 'B - PRETO 37')],
      }),
    ).toEqual([]);
  });
});

test('variantLabel capitalises only the first letter', () => {
  expect(variantLabel('ROSA BEBÊ')).toBe('Rosa bebê');
  expect(variantLabel('38/39')).toBe('38/39');
});
