import { expect, test } from 'bun:test';
import { initials } from './avatar';

test('usa a primeira e a última inicial sem cortar emojis ou acentos', () => {
  expect(initials('  ana Souza lima ')).toBe('AL');
  expect(initials('🌷 Flora')).toBe('🌷F');
  expect(initials('a\u0301gata 👩🏽‍💻')).toBe('A\u0301👩🏽‍💻');
  expect(initials('👩‍💻')).toBe('👩‍💻');
  expect(initials('   ')).toBe('');
});
