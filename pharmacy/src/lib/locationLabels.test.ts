import assert from 'node:assert/strict';
import test from 'node:test';

import { groupBySupplier, pharmacyOptionLabel, supplierLabel } from './locationLabels';

const names = {
  godowns: new Map([['wh-1', 'Central Store']]),
  pharmacies: new Map([['ph-hub', 'OPD Pharmacy']]),
};

test('the hub is marked only when the clinic runs a hub', () => {
  assert.equal(pharmacyOptionLabel({ name: 'OPD Pharmacy', stockMode: 'hub' }, 'hub'), 'OPD Pharmacy — Hub (master pharmacy)');
  assert.equal(pharmacyOptionLabel({ name: 'IPD Pharmacy', stockMode: 'fed' }, 'hub'), 'IPD Pharmacy');
  assert.equal(pharmacyOptionLabel({ name: 'OPD Pharmacy', stockMode: 'hub' }, 'godown'), 'OPD Pharmacy');
});

test("a pharmacy's supplier is named with its kind", () => {
  assert.equal(supplierLabel({ warehouseId: 'wh-1' }, names), 'Central Store (godown)');
  assert.equal(supplierLabel({ parentPharmacyId: 'ph-hub' }, names), 'OPD Pharmacy (hub)');
  assert.equal(supplierLabel({ warehouseId: 'wh-x' }, names), 'its godown (godown)');
  assert.equal(supplierLabel({}, names), null);
});

test('pharmacies are grouped under the place that supplies them', () => {
  const groups = groupBySupplier(
    [
      { id: 'a', name: 'OPD Pharmacy', warehouseId: 'wh-1' },
      { id: 'b', name: 'Indiranagar Pharmacy', parentPharmacyId: 'ph-hub' },
      { id: 'c', name: 'IPD Pharmacy', warehouseId: 'wh-1' },
    ],
    names,
  );
  assert.deepEqual(
    groups.map((group) => [group.label, group.pharmacies.map((row) => row.id)]),
    [
      ['Supplied by Central Store (godown)', ['a', 'c']],
      ['Supplied by OPD Pharmacy (hub)', ['b']],
    ],
  );
});
