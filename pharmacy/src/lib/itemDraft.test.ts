import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  applyChange,
  draftFromMedicine,
  draftPayload,
  emptyDraft,
  essentialsProgress,
  packPriceFromUnit,
  packRoundingNote,
  unitPriceFromPack,
  validateDraft,
  type DraftState,
  type ItemDraft,
} from './itemDraft';
import type { Medicine } from './pharmacyApi';

const TODAY = '2026-09-26';
const start = (over: Partial<ItemDraft> = {}): DraftState => ({
  draft: { ...emptyDraft(), ...over },
  auto: new Set(),
  touched: new Set(),
});
const valid = (over: Partial<ItemDraft> = {}): ItemDraft => ({
  ...emptyDraft(),
  name: 'Dolo 650',
  genericName: 'Paracetamol',
  manufacturer: 'Micro Labs',
  category: 'Allopathic Medicine',
  dosageForm: 'Tablet',
  therapeuticClass: 'Analgesic',
  purchaseUnitLabel: 'Strip',
  salesUnitLabel: 'Tablet',
  unitsPerPurchaseUnit: '15',
  ...over,
});
/** Opening stock that is complete: a dated batch with its printed prices. */
const stocked = { stockQty: '30', batchNo: 'b24a', expiryDate: '2027-06-30', mrpPack: '30.90', costPack: '22' };
const errorsOf = (draft: ItemDraft, over: Partial<Parameters<typeof validateDraft>[1]> = {}) =>
  validateDraft(draft, { today: TODAY, isEdit: false, ...over });

describe('prices typed per pack', () => {
  it('keeps them per unit, and shows them per pack again', () => {
    assert.equal(unitPriceFromPack(30.9, 15), 2.06);
    assert.equal(packPriceFromUnit(2.06, 15), 30.9);
    assert.equal(unitPriceFromPack(50, 1), 50);
  });

  it('says so when a pack price does not split into whole paise', () => {
    assert.equal(packRoundingNote(30.9, 15, 'Strip'), null);
    assert.match(packRoundingNote(25, 3, 'Strip') ?? '', /₹8\.33 each.*₹24\.99/);
    assert.equal(packRoundingNote(25, 1, 'Strip'), null);
  });
});

