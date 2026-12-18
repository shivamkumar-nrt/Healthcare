import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { countOf, packsOf, sharedUnit, showPackQty, showQty, totalInPacks, unitWord } from './format';

describe('unitWord — what a quantity counts, as a word', () => {
  it('is singular for one and plural otherwise, in lower case', () => {
    assert.equal(unitWord('Strip', 1), 'strip');
    assert.equal(unitWord('Strip', 100), 'strips');
    assert.equal(unitWord('Strip', 0), 'strips');
    assert.equal(unitWord('Tablet', '12'), 'tablets');
  });

  it('follows English endings', () => {
    assert.equal(unitWord('Box', 2), 'boxes');
    assert.equal(unitWord('Pouch', 2), 'pouches');
    assert.equal(unitWord('Sachet', 2), 'sachets');
    assert.equal(unitWord('Supply', 2), 'supplies');
    assert.equal(unitWord('Tray', 2), 'trays');
  });

  it('leaves a plural or missing label alone', () => {
    assert.equal(unitWord('Pcs', 5), 'pcs');
    assert.equal(unitWord('', 5), '');
    assert.equal(unitWord(null, 5), '');
    assert.equal(unitWord(undefined, 1), '');
  });
});

describe('countOf and sharedUnit — counts that say what they count', () => {
  it('writes the count with its unit, or bare without one', () => {
    assert.equal(countOf(200, 'Strip'), '200 strips');
    assert.equal(countOf(1, 'Bottle'), '1 bottle');
    assert.equal(countOf(5, null), '5');
  });

  it('names the unit of a total only when every line shares it', () => {
    assert.equal(sharedUnit(['Strip', 'strip', null], 'pack'), 'strip');
    assert.equal(sharedUnit(['Strip', 'Bottle'], 'pack'), 'pack');
    assert.equal(sharedUnit([], 'pack'), 'pack');
  });
});

describe('packsOf — loose stock in the pack it was bought in', () => {
  it('counts whole packs, then the loose rest', () => {
    assert.equal(packsOf(25, 5, 'Strip', 'Capsule'), '5 strips');
    assert.equal(packsOf(23, 5, 'Strip', 'Capsule'), '4 strips + 3 capsules');
    assert.equal(packsOf(3, 5, 'Strip', 'Capsule'), '3 capsules');
    assert.equal(packsOf(0, 10, 'Strip', 'Tablet'), '0 strips');
  });

  it('stays loose when the pack holds one or has no name', () => {
    assert.equal(packsOf(15, 1, 'Piece', 'Piece'), '15 pieces');
    assert.equal(packsOf(20, 10, '', 'Tablet'), '20 tablets');
  });
});

describe('totalInPacks — a document total in the pack it is kept in', () => {
  it('adds whole packs across lines', () => {
    assert.equal(
      totalInPacks([
        { qty: 50, unitsPerPurchaseUnit: 10, purchaseUnitLabel: 'Strip', salesUnitLabel: 'Tablet' },
        { qty: 25, unitsPerPurchaseUnit: 5, purchaseUnitLabel: 'Strip', salesUnitLabel: 'Capsule' },
      ]),
      '10 strips',
    );
    assert.equal(totalInPacks([{ qty: 5, unitsPerPurchaseUnit: 1, purchaseUnitLabel: 'Tube', salesUnitLabel: 'Tube' }]), '5 tubes');
  });

  it('falls back to loose units when the lines do not share a whole pack', () => {
    assert.equal(
      totalInPacks([{ qty: 23, unitsPerPurchaseUnit: 10, purchaseUnitLabel: 'Strip', salesUnitLabel: 'Tablet' }]),
      '23 tablets',
    );
    assert.equal(
      totalInPacks([
        { qty: 10, unitsPerPurchaseUnit: 10, purchaseUnitLabel: 'Strip', salesUnitLabel: 'Tablet' },
        { qty: 2, unitsPerPurchaseUnit: 1, purchaseUnitLabel: 'Bottle', salesUnitLabel: 'Bottle' },
      ]),
      '12 units',
    );
  });
});

describe('showQty — a quantity as the Quantities setting says', () => {
  const tablets = { unitsPerPack: 10, packLabel: 'Strip', unitLabel: 'Tablet' };

  it('shows both units by default', () => {
    assert.equal(showQty(125, tablets), '12 strips + 5 tablets');
    assert.equal(showQty(120, tablets), '12 strips');
    assert.equal(showQty(5, tablets), '5 tablets');
    assert.equal(showQty(0, tablets), '0 strips');
  });

  it('shows strips with a decimal for Pack', () => {
    assert.equal(showQty(125, tablets, 'pack'), '12.5 strips');
    assert.equal(showQty(10, tablets, 'pack'), '1 strip');
    assert.equal(showQty(1, { ...tablets, unitsPerPack: 3 }, 'pack'), '0.33 strips');
  });

  it('shows the loose count for Loose', () => {
    assert.equal(showQty(125, tablets, 'loose'), '125 tablets');
  });

  it('shows the one unit of an item with no pack, whatever the setting', () => {
    const bottle = { unitsPerPack: 1, packLabel: 'Bottle', unitLabel: 'Bottle' };
    for (const display of ['both', 'pack', 'loose'] as const) {
      assert.equal(showQty(3, bottle, display), '3 bottles');
    }
    assert.equal(showQty(3, { unitLabel: 'Piece' }), '3 pieces');
  });

  it('keeps the sign of a decrease, in every form', () => {
    assert.equal(showQty(-25, tablets), '-2 strips + 5 tablets');
    assert.equal(showQty(-25, tablets, 'pack'), '-2.5 strips');
    assert.equal(showQty(-25, tablets, 'loose'), '-25 tablets');
  });

  it('turns a count of packs into the same display', () => {
    assert.equal(showPackQty(20, tablets), '20 strips');
    assert.equal(showPackQty(20, tablets, 'loose'), '200 tablets');
  });
});
