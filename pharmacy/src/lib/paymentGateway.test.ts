import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildEventsQuery,
  buildLinksQuery,
  canReconcileLink,
  canSendPaymentLink,
  gatewayAccess,
  gatewayReasonLabel,
  linkStatusLabel,
  needsReview,
  paymentLinkMessage,
  platformKeysWarning,
  readinessChecks,
  type GatewayStatus,
} from './paymentGateway';
import { PAYMENT_METHODS } from './api/reconciliationApi';

const params = (query: string) => new URLSearchParams(query.replace(/^\?/, ''));

const status = (overrides: Partial<GatewayStatus> = {}): GatewayStatus => ({
  provider: 'razorpay',
  enabled: true,
  testMode: true,
  keysConfigured: true,
  usingPlatformDefaultKeys: false,
  webhookSecretConfigured: true,
  ready: true,
  currency: 'INR',
  webhookUrl: 'https://clinic.example.com/api/v1/pharmacy/public/payments/razorpay/webhook',
  webhookPath: '/api/v1/pharmacy/public/payments/razorpay/webhook',
  webhookEvents: ['payment_link.paid'],
  ...overrides,
});

test('the screen opens for either grant the API accepts; Reconcile needs the payment grant', () => {
  const only = (slugs: string[]) => (slug: string) => slugs.includes(slug);
  assert.deepEqual(gatewayAccess(only(['tenant:pharmacy.billing:payment'])), {
    canRead: true,
    canReconcile: true,
  });
  assert.deepEqual(gatewayAccess(only(['tenant:settings.payment-gateway:read'])), {
    canRead: true,
    canReconcile: false,
  });
  assert.deepEqual(gatewayAccess(only(['tenant:pharmacy.dispensing:issue'])), {
    canRead: false,
    canReconcile: false,
  });
});

test('readiness lists what is missing, in the order to fix it', () => {
  const checks = readinessChecks(status({ keysConfigured: false, webhookSecretConfigured: false, ready: false }));
  assert.deepEqual(
    checks.map((check) => [check.key, check.ok]),
    [
      ['enabled', true],
      ['keys', false],
      ['webhookSecret', false],
    ],
  );
});

test('a payment link is offered only on a sale that still owes money', () => {
  assert.equal(canSendPaymentLink({ dueAmount: 250, kind: 'Sale' }), true);
  assert.equal(canSendPaymentLink({ dueAmount: '0.00', kind: 'Sale' }), false);
  assert.equal(canSendPaymentLink({ dueAmount: 0.001 }), false);
  assert.equal(canSendPaymentLink({ dueAmount: 250, kind: 'Adjustment' }), false);
});

test('Reconcile is offered for links that could still turn out paid', () => {
  assert.equal(canReconcileLink({ status: 'created' }), true);
  assert.equal(canReconcileLink({ status: 'expired' }), true);
  assert.equal(canReconcileLink({ status: 'superseded' }), true);
  assert.equal(canReconcileLink({ status: 'paid' }), false);
  assert.equal(canReconcileLink({ status: 'cancelled' }), false);
});

test('the list queries carry filters, clamp the page size and sort newest first', () => {
  const links = params(buildLinksQuery({ status: 'created', subjectType: 'sale', search: ' INV/1 ' }, 2, 500));
  assert.equal(links.get('status'), 'created');
  assert.equal(links.get('subjectType'), 'sale');
  assert.equal(links.get('search'), 'INV/1');
  assert.equal(links.get('page'), '2');
  assert.equal(links.get('limit'), '100');
  assert.equal(links.get('sortBy'), 'createdAt:DESC');

  const blank = params(buildLinksQuery({ status: '', subjectType: '', search: '  ' }, 1, 10));
  assert.equal(blank.has('status'), false);
  assert.equal(blank.has('search'), false);

  const events = params(buildEventsQuery('failed', 1, 0));
  assert.equal(events.get('status'), 'failed');
  assert.equal(events.get('limit'), '1');
  assert.equal(events.get('sortBy'), 'receivedAt:DESC');
});

test('labels read as words and flag what needs a person', () => {
  assert.equal(linkStatusLabel('created'), 'Awaiting payment');
  assert.equal(linkStatusLabel('superseded'), 'Replaced');
  assert.equal(gatewayReasonLabel('already_paid'), 'Already recorded');
  assert.equal(gatewayReasonLabel('something_new'), 'something_new');
  assert.equal(gatewayReasonLabel(null), '—');
  assert.equal(needsReview('amount_mismatch'), true);
  assert.equal(needsReview('nothing_due_review_refund'), true);
  assert.equal(needsReview('recorded'), false);
});

test('the share message carries the amount, bill and link', () => {
  const text = paymentLinkMessage({ shortUrl: 'https://rzp.io/i/abc', amount: 1250.5, subjectLabel: 'INV/7' });
  assert.match(text, /₹1,250\.50/);
  assert.match(text, /bill INV\/7/);
  assert.match(text, /https:\/\/rzp\.io\/i\/abc$/);
});

test('the payments register can filter by the Online tender', () => {
  assert.ok((PAYMENT_METHODS as readonly string[]).includes('Online'));
});

test("warns while links settle to the platform's default Razorpay account, and only then", () => {
  assert.equal(platformKeysWarning(status()), null);
  const warning = platformKeysWarning(status({ usingPlatformDefaultKeys: true }));
  assert.ok(warning);
  assert.match(warning, /platform's default Razorpay account until you enter your own keys/);
});