describe('what one field brings with it', () => {
  it('a dosage form fills the pack, but never over what was typed', () => {
    let state = applyChange(start(), 'dosageForm', 'Tablet');
    assert.equal(state.draft.salesUnitLabel, 'Tablet');
    assert.equal(state.draft.purchaseUnitLabel, 'Strip');
    assert.equal(state.draft.unitsPerPurchaseUnit, '10');

    state = applyChange(state, 'unitsPerPurchaseUnit', '15');
    state = applyChange(state, 'dosageForm', 'Capsule');
    assert.equal(state.draft.unitsPerPurchaseUnit, '15');
  });

  it('a prescription-only schedule switches Rx on, and off again when undone', () => {
    let state = applyChange(start({ itemCategory: 'OTC' }), 'schedule', 'H');
    assert.equal(state.draft.prescriptionRequired, true);
    assert.equal(state.draft.itemCategory, 'Rx medicine');
    state = applyChange(state, 'schedule', '');
    assert.equal(state.draft.prescriptionRequired, false);
  });

  it('never switches off a flag a person switched on', () => {
    let state = applyChange(start(), 'prescriptionRequired', true);
    state = applyChange(state, 'schedule', 'H');
    state = applyChange(state, 'schedule', '');
    assert.equal(state.draft.prescriptionRequired, true);
  });

  it('Schedule X brings narcotic and prescription together', () => {
    let state = applyChange(start(), 'schedule', 'X');
    assert.equal(state.draft.isNarcotic, true);
    assert.equal(state.draft.prescriptionRequired, true);
    state = applyChange(state, 'schedule', 'H1');
    assert.equal(state.draft.isNarcotic, false);
    assert.equal(state.draft.prescriptionRequired, true);
  });

  it('an antibiotic class and a cold-chain condition set their flags, reversibly', () => {
    let state = applyChange(start(), 'therapeuticClass', 'Antibiotic');
    assert.equal(state.draft.isAntibiotic, true);
    state = applyChange(state, 'therapeuticClass', 'Antifungal');
    assert.equal(state.draft.isAntibiotic, false);

    state = applyChange(state, 'storageCondition', 'Store at 2–8°C');
    assert.equal(state.draft.isRefrigerated, true);
    state = applyChange(state, 'storageCondition', 'Store below 25°C');
    assert.equal(state.draft.isRefrigerated, false);
  });

  it('an HSN brings its GST rate from the tax master', () => {
    const state = applyChange(start(), 'hsnCode', '3004 medicaments', {
      gstForHsn: (hsn) => (hsn === '3004' ? 5 : null),
    });
    assert.equal(state.draft.hsnCode, '3004');
    assert.equal(state.draft.gstPercent, '5');
  });

  it('a brand fills in its company when none is picked yet', () => {
    const context = { manufacturerOfBrand: (brand: string) => (brand === 'Crocin' ? 'GSK' : null) };
    assert.equal(applyChange(start(), 'marketer', 'Crocin', context).draft.manufacturer, 'GSK');
    assert.equal(
      applyChange(start({ manufacturer: 'Cipla' }), 'marketer', 'Crocin', context).draft.manufacturer,
      'Cipla',
    );
  });

  it('a filled-in "1x10" label follows the count, and never stops a save', () => {
    let state = applyChange(start(), 'dosageForm', 'Tablet');
    assert.equal(state.draft.packSize, '1x10');
    state = applyChange(state, 'unitsPerPurchaseUnit', '15');
    assert.equal(state.draft.packSize, '1x15');
    // The label is off the form, so an old one that disagrees is no error.
    assert.equal(errorsOf(valid({ packSize: '1x10', unitsPerPurchaseUnit: '20' })).packSize, undefined);
  });

  it('a tube or bottle gets no guessed weight or volume as its pack size', () => {
    // Picking Gel used to write "15 g" on a 60 ml lotion, unseen on the form.
    assert.equal(applyChange(start(), 'dosageForm', 'Gel').draft.packSize, '');
    assert.equal(applyChange(start(), 'dosageForm', 'Syrup').draft.packSize, '');
  });

  it('a pack of one cannot be sold loose', () => {
    const state = applyChange(start({ looseSaleAllowed: true, unitsPerPurchaseUnit: '10' }), 'unitsPerPurchaseUnit', '1');
    assert.equal(state.draft.looseSaleAllowed, false);
  });
});

