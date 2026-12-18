import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  describePackLadder,
  packLadderProblem,
  expiryWarning,
  marginView,
  salesUnitsPerCase,
} from './itemForm';

const pack = (over: Partial<Parameters<typeof describePackLadder>[0]> = {}) => ({
  caseLabel: '',
  purchaseUnitsPerCase: 1,
  purchaseLabel: 'Strip',
  unitsPerPurchaseUnit: 1,
  salesLabel: 'Tablet',
  ...over,
});

describe('the pack ladder', () => {
  it("reads as the client's own example", () => {
    assert.equal(
      describePackLadder(
        pack({
          caseLabel: 'Box',
          purchaseUnitsPerCase: 10,
          unitsPerPurchaseUnit: 10,
        }),
      ),
      '1 Box = 10 Strip = 100 Tablet',
    );
  });

  it('drops the outer tier when the item is not bought by the case', () => {
    assert.equal(
      describePackLadder(pack({ unitsPerPurchaseUnit: 15 })),
      '1 Strip = 15 Tablet',
    );
  });

  it('says nothing when buying and selling unit are the same', () => {
    // "1 bottle = 1 bottle" is noise, not information.
    assert.equal(describePackLadder(pack({ purchaseLabel: 'Bottle', salesLabel: 'Bottle' })), '');
  });

  it('falls back to a sensible word when a label is blank', () => {
    assert.equal(
      describePackLadder(pack({ purchaseLabel: '', salesLabel: '', unitsPerPurchaseUnit: 10 })),
      '1 unit = 10 unit',
    );
  });

  it('counts sales units in a case', () => {
    assert.equal(
      salesUnitsPerCase(pack({ purchaseUnitsPerCase: 10, unitsPerPurchaseUnit: 15 })),
      150,
    );
  });
});

describe('a ladder that contradicts itself', () => {
  it('refuses to let a strip hold fifteen strips', () => {
    // Caught in a browser: the defaults name both units "Strip", so typing 15
    // into units-per-pack produced "1 Strip = 15 Strip".
    const problem = packLadderProblem(
      pack({ purchaseLabel: 'Strip', salesLabel: 'Strip', unitsPerPurchaseUnit: 15 }),
    );
    assert.match(String(problem), /cannot hold 15 of itself/);
  });

  it('catches the same mistake one tier up', () => {
    const problem = packLadderProblem(
      pack({ caseLabel: 'Box', purchaseLabel: 'Box', purchaseUnitsPerCase: 10 }),
    );
    assert.match(String(problem), /Box cannot hold 10 of itself/);
  });

  it('is quiet when the tiers are genuinely different', () => {
    assert.equal(
      packLadderProblem(
        pack({ caseLabel: 'Box', purchaseUnitsPerCase: 10, unitsPerPurchaseUnit: 15 }),
      ),
      null,
    );
  });

  it('is quiet when nothing is multiplied', () => {
    assert.equal(packLadderProblem(pack({ purchaseLabel: 'Bottle', salesLabel: 'Bottle' })), null);
  });
});

describe('the margin preview', () => {
  it('quotes margin on the selling price, the way a rate list does', () => {
    const view = marginView({ purchasePrice: 80, sellingPrice: 100, mrp: 120 });
    assert.deepEqual(
      { amount: view?.amount, percent: view?.percent, tone: view?.tone },
      { amount: 20, percent: 20, tone: 'ok' },
    );
  });

  it('calls out selling below cost', () => {
    const view = marginView({ purchasePrice: 120, sellingPrice: 100, mrp: 150 });
    assert.equal(view?.tone, 'loss');
    assert.match(String(view?.warning), /below what it cost/);
  });

  it('calls out selling above MRP separately — that one is illegal', () => {
    const view = marginView({ purchasePrice: 50, sellingPrice: 200, mrp: 150 });
    assert.match(String(view?.warning), /above MRP/);
  });

  it('flags a thin margin without calling it an error', () => {
    const view = marginView({ purchasePrice: 97, sellingPrice: 100, mrp: 120 });
    assert.equal(view?.tone, 'thin');
    assert.equal(view?.warning, null);
  });

  it('shows nothing until there is a selling price to work from', () => {
    assert.equal(marginView({ purchasePrice: 80, sellingPrice: 0, mrp: 0 }), null);
  });
});

describe('the expiry hint', () => {
  const today = new Date('2026-09-21T10:00:00');

  it('says a past date has passed', () => {
    assert.equal(expiryWarning('2026-08-01', today), 'This date has already passed.');
  });

  it('warns on stock that expires inside the quarter', () => {
    assert.equal(expiryWarning('2026-10-01', today), 'Expires in 10 days.');
  });

  it('stays quiet on ordinary stock', () => {
    assert.equal(expiryWarning('2028-01-01', today), null);
  });

  it('ignores an empty or unparseable date rather than guessing', () => {
    assert.equal(expiryWarning('', today), null);
    assert.equal(expiryWarning('not-a-date', today), null);
  });
});
