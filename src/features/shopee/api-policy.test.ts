import { describe, expect, test } from 'bun:test';
import {
  isShopeeAuthorizationError,
  parseRetryAfter,
  SHOPEE_REFRESH_MARGIN_MS,
  shopeeAccessNeedsRefresh,
  shopeeRefreshTokenExpiry,
  shopeeRenewalCutoff,
  shopeeRetryDelay,
} from './api-policy';

describe('Shopee API policy', () => {
  test('only token errors count as a lost authorization', () => {
    expect(isShopeeAuthorizationError('error_auth')).toBe(true);
    expect(isShopeeAuthorizationError('invalid_acceess_token')).toBe(true);
    expect(isShopeeAuthorizationError(' Invalid_Access_Token ')).toBe(true);
    expect(isShopeeAuthorizationError('error_param')).toBe(false);
    expect(isShopeeAuthorizationError('error_permission')).toBe(false);
    expect(isShopeeAuthorizationError('')).toBe(false);
    expect(isShopeeAuthorizationError(undefined)).toBe(false);
  });

  test('reads Retry-After in seconds or as an HTTP date', () => {
    const now = Date.parse('2026-12-07T12:00:00Z');
    expect(parseRetryAfter('3', now)).toBe(3000);
    expect(parseRetryAfter('Mon, 07 Dec 2026 12:00:05 GMT', now)).toBe(5000);
    expect(parseRetryAfter('Mon, 07 Dec 2026 11:00:00 GMT', now)).toBe(0);
    expect(parseRetryAfter('soon', now)).toBeNull();
    expect(parseRetryAfter(null, now)).toBeNull();
  });

  test('retries reads a bounded number of times', () => {
    expect(shopeeRetryDelay(1, null, () => 0)).toBe(500);
    expect(shopeeRetryDelay(2, null, () => 0.999)).toBe(1249);
    expect(shopeeRetryDelay(3, null, () => 0)).toBeNull();
    expect(shopeeRetryDelay(0, null)).toBeNull();
  });

  test('follows Retry-After unless it is too long to wait', () => {
    expect(shopeeRetryDelay(1, 2000)).toBe(2000);
    expect(shopeeRetryDelay(1, 0)).toBe(0);
    expect(shopeeRetryDelay(1, 60_000)).toBeNull();
  });

  test('refreshes the access token ahead of a long task', () => {
    const now = 1_000_000_000;
    expect(shopeeAccessNeedsRefresh(new Date(now + SHOPEE_REFRESH_MARGIN_MS), now)).toBe(true);
    expect(shopeeAccessNeedsRefresh(new Date(now + SHOPEE_REFRESH_MARGIN_MS + 1), now)).toBe(false);
    expect(shopeeAccessNeedsRefresh(new Date(0), now)).toBe(true);
  });

  test('the refresh token lasts 30 days and is renewed a week ahead', () => {
    const now = Date.parse('2026-12-07T12:00:00Z');
    expect(shopeeRefreshTokenExpiry(now).toISOString()).toBe('2027-01-06T12:00:00.000Z');
    expect(shopeeRenewalCutoff(now).toISOString()).toBe('2026-12-14T12:00:00.000Z');
    // Um token recém-renovado fica bem fora da janela da rotina.
    expect(shopeeRefreshTokenExpiry(now) > shopeeRenewalCutoff(now)).toBe(true);
  });
});