describe('what stops the item being saved', () => {
  it('a complete item has no problems, and needs no opening stock', () => {
    assert.deepEqual(errorsOf(valid()), {});
  });

  it('asks for the essentials', () => {
    const errors = errorsOf(emptyDraft());
    for (const key of ['name', 'manufacturer'] as const) {
      assert.ok(errors[key], key);
    }
  });

  it('keeps salt, form, category and therapeutic class optional', () => {
    const bare = { genericName: '', dosageForm: '', category: '', therapeuticClass: '' };
    for (const category of ['', 'Allopathic Medicine', 'Medical Device']) {
      const errors = errorsOf(valid({ ...bare, category }));
      for (const key of ['genericName', 'dosageForm', 'category', 'therapeuticClass'] as const) {
        assert.equal(errors[key], undefined, `${key} (${category || 'no category'})`);
      }
    }
    assert.deepEqual(essentialsProgress(valid({ ...bare })).of, 2);
  });

  it('asks no price for the item, only for the opening batch it comes with', () => {
    const bare = errorsOf(valid());
    assert.equal(bare.mrpPack, undefined);
    assert.equal(bare.costPack, undefined);

    const unpriced = errorsOf(valid({ ...stocked, mrpPack: '', costPack: '' }));
    assert.ok(unpriced.mrpPack);
    assert.ok(unpriced.costPack);
    assert.deepEqual(errorsOf(valid(stocked)), {});
    assert.match(errorsOf(valid({ ...stocked, mrpPack: '30', costPack: '31' })).costPack ?? '', /MRP/);
  });

  it('holds the schedule, narcotic and prescription flags together', () => {
    assert.match(errorsOf(valid({ schedule: 'H', prescriptionRequired: false })).prescriptionRequired ?? '', /Schedule H/);
    assert.match(
      errorsOf(valid({ schedule: 'X', isNarcotic: false, prescriptionRequired: true })).isNarcotic ?? '',
      /Schedule X/,
    );
    assert.match(errorsOf(valid({ isNarcotic: true, prescriptionRequired: false })).prescriptionRequired ?? '', /narcotic/);
    assert.match(
      errorsOf(valid({ schedule: 'H', prescriptionRequired: true, itemCategory: 'OTC' })).itemCategory ?? '',
      /over the counter/,
    );
  });

  it('catches a brand filed under another company', () => {
    const errors = errorsOf(valid({ marketer: 'Crocin', manufacturer: 'Cipla' }), {
      manufacturerOfBrand: () => 'GSK',
    });
    assert.match(errors.marketer ?? '', /GSK brand/);
  });

  it('takes the stock levels in packs, 0 or more', () => {
    // Half a strip is a real amount; a negative one is not.
    assert.equal(errorsOf(valid({ minStockLevel: '2.5' })).minStockLevel, undefined);
    assert.ok(errorsOf(valid({ minStockLevel: '-1' })).minStockLevel);
    assert.ok(errorsOf(valid({ minStockLevel: 'two' })).minStockLevel);
    // An item with no pack of several still takes whole sales units.
    assert.ok(errorsOf(valid({ unitsPerPurchaseUnit: '1', minStockLevel: '2.5' })).minStockLevel);
    assert.equal(errorsOf(valid({ minStockLevel: '' })).minStockLevel, undefined);
    // A reorder level below the min alert, or above the maximum, is caught.
    assert.ok(errorsOf(valid({ minStockLevel: '10', reorderLevel: '5' })).reorderLevel);
    assert.ok(errorsOf(valid({ reorderLevel: '50', maxStockLevel: '40' })).reorderLevel);
    assert.ok(errorsOf(valid({ minStockLevel: '50', maxStockLevel: '40' })).maxStockLevel);
    // A blank reorder level suggests the reorder at the min alert.
    assert.equal(draftPayload(valid({ minStockLevel: '12', reorderLevel: '' }), { isEdit: true }).reorderLevel, 180);
  });

  it('stores levels typed in strips as tablets', () => {
    // 15 tablets a strip: 2 strips alert, 3 to reorder at, 10 to order, 20 at most.
    const payload = draftPayload(
      valid({ minStockLevel: '2', reorderLevel: '3', reorderQuantity: '10', maxStockLevel: '20' }),
      { isEdit: true },
    );
    assert.equal(payload.minStockLevel, 30);
    assert.equal(payload.reorderLevel, 45);
    assert.equal(payload.reorderQuantity, 150);
    assert.equal(payload.maxStockLevel, 300);
    // Half a strip rounds to the nearest tablet.
    assert.equal(draftPayload(valid({ minStockLevel: '0.5' }), { isEdit: true }).minStockLevel, 8);
    // No pack of several: the number is the tablets.
    assert.equal(draftPayload(valid({ unitsPerPurchaseUnit: '1', minStockLevel: '12' }), { isEdit: true }).minStockLevel, 12);
  });

  it('puts opening stock in a dated batch, and only a real one', () => {
    assert.equal(errorsOf(valid({ stockQty: '0' })).batchNo, undefined);
    const noBatch = errorsOf(valid({ stockQty: '40' }));
    assert.ok(noBatch.batchNo);
    assert.ok(noBatch.expiryDate);
    assert.ok(errorsOf(valid({ expiryDate: '2027-01-01' })).batchNo);
    assert.match(errorsOf(valid({ batchNo: 'B1', expiryDate: '2027-01-01' })).stockQty ?? '', /how many/);
    assert.match(errorsOf(valid({ stockQty: '5', batchNo: 'B1', expiryDate: '2026-01-01' })).expiryDate ?? '', /expired/);
    assert.match(
      errorsOf(valid({ stockQty: '5', batchNo: 'B1', expiryDate: '2027-01-01', mfgDate: '2027-02-01' })).mfgDate ?? '',
      /future|before expiry/,
    );
  });

  it('ignores opening stock on an edit', () => {
    assert.deepEqual(errorsOf(valid({ stockQty: '40' }), { isEdit: true }), {});
  });

  it('checks the formats a return or scanner reads', () => {
    assert.ok(errorsOf(valid({ hsnCode: '30041' })).hsnCode);
    assert.equal(errorsOf(valid({ hsnCode: '300490' })).hsnCode, undefined);
    assert.ok(errorsOf(valid({ barcode: 'ab' })).barcode);
    assert.ok(errorsOf(valid({ gstPercent: '7' })).gstPercent);
    assert.ok(errorsOf(valid({ unitsPerPurchaseUnit: '2.5' })).unitsPerPurchaseUnit);
    assert.match(
      errorsOf(valid({ purchaseUnitLabel: 'Strip', salesUnitLabel: 'Strip', unitsPerPurchaseUnit: '10' })).unitsPerPurchaseUnit ?? '',
      /cannot hold 10 of itself/,
    );
  });

  it('refuses loose sale for a pack of one', () => {
    assert.ok(errorsOf(valid({ unitsPerPurchaseUnit: '1', salesUnitLabel: 'Strip', looseSaleAllowed: true })).looseSaleAllowed);
  });
});

