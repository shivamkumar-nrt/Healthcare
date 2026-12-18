import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildMessageLogQuery,
  buildNotificationsQuery,
  canOpenCommTab,
  channelHeadline,
  commAccess,
  isPharmacyNotification,
  markNotificationRead,
  parseCommChannel,
  reasonLabel,
  templateRows,
  templatesForChannel,
  testRecipientError,
  type ChannelStatus,
  type MessageTemplateRow,
} from './communications';

const params = (query: string) => new URLSearchParams(query.replace(/^\?/, ''));

const status = (overrides: Partial<ChannelStatus> = {}): ChannelStatus => ({
  settingsSaved: true,
  channels: [
    {
      channel: 'whatsapp',
      enabled: true,
      configured: true,
      provider: 'meta',
      pharmacySends: true,
      events: [
        { eventId: 'pharmacy_invoice_sent', on: true },
        { eventId: 'pharmacy_refill_reminder', on: false },
      ],
    },
    { channel: 'sms', enabled: true, configured: true, provider: 'msg91', pharmacySends: false, events: [] },
    { channel: 'email', enabled: true, configured: false, provider: 'smtp', pharmacySends: true, events: [] },
    { channel: 'in_app', enabled: false, configured: true, provider: 'klinivate', pharmacySends: true, events: [] },
  ],
  ...overrides,
});

test('parseCommChannel: known tabs pass, anything else is WhatsApp', () => {
  assert.equal(parseCommChannel('sms'), 'sms');
  assert.equal(parseCommChannel(' EMAIL '), 'email');
  assert.equal(parseCommChannel('notifications'), 'notifications');
  assert.equal(parseCommChannel('fax'), 'whatsapp');
  assert.equal(parseCommChannel(null), 'whatsapp');
});

test('access: each tab opens on the permission its routes take', () => {
  const only = (...slugs: string[]) => commAccess((slug) => slugs.includes(slug));

  const counter = only('tenant:pharmacy.dispensing:issue');
  assert.equal(canOpenCommTab('whatsapp', counter), true);
  assert.equal(canOpenCommTab('notifications', counter), false);
  assert.equal(counter.canSendTest, false);
  assert.equal(counter.canEditTemplates, true);

  const settingsAdmin = only('tenant:settings.notifications:read', 'tenant:settings.notifications:update');
  assert.equal(settingsAdmin.canReadChannels, true);
  assert.equal(settingsAdmin.canReadLog, false);
  assert.equal(settingsAdmin.canSendTest, true);
  assert.equal(canOpenCommTab('email', settingsAdmin), true);

  const inboxOnly = only('tenant:notification:read');
  assert.equal(canOpenCommTab('notifications', inboxOnly), true);
  assert.equal(canOpenCommTab('sms', inboxOnly), false);
  assert.equal(inboxOnly.canMarkNotifications, false);
});

test('log query: plain DTO fields, never filter.* keys, limit capped at 100', () => {
  const query = params(
    buildMessageLogQuery(
      'whatsapp',
      { status: 'FAILED', eventId: 'pharmacy_order_ready', dateFrom: '2026-09-01', dateTo: '2026-09-24' },
      2,
      500,
    ),
  );
  assert.equal(query.get('channel'), 'whatsapp');
  assert.equal(query.get('status'), 'FAILED');
  assert.equal(query.get('eventId'), 'pharmacy_order_ready');
  assert.equal(query.get('dateFrom'), '2026-09-01');
  assert.equal(query.get('page'), '2');
  assert.equal(query.get('limit'), '100');
  assert.equal(query.get('sortBy'), 'createdAt:DESC');
  assert.equal([...query.keys()].some((key) => key.startsWith('filter.')), false);
  // The branch comes from the header, not the query.
  assert.equal(query.has('branchId'), false);

  const blank = params(buildMessageLogQuery('sms', { status: '', eventId: '', dateFrom: '', dateTo: '' }, 1, 10));
  assert.equal(blank.has('status'), false);
  assert.equal(blank.has('eventId'), false);
});

test('notifications query: unread is filter.readAt=$null', () => {
  assert.equal(params(buildNotificationsQuery('unread', 1, 100)).get('filter.readAt'), '$null');
  assert.equal(params(buildNotificationsQuery('all', 1, 100)).has('filter.readAt'), false);
});

