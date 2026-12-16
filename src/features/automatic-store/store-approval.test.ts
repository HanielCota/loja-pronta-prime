import { describe, expect, it } from 'bun:test';
import type { JourneyState } from './journey';
import {
  ADMIN_STORE_STATUS_LABELS,
  ADMIN_STORE_STATUS_ORDER,
  adminStoreStatus,
  setupMayPublish,
  templateChangeAllowed,
} from './store-approval';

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

  it('has a label and a place in the list for every status', () => {
    const order: string[] = ADMIN_STORE_STATUS_ORDER.toSorted();
    expect(order).toEqual(Object.keys(ADMIN_STORE_STATUS_LABELS).toSorted());
  });
});
