import assert from 'node:assert/strict';
import test from 'node:test';

import {
  SHIPMENT_TRANSITIONS,
  awbProblem,
  canShipByCourier,
  codProblem,
  courierFormErrors,
  courierFormValues,
  describeNotice,
  isCourierHeld,
  isOverdue,
  moveNeedsNote,
  nextShipmentMoves,
  previewTrackingUrl,
  shipmentQueryFor,
  shipmentStatusTone,
  trackingTemplateProblem,
} from './shipping';
import { SHIPMENT_STATUSES } from './api/shippingApi';

test('the transition table matches the server and ends at delivered, RTO and lost', () => {
  assert.deepEqual(Object.keys(SHIPMENT_TRANSITIONS).sort(), [...SHIPMENT_STATUSES].sort());
  assert.deepEqual(nextShipmentMoves('booked'), ['in_transit', 'out_for_delivery', 'delivered', 'rto', 'lost']);
  assert.deepEqual(nextShipmentMoves('out_for_delivery'), ['in_transit', 'delivered', 'rto', 'lost']);
  assert.deepEqual(nextShipmentMoves('delivered'), []);
  assert.deepEqual(nextShipmentMoves('rto'), []);
  assert.deepEqual(nextShipmentMoves('lost'), []);
  assert.deepEqual(nextShipmentMoves(null), []);
  // Nothing goes back to booked: re-shipping is a new booking.
  for (const moves of Object.values(SHIPMENT_TRANSITIONS)) {
    assert.equal((moves as readonly string[]).includes('booked'), false);
  }
});

test('RTO and lost need a note; the forward moves do not', () => {
  assert.equal(moveNeedsNote('rto'), true);
  assert.equal(moveNeedsNote('lost'), true);
  assert.equal(moveNeedsNote('delivered'), false);
  assert.equal(moveNeedsNote('in_transit'), false);
});

test('only a waiting or failed delivery can be handed to a courier', () => {
  assert.equal(canShipByCourier({ status: 'Pending' }), true);
  assert.equal(canShipByCourier({ status: 'Failed', mode: 'courier', shipmentStatus: 'rto' }), true);
  assert.equal(canShipByCourier({ status: 'Dispatched' }), false);
  assert.equal(canShipByCourier({ status: 'Delivered' }), false);
  assert.equal(canShipByCourier({ status: 'Cancelled' }), false);
});

test('a parcel with a courier is held; a returned one is not', () => {
  assert.equal(isCourierHeld({ status: 'Dispatched', mode: 'courier', shipmentStatus: 'in_transit' }), true);
  assert.equal(isCourierHeld({ status: 'Failed', mode: 'courier', shipmentStatus: 'rto' }), false);
  assert.equal(isCourierHeld({ status: 'Dispatched', mode: 'rider', shipmentStatus: null }), false);
  assert.equal(isCourierHeld({ status: 'Dispatched' }), false);
});

test('overdue means past the expected day and still out', () => {
  const today = '2026-09-24';
  assert.equal(isOverdue({ expectedBy: '2026-09-23', shipmentStatus: 'in_transit' }, today), true);
  assert.equal(isOverdue({ expectedBy: '2026-09-24', shipmentStatus: 'booked' }, today), false);
  assert.equal(isOverdue({ expectedBy: '2026-09-01', shipmentStatus: 'delivered' }, today), false);
  assert.equal(isOverdue({ expectedBy: null, shipmentStatus: 'booked' }, today), false);
});

test('tracking templates: https, {awb} in the path or query, nothing else', () => {
  assert.equal(trackingTemplateProblem('https://track.example.com/parcel/{awb}'), null);
  assert.equal(trackingTemplateProblem('https://www.courier.in/t?awb={awb}'), null);
  assert.match(trackingTemplateProblem('') ?? '', /Enter/);
  assert.match(trackingTemplateProblem('https://track.example.com/parcel') ?? '', /\{awb\}/);
  assert.match(trackingTemplateProblem('http://track.example.com/{awb}') ?? '', /https/);
  assert.match(trackingTemplateProblem('https://{awb}.example.com/') ?? '', /site name/);
  assert.match(trackingTemplateProblem('https://a:b@track.example.com/{awb}') ?? '', /password/);
  assert.match(trackingTemplateProblem('https://track.example.com/{awb}/{x}') ?? '', /Only \{awb\}/);
});

test('the tracking preview URL-encodes the AWB', () => {
  assert.equal(
    previewTrackingUrl('https://track.example.com/p/{awb}', 'AB/1 #2'),
    'https://track.example.com/p/AB%2F1%20%232',
  );
  assert.equal(previewTrackingUrl('http://track.example.com/{awb}', 'AB1'), null);
  assert.equal(previewTrackingUrl('https://track.example.com/{awb}', ' '), null);
});

test('AWB and COD checks say the problem before the round trip', () => {
  assert.equal(awbProblem('SP123456789'), null);
  assert.equal(awbProblem(' SP 1234 '), null);
  assert.match(awbProblem('') ?? '', /Enter the AWB/);
  assert.match(awbProblem('<x>') ?? '', /3 to 60/);
  assert.equal(codProblem(0, { name: 'Speedy', supportsCod: false }), null);
  assert.equal(codProblem(100, { name: 'Speedy', supportsCod: true }), null);
  assert.match(codProblem(100, { name: 'Speedy', supportsCod: false }) ?? '', /Speedy does not collect cash/);
  assert.equal(codProblem(100, null), null);
});

test('the courier form refuses what the server would', () => {
  const ok = { ...courierFormValues(null), name: 'Speedy', code: 'SPEEDY', trackingUrlTemplate: 'https://s.example.com/{awb}' };
  assert.deepEqual(courierFormErrors(ok), {});
  const bad = courierFormErrors({ ...ok, name: 'S', code: 'bad code', trackingUrlTemplate: 'http://s.example.com' });
  assert.deepEqual(Object.keys(bad).sort(), ['code', 'name', 'trackingUrlTemplate']);
});

test('filters map onto the shipments query', () => {
  assert.deepEqual(shipmentQueryFor('overdue'), { overdue: true });
  assert.deepEqual(shipmentQueryFor('active'), { active: true });
  assert.deepEqual(shipmentQueryFor('all'), {});
  assert.deepEqual(shipmentQueryFor('rto'), { shipmentStatus: 'rto' });
});

test('the notice line says whether the patient heard, and why not', () => {
  assert.equal(describeNotice({ status: 'SENT', channel: 'whatsapp', reason: null }), 'Patient told by WhatsApp.');
  assert.match(describeNotice({ status: 'NOT_SENT', channel: null, reason: 'walk_in' }), /walk-in/);
  assert.equal(describeNotice({ status: 'NOT_SENT', channel: null, reason: 'not_notified_status' }), '');
  assert.match(describeNotice({ status: 'FAILED', channel: 'email', reason: 'provider_error' }), /could not be sent/);
  assert.equal(describeNotice(null), '');
});

test('status chips use the theme tones', () => {
  assert.match(shipmentStatusTone('delivered'), /success/);
  assert.match(shipmentStatusTone('rto'), /danger/);
  assert.match(shipmentStatusTone(null), /muted/);
});
