import { describe, expect, it } from 'bun:test';
import type { JourneyState } from './journey';
import {
  ADMIN_STORE_STATUS_HINTS,
  ADMIN_STORE_STATUS_LABELS,
  ADMIN_STORE_STATUS_ORDER,
  ADMIN_STORE_STATUS_TONES,
  adminStoreStatus,
  parseSetupRevision,
  parseStoreFilter,
  productsToRetry,
  setupItemStatusMayChange,
  setupMayPublish,
  STORE_FILTERS,
  storeMatchesFilter,
  storeSteps,
  storesPage,
  templateChangeAllowed,
  type AdminStoreStatus,
} from './store-approval';

describe('store filters', () => {
  it('reads only the known filters', () => {
    expect(parseStoreFilter('aprovar')).toBe('aprovar');
    expect(parseStoreFilter('toString')).toBeNull();
    expect(parseStoreFilter(undefined)).toBeNull();
  });

  it('puts every status in exactly one filter', () => {
    const statuses = Object.keys(ADMIN_STORE_STATUS_LABELS) as AdminStoreStatus[];
    for (const status of statuses) {
      const filters = Object.keys(STORE_FILTERS).filter((filter) =>
        storeMatchesFilter(status, parseStoreFilter(filter)),
      );
      expect(filters).toHaveLength(1);
      expect(storeMatchesFilter(status, null)).toBe(true);
    }
  });
});

function states(status: AdminStoreStatus) {
  return storeSteps(status).map((step) => step.state);
}

describe('productsToRetry', () => {
  it('leaves out the products already published', () => {
    const products = [{ productId: 'a' }, { productId: 'b' }, { productId: 'c' }];
    expect(productsToRetry(products, new Set(['b']))).toEqual([
      { productId: 'a' },
      { productId: 'c' },
    ]);
    expect(productsToRetry(products, new Set(['a', 'b', 'c']))).toEqual([]);
  });
});

describe('storeSteps', () => {
  it('marks the step that is happening now', () => {
    expect(states('waiting_customer')).toEqual(['done', 'current', 'next', 'next']);
    expect(states('awaiting_approval')).toEqual(['done', 'done', 'current', 'next']);
    expect(states('live')).toEqual(['done', 'done', 'done', 'done']);
  });

  it('marks where a problem stopped the store', () => {
    expect(states('failed')).toEqual(['done', 'done', 'done', 'problem']);
    expect(states('needs_support')).toEqual(['problem', 'next', 'next', 'next']);
  });
});

const connected: JourneyState = {
  account: 'created',
  ownerConfirmed: true,
  termsAcceptedAt: new Date(0),
  publishAuthorizedAt: new Date(0),
  connectionStatus: 'connected',
  setupStatus: null,
};

describe('setupMayPublish', () => {
  it('waits for support while the autopilot is off', () => {
    expect(setupMayPublish({ autopilot: false, approvedAt: null })).toBe(false);
    expect(setupMayPublish({ autopilot: false, approvedAt: new Date() })).toBe(true);
  });

  it('publishes on its own with the autopilot on', () => {
    expect(setupMayPublish({ autopilot: true, approvedAt: null })).toBe(true);
  });
});

describe('templateChangeAllowed', () => {
  it('only allows a change before the setup is sent', () => {
    expect(templateChangeAllowed('awaiting_approval', true)).toBe(true);
    expect(templateChangeAllowed(null, false)).toBe(true);
    for (const status of ['sending', 'running', 'completed', 'failed'] as const) {
      expect(templateChangeAllowed(status, false)).toBe(false);
    }
  });

  it('keeps a saved request that may already have been sent', () => {
    expect(templateChangeAllowed(null, true)).toBe(false);
  });
});

describe('adminStoreStatus', () => {
  it('shows the stores waiting for approval', () => {
    expect(adminStoreStatus({ ...connected, setupStatus: 'awaiting_approval' })).toBe(
      'awaiting_approval',
    );
  });

  it('groups every step the customer still has to do', () => {
    expect(adminStoreStatus({ ...connected, connectionStatus: null })).toBe('waiting_customer');
    expect(adminStoreStatus({ ...connected, termsAcceptedAt: null })).toBe('waiting_customer');
    expect(
      adminStoreStatus({ ...connected, account: 'linked_by_email', ownerConfirmed: false }),
    ).toBe('waiting_customer');
  });

  it('follows the journey for the other steps', () => {
    expect(adminStoreStatus({ ...connected, account: 'pending' })).toBe('preparing');
    expect(adminStoreStatus({ ...connected, account: 'needs_support' })).toBe('needs_support');
    expect(adminStoreStatus({ ...connected, setupStatus: 'running' })).toBe('building');
    expect(adminStoreStatus({ ...connected, setupStatus: 'completed' })).toBe('live');
    expect(adminStoreStatus({ ...connected, setupStatus: 'failed' })).toBe('failed');
  });

  it('has a label, a hint, a tone and a place in the list for every status', () => {
    const keys = Object.keys(ADMIN_STORE_STATUS_LABELS).toSorted();
    expect(Object.keys(ADMIN_STORE_STATUS_HINTS).toSorted()).toEqual(keys);
    expect(Object.keys(ADMIN_STORE_STATUS_TONES).toSorted()).toEqual(keys);
    const order: string[] = ADMIN_STORE_STATUS_ORDER.toSorted();
    expect(order).toEqual(Object.keys(ADMIN_STORE_STATUS_LABELS).toSorted());
  });
});

describe('storesPage', () => {
  const items = Array.from({ length: 7 }, (_, index) => index + 1);

  it('slices the requested page', () => {
    expect(storesPage(items, 2, 3)).toEqual({ page: 2, pages: 3, items: [4, 5, 6] });
    expect(storesPage(items, 3, 3).items).toEqual([7]);
  });

  it('keeps the page inside the list', () => {
    expect(storesPage(items, 9, 3).page).toBe(3);
    expect(storesPage(items, 0, 3).page).toBe(1);
  });

  it('has one empty page for an empty list', () => {
    expect(storesPage([], 4, 3)).toEqual({ page: 1, pages: 1, items: [] });
  });
});

describe('setup item status', () => {
  it('never lets a late failure undo a published product', () => {
    expect(setupItemStatusMayChange('published')).toBe(false);
    for (const status of ['queued', 'failed', 'skipped'] as const) {
      expect(setupItemStatusMayChange(status)).toBe(true);
    }
  });
});

describe('setup revision', () => {
  it('accepts only the md5 the page received', () => {
    expect(parseSetupRevision('0123456789abcdef0123456789abcdef')).toBe(
      '0123456789abcdef0123456789abcdef',
    );
    for (const value of [
      null,
      '',
      'abc',
      '0123456789ABCDEF0123456789ABCDEF',
      ' 0123456789abcdef0123456789abcdef',
    ]) {
      expect(parseSetupRevision(value)).toBeNull();
    }
  });
});
