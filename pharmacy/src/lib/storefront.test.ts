import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildSettingsPayload,
  catalogueQuery,
  parsePincodes,
  splitListable,
  toSettingsDraft,
  type StorefrontSettingsDraft,
} from './storefront';
import type { StorefrontCatalogueItem, StorefrontSettings } from './api/storefrontApi';

const SETTINGS: StorefrontSettings = {
  enabled: false,
  fulfilmentBranchId: null,
  fulfilmentPharmacyId: null,
  deliveryCharge: 40,
  freeDeliveryAbove: 500,
  minOrderValue: 0,
  serviceablePincodes: ['560001'],
  allowPickup: true,
  allowHomeDelivery: false,
  holdHours: 48,
  notes: null,
  multiplePharmacies: false,
  updatedAt: null,
};

const draft = (overrides: Partial<StorefrontSettingsDraft> = {}): StorefrontSettingsDraft => ({
  ...toSettingsDraft(SETTINGS),
  ...overrides,
});

test('the draft round-trips the saved settings', () => {
  const result = buildSettingsPayload(draft(), { multiplePharmacies: false });
  assert.equal(result.problem, null);
  assert.deepEqual(result.payload, {
    enabled: false,
    fulfilmentPharmacyId: null,
    fulfilmentBranchId: null,
    deliveryCharge: 40,
    freeDeliveryAbove: 500,
    minOrderValue: 0,
    serviceablePincodes: ['560001'],
    allowPickup: true,
    allowHomeDelivery: false,
    holdHours: 48,
    notes: null,
  });
});

test('a blank free-delivery threshold means never free', () => {
  const result = buildSettingsPayload(draft({ freeDeliveryAbove: '' }), { multiplePharmacies: false });
  assert.equal(result.payload?.freeDeliveryAbove, null);
});

test('opening a multi-counter storefront needs a fulfilment counter', () => {
  const result = buildSettingsPayload(draft({ enabled: true }), { multiplePharmacies: true });
  assert.match(result.problem ?? '', /counter/);
  const ok = buildSettingsPayload(draft({ enabled: true, fulfilmentPharmacyId: 'c1' }), {
    multiplePharmacies: true,
  });
  assert.equal(ok.payload?.fulfilmentPharmacyId, 'c1');
});

test('a counter id is dropped for a single-pharmacy clinic', () => {
  const result = buildSettingsPayload(draft({ fulfilmentPharmacyId: 'c1' }), { multiplePharmacies: false });
  assert.equal(result.payload?.fulfilmentPharmacyId, null);
});

test('opening with neither pickup nor delivery is refused', () => {
  const result = buildSettingsPayload(draft({ enabled: true, allowPickup: false, allowHomeDelivery: false }), {
    multiplePharmacies: false,
  });
  assert.match(result.problem ?? '', /pickup, home delivery or both/);
});

test('negative money and out-of-range holds are refused', () => {
  assert.match(buildSettingsPayload(draft({ deliveryCharge: '-1' }), { multiplePharmacies: false }).problem ?? '', /Delivery charge/);
  assert.match(buildSettingsPayload(draft({ minOrderValue: 'abc' }), { multiplePharmacies: false }).problem ?? '', /Minimum order/);
  assert.match(buildSettingsPayload(draft({ holdHours: '0' }), { multiplePharmacies: false }).problem ?? '', /1 to 720/);
  assert.match(buildSettingsPayload(draft({ holdHours: '1.5' }), { multiplePharmacies: false }).problem ?? '', /1 to 720/);
});

test('PIN codes are split, de-duplicated and validated', () => {
  assert.deepEqual(parsePincodes('560002, 560001\n560001 012345 56001'), {
    valid: ['560001', '560002'],
    invalid: ['012345', '56001'],
  });
  const result = buildSettingsPayload(draft({ pincodes: '560001, 5600' }), { multiplePharmacies: false });
  assert.match(result.problem ?? '', /5600/);
});

test('catalogue filters become nestjs-paginate filters', () => {
  assert.deepEqual(catalogueQuery({ page: 2, limit: 25, search: ' crocin ', filter: 'listed' }), {
    page: 2,
    limit: 25,
    sortBy: 'name:ASC',
    search: 'crocin',
    'filter.onlineListed': '$eq:true',
  });
  assert.equal(catalogueQuery({ page: 1, limit: 25, search: '', filter: 'unlisted' })['filter.onlineListed'], '$eq:false');
  assert.equal(catalogueQuery({ page: 1, limit: 25, search: '', filter: 'otc' })['filter.schedule'], '$eq:OTC');
  assert.equal(catalogueQuery({ page: 1, limit: 25, search: '', filter: 'in-stock' })['filter.stockQty'], '$gt:0');
  assert.equal(Object.keys(catalogueQuery({ page: 1, limit: 25, search: '', filter: 'all' })).length, 3);
});

const item = (overrides: Partial<StorefrontCatalogueItem>): StorefrontCatalogueItem => ({
  id: 'm1',
  code: 'MED-1',
  name: 'Crocin',
  genericName: 'Paracetamol',
  strength: '500mg',
  dosageForm: 'Tablet',
  packSize: '15',
  manufacturer: 'GSK',
  schedule: 'OTC',
  otc: true,
  onlineListed: false,
  notListableReason: null,
  mrp: 30,
  sellingPrice: 28,
  availableQty: 10,
  ...overrides,
});

test('prescription items are split out of a listing request', () => {
  const { listable, refused } = splitListable([
    item({ id: 'otc' }),
    item({
      id: 'rx',
      schedule: 'H1',
      otc: false,
      notListableReason: 'Available at the pharmacy counter with a prescription',
    }),
  ]);
  assert.deepEqual(
    listable.map((row) => row.id),
    ['otc'],
  );
  assert.deepEqual(
    refused.map((row) => row.id),
    ['rx'],
  );
});
