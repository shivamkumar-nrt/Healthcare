import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  capProblems,
  describeCap,
  financialYearOf,
  identityProblems,
  invoiceNumberPreview,
  stateFromGstin,
  withStateFromGstin,
} from './pharmacySettings';

describe('invoice numbers', () => {
  it('runs April to March, as the server numbers them', () => {
    assert.equal(financialYearOf('2026-09-26'), '2026-27');
    assert.equal(financialYearOf('2027-03-31'), '2026-27');
    assert.equal(financialYearOf('2027-04-01'), '2027-28');
  });

  it('shows the first number a prefix gives', () => {
    assert.equal(invoiceNumberPreview('psl', '2026-09-26'), 'PSL/2026-27/000001');
    assert.equal(invoiceNumberPreview('  ', '2026-09-26'), 'INV/2026-27/000001');
  });
});

describe('discount caps', () => {
  it('accepts a cap with a PIN threshold at or below it, or none', () => {
    assert.deepEqual(capProblems({ max: '10', pinAbove: '5' }), {});
    assert.deepEqual(capProblems({ max: '10', pinAbove: '' }), {});
    assert.deepEqual(capProblems({ max: '10', pinAbove: '10' }), {});
  });

  it('refuses a threshold past the cap, and numbers out of range', () => {
    assert.match(capProblems({ max: '10', pinAbove: '15' }).pinAbove ?? '', /at or below the cap/);
    assert.ok(capProblems({ max: '', pinAbove: '' }).max);
    assert.ok(capProblems({ max: '120', pinAbove: '' }).max);
    assert.ok(capProblems({ max: '10', pinAbove: '-1' }).pinAbove);
  });

  it('reads a cap in plain words', () => {
    assert.equal(describeCap(10, 5), 'Up to 10% · PIN above 5%');
    assert.equal(describeCap(10, null), 'Up to 10% · no PIN needed');
    assert.equal(describeCap(null, null), 'No cap');
  });
});

describe('billing identity', () => {
  const valid = {
    legalName: 'Twacha Skin Clinic LLP',
    gstin: '24AADCS3124K1ZN',
    stateCode: '24',
    pincode: '390020',
    invoicePrefix: 'PSL',
  };

  it('finds the state from a GSTIN', () => {
    assert.deepEqual(stateFromGstin('24aadcs3124k1zn'), { code: '24', name: 'Gujarat' });
    assert.equal(stateFromGstin('24AADCS'), null);
  });

  it('accepts a complete identity, and one with no GSTIN yet', () => {
    assert.deepEqual(identityProblems(valid), {});
    assert.deepEqual(identityProblems({ ...valid, gstin: '', stateCode: '' }), {});
  });

  it('names each problem', () => {
    const problems = identityProblems({
      legalName: ' ',
      gstin: '24AADCS3124K1Z',
      stateCode: '99',
      pincode: '0123',
      invoicePrefix: 'PS L',
    });
    assert.deepEqual(Object.keys(problems).sort(), ['gstin', 'invoicePrefix', 'legalName', 'pincode', 'stateCode']);
  });

  it('catches a state that disagrees with the GSTIN', () => {
    assert.match(identityProblems({ ...valid, stateCode: '27' }).stateCode ?? '', /Gujarat/);
  });
});

describe('a profile saved with a GSTIN but no state', () => {
  it('takes the state from the GSTIN', () => {
    const profile = withStateFromGstin({ gstin: '27AAKFP4821Q1ZL', stateCode: null, state: null });
    assert.equal(profile.stateCode, '27');
    assert.equal(profile.state, 'Maharashtra');
  });

  it('keeps a state already chosen', () => {
    const profile = withStateFromGstin({ gstin: '27AAKFP4821Q1ZL', stateCode: '24', state: 'Gujarat' });
    assert.equal(profile.stateCode, '24');
  });

  it('leaves it blank without a complete GSTIN', () => {
    assert.equal(withStateFromGstin({ gstin: '27AAK', stateCode: null }).stateCode, null);
  });
});
