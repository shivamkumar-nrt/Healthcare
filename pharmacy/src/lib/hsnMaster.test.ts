import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { COMMON_HSN, hsnFormProblems, hsnPayload, hsnRows, missingCommonHsn, rateLabel, type HsnForm } from './hsnMaster';
import type { TaxRate } from './pharmacyApi';

const rate = (over: Partial<TaxRate>): TaxRate => ({
  id: 'r1',
  hsnCode: '3004',
  description: 'Medicaments',
  ratePercent: 5,
  cessPercent: 0,
  isExempt: false,
  effectiveFrom: '2025-09-22',
  isActive: true,
  isCurrent: true,
  notes: null,
  ...over,
});

const form = (over: Partial<HsnForm> = {}): HsnForm => ({
  hsnCode: '3004',
  description: '',
  ratePercent: '5',
  cessPercent: '',
  isExempt: false,
  effectiveFrom: '2025-09-22',
  ...over,
});

describe('the HSN master', () => {
  it('shows one row per HSN, today\'s rate first, older ones as history', () => {
    const rows = hsnRows([
      rate({ id: 'old', effectiveFrom: '2024-04-01', ratePercent: 12, isCurrent: false }),
      rate({ id: 'now' }),
      rate({ id: 'soap', hsnCode: '3401', ratePercent: 18 }),
    ]);
    assert.deepEqual(rows.map((row) => row.current.id), ['now', 'soap']);
    assert.deepEqual(rows[0].history.map((row) => row.id), ['now', 'old']);
  });

  it('keeps an HSN whose only rate starts later', () => {
    const rows = hsnRows([rate({ id: 'later', effectiveFrom: '2027-01-01', isCurrent: false })]);
    assert.equal(rows[0].current.id, 'later');
  });

  it('offers only the common HSNs not yet listed', () => {
    const missing = missingCommonHsn([rate({})]);
    assert.equal(missing.length, COMMON_HSN.length - 1);
    assert.equal(missing.some((row) => row.code === '3004'), false);
  });

  it('checks the code, the rate and the date', () => {
    assert.equal(Object.keys(hsnFormProblems(form(), [])).length, 0);
    assert.ok(hsnFormProblems(form({ hsnCode: '30' }), []).hsnCode);
    assert.equal(hsnFormProblems(form({ hsnCode: '30049099' }), []).hsnCode, undefined);
    assert.ok(hsnFormProblems(form({ ratePercent: '' }), []).ratePercent);
    assert.equal(hsnFormProblems(form({ ratePercent: '', isExempt: true }), []).ratePercent, undefined);
    assert.ok(hsnFormProblems(form({ cessPercent: '120' }), []).cessPercent);
    // The server refuses a second rate for the same HSN and date.
    assert.ok(hsnFormProblems(form(), [rate({})]).effectiveFrom);
    assert.equal(hsnFormProblems(form({ effectiveFrom: '2026-04-01' }), [rate({})]).effectiveFrom, undefined);
  });

  it('sends an exempt HSN at zero', () => {
    assert.equal(hsnPayload(form({ isExempt: true, ratePercent: '5' })).ratePercent, 0);
    assert.equal(hsnPayload(form({ description: '  ' })).description, undefined);
  });

  it('prints the rate the way a bill reads', () => {
    assert.equal(rateLabel(rate({})), '5%');
    assert.equal(rateLabel(rate({ cessPercent: 1 })), '5% + 1% cess');
    assert.equal(rateLabel(rate({ isExempt: true })), 'Exempt');
  });
});
