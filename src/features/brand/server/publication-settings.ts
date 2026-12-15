import { isFeatureEnabled } from '@/config/feature-flags';
export function brandPublicationEnabled() {
  return isFeatureEnabled('SHOPEE_BRAND_PUBLICATION_ENABLED');
}