describe('the request sent', () => {
  it('prices only opening stock, per unit, and sends a batch only with one', () => {
    const payload = draftPayload(valid(stocked), { isEdit: false });
    assert.equal(payload.mrp, 2.06);
    assert.equal(payload.purchasePrice, 1.47);
    assert.equal(payload.sellingPrice, 2.06);
    assert.equal(payload.batchNo, 'B24A');
    assert.equal(payload.stockQty, 30);

    const bare = draftPayload(valid(), { isEdit: false });
    assert.equal(bare.stockQty, 0);
    for (const key of ['batchNo', 'expiryDate', 'mrp', 'purchasePrice', 'sellingPrice']) {
      assert.equal(key in bare, false, key);
    }
  });

  it('an edit sends no stock and no price — the item keeps its batches’', () => {
    const payload = draftPayload(valid({ ...stocked }), { isEdit: true });
    for (const key of ['stockQty', 'batchNo', 'mrp', 'purchasePrice', 'sellingPrice', 'ptr', 'pts']) {
      assert.equal(key in payload, false, key);
    }
  });

  it('round-trips a stored item through the form', () => {
    const medicine = {
      id: 'm1',
      name: 'Dolo 650',
      genericName: 'Paracetamol',
      manufacturer: 'Micro Labs',
      category: 'Allopathic Medicine',
      dosageForm: 'Tablet',
      therapeuticClass: 'Analgesic',
      unitsPerPurchaseUnit: 15,
      purchaseUnitLabel: 'Strip',
      salesUnitLabel: 'Tablet',
      maxStockLevel: 200,
      mrp: 2.06,
      purchasePrice: 1.47,
      sellingPrice: 2.06,
      gstPercent: 5,
      minStockLevel: 30,
      reorderLevel: 45,
      schedule: 'H',
      prescriptionRequired: true,
    } as unknown as Medicine;
    const draft = draftFromMedicine(medicine);
    assert.equal(draft.mrpPack, '');
    assert.equal(draft.unitsPerPurchaseUnit, '15');
    assert.equal(draft.schedule, 'H');
    // Each stock level comes back in strips (15 tablets each).
    assert.equal(draft.minStockLevel, '2');
    assert.equal(draft.reorderLevel, '3');
    assert.equal(draft.maxStockLevel, '13.33');
    assert.deepEqual(errorsOf(draft, { isEdit: true }), {});
    const payload = draftPayload(draft, { isEdit: true });
    assert.equal('mrp' in payload, false);
    assert.equal(payload.minStockLevel, 30);
    assert.equal(payload.reorderLevel, 45);
    assert.equal(payload.maxStockLevel, 200);
    assert.equal(payload.reorderQuantity, 0);
  });

  it('counts the essentials the item needs', () => {
    assert.deepEqual(essentialsProgress(valid()), { done: 2, of: 2 });
    assert.deepEqual(essentialsProgress(emptyDraft()), { done: 0, of: 2 });
  });
});
