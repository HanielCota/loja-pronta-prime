import { expect, test } from 'bun:test';
import { draftOf, mixColor, nameLines } from './draft';

test('the presentation preserves the selected symbol, colors and line breaks', () => {
  const draft = draftOf({ kind: 'desenho', symbol: { id: 'casa' }, colors: { text: '#1463ab' } });
  expect(draft.symbol).toEqual({ kind: 'icon', icon: 'casa' });
  expect(draft.primary).toBe('#1463AB');
  expect(mixColor('#000000', '#FFFFFF', 0.5)).toBe('#808080');
  expect(nameLines('Casa da Ana')).toEqual(['Casa da Ana']);
  expect(nameLines('Casa Encantada da Ana')).toEqual(['Casa Encantada', 'da Ana']);
});
