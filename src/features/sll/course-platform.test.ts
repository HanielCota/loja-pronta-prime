import { expect, test } from 'bun:test';
import { isZeComplementaryPlatform, sllCoursePlatformHref } from './course-platform';

test('course platform links use the complementary catalog and accept only known sections', () => {
  expect(isZeComplementaryPlatform(undefined)).toBe(false);
  expect(isZeComplementaryPlatform('shopee')).toBe(false);
  expect(isZeComplementaryPlatform('tiktok-shop')).toBe(true);
  expect(isZeComplementaryPlatform('mercado-livre')).toBe(true);
  expect(sllCoursePlatformHref('shopee')).toBe('/sll/cursos');
  expect(sllCoursePlatformHref('tiktok-shop')).toBe('/sll/cursos?plataforma=tiktok-shop');
  expect(sllCoursePlatformHref('mercado-livre')).toBe('/sll/cursos?plataforma=mercado-livre');
  expect(sllCoursePlatformHref('tiktok-shop&unexpected=1')).toBe('/sll/cursos');
});