test('channelHeadline: names the most fundamental problem first', () => {
  assert.equal(channelHeadline(null, 'whatsapp').tone, 'muted');
  assert.match(channelHeadline(status({ settingsSaved: false }), 'whatsapp').text, /never been saved/);
  assert.match(channelHeadline(status(), 'email').text, /not set up/);
  assert.match(channelHeadline(status(), 'sms').text, /do not use it/);
  assert.match(channelHeadline(status(), 'notifications').text, /switched off/);
  const ready = channelHeadline(status(), 'whatsapp');
  assert.equal(ready.tone, 'success');
  assert.match(ready.text, /on for 1 pharmacy event\b/);
});

test('templatesForChannel: WhatsApp and email carry the wording, SMS and in-app do not', () => {
  const templates: MessageTemplateRow[] = [
    { templateKey: 'invoice', language: 'en', title: 'Invoice', body: 'b' },
    { templateKey: 'refill_reminder', language: 'en', title: 'Refill', body: 'b' },
    { templateKey: 'mystery', language: 'en', title: '?', body: 'b' },
  ];
  const whatsapp = templatesForChannel(templates, 'whatsapp', status());
  assert.deepEqual(
    whatsapp.map((row) => [row.templateKey, row.eventOn]),
    [
      ['invoice', true],
      ['refill_reminder', false],
    ],
  );
  assert.deepEqual(
    templatesForChannel(templates, 'email', null).map((row) => row.eventOn),
    [null, null],
  );
  assert.equal(templatesForChannel(templates, 'sms', status()).length, 0);
  assert.equal(templatesForChannel(templates, 'notifications', status()).length, 0);
});

test('templateRows: accepts the list bare or wrapped', () => {
  const row = { templateKey: 'invoice', language: 'en', title: 't', body: 'b' };
  assert.deepEqual(templateRows([row]), [row]);
  assert.deepEqual(templateRows({ templates: [row] }), [row]);
  assert.deepEqual(templateRows(null), []);
});

test('testRecipientError: blank is allowed, otherwise the channel shape', () => {
  assert.equal(testRecipientError('whatsapp', ''), null);
  assert.equal(testRecipientError('whatsapp', '+91 98765 43210'), null);
  assert.notEqual(testRecipientError('sms', 'call me'), null);
  assert.equal(testRecipientError('email', 'a@b.in'), null);
  assert.notEqual(testRecipientError('email', 'not-an-email'), null);
});

test('isPharmacyNotification: by entity type or link', () => {
  assert.equal(isPharmacyNotification({ entityType: 'pharmacy_stock_alert', actionUrl: null }), true);
  assert.equal(isPharmacyNotification({ entityType: null, actionUrl: '/pharmacy/medicines/1' }), true);
  assert.equal(isPharmacyNotification({ entityType: 'appointment', actionUrl: '/appointments/1' }), false);
});

test('reasonLabel: codes read as sentences, unknown codes are de-underscored', () => {
  assert.equal(reasonLabel('channel_disabled'), 'Channel or event switched off');
  assert.equal(reasonLabel('something_new'), 'something new');
  assert.equal(reasonLabel(null), '');
});

test('markNotificationRead: an unread row is read and counted once, a read one is left alone', () => {
  const row = (id: string, isRead: boolean) => ({
    id,
    title: id,
    message: '',
    type: 'info',
    entityType: null,
    entityId: null,
    actionLabel: null,
    actionUrl: null,
    isRead,
    readAt: null,
    createdAt: '2026-12-04T00:00:00Z',
  });
  const rows = [row('a', false), row('b', true)];

  const first = markNotificationRead(rows, 'a', '2026-12-04T10:00:00Z');
  assert.equal(first.wasUnread, true);
  assert.deepEqual(
    first.rows.map((item) => [item.id, item.isRead, item.readAt]),
    [
      ['a', true, '2026-12-04T10:00:00Z'],
      ['b', true, null],
    ],
  );
  assert.equal(rows[0].isRead, false, 'the list it was given is not changed');

  assert.equal(markNotificationRead(first.rows, 'a').wasUnread, false);
  assert.equal(markNotificationRead(rows, 'b').wasUnread, false);
  assert.equal(markNotificationRead(null, 'a').wasUnread, false);
});
